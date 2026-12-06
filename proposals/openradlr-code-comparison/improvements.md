# Improvements Inspired by the OpenRadlr Comparison

Status: proposed

Follow-up to this folder's `README.md`, which compared the two
codebases subsystem by subsystem. This document turns the actionable
findings into concrete, claim-sized work items for TMW. Nothing here is
implemented; each item is meant to become its own task claim.

## Context

TMW's BLE codec layer, FIT toolkit, recovery-behaviour tests and
navigation docs came out ahead; OpenRadlr came out ahead on connection-layer
testing, reconnection design, ERG target computation, fuzzing, CI and
decision records. Two known simplifications in TMW surfaced as worth closing:
FTMS control-point result codes (`src/ble/ftms/ftms.js:28-34`) and FEC
receive checksums (`src/ble/fec/message.js:4-5`) — both already admitted in
TMW's own comments, so this is closing acknowledged gaps, not new bugs.

## Problem

Pick the improvements with the best risk-reduction-per-effort, sized so each
fits one task claim, without abandoning TMW's event-bus architecture (it is
load-bearing for the UI; wholesale adoption of OpenRadlr's style is not the
goal).

## Work items

Ordered by value. Items 1-2 are independent of each other; 3 depends on 1
indirectly (safer to rework connection code once it has tests); 4 and 5 are
independent codec fixes; 6-7 are additive.

### 1. A Web Bluetooth fake, then first tests for the connection layer

The single biggest gap found: `src/ble/characteristic.js`,
`src/ble/service.js`, `src/ble/connectable.js` and
`src/ble/reactive-connectable.js` — the stateful, riskiest BLE code — have
zero direct tests. OpenRadlr's `client/test/fakeBluetooth.js` (130 lines)
shows the shape: a `FakeCharacteristic` with listener dedupe, `busy` flag
("GATT operation already in progress"), `failNotify`/`failWrite`, and a
`fakeTrainer()` with `failConnect`, `failConnectTimes` (flaky first
connect), `hangConnect` (never resolves — exercises timeouts), plus
`getDevices()` for the granted path.

- Build `test/ble/fake-bluetooth.js` in the same spirit, but TMW-native:
  a Jest fake, not a node:test harness; it only needs the subset of
  `BluetoothDevice`/`BluetoothRemoteGATTServer`/`BluetoothRemoteGATTCharacteristic`
  that `connectable.js` and `characteristic.js` touch.
- Then add direct tests in this order: `characteristic.js` (notification
  retry ladder, write fallback, block/release gate timeout),
  `service.js` (spec discovery, parser→callback composition, duplicate
  services), `reactive-connectable.js` (source routing, mode gating of
  targets, disconnect zeroing only for the selected source),
  and only then `connectable.js` (defaultSetup fallthrough FTMS → FEC →
  WCPS, advertisement-watch dropout path, abort-controller generation
  swap on reconnect).
- Timers injected where the modules already allow it; where they do not,
  Jest fake timers are acceptable here (Jest is the house style).

Effort: medium (the fake is ~150 lines; tests ~600). Risk: low, test-only.
Acceptance: `npm run check:affected` selects and passes the new tests; the
four modules gain their first direct coverage; the coverage ratchet
(`scripts/coverage-ratchet.json`) gains floors for them.

### 2. A shared reconnector and a connect-level timeout

OpenRadlr separates lifecycle from devices: a generic `Reconnector`
(79 lines; escalating delays 1s→30s, last repeats; injected timers; race
guards for double-drop and post-close returns) shared by every adapter, plus
`connectGatt` (15 s `Promise.race` timeout, 3 first-connect attempts, an
`isRetryable` heuristic for Chrome's flaky first connect, and a documented
rationale for each retry class).

- Extract a `src/ble/reconnector.js` from the reconnection paths in
  `connectable.js` (keep TMW's `watchAdvertisements()` preference for
  dropout recovery — that part is already better than OpenRadlr's).
- Add a connect timeout and retryability classification so
  "Connecting..." can no longer hang forever and a single `NetworkError`
  no longer fails a first connect. Surface a `connect-failed` state that
  the UI already knows (`ble:<type>` events) instead of throwing silently.
- Depends on item 1 landing first: rewrite this logic with direct tests,
  not blind.

Effort: medium. Risk: medium (touches live connection behavior; guarded by
item 1's tests). Acceptance: reconnect ladder, timeout, and retryable
classification each have tests driven by the fake; manual verification with
a real trainer once before completion.

### 3. Pure ERG/workout target computation

TMW's workout execution is stateful inside `watch.js` (731 lines) with
targets flowing `xf.dispatch(UI_EVENTS.powerTargetSet)` → `db.js` →
`reactive-connectable.js` → BLE. OpenRadlr's split is a pure
`positionAt(workout, elapsedS)` segment resolver plus a thin player with an
injected clock; the trainer command is one pure function.

- Extract a pure module (e.g. `src/workouts/target.js`):
  `targetAt(plan, elapsedS) → {powerTarget, cadence, mode}` with no imports
  from the event bus, `db.js` or `models.js`. Unit-test segment boundaries
  the way `test/watch/stop.test.js` uses `test.each` decision tables.
- Keep the event bus as the *delivery* mechanism — UI reactivity stays
  untouched. Only the computation moves out of `watch.js`.
- This also positions TMW for OpenRadlr's guided mode (targets shown,
  resistance untouched, for power-meter-only setups) — currently implicit
  behavior, not a modeled state.

Effort: medium-high (watch.js is load-bearing; do it incrementally behind
the existing watch/timer tests). Risk: medium. Acceptance: watch tests pass
unmodified in behavior; new module has boundary tests; `watch.js` shrinks.

### 4. Validate FTMS control-point result codes

`src/ble/ftms/ftms.js:28-34` releases the write gate on *any* response, so
a trainer rejecting an ERG command (op not supported, invalid parameter,
failed) looks successful. OpenRadlr parses response codes
(`parseControlPointResponse`).

- Parse the response code in the control-point parser (the codec layer is
  pure and trivially testable), still release the gate on any response
  (that invariant must hold), but log and dispatch a state event so the UI
  can show "trainer rejected target".
- Do not retry on failure in this item; a retry policy is item 2's concern.

Effort: small. Risk: low. Acceptance: byte-fixture tests for each result
code class in `test/ble/ftms.test.js`.

### 5. Validate FEC checksums on receive

`src/ble/fec/message.js` computes XOR checksums for outgoing packets but
decodes incoming pages without checking them (admitted in its header). Add
the check in the receive path, drop corrupt pages with a log line, and add
truncated/corrupt fixtures to the FEC tests. Guard against regression by
reusing captured device traces as fixtures, the way `test/ble/ftms.test.js`
uses Elite Suito captures.

Effort: small. Risk: low. Acceptance: corrupt-page fixtures decode to
"dropped", valid fixtures unchanged.

### 6. Property-based fuzzing of the packet decoders

TMW's codec suites are byte fixtures only. OpenRadlr runs fast-check
properties (500 seeded cases per property in CI, 10,000 daily with a
rotating seed) over WebSocket JSON and BLE decoding: malformed inputs must
either decode or throw `RangeError` — nothing else; valid inputs must
preserve measured values.

- Add `test/ble/fuzz.test.js` (Jest + fast-check) with properties over the
  FTMS indoor-bike-data, HRS, CPS and WCPS decoders: bounded decoding,
  never anything but `RangeError` on malformed input, value preservation
  on valid input. Seeded and reproducible like OpenRadlr's
  (`FUZZ_SEED`/`FUZZ_RUNS`).
- Keep it out of the per-file ratchet; run it as part of `npm run check`
  with the small seed so the gate stays fast.

Effort: small-medium. Risk: none (test-only). Acceptance: `npm run check`
passes with fuzzing included; one deliberately introduced bounds bug is
caught by the suite in a scratch run.

### 7. ADRs for irreversible decisions

TMW records change intent in `proposals/` and verification strategy in
`doc/testing-strategy.md`, but the *why* of settled, irreversible decisions
lives in scattered comments. OpenRadlr's 43 ADRs (Context / Decision /
Consequences) answer exactly that. Seed `doc/adr/` with 3-5 records for
already-settled decisions (browser-only, no account server; event-bus
architecture; IndexedDB layout and backup invariants; the routing-table
workflow), retrofit-style, and write new ones going forward when a proposal
is accepted.

Effort: small, documentation only. Risk: none. Acceptance: seeded ADRs
exist and `AGENTS.md` links them from "Required Reading".

## Considered and rejected

- **Adopting OpenRadlr's dependency-injection-everything style wholesale**:
  TMW's `xf` event bus is load-bearing for UI reactivity and the
  `src/state/events.js` contract; a rewrite would touch nearly every module
  for testability gains that items 1-3 achieve surgically.
- **A PR CI workflow running the full gate**: OpenRadlr gets CI on every
  PR; TMW enforces `check:prepush` by hooks and convention only. Worth
  doing, but it changes repository workflow behavior — a user decision,
  not an agent's. Noted here for completeness.
- **Copying OpenRadlr's `main.js` composition-root pattern**: their root is
  7,773 lines vs TMW's `ui.js` 3,267; nothing to learn there for TMW.
- **ReadingMerger / multi-source power selection**: TMW's
  `models.sources` source-selection already covers the one-device-per-role
  model TMW uses; merging duplicate power sources is not a current TMW
  behavior, so the idea is noted but not proposed.

## Recommendation

Do items 4 and 5 first (small, codec-only, no architecture impact), then 1
(the test harness unblocks 2 and de-risks 3), then 2, then 6 in parallel at
any time, then 3 as its own careful claim, and 7 as documentation alongside.
Items 1-3 are each one task claim under the standard workflow
(`npm run agent:task -- plan` / `create`); items 4-6 can share a single
codec-hardening claim; item 7 is a docs-only change.

## Status

Proposed. Not started. When an item starts, link its claim and branch from
this section.
