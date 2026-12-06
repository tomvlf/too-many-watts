# Cyclotron Code Comparison

Status: proposed (investigation record, no code change proposed)

## Context

Cyclotron (github.com/wizzlerr/cyclotron, AGPL-3.0) is a free desktop
(Electron + Svelte 5 + TypeScript pnpm monorepo) indoor-cycling trainer:
structured ERG workouts, a recommended workout for today, FTP tests, SQLite
history, FIT export, and FTMS trainer control. Of the peers reviewed so far
it is the closest match to TMW's product territory — it is essentially
"TMW as a desktop app" — and therefore the most instructive benchmark.

Reviewed at the head of `main` (2026-11-26, clone of 2026-12-06): one
`packages/core` logic library (~17k lines TS across 154 files, 28 vitest
test files) plus `apps/desktop` (Electron main + Svelte renderer). Full
reviewer reports are in `reports/`; the follow-up improvement items are in
`improvements.md`. This file is the synthesis.

## Problem

Determine whether Cyclotron does any of the things TMW also does better,
verify the concrete findings against TMW's code, and record what is worth
copying. Everything outside the shared territory (desktop packaging,
auto-update, Garmin/Strava server-side integrations that a browser app
cannot have) is context, not comparison.

## Findings

### BLE / trainer control

Cyclotron's BLE layer is far smaller (FTMS, CPS fallback, HR, reverse-
engineered Zwift buttons) than TMW's 11 protocol stacks, and TMW wins on
breadth, malformed-packet containment (try/catch at the notification
boundary; Cyclotron's would throw unhandled) and web-native recovery
(`watchAdvertisements`, `RateAdjuster` learning a sensor's idle interval).

But Cyclotron is decisively better at trainer *control*:

- **`FtmsCommandQueue`** (`packages/core/src/ble/ftms-queue.ts`, 142 lines):
  one write in flight, slot coalescing (a burst of ERG changes sends only
  the latest, waiters still resolve), retries, and — the standout — on a
  `0x05 control not permitted` response it automatically re-sends Request
  Control and retries the command. TMW's block/release gate in
  `characteristic.js` has none of this: no coalescing, no response
  correlation, no readiness check on `setPowerTarget`/`setResistanceTarget`.
- **Result codes are checked and surfaced**; TMW's `onControlResponse`
  releases the gate on any indication and treats a refused command as
  success (already on record from the OpenRadlr comparison).

The comparison also surfaced genuine FTMS spec errors in TMW, all verified
in TMW's source:

1. `src/ble/ftms/control-point.js:79-85` — Set Target Resistance Level
   (op 0x04) is encoded as a 3-byte message with a 2-byte int16
   (-100..100, 0.1 resolution); the spec's parameter is a single uint8.
   Strict implementations reject the oversized write.
2. `src/ble/ftms/indoor-bike-data.js:38` — Instantaneous Power decoded as
   `Uint16`; the spec field is sint16, so negative power (freewheeling)
   reads as ~65,000 W.
3. `src/ble/ftms/supported-ranges.js:38,75` —
   `dataview.getUint16(0, dataview, true)` passes the DataView as the
   `littleEndian` argument; it works only because the object is truthy.
4. `src/ble/wcps/control-point.js` — on a failed `setSimMode` the failure
   handler re-enters `setSimMode()` under `msgSeqLock` with no attempt cap:
   an unbounded write loop if a trainer keeps rejecting.

### Workout model, player, FTP tests

- **ZWO fidelity: TMW wins.** TMW's `zwo.js` round-trips text events, sim
  slopes, cadence ranges, distance, bounds attributes and rejects XXE;
  Cyclotron's regex parser silently defaults missing attributes. But the
  review found a real TMW defect in the ramp conversion:
  `src/workouts/zwo.js:601` — `parseInt(duration / timeDx)` truncates, so a
  45 s ramp plays 40 s of steps while the interval keeps the 45 s duration
  (the comment calls this "legacy" behavior; the countdown and the played
  steps disagree).
- **Player design: Cyclotron wins.** `WorkoutPlayer` (150 lines) is a pure
  state machine with an injected `advance(dtS)`; the trainer command is a
  data value. This matches the OpenRadlr finding (pure `positionAt`) — two
  independent peers converge on the same answer for TMW's `watch.js`.
- **FTP tests: Cyclotron, decisively.** Ramp auto-stop (power < 80 % of
  target for 10 s or cadence < 40 rpm for 5 s) and result analysis (75 % of
  best rolling minute / 95 % of 20-min average) are real test design. TMW
  ships the ramp workout but has no auto-stop and computes FTP only
  passively from history.
- **Recommendation engine: TMW wins.** Cyclotron's daily picker
  (readiness, failed-ride detection, per-type levels with decay,
  generated alternatives) is good, but TMW's Coach is a full
  periodization engine with taper science, ramp caps, multi-source load
  with per-metric confidence, and a cited scientific review. Worth copying
  from Cyclotron: per-type progression levels replayed from history
  including unplanned rides.

### Process, data tooling, tests

- **FIT: split.** TMW's hand-rolled codec (bidirectional, courses, HRV,
  byte-fixture tests) is far more complete; Cyclotron wraps the official
  `@garmin/fitsdk` and uses it as a test oracle — a cheap way to catch
  silent drift in TMW's ~10k lines of generated profiles.
- **Persistence: split.** Cyclotron's SQLite substrate (numbered
  transactional migrations, WAL, `vacuum into` snapshots) is the stronger
  analysis base; TMW's migration reviewability and hostile-backup
  validation are stronger. Browser-only is a TMW constraint, not a
  choice, so the substrate is context; the backup lesson from OpenRadlr
  stands (TMW already wins there).
- **Secrets: Cyclotron's design is categorically safer** (tokens in the OS
  keychain via `safeStorage`, never in the renderer). TMW's intervals.icu
  key lives in `localStorage` — the best a browser can do without a
  backend, and already flagged in earlier security reviews.
- **Testing: TMW by a wide margin.** 155 Jest files vs 28 vitest files
  with zero tests under `apps/` (the whole Electron layer is unverified).
  Cyclotron's edge is TypeScript typechecking in CI, which TMW lacks
  entirely.
- **Decision records: Cyclotron's `DESIGN.md`** (519 lines, numbered
  decisions D15-D33 *with rejected alternatives*, cited by ID from code
  comments) is the best single documentation artifact either repo has.
  TMW's system (proposals, module map, testing strategy) scales better
  for multi-agent work, but records *what was done*, not *what was
  rejected and why* — the same gap the OpenRadlr ADR comparison found.
- **Error handling: typed error codes** (`FitImportError.code`,
  `GarminError` codes) instead of thrown English strings — keeps core
  logic testable against codes and localizable.

## Trade-offs

Cyclotron is a TypeScript desktop app for one user (its own CLAUDE.md says
"built for the user, lightweight"), TMW a browser-only multi-user product;
typechecking, keychain storage and SQLite are consequences of that, not
free lessons. The transferable lessons are design-level: command queueing,
result-code discipline, pure player state machines, decision logs, test
oracles, typed errors.

## Recommendation

See `improvements.md` — it extends the OpenRadlr-derived list with the
Cyclotron-specific items, and the TMW FTMS spec errors found here are
urgent enough to jump the queue.

## Artifacts

- `improvements.md` — the combined improvement proposal.
- `reports/ble.md` — full reviewer report, BLE/trainer control.
- `reports/training.md` — full reviewer report, workouts/FTP/recommendation.
- `reports/process.md` — full reviewer report, FIT/persistence/integrations/tests/docs.

Cyclotron was cloned to `/tmp/cyclotron` for the review (shallow, 2026-12-06);
the clone is disposable, the reports checked in here are the record.
