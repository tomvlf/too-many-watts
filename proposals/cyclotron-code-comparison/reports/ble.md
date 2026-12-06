# BLE / Trainer-Control Review: Cyclotron vs Too Many Watts

Reviewer report (2026-12-06). Cyclotron clone at /tmp/cyclotron; TMW at the
repository root. Scope read: Cyclotron `packages/core/src/ble` (7 files,
~770 LOC), `apps/desktop` main+renderer device layer (~1,165 LOC), core
tests; TMW `src/ble` (42 files, 6,302 LOC) and `test/ble/` (13 files).

## 1. Protocol codec design — Cyclotron

Cyclotron's `ftms.ts` (256 LOC) is spec-accurate and typed: sint16 power,
uint8 resistance (FTMS v1.0 `0x04` is a one-byte parameter), result-code
table including unknown-result handling, and `parseControlPointResponse`
correlating `requestOp`. TMW's declarative field table in
`ftms/indoor-bike-data.js` is genuinely elegant — one data-driven `decode`
covering all 16 fields with a documented "truncated field raises
RangeError rather than shifting" policy — but the codec layer carries
spec errors (see findings): resistance target encoded as 2-byte int16,
instantaneous power read as `Uint16` (spec: sint16). Result codes are
decoded but then *ignored* by `ftms.js`'s `onControlResponse`, which just
calls `release()`. Verdict: **Cyclotron** on correctness; TMW on breadth
and self-documentation.

## 2. Write queueing — Cyclotron, decisively

Cyclotron's `ftms-queue.ts` (142 LOC): one write in flight, **slot
coalescing** (a burst of ERG changes sends only the latest target, waiters
still resolve), retries, and automatic re-`Request Control` when a trainer
answers `0x05 control not permitted`, then a retry. `clear()` rejects
everything on disconnect. TMW's block/release gate (`characteristic.js`)
only guards *simulation* writes; `setPowerTarget`/`setResistanceTarget`
use `writeWithRetry(4, 500)` with no readiness check and no response
correlation — a late indication from a previous command releases the
gate, and a refused command (invalid parameter) is never surfaced.
`wcps.js`'s `msgSeqLock` + `q` handles the Wahoo two-step sim-mode
transition but only for that case. Verdict: **Cyclotron**.

## 3. Reconnection & device remembering — split

TMW uses the web-native primitive: `watchAdvertisements` (60 s timeout)
to wait for a fresh advertisement before reconnecting, falling back to a
retained device handle — and relies on Chrome's `getDevices()` persistent
permissions instead of its own remembering. Smart, but `watch()` has
acknowledged TODOs (a device missing from `getDevices()` throws inside
the listener setup) and there is no retry backoff on plain connect
failures. Cyclotron's `BleLink` (102 LOC) is more disciplined
engineering: 45 s connect timeout, 3 open attempts (Windows-first-GATT-
fail workaround), exponential backoff 1 s→10 s, `setup` re-runs after
every reconnect, and remembered devices by *name* (plus address for twin
Zwift Play units) because Electron's device ids aren't stable. Verdict:
**TMW's design, Cyclotron's implementation**.

## 4. Multi-profile breadth — TMW, decisively

TMW implements 11 protocol stacks (FTMS, FEC-over-BLE, Wahoo WCPS vendor,
CPS, CSCS, HRS, BAS, Zwift RCS, Moxy SmO2, CoreTemp, OpenBikeControl)
behind one declarative `Service`/`spec` framework, with a thoughtful
single-control-service rule ("two control services clash on Tacx
trainers — early return"). Cyclotron covers FTMS, CPS fallback, HR, and
reverse-engineered Zwift buttons. Verdict: **TMW**.

## 5. Electron main-process BLE vs Web Bluetooth — Cyclotron

Cyclotron's `bluetooth.ts` (55 LOC) is a clean shim: it captures
`select-bluetooth-device`, forwards the scan list to its own UI over IPC,
auto-picks the remembered device, and returns the picked *address* so
twin Play units can be distinguished — plus the Linux
`enable-blink-features=WebBluetooth` workaround. TMW, browser-only, gets
Chrome's chooser and compensates with per-category filter presets and
`exclusionFilters` to hide already-connected devices. Verdict:
**Cyclotron** (better picker UX and auto-connect; TMW does the most the
platform allows).

## 6. Tests — Cyclotron

Cyclotron pairs hex-vector codec tests (`ftms.test.ts`,
`cycling-power.test.ts`, `heart-rate.test.ts`, `zwift.test.ts`) with
**behavioral** tests: `ftms-queue.test.ts` uses a fake transport to prove
serialization, coalescing, retry-then-give-up, not-permitted recovery,
and clear-on-disconnect. TMW has broader codec tests (13 files, real
Elite Suito captures) but zero tests for `connectable.js`,
`characteristic.js`, `service.js`, or the WCPS state machine — exactly
where its complexity lives. Verdict: **Cyclotron**.

## (a) Three ideas TMW should copy from Cyclotron

1. **The command queue** (`ftms-queue.ts`): slot-coalesced, serialized,
   retried writes with response correlation — replace the block/release
   gate and `writeWithRetry`.
2. **Check result codes and auto-recover**: surface `invalid
   parameter`/`operation failed` to callers, and on `control not
   permitted` re-send Request Control and retry the command.
3. **Behavioral tests against a fake transport** for
   `connectable`/`characteristic`/`wcps` — the codec tests alone can't
   catch the sequencing bugs below. (Bonus: `resistanceLevel()` mapping
   0-100 % onto the trainer's published Supported Resistance Level Range
   with increment rounding, which TMW's `supported-ranges.js` decodes but
   never uses.)

## (b) Three things TMW already does better

1. **Protocol breadth**: FEC, Wahoo vendor, Moxy, CoreTemp, OBC, CSCS,
   RCS — 11 stacks on one declarative framework.
2. **Malformed-packet resilience**: `characteristic.js` wraps every
   handler in try/catch so a bad packet is logged and skipped, never
   killing the notification stream; Cyclotron's `onBikeData` would throw
   unhandled.
3. **Web-native recovery**: `watchAdvertisements`-based dropout recovery
   and `RateAdjuster` (common.js), which *learns* a sensor's notification
   interval to set the cadence-zeroing threshold instead of Cyclotron's
   fixed 3 s `idleMs`.

## (c) Latent bugs noticed

**TMW** (the first three verified directly in TMW's source):

- `ftms/ftms.js onControlResponse` releases on *any* indication without
  checking `resultCode` or matching `requestCode` — a refused command is
  treated as success.
- `ftms/control-point.js:79-85 ResistanceTarget`: FTMS `0x04` parameter is
  uint8 per spec; TMW writes 3 bytes (int16, range -100..100) — oversized
  writes can fail on strict implementations.
- `ftms/indoor-bike-data.js:38 InstantaneousPower` decoded as `Uint16`;
  spec is sint16, so negative power reads as ~65,000 W.
- `ftms/supported-ranges.js:38,75`:
  `dataview.getUint16(0, dataview, true)` passes the DataView as the
  littleEndian argument — works only because the object is truthy.
- `wcps.js onControlResponse`: on a failed `setSimMode` it sets
  `msgSeqLock = true` and calls `setSimMode()` again — an unbounded write
  loop if the trainer keeps rejecting; no attempt cap or backoff.

**Cyclotron**

- `ftms-trainer.ts send()/onResponse()`: responses are matched by
  `r.requestOp === this.pending?.op`. After a timeout on one ERG write,
  the late `0x05` reply can resolve the *next* ERG command's promise with
  the stale response — a narrow but real mis-correlation.
- `ftms-trainer.ts onBikeData` / `parseIndoorBikeData`: no length
  validation; a truncated packet throws an unhandled RangeError in the
  notification handler (stream survives, but unlogged and untraced).
- `ble-link.ts open()`: the `gattserverdisconnected` listener is attached
  only *after* a successful connect — a drop in that window is never
  detected, so no reconnect starts.
