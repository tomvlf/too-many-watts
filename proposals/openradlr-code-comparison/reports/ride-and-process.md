# Comparative Review: Workouts, Recording, Export, Testing, Docs

Reviewer report (2026-12-06). OpenRadlr at /tmp/openradlr; TMW at the
repository root.

## 1. Workout / ERG execution

**OpenRadlr** keeps this in three small modules: `trainingControl.js`
(145 lines) holds mode state, ERG limits, intensity scaling and
pause-on-low-cadence; `workout.js` (296 lines) holds a pure
`positionAt(workout, elapsedS)` segment resolver plus a `WorkoutPlayer` that
only accumulates a clock. The trainer command is a single pure function:
`command(simulation)` returns `{power}` or defers to the sim. Guided mode
(targets without ERG for power-meter-only trainers) is an explicit `guided`
getter.

**TMW** has no equivalent ERG controller object. `src/workouts/zwo.js`
(1,233 lines) is a full ZWO reader/writer with a per-tag interface
(`Element`, `OnStep`, `FreeRide`…) — genuinely richer format handling
(cadence, slope, text events). But execution lives in `src/watch.js` (731
lines) as a mutating god-object: workout progress, ride clock,
auto-pause/start, pedal detection and stop dialogs all subscribe to a
global `xf` event bus, and targets reach the trainer only via
`xf.dispatch(UI_EVENTS.powerTargetSet, ...)` → `db.js` → BLE. ERG/slope/
cadence/distance targets and bias are handled in one function
(`watch.js:574-623`) with comments explaining leak-prevention manually.

**Verdict: OpenRadlr.** Pure, injectable, testable; the player is 60 lines
of arithmetic. TMW's event-bus indirection makes the ERG data flow
invisible and untestable without mocking the bus. **TMW could copy:** the
pure `positionAt`/`tick` split, and a single object owning "what's the
current target" instead of dispatching UI events into a global db.
**OpenRadlr could copy:** TMW's ZWO write support and richer attributes
(cadence targets, `Slope`, per-step messages).

## 2. Ride recording, crash recovery, autosave

**OpenRadlr:** `rideRecorder.js` (267 lines) is a serialisable sample list
with pause spans; `rideAutosave.js` (127 lines) wraps an injected key-value
store with one-shot error logging, plus `continueAllowed()` staleness rules
(12h, same-server). Recovery is a deliberate snapshot round-trip
(`RideRecorder.from(toJSON())`), tested in `autosave.test.js`.

**TMW:** recording is spread across `models/models.js` (2,312 lines —
Session.checkpoint/restore at L1396-1420, a recovery checkpoint every 60s at
L1550), `activity/stop.js` (17 lines — a nicely extracted pure
stop/discard decision), and `storage/ride-outbox.js` (43 lines, coaching
sync outbox). The stop/discard boundary test (`test/watch/stop.test.js`) is
excellent — the exact 59/60s boundary as `test.each` rows, failure of
checkpoint-clear cannot fake a discard.

**Verdict: TMW, narrowly**, for behaviour coverage of the stop decision and
the transactional "save + clear checkpoint in one transaction" semantics
(`models.js:921`). Architecture-wise OpenRadlr is cleaner (dedicated
127-line module vs. recovery logic buried in a 2,312-line models file).
**Each should copy from the other:** TMW should lift Session restore out of
`models.js` into a module like `rideAutosave.js`; OpenRadlr should adopt
TMW's discard-clears-checkpoint-first ordering and one-transaction
save+clear.

## 3. File export (FIT/TCX/GPX)

**OpenRadlr:** `fitFile.js` (262 lines) writes FIT from scratch —
hand-rolled types, messages, CRC — with the *reason* documented (Strava
needs `sub_sport virtual_activity` so it doesn't replace elevation with
open-sea lookup). TCX/GPX generation lives in `rideRecorder.js` with a tiny
`xmlEscape`. Focused and sufficient.

**TMW:** `src/fit/` is a real FIT toolkit (~1,794 lines across 13 files):
CRC, file/definition/data/record headers, field definitions, profiles, plus
`localActivity` and `localCourse` — it both exports activities and
imports/parses FIT (courses).

**Verdict: TMW.** Its FIT layer is decomposed, reusable, bidirectional, and
covered by byte-fixture tests (per its testing-strategy doc, P2 "protocol
encoders/decoders — Jest byte fixtures"). OpenRadlr's is a write-only
one-shot encoder with one consumer. **OpenRadlr could copy:** module
decomposition and parse support (FIT import for ride history). **TMW could
copy:** OpenRadlr's documenting of *why* (the virtual-ride sub_sport
rationale) at the top of the file.

## 4. Testing discipline

**OpenRadlr:** node:test, 282 files. Representative: `autosave.test.js`
(hand-built `mapStore()` fake, fixed `Date.UTC` epoch, `assert.deepEqual`
on full snapshots) and `workoutSession.test.js` (a manual fake clock object
`now: () => clock.t`, exact cue-count assertions like
`[26,27,28,29].map(cuesAt) == [0,1,1,1]`). No mocking framework; dependencies
are injected so a Map is the whole fake.

**TMW:** Jest, 155 files. Representative: `stop.test.js` — genuinely good:
`test.each` decision tables, jest.fn with scripted answers, ordering
assertions. `timer.test.js` — solid integration: `FakeWorker` emitting
timestamped ticks to prove wall-clock resync, jest.mock of idb. But
`watch.test.js` is a `describe.skip` relic that mocks the *watch object
itself* rather than its collaborators, and global `console` stubbing is
common. TMW relies more on `jest.mock` of module internals; OpenRadlr's
design makes the same seams plain function arguments.

**Verdict: tie, different strengths.** OpenRadlr wins on
architecture-enables-testing (injected clock/store everywhere, no mocking
framework needed) and sheer volume; TMW wins on table-driven behavioural
tests and realistic worker/IDB fakes. **Each could copy:** TMW →
OpenRadlr's `test.each` decision tables at boundaries; OpenRadlr → nothing
essential, but should avoid TMW's skipped-legacy-suite habit (TMW's own
header admits "a skipped scenario is not proof").

## 5. Docs / ADRs

**OpenRadlr:** 43 ADRs in strict Context/Decision/Consequences form. ADR
0019 (calibrated physics) is exemplary: quantified problem (200 W → 34
km/h regardless of weight), the decision *with formulas and test-pinned
feels*, and consequences including what a retune means socially. ADR 0028
shows a test (storageKeys sweep) enforcing the ADR — docs and code holding
each other accountable.

**TMW:** `doc/` guides (testing-strategy with a P0-P2 priority matrix and
dated full-run results; `module-map.md` — a *generated* per-module
line/coverage table, a strong practice) plus 31 proposal folders. The docs
describe what exists and how to test it; proposals record change intent.

**Verdict: OpenRadlr for decisions, TMW for navigation.** ADRs answer *why*
with alternatives considered; TMW's docs answer *where* and *how to verify*.
**TMW could copy:** the ADR format for irreversible decisions (it has the
proposal folders to grow them from). **OpenRadlr could copy:** TMW's
generated module map with coverage columns, and its testing-strategy
matrix.

## Overall

OpenRadlr: better modularity, purity, and decision records (areas 1, 5a).
TMW: better format tooling, recovery-behaviour tests, and codebase
navigation (areas 3, parts of 2 and 4). The single highest-value
cross-pollination: TMW adopts OpenRadlr's pure target computation for ERG;
OpenRadlr adopts TMW's checkpoint-ordering discipline on discard.
