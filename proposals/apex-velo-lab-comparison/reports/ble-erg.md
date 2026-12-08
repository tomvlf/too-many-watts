# BLE / trainer control / ERG review

Reviewer: ble-erg (Apex Velo Lab clone at /tmp/apex-velo, 2026-12-08).
Counterpart files: Apex `js/velo-ble.js`, `js/velo-erg.js`, `js/app-devices.js`
vs TMW `src/ble/`, `src/watch.js`, `src/platform/ride.js`.

## Status of the four previously recorded TMW defects — all fixed in today's code

1. **Set-resistance int16 → fixed.** `src/ble/ftms/control-point.js:97` now encodes
   `view.setUint8(1, resistance, true)` with a `size: 1, min: 0, max: 100` field
   definition (line 68). Correct uint8 wire format.
2. **Instantaneous power Uint16 → fixed.** `src/ble/ftms/indoor-bike-data.js:39-40`
   declares `type: 'Int16'` for both instantaneous and average power, with an
   explicit comment that freewheeling trainers report negative watts.
3. **Unbounded setSimMode re-entry → fixed.** `src/ble/wcps/control-point.js:419-434`
   adds `SimModeRetry` (max 2), used in `src/ble/wcps/wcps.js:55-62`: a rejected
   mode change retries at most twice, then "giving up and dropping the waiting
   grade" and releases the gate.
4. **Refused command treated as success → fixed in effect.** `src/ble/ftms/ftms.js:49`
   still calls `control.release()` on any indication, but that gate is vestigial:
   writes flow through `FtmsCommandQueue`, which matches replies per `requestCode`
   (`command-queue.js:130-133`) and resolves with the raw result code;
   `ftms.js:106` (`accepted = equals(response?.resultCode, RESULT_SUCCESS)`)
   refuses are logged and reported as `false`. No caller can mistake a refusal
   for success.

## Where Apex is better (adoption candidates)

**A1. Closed-loop ERG governor.** Apex runs a per-second governor: soft start from
standstill (`velo-erg.js:182-216`), cadence-aware anti-stall that eases load only
when cadence is low *and* watts are missing (`velo-erg.js:278-296`), and a
ramp-test failure detector with settling windows (`velo-erg.js:127-158`). TMW is
open-loop: `watch.js:~630` dispatches `powerTarget` once per step and
`reactive-connectable.js:158-165` writes it; the trainer firmware alone closes
the loop. TMW's only closed-loop piece is `RampFailureDetector`
(`src/analysis/ftp-test.js:38`, fed in `watch.js`). Suggestion: port Apex's
anti-stall guard and soft-start as a small pure module between `stepIndex`
and `powerTargetSet`.

**A2. PowerMatch.** Apex trims the trainer target to pedal power with a ±45 W cap,
proportional carry across steps, settle windows and a "never deepen a stall" rule
(`velo-erg.js:220-233, 320-333`). TMW has no power-meter-vs-trainer trimming
anywhere. Suggestion: adopt the trimmed-offset model (it's a calibration, so it
carries across steps) when TMW gains dual power sources.

**A3. Control-loss recovery with the link still up.** On FTMS result 0x05, Apex
re-requests control on a 3 s-throttled timer, blocks ERG writes while pending,
and re-sends the target once granted (`velo-ble.js:767-782, 803`). TMW
re-requests once and retries the command once (`command-queue.js:102-106`); if
the trainer keeps refusing (Zwift grabbed it, trainer rebooted), TMW stays dead
until the *next* step change dispatches a new target. Suggestion: add a throttled
background re-request loop on repeated refusals.

**A4. ERG keep-alive and post-reconnect re-send.** Apex re-sends an unchanged
target every 4 s and resets the throttle on write failure
(`velo-ble.js:799-819`); on reconnect it calls `startTrainerWorkout()` and
`ergApplyNow(true)` (`app.js:1363-1371`), and teardown clears `lastTargetPowerSent`
(`velo-ble.js:730, 817`). TMW sends a target only when it changes; after a
mid-interval reconnect nothing re-dispatches `db.powerTarget`
(`reactive-connectable.js:52-58` only emits status), so the workout's load
depends on trainer firmware retention. Suggestion: re-send current mode/targets
from `onConnected`.

**A5. Bounded reconnect with surfaced failure.** Apex caps reconnects at 8
attempts with jittered exponential backoff and a `failed` state shown to the
rider (`velo-ble.js:50, 575-579`). TMW's `reconnector.js:8, 63-70` escalates
1→30 s but repeats the last delay forever, only logging. Suggestion: add an
attempt cap and a failed state on `Reconnector`.

## Where TMW is equal or better — do not copy Apex

- **Command queueing/coalescing.** TMW's queue coalesces same-slot bursts (both
  waiters get the latest reply), retries bounded, and enforces reply timeouts
  (`command-queue.js:47-140`, tested in `test/ble/command-queue.test.js`). Apex
  only serializes writes on a promise chain (`velo-ble.js:175-186`) plus a value
  throttle. Keep TMW's.
- **Malformed packet containment.** TMW wraps every notification handler in
  try/catch (`characteristic.js:41-47`) and its Indoor Bike Data decode raises
  `RangeError` on truncation instead of misreading (`indoor-bike-data.js:86-88`),
  with a fuzz test (`test/ble/decoder-fuzz.test.js`). Apex's CPS parser has no
  length checks (`velo-ble.js:876-911`) and no try/catch in listeners. Keep TMW's.
