# Climb scan throttling

Status: accepted (implemented on `feat/climb-scan-throttling`, merged into the working
branch). HANDOVER.md in this folder is the engineering log and design reference.

## Context

Automatic segment discovery scans every eligible GPS route for climbs
(`directClimbCandidates` in `src/storage/segment-discovery.js`). Before this change the
scan ran inline on the main thread in chunks of 20 activities, yielded with
`setTimeout(0)`, and persisted nothing until the entire run finished. On a machine with a
large history this pegged the CPU, made the page stutter, and an abort or tab close
discarded all progress.

## Problem

Throttle the climb detection so the machine is not saturated: analyze a bounded batch of
routes, persist what was found, then continue — without giving up correctness of the
evidence (ride counts, days, confidence) that decides whether a climb is provisional,
suggested or automatic.

## Options considered

| Option | Effect | Trade-off |
|---|---|---|
| Keep `setTimeout(0)`, smaller chunks | Tiny diff | Macrotask handoff adds no idle time; CPU still saturated between chunks |
| `requestIdleCallback` / `scheduler.yield` | Waits for genuine browser idle | Wall time grows on a busy page; needs a timeout to avoid starvation |
| Chunked persistence + checkpoint | Partial results durable; abort resumes | Reconciliation complexity: evidence must merge, not overwrite |
| Web Worker for the scan | Main thread never runs climb math | `import.meta` module cannot load under Jest; worker must stay pure; Parcel/Trusted Types interaction |
| Web Worker only (no chunking) | Offloads CPU | An abort still discards partial results; no resume |

## Recommendation (implemented)

All of the last three, together, plus a small scheduling helper:

1. `src/scheduler.js` — `yieldToBrowser()`: `scheduler.yield()`, then
   `requestIdleCallback` with a 50 ms timeout, then `setTimeout(0)` fallback. Between
   chunks the scan now waits for real idle time instead of immediately re-queueing.
2. Chunks of 10 activities (`CLIMB_SCAN_CHUNK`): scan, checkpoint, persist, report
   progress, yield.
3. Checkpoint in the existing discovery localStorage state
   (`climbScan: {version, activityIds}`): an interrupted run resumes by skipping
   already-scanned activities; a completed run clears it; a version bump ignores it.
4. `src/analysis/climb-scan.js` (pure batch scan) + `src/analysis/climb-worker.js`
   (worker entry) + `src/storage/climb-scan-worker.js` (client, loaded through a dynamic
   import because `import.meta` cannot load under the Jest Babel CJS setup). Worker
   failure or unavailability degrades to the inline scan, so discovery never blocks.

Evidence correctness (the subtle part): auto segments now store `activityIds` and
`activityDays` (additive, capped at 500, ignored by older code). When a candidate
reconciles with an existing climb, evidence is unioned — never overwritten — so a
resumed run upgrades a chunk-persisted climb to its true confidence instead of resetting
it. Legacy records without ids are summed only when the scan resumed a checkpoint; a
full rescan keeps its own complete numbers.

A Worker URL must be hoisted (`const url = new URL(...); new Worker(trustedScriptURL(url))`)
for Parcel to emit the worker bundle; wrapping the `new URL` inline defeats both Parcel's
asset rewriting and the enforcing Trusted Types policy. `src/timer-worker.js` still has
the inline shape and its worker 404s in production builds — recorded here, fix belongs
to a separate claim.

## Validation

Focused tests: 22 green (`test/analysis/climb-scan.test.js`,
`test/storage/segment-discovery.test.js`, including abort/resume and checkpoint-version
tests). `npm run check:affected`: 42 suites / 253 tests green, lint and link checks
green. `npm run build`: worker bundle emitted and wired. Not yet verified in a real
browser (jsdom has no Worker; Jest exercises the inline path) and the full
`npm run check:prepush` gate has not been run.
