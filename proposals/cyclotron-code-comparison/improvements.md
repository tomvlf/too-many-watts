# Improvements Inspired by the Cyclotron Comparison

Status: proposed

Companion to this folder's `README.md` (the comparison record). It extends
`proposals/openradlr-code-comparison/improvements.md` — the OpenRadlr
comparison's work items — with what the Cyclotron review adds or changes.
Item numbering here continues from that document (which has items 1-7).

## New urgent items: verified TMW defects

The Cyclotron review found four FTMS codec/control defects in TMW, each
verified in TMW's source before recording. They are small, isolated and
test-first — they should jump the queue ahead of all design work.

### 8. FTMS codec spec fixes (three)

All in `src/ble/ftms/`, all with byte-fixture tests as the acceptance:

- `control-point.js:79-85` — Set Target Resistance Level (op `0x04`) is
  encoded as a 3-byte message with a 2-byte int16 (-100..100 at 0.1
  resolution); the FTMS spec's parameter is a single uint8. Strict
  trainers reject the oversized write. Encode one uint8 (unitless 0-100
  per spec) and clamp; keep the spec table entry documented.
- `indoor-bike-data.js:38` — Instantaneous Power is decoded as `Uint16`;
  the spec field is sint16, so negative power (freewheeling trainers)
  reads as ~65,000 W. Change the field type; add a negative-power fixture.
- `supported-ranges.js:38,75` — `dataview.getUint16(0, dataview, true)`
  passes the DataView as the littleEndian argument (harmless only because
  the object is truthy). Pass `true`.

Effort: small. Risk: low (codec-only). Acceptance: fixtures for a
negative-power packet and a uint8 resistance write; existing FTMS tests
updated where they asserted the old encoding.

### 9. Cap the WCPS sim-mode retry loop

`src/ble/wcps/control-point.js` — on a failed `setSimMode` the failure
handler sets `msgSeqLock` and calls `setSimMode()` again with no attempt
cap: a trainer that keeps rejecting produces an unbounded write loop. Add
an attempt cap with backoff and surface a `ble:controllable:failed` style
state (the event bus already has failure states) instead of looping.

Effort: small. Risk: low-medium (vendor protocol behavior; verify against
any captured WCPS traces in `test/ble/wcps.test.js`).

### 10. ZWO ramp quantization and PMC gap conventions (two behavior fixes)

- `src/workouts/zwo.js:601` — `parseInt(duration / timeDx)` truncates, so
  a 45 s ramp plays 40 s of steps while `interval.duration` stays 45: the
  countdown and the played steps disagree. Decide explicitly: either pad
  the final step to cover the remainder (changing played behavior), or
  set `interval.duration` to the played stepsCount * timeDx (changing the
  label). The adjacent comment calls the whole-slice conversion "legacy",
  so pick one semantics and pin it with a boundary test (45 s, 10 s, 5 s
  durations).
- Two EWMA conventions coexist: `src/coaching/state.js:202-207` zero-fills
  every calendar day, `src/analysis/load-chart.js` (`pmcSeries`) skips
  missing days. With gappy history the chart diverges from the coach's
  own load model. Align on one convention (zero-fill, matching the coach)
  and add a gappy-input test proving chart and coach agree.

Effort: small-medium. Risk: medium (user-visible chart/plan changes;
needs the boundary tests first).

## Design items that extend the OpenRadlr list

### 11. An FTMS command queue with slot coalescing and result codes

This supersedes and combines OpenRadlr items 4 (result codes) with the
queue idea: `packages/core/src/ble/ftms-queue.ts` (142 lines) is the
model — one write in flight, slot coalescing (a burst of ERG changes
sends only the latest; waiters resolve with the response of the command
that replaced theirs), bounded retries, `clear()` on disconnect, and on
`0x05 control not permitted` re-send Request Control once and retry the
command. Replace the block/release gate and `writeWithRetry` in
`characteristic.js`/`ftms.js`. Build on OpenRadlr item 1 (the Web
Bluetooth fake) for behavioral tests — Cyclotron's `ftms-queue.test.ts`
(serialization, coalescing, retry-then-give-up, not-permitted recovery,
clear-on-disconnect) is the coverage target.

### 12. Guided FTP tests with ramp auto-stop and result analysis

TMW ships ramp-test workouts but computes FTP only passively from
history. Cyclotron's `ftp-tests.ts` is the model: test definitions as
data, a `RampFailureDetector` (power < 80 % of target for 10 s, or
cadence < 40 rpm for 5 s) ending the test itself, and `analyzeFtpTest`
(75 % of best rolling minute for ramp, 95 % of the effort-flagged 20-min
average) with an explicit result card. TMW already has the
infrastructure: test-category rides, best-efforts analysis, FTP history.
Add the detector and the analysis, and an "update FTP?" prompt after a
test ride. (Note Cyclotron's own bug while copying: treat *missing*
cadence as unknown, not as low, or the test false-fails without a
cadence sensor.)

### 13. Per-type progression levels replayed from history

Cyclotron's `reco/levels.ts` calibrates a level 1-10 per workout type by
replaying history (including unplanned rides) with decay and fast
first-rides calibration. TMW's Coach progression is plan/family-based;
a per-type level would give the adaptation engine a finer feedback signal
for unplanned rides. Needs a design pass against
`doc/coaching.md` before anything else.

### 14. `@garmin/fitsdk` as a FIT test oracle

TMW's `src/fit/` is a hand-rolled bidirectional codec with byte-fixture
tests; its ~7,400-line generated `global-type-definitions.js` is a
silent-drift risk with no external check. Add a dev-only oracle test:
encode with TMW's codec, decode with the official `@garmin/fitsdk`,
assert the round-trip preserves the fields — the way Cyclotron's tests
already round-trip through the SDK.

### 15. Decision records with rejected alternatives, cited by ID

Strengthens OpenRadlr item 7 (ADRs): Cyclotron's `DESIGN.md` pattern
(numbered decisions Dxx *with the alternatives that were rejected*, cited
from code comments by ID) adds two things the ADR item did not: rejected
alternatives are recorded, and code comments link back to the decision.
TMW's `proposals/` record what was done; fold the rejected-alternatives
section into the accepted-proposal closure step and cite decision IDs
from code comments where a decision explains non-obvious code.

### 16. Typed error codes for core-logic errors

Cyclotron types error codes (`FitImportError.code`, `GarminError`
unions) so the UI localizes and tests assert codes, not English strings.
Where TMW's core modules throw (FIT import, ZWO parse, backup restore),
consider typed codes alongside the message. Low urgency; do it when a
module is touched anyway.

## Updated recommendation order

1. Items 8 and 9 (codec/control fixes, verified defects).
2. OpenRadlr item 1 (Web Bluetooth fake), unchanged.
3. Item 11 (command queue, absorbing OpenRadlr item 4).
4. Item 10 (ZWO ramp + PMC conventions, behavior fixes).
5. OpenRadlr items 2, 3, 5, 6 unchanged.
6. Item 12 (FTP tests) as its own feature claim.
7. Items 13-16 as opportunistic follow-ups.

## Status

Proposed. Not started. When an item starts, link its claim and branch
from this section.
