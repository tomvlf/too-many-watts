# TMW Improvement Roadmap (OpenRadlr + Cyclotron)

Status: proposed

Consolidated implementation plan merging the work items from
`proposals/openradlr-code-comparison/improvements.md` (items 1-7) and
`proposals/cyclotron-code-comparison/improvements.md` (items 8-16).
Where the two lists overlap, the items are merged; the mapping is at the
bottom. Each claim follows the standard workflow: `npm run agent:task --
plan` / `create`, own worktree, `npm run check:affected` during
development, `npm run check:prepush` + `npm run agent:task -- complete`
to finish, registry row in `doc/repository-ai-audit.md`.

## Sequencing rationale

Defects first (small, codec-only, test-first, highest correctness gain per
effort), then the test harness (it de-risks every later claim), then the
control-path and workout-execution rework that the harness guards, then
features on top of the new architecture, with process items slotting in
anytime. Claims touching the same shared file (`watch.js`,
`src/state/events.js`) are serialized.

## Phase 1 — Verified defect fixes (highest priority)

### Claim 1.1 `fix/ble-codec-spec-fixes` — BLE codec and control fixes

The five verified defects, all with byte-fixture or behavioral tests:

1. FTMS Set Target Resistance Level (op `0x04`) encoded as 2-byte int16;
   spec parameter is one uint8 — fix encode + clamp
   (`src/ble/ftms/control-point.js:79-85`).
2. FTMS Instantaneous Power decoded as `Uint16`; spec is sint16 — negative
   power reads as ~65,000 W (`src/ble/ftms/indoor-bike-data.js:38`).
3. `getUint16(0, dataview, true)` passes the DataView as littleEndian
   (`src/ble/ftms/supported-ranges.js:38,75`).
4. FEC receive path never validates the XOR checksum it computes for
   sends (`src/ble/fec/message.js`) — drop corrupt pages with a log.
5. WCPS failed `setSimMode` retries with no attempt cap — unbounded write
   loop (`src/ble/wcps/control-point.js`) — cap + backoff + failure state.

Acceptance: fixtures for a negative-power packet and a uint8 resistance
write; corrupt FEC page rejected; WCPS gives up after the cap and
dispatches a registered failure event. Existing FTMS tests updated where
they asserted the old encoding. Effort: small-medium.

### Claim 1.2 `fix/zwo-ramp-pmc-consistency` — behavior fixes

1. ZWO ramp quantization (`src/workouts/zwo.js:601`): `parseInt`
   truncates — a 45 s ramp plays 40 s while the countdown says 45. Pick
   one semantics explicitly (pad the last step, or set the interval
   duration to the played steps) and pin it with boundary tests at 45 s,
   10 s, 5 s durations.
2. PMC gap convention: `src/coaching/state.js` zero-fills missing days,
   `src/analysis/load-chart.js` skips them — align on zero-fill and add a
   gappy-history test proving chart and coach agree.

Acceptance: boundary tests green; chart and coach PMC values identical on
a gappy input fixture. Effort: small-medium. User-visible behavior change;
keep the decision documented in the claim and PR body.

## Phase 2 — Test infrastructure (de-risks everything after)

### Claim 2.1 `feat/ble-fake-harness` — Web Bluetooth fake + first connection tests

Build `test/ble/fake-bluetooth.js` (Jest-native, modeled on OpenRadlr's
`fakeBluetooth.js` and Cyclotron's fake transport): FakeCharacteristic
(listener dedupe, busy flag, failNotify/failWrite), fake trainer with
failConnect / failConnectTimes / hangConnect, `getDevices()` granted
path. Then the first direct tests for `characteristic.js` (retry ladder,
write fallback, block/release timeout), `service.js` (spec discovery,
parser composition, duplicate services), `reactive-connectable.js`
(source routing, mode gating, disconnect zeroing), then `connectable.js`
(defaultSetup fallthrough, dropout path, abort-controller generations).
Add coverage-ratchet floors for all four modules. Effort: medium.

### Claim 2.2 `test/ble-decoder-fuzzing` — property-based decoder tests

Jest + fast-check over FTMS indoor-bike-data, HRS, CPS, WCPS decoders:
bounded decoding, only `RangeError` on malformed input, value preservation
on valid input. Seeded and reproducible (`FUZZ_SEED`/`FUZZ_RUNS`), small
seed in `npm run check`. Independent of 2.1; can run in parallel.
Effort: small-medium.

## Phase 3 — Trainer control architecture (depends on 2.1)

### Claim 3.1 `feat/ftms-command-queue` — serialized, coalesced, result-checked writes

Modeled on Cyclotron's `ftms-queue.ts`: one write in flight, slot
coalescing (latest target wins, waiters resolve), bounded retries,
`clear()` on disconnect, result codes checked and surfaced, and on
`0x05 control not permitted` re-send Request Control once and retry.
Replaces the block/release gate and `writeWithRetry` for control-point
writes. Absorbs the old standalone "result codes" item. Behavioral tests
against the fake (serialization, coalescing, retry-then-give-up,
not-permitted recovery, clear-on-disconnect). New UI state event must be
registered in `src/state/events.js`. Effort: medium.

### Claim 3.2 `feat/ble-reconnector` — shared reconnector + connect timeout

Extract a generic reconnector from `connectable.js` (escalating delay
ladder, injected timers, race guards), keeping TMW's
`watchAdvertisements` dropout preference. Add a connect-level timeout and
an `isRetryable` classification so first connects cannot hang. Guarded by
2.1's tests. Effort: medium.

## Phase 4 — Workout execution architecture (serialize on watch.js)

### Claim 4.1 `feat/pure-workout-targets` — pure target computation

Extract a pure `targetAt(plan, elapsedS)` module (injected clock, no
event-bus imports) from `watch.js`'s ERG/slope/bias logic; `watch.js`
keeps delivery via `xf`, only the computation moves. Decision-table
boundary tests in the style of `test/watch/stop.test.js`. This is where
both peers converge (OpenRadlr's `positionAt`, Cyclotron's
`WorkoutPlayer`). Effort: medium-high, incremental, behind existing
watch/timer tests. `watch.js` is a shared hotspot: 4.1 and 5.1 must not
run concurrently.

## Phase 5 — Features

### Claim 5.1 `feat/ftp-tests` — guided FTP tests with auto-stop and analysis

`RampFailureDetector` (power < 80 % of target for 10 s, cadence < 40 rpm
for 5 s — treating *missing* cadence as unknown, not low, per
Cyclotron's own bug) and `analyzeFtpTest` (75 % best rolling minute /
95 % effort-flagged 20-min average), result card, optional "update FTP?"
prompt into the existing FTP history. Builds on 4.1's pure module for
test definitions. Effort: medium-high.

### Claim 5.2 `feat/type-progression-levels` — per-type levels from history

Cyclotron-style level-per-workout-type calibration replayed from history
(including unplanned rides, with decay). Needs a design pass against
`doc/coaching.md` first — do that pass as an extension of
`proposals/cyclotron-code-comparison/improvements.md` (or a new proposal)
before claiming implementation. Effort: medium-high.

## Phase 6 — Process and tooling (anytime, independent)

### Claim 6.1 `test/fit-oracle` — `@garmin/fitsdk` round-trip oracle

Dev-only oracle test: encode with TMW's codec, decode with the official
SDK, assert field preservation; catches silent drift in the ~7,400-line
generated profile definitions. Effort: small.

### Claim 6.2 `docs/decision-records` — ADRs with rejected alternatives

Seed `doc/adr/` with 3-5 retroactive records for settled decisions
(browser-only, event-bus architecture, IndexedDB layout, routing-table
workflow), in Context/Decision/Consequences form *including rejected
alternatives* (Cyclotron's `DESIGN.md` pattern). Going forward, record the
rejected alternatives in the proposal's closure step and cite decision
IDs from code comments. Link from `AGENTS.md` Required Reading.
Effort: small, docs-only.

### Claim 6.3 — typed error codes (no standalone claim)

Where core modules are touched by other claims anyway (FIT import, ZWO
parse, backup restore), add typed error codes alongside messages rather
than a dedicated refactor. Track progress in this document.

## Cross-cutting rules

- One claim per worktree, branch based on current `master`;
  `npm run agent:task -- plan` / `create` / `check` / `complete`.
- Shared-file serialization: `watch.js` (4.1, 5.1), `src/state/events.js`
  (1.1, 3.1, 5.1) — never two claims editing the same shared file
  concurrently; coordinate through one claim at a time.
- New `src/` modules (2.1's fake lives in `test/`; 4.1 and 5.1 add
  modules) must refresh `doc/module-map.md`
  (`node scripts/module-map.mjs --update-doc`).
- New event names register in `src/state/events.js`; the contract test
  fails on unregistered literals.
- Coverage ratchet floors are added in the same claim that adds the tests.
- Manual verification with a real trainer before completing 3.1 and 3.2
  (they change live connection behavior).
- `npm run check:prepush` is the completion gate for every claim; CI/push
  enforcement of it is a separate user decision recorded in the OpenRadlr
  comparison.

## Item-to-claim mapping

| Source item | Claim |
| --- | --- |
| OpenRadlr 1 (fake harness) | 2.1 |
| OpenRadlr 2 (reconnector) | 3.2 |
| OpenRadlr 3 (pure ERG) | 4.1 |
| OpenRadlr 4 (result codes) | absorbed into 3.1 |
| OpenRadlr 5 (FEC checksums) | 1.1 |
| OpenRadlr 6 (fuzzing) | 2.2 |
| OpenRadlr 7 (ADRs) | absorbed into 6.2 |
| Cyclotron 8 (FTMS codec fixes) | 1.1 |
| Cyclotron 9 (WCPS retry cap) | 1.1 |
| Cyclotron 10 (ZWO ramp + PMC) | 1.2 |
| Cyclotron 11 (command queue) | 3.1 |
| Cyclotron 12 (FTP tests) | 5.1 |
| Cyclotron 13 (per-type levels) | 5.2 |
| Cyclotron 14 (FIT oracle) | 6.1 |
| Cyclotron 15 (decision records) | 6.2 |
| Cyclotron 16 (typed errors) | 6.3 |

## Status

Proposed. Not started. Link each claim and branch here as it starts.
