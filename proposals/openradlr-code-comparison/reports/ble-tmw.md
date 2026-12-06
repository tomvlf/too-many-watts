# Too Many Watts BLE Layer Review

Reviewer report (2026-12-06), `src/ble/` ~6,300 lines across profile
subdirectories, tests in `test/ble/`.

## 1. Overall architecture

The layer is a clean four-tier stack, all built with factory functions
(closures) rather than classes:

- **`characteristic.js` (176 lines)** wraps one GATT characteristic:
  `startNotifications`/`stopNotifications` (with up-to-10 retries at
  250 ms), `read`/`write` (falling back from `writeValueWithResponse` to the
  deprecated `writeValue`), and a `block`/`release` gate with a 1-second
  timeout so a missing control-point reply can't deadlock writes.
- **`service.js` (271)** takes a `spec` — UUIDs plus per-characteristic
  `{notify: {parser, callback}}` pairs — discovers characteristics, and
  wires `parser.decode` composed onto the callback
  (`compose2(spec[key].notify?.callback, spec[key].notify?.parser?.decode)`).
  Every protocol module (FTMS, WCPS, CPS, …) is just
  `Service({service, spec, protocol})` plus protocol-specific write methods.
- **`connectable.js` (679)** owns one connection: request/watch, GATT
  connect, `getPrimaryServices()`, then `defaultSetup()` — a fallthrough
  that maps discovered service UUIDs to a device role and instantiates
  handlers. Trainers are probed in strict preference order FTMS → FEC →
  WCPS; battery (BAS) is read opportunistically and never terminates setup.
  An overridable `setup` config makes per-device customization possible.
- **`reactive-connectable.js` (218)** bridges to the app: connection
  callbacks dispatch `ble:<type>:connected/…` events; `onData` routes decoded
  fields (power, cadence, speed km/h→m/s, heartRate, SmO2, tHb, core/skin
  temp, battery, button arrays) onto the app's event bus, but only when
  `models.sources.isSource()` says this device is the selected source.
  Trainer targets (`powerTarget`, `slopeTarget`, `resistanceTarget`) are
  written only in the matching control mode. `devices.js` registers seven
  slots: controllable trainer, speed/cadence, HR, power meter, Moxy,
  CoreTemp, OpenBikeControl — covering 11 service UUIDs total.

**Reconnection** is thoughtful: each `connect()` creates a fresh
`AbortController` and aborts the previous generation first (no stacked
`gattserverdisconnected` listeners). On unexpected dropout, `onDropout()`
prefers `watchAdvertisements()` (60-s advertisement wait with
timeout+abort) and falls back to a blind `gatt.connect()` where unsupported.
Deliberate `disconnect()` resets the trainer, stops services, and clears
`_autoReconnect` first.

## 2. Protocol codec design

Parsers are **stateless DataView→object decoders**, largely declarative.
FTMS `indoor-bike-data.js` is exemplary: a `fields` table (`resolution`,
`size`, `type`, `present(flags)`, `short` name) plus an `order` array;
`decode()` walks fields in protocol order so optional fields are located by
flags, not fixed offsets. WCPS/CPS/CSCS reuse this shape; `common.js` adds
`Spec` (encode/decode with resolution+clamping) and `State`/`RateAdjuster`
for crank-revolution counters — including rollover repair (16-bit wrap) and
learning how many repeated readings to tolerate before declaring the sensor
stopped.

**Malformed packets**: two deliberate policies. HRS, CPS, CSCS, OBC check
`byteLength` and silently skip truncated fields or ignore unknown
types/buttons. FTMS Indoor Bike Data instead lets a truncated field throw
`RangeError` — contained at the `characteristic.js` listener (try/catch
around `handler(e.target.value)` with an error log), so one bad packet never
kills the notification stream. Inconsistency, but both fail safe. Notable
gap: FEC (ANT-shaped 13-byte packets) encodes a XOR checksum but **decoding
never validates it**, so corrupted pages are accepted silently.

**Testability**: parsers import nothing browser-flavored (only
`functions.js`), take a DataView, return plain objects — trivially
unit-testable. FTMS `onControlResponse` releases the write gate on *any*
response without checking result codes, a simplification worth noting.

## 3. Test infrastructure

There is **no Web Bluetooth fake at all** — no `navigator.bluetooth` mock,
service/characteristic shims, or jsdom GATT harness (only `moxy.test.js`
declares jsdom, and for unrelated reasons). Instead, tests construct
`DataView(new Uint8Array([...]).buffer)` byte packets — including real
captures (Elite Suito traces in `ftms.test.js`, recorded 4 Hz timestamp
logs in `common.test.js`). This works precisely because the codec layer is
pure; `global.console = {log: jest.fn()}` silences the logging functions.

Consequence: ~2,170 test lines cover codecs well — FTMS control point,
status, supported ranges, indoor-bike-data including explicit
truncated-packet suites; WCPS encode/decode; HR with RR intervals; OBC
button-pair decoding; RateAdjuster timing replay. But **the connection
layer is entirely untested**: `connectable.js`, `reactive-connectable.js`,
`service.js`, `characteristic.js`, and the FEC message layer have zero
direct tests. Reconnection, retry loops, the abort-controller wiring, and
`defaultSetup()` fallthrough — the riskiest logic — are unverified by
automation. Some FTMS encoder cases are `test.skip`-marked as documentation
only.

## 4. Strengths and risks

**Strengths**: uniform Service/spec abstraction makes new protocols cheap
(11 already supported, incl. vendor quirks: Wahoo WCPS, FEC-over-BLE, Moxy,
CoreTemp, OBC); crash-proof notification handling; careful listener
lifecycle (AbortControllers everywhere, `Object.freeze` on hot objects);
excellent in-code documentation; reconnection handles the real browser mess
(advertisement watching, partial support, listener stacking); declarative
field tables that read like the Bluetooth SIG spec.

**Risks**: (1) the stateful connection layer is the biggest untested
surface; (2) FEC checksums unchecked on receive; (3) control-point result
codes ignored (`onControlResponse` releases unconditionally), so a rejected
ERG command looks successful; (4) `connect()` swallows setup failures —
`setup()` returning false still fires `onConnected` (comment admits it);
(5) a 10-retry recursive write loop with no backoff could hammer a wedged
device; (6) one device = one role in `defaultSetup()` (a power meter with HR
broadcast is dropped after the first match), a known TODO; (7)
duplicate-service indexing (`gattListToObject`) silently keeps the last
duplicate.
