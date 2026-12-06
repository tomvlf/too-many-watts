# OpenRadlr Code Comparison

Status: proposed (investigation record, no code change proposed)

## Context

OpenRadlr (github.com/Lethonium/OpenRadlr, MIT) is an open-source multiplayer
indoor-cycling world: plain ES-module browser client, a Rust/Tokio authoritative
server, Web Bluetooth devices, workouts/ERG, ride recording and file export.
It is the closest open-source peer to Too Many Watts (TMW), so it works as a
benchmark for the overlapping subsystems: the BLE device layer, workout/ERG
execution, ride recording and recovery, file export, testing discipline, and
decision documentation.

Reviewed at commit `f598f2a` / cloned 2026-12-06 (head of `main`, 2026-12-06),
about 111k lines of client JS across 465 modules plus a Rust server, 282
client test files, 43 ADRs, 5 CI workflows. Full reviewer reports are next to
this README (`reports/`); this file is the synthesis.

## Problem

Determine whether OpenRadlr does any of the things TMW also does *better*, and
if so, what specifically is worth copying. Comparison restricted to shared
territory; OpenRadlr's 3D world, multiplayer sim, and server have no TMW
counterpart and are out of scope.

## Findings

### BLE device layer

Both sides are ~2,000-6,000 deliberately designed lines. TMW supports far more
profiles (11 services: FTMS, WCPS, FEC-over-BLE, CPS, CSCS, HRS, BAS, Moxy,
CoreTemp, OBC) behind a uniform Service/spec abstraction; OpenRadlr supports
the essential four device kinds plus Zwift Click and OpenBikeControl.

Where OpenRadlr does it better:

- **A reusable, generic `Reconnector`** (79 lines, escalating delay ladder,
  injected timers, race guards for double-drop and post-close returns) shared
  by all four device adapters. TMW's reconnection is per-connection logic
  inside `connectable.js`/`reactive-connectable.js` and is entirely untested.
- **`connectGatt`** documents and handles Chrome's real failure modes: flaky
  first connect (3 attempts), 15 s `Promise.race` timeout, `isRetryable`
  classification. TMW has retry loops (`characteristic.js` 10x250 ms) but no
  connect-level timeout or retryability heuristic.
- **A Web Bluetooth fake** (`test/fakeBluetooth.js`) that reproduces platform
  quirks (busy GATT, hanging connect, flaky first connect, granted-device
  path) and lets tests drive the *connection* layer. TMW tests codecs only
  with byte fixtures; `connectable.js`, `reactive-connectable.js`,
  `service.js`, `characteristic.js` have zero direct tests — the riskiest
  surface in TMW's BLE stack.
- **`ReadingMerger`**: principled multi-source reading selection (fresh +
  actively non-zero wins, CPS preferred over FTMS, staleness cutoff) for
  trainers that report power twice with zeros in one source.
- **`DeviceLog`**: bounded ring buffer, per-source packet budgets, capture
  mode behind `?debug=controller` — field diagnostics TMW lacks at this level.

Where TMW does it better:

- **Malformed-packet containment**: TMW's `characteristic.js` wraps
  notification handlers in try/catch, so a truncated FTMS packet throwing
  `RangeError` cannot kill the notification stream. OpenRadlr's
  `parseIndoorBikeData` has no length validation and throws uncaught in the
  listener — the one genuine correctness risk their reviewers flagged.
- **Far wider protocol coverage** and vendor-quirk handling (Wahoo WCPS,
  FEC-over-BLE, Moxy, CoreTemp).
- One thing OpenRadlr does that TMW also misses: **FTMS control-point result
  codes**. OpenRadlr parses them (`parseControlPointResponse`); TMW releases
  the write gate on any response, so a rejected ERG command looks successful.
  TMW should copy the result-code check.

### Workout / ERG execution

OpenRadlr: pure `positionAt(workout, elapsedS)` resolver + a 60-line player +
`trainingControl.js` (145 lines) owning mode/limits/scale/pause; the command to
the trainer is one pure function. TMW: a richer ZWO format layer (`zwo.js`,
1,233 lines, read+write) but execution inside `watch.js` as mutating state on
a global event bus, with targets reaching the trainer via
`xf.dispatch → db.js → BLE`.

Verdict: OpenRadlr's execution model is better (pure, injectable, testable;
guided mode an explicit getter). TMW's format handling is better (ZWO
write, cadence/slope/text attributes OpenRadlr's model lacks). Highest-value
single idea to copy: split "what is the current target" into a pure
`positionAt`-style function with an injected clock, instead of dispatching
targets through the UI event bus.

### Ride recording, recovery, autosave

OpenRadlr: dedicated `rideRecorder.js` (267, serialisable with pause spans) +
`rideAutosave.js` (127, injected store, staleness rules, snapshot round-trip
tested). TMW: recovery checkpoint logic buried in `models.js` (2,312 lines,
60 s cadence), but with better *behavior* coverage — `test/watch/stop.test.js`
pins the 59/60 s boundary as decision tables and the discard-clears-checkpoint
ordering inside one transaction.

Verdict: split. OpenRadlr's module boundaries are cleaner; TMW's tested
transactional save/clear semantics are stronger. Each should copy from the
other; for TMW the actionable item is lifting Session restore out of
`models.js` into an `rideAutosave.js`-style module.

### File export (FIT/TCX/GPX)

TMW clearly better: `src/fit/` (~1,794 lines, 13 files) is a decomposed,
bidirectional FIT toolkit (export and course import) with byte-fixture tests.
OpenRadlr's `fitFile.js` (262) is a write-only one-shot encoder — but with the
best practice of documenting *why* (`sub_sport virtual_activity` so Strava
does not overwrite elevation with open-sea lookup). TMW could adopt that
rationale-comment habit.

### Testing and CI

- OpenRadlr: node:test, 282 files, no mocking framework — dependency
  injection everywhere makes a Map the whole fake; plus property-based
  fuzzing (`fast-check`, 500 seeded cases per property in CI, 10k daily),
  OpenSSF scorecard, release-please, dependabot auto-merge.
- TMW: Jest, 155 files, strong decision tables (`stop.test.js`), realistic
  worker/IDB fakes, coverage ratchet per file, but a `describe.skip` relic in
  `watch.test.js` and heavier `jest.mock` of module internals; only one CI
  workflow (publish-image) — checks run locally via `npm run check:prepush`.

Verdict: tie with different strengths. Two things worth copying from
OpenRadlr: (1) property-based fuzzing of the packet decoders (TMW's codec
suite is byte fixtures only; generated inputs would shake out truncated /
out-of-range packets — directly relevant given the malformed-packet findings
above); (2) a CI workflow that runs the test gate on PRs, which TMW currently
only enforces by convention and hooks.

### Decision documentation

OpenRadlr: 43 ADRs in strict Context/Decision/Consequences form, some pinned
by tests. TMW: better *navigation* docs (generated `module-map.md`,
testing-strategy priority matrix, `proposals/` as change record) but nothing
in ADR form — the *why* of irreversible decisions lives in scattered comments.

Verdict: TMW should adopt the ADR format; it already has the `proposals/`
machinery to grow them from. OpenRadlr should adopt TMW's generated module
map and coverage columns.

## Trade-offs

Everything above is a style-vs-substance trade. TMW's event-bus architecture
buys loose coupling and UI reactivity at the cost of invisible data flows and
harder testing; OpenRadlr's injected-dependency style buys testability and
purity at the cost of more constructor plumbing. TMW's wider protocol coverage
and FIT toolkit reflect product priorities (structured training, data
ownership) OpenRadlr does not share; those advantages do not transfer.

## Recommendation

If TMW copies five things from OpenRadlr, in value order:

1. A Web Bluetooth fake (`fakeBluetooth.js`-style) so the connection layer —
   `connectable.js`, `reactive-connectable.js`, `service.js`,
   `characteristic.js` — gets its first direct tests.
2. A generic shared `Reconnector` with an escalating delay ladder and
   connect-level timeout/retry heuristics (`gattConnect`-style).
3. Pure target computation for ERG/workouts (`positionAt`-style function,
   injected clock), decoupled from the `xf` event bus.
4. Property-based fuzzing of BLE packet decoders in CI (fast-check, seeded).
5. ADR-format records for irreversible decisions, grown out of `proposals/`.

And two defensive fixes OpenRadlr's code highlighted in TMW: validate FTMS
control-point result codes before releasing the write gate, and validate FEC
checksums on receive (currently unchecked).

## Follow-up

The actionable items from this comparison are proposed in
[`improvements.md`](improvements.md) in this folder.

## Artifacts

- `improvements.md` — the improvement proposal grown out of this comparison.
- `reports/ble-openradlr.md` — full reviewer report, OpenRadlr BLE layer.
- `reports/ble-tmw.md` — full reviewer report, TMW BLE layer.
- `reports/ride-and-process.md` — full reviewer report, workouts/ERG,
  recording/recovery, FIT export, testing, docs.

OpenRadlr was cloned to `/tmp/openradlr` for the review (shallow, 2026-12-06);
the clone is disposable, the reports checked in here are the record.
