# OpenRadlr BLE Layer Review

Reviewer report (2026-12-06), clone at /tmp/openradlr, 15 files ~2,100 lines.

## 1. Architecture

The files split cleanly into three strata:

- **Pure codecs** — `ftms.js` (109), `cyclingPower.js` (71), `heartRate.js`
  (15), `zwiftProtocol.js` (196), `openBikeControlProtocol.js` (71):
  functions on `DataView`/`Uint8Array`, no I/O.
- **Device adapters** — `devices.js` (519): `SmartTrainer`,
  `HeartRateMonitor`, `SimulatedTrainer`, `PaddleTrainer`;
  `zwiftController.js` (241) and `openBikeControl.js` (141), all extending a
  tiny `Emitter` and implementing one documented interface
  (`on("data"/"buttons")`, `setGrade`, `setTargetPower`, `disconnect`,
  `label`). The header comment in `devices.js` states the contract
  explicitly — real, simulated, and paddle trainers are interchangeable.
- **Transport/lifecycle plumbing** — `gattConnect.js`, `reconnector.js`,
  `readingMerger.js`, `knownDevices.js`, `deviceLog.js`,
  `nativeBluetooth.js`, `controllers.js`.

**Connect flow:** every real device has a static
`.connect(bluetooth, options)` (calls `requestDevice` with service/
manufacturer-data filters, or name filters when reconnecting a remembered
device) and `.open(device, options)` for browser-granted devices from
`getDevices()` — the chooser-free path (issue #43). `SmartTrainer.#open()`
degrades service-by-service via `optionalService`/`optionalCharacteristic`,
subscribes to data **before** taking control ("data must flow even if taking
control fails"), and fails hard only if no data characteristic subscribes.

**Reconnection:** `Reconnector` (79 lines) is shared by all four adapters with
injected `open`/`release`/`onLost`/`onBack`/`onFailed` hooks, an escalating
delay ladder (1s→30s, last repeats; controllers use 500ms/1s/2s because a
sleeping Click advertises only briefly), and careful race guards
(`#reconnecting`, `#timer !== null` suppress double-scheduling; a link that
returns *after* `close()` is dropped via `release()`). `connectGatt` adds a
15s `Promise.race` timeout, 3 first-connect attempts, and an `isRetryable`
heuristic for Chrome's flaky first connect. After reconnect, the trainer
resends `#lastCommand` (it "forgot the road while away").

**Merging:** `ReadingMerger` handles trainers that report power on both FTMS
and CPS, some with zeros in one source. Per source/key it tracks `at` and
`nonZeroAt`; a fresh, actively-non-zero source wins, CPS preferred over FTMS,
3s staleness — explicitly designed against zero/value flicker.

Notable: `nativeBluetooth.js` (341 lines) reimplements the used subset of Web
Bluetooth over the Capacitor BLE plugin (iOS), including UUID translation,
hex codecs, DOMException-name error normalization, and its own granted-device
store; `controllers.js` probes the chosen device for the OBC service since
the chooser doesn't say which filter matched.

## 2. Protocol codec design

Flags-driven, spec-referenced parsing (FTMS 0x1826/0x2ad2, CPS
0x1818/0x2a63, HR 0x180d). Encoders clamp sensibly (target power 0-4000 W,
grade ±327.67%, crr/cw to u8). `CadenceCalculator` correctly handles 16-bit
counter wraparound and rider-stopped detection via wall clock.
`zwiftProtocol.js` includes a minimal protobuf varint reader (`readFields`)
that is truncation-safe; unknown messages return `{kind: "unknown", type}`
rather than throwing, and unmapped Ride bits surface as hex so riders can
report them. `parseControlPointResponse` returns `null` for non-responses.

**Gap:** the "never throws" property is asserted for the protobuf reader but
not guaranteed elsewhere. `parseIndoorBikeData` does no length validation —
a truncated notification where flags promise fields beyond the buffer makes
`view.getUint16` throw a `RangeError` inside the
`characteristicvaluechanged` listener, uncaught.
`parseCyclingPowerMessage` guards the crank fields with a `byteLength` check
but reads power at offset 2 unguarded; `parseHeartRate` assumes ≥2 bytes. A
defensive length check (or try/catch at the listener boundary with a
`log.packet`) would close this.

## 3. Test infrastructure

`fakeBluetooth.js` (130 lines) builds `FakeCharacteristic`
(EventTarget-style listener dedupe, `failNotify`/`failWrite`, a `busy` flag
reproducing "GATT operation already in progress", `notify()` gated on
`notifying`) and `fakeTrainer()` with `failConnect`, `failConnectTimes`
(Chrome's flaky first connect), and `hangConnect` (never resolves —
exercises `connectGatt`'s timeout). It also implements `getDevices` for the
granted path.

Timers/clocks are **injected, not faked by a library**: production classes
accept `setTimeout`/`clearTimeout`/`now` deps; `reconnect.test.js` defines
`manualTimers()` (run pending timers one at a time, assert their `ms`),
`helpers.js` provides `fakeScheduler()` for intervals. Fully deterministic,
no clock advancement or sleeps — except `FakeCharacteristic`'s 1ms real
`setTimeout` for busy simulation (a slight wart).

Coverage is strong: codec edge cases (more-data flag, 16-bit HR, negative
grades, truncated protobuf, trailing OBC IDs, analog states), reconnect
ladders and race paths (`erg.test.js` verifies the write queue sends only
the latest command), the Click-v2 lock/reboot dance, `nativeBluetooth`
(39 tests), plus flow-level `deviceSetup.test.js`. ~1,500 lines of
BLE-adjacent tests across 6 files.

## 4. Strengths and weaknesses

**Strengths:** pure-codec/testable-adapter separation; universal timer/clock
injection; same listener functions reused across reconnects (never added
twice — a subtle Web Bluetooth bug avoided, and documented); graceful
degradation everywhere (control failure doesn't kill data, `retryControl` at
10s intervals for a trainer held by another app, `couldControlResistance`
planning on eventual control); latest-wins write coalescing matching BLE's
single-GATT-operation constraint; `DeviceLog`'s bounded ring, per-source
packet budgets, and `?debug=controller` capture mode — exemplary field
diagnostics; neutral button names unifying both controller protocols; a
fake that reproduces real platform quirks, not just the happy path.

**Weaknesses:** (1) the malformed-packet throws described above — the only
genuine correctness risk found; (2) `Reconnector` exposes `open`/`release`/
`onLost` via `Object.assign(this, …)`, an encapsulation leak; (3) heavy
constructor boilerplate duplicated across four adapters (Reconnector wiring,
timer plumbing, i18n labels) — a shared base class would remove ~60 lines;
`requestOptions` is also duplicated between `zwiftController.js` and
`controllers.js`; (4) reconnect retries forever at 30s with no cap or
user-facing give-up state (deliberate per #43, but the UI risk is untested);
(5) `#send` returns the raw write promise — write failures propagate to
callers like `setGrade`, so an un-caught rejection is possible depending on
ride-layer discipline; (6) `deviceLog.js` is imported for `toHex` by
controllers, a small layering inversion.

Overall: an unusually disciplined, well-documented, well-tested device
layer; the codec bounds-checking is the only fix I'd insist on before
shipping.
