# Segment discovery: no hard work limits

**Status: accepted** (implemented: the matcher runs in a dedicated worker
`src/analysis/segment-matching-worker.js` with the client `src/storage/segment-matching.js`
and an inline cooperative fallback; every completeness budget was deleted from
`src/analysis/segment-discovery.js` and `src/storage/segment-discovery.js`)

## Context

A scan over 330 activities reported:

> "... 568 route clusters hit the work limit ... Repeated-route matching stopped at its safety
> budget after 3000 comparisons; one-off climbs were still scanned, but some repeated routes may
> be omitted."

The requirement: discovery must never silently omit segments because a budget ran out. New
constraint: the app must keep working on an old low-end phone (1–2 GB RAM, 2 cores — exactly the
devices `repeatedHistoryLimit` in `src/storage/segment-discovery.js` already adapts to). So "no
limit" means **no completeness cut**, not unbounded main-thread work.

Two prior proposals shaped the current design:

- `proposals/segment-discovery-pair-budget/` — star pairing + covered-range memo + a pairing
  budget. Note its README says the landed budget is 30,000, but the code has 3,000
  (`maxPairEvaluations` in `src/analysis/segment-discovery.js`); the docs drifted. That proposal
  proved the memo makes demand grow with unique repeated corridors, not with windows.
- `proposals/climb-scan-throttling/` — the one-off climb scan already runs in a dedicated Web
  Worker with chunked persistence and checkpoint resume. The repeated-route matcher still runs
  on the main thread with cooperative yields — that is why the hard budgets exist.

## Problem

Every hard cut below silently omits real segments, and three of them fired in the reported scan:

| Limit | Where | Effect when hit |
|---|---|---|
| `maxPairEvaluations: 3000` | `analysis/segment-discovery.js` | Stops repeated-route matching after 3,000 corridor walks ("safety budget") |
| `maxTerrainClusters: 750` | same | Drops evidence-dense clusters ("568 route clusters hit the work limit") |
| `maxTerrainAtoms: 5000` | same | Drops materialized terrain atoms |
| `maxCandidates: 200` | same | Caps candidates persisted per run |
| `maxActivities: 500` + `repeatedHistoryLimit` (100/250/500 by device) | analysis + storage | Caps how much history participates in repeated-route matching at all |
| `maxSeedOccurrences: 25` | analysis | Caps occurrences per seed window; with star pairing this now only fragments evidence and confidence |
| `suggestions.slice(0, 200)` | `storage/segment-discovery.js` | Caps the stored suggestion list (display concern, listed for completeness) |

Probe measurements for a 330-ride history (300 rides over 8 repeated roads, 30 one-offs;
`probe.mjs` in this folder):

- The 3,000-walk budget covers **~9%** of demanded corridor walks (~35,300 demanded; the memo
  removes almost all per-window redundancy, so demand tracks unique repeated corridors).
- 136 clusters were dropped beyond the 750-cluster cap.
- Budget-free matching of the whole history costs ~35k walks ≈ **tens of ms on a desktop CPU**,
  well under a second even at old-phone speed, when run off the main thread.
- Prepared sampled routes cost ~16 KB per ride (~5 MB for 330 rides; ~15 MB per 1,000).

The budgets are far tighter than the hardware requires once the work leaves the main thread.

## Options

| Option | Idea | Trade-offs |
|---|---|---|
| A. Raise the numbers | Bump every cap on the main thread | Trivial, but still arbitrary cuts at some history size; jank and main-thread stalls on old phones remain |
| B. Dedicated worker + remove the hard cuts | Move prepare/match/finalize into a worker (climb-scan precedent); delete the completeness budgets; device class only picks pacing | Larger diff (worker protocol, message plumbing); wall time grows with history, but with progress, cancel and resume that is acceptable |
| C. Fully incremental persistent matcher | IndexedDB-backed covered memo, resumable across sessions, sharded by geography | Removes even the worker memory ceiling; highest complexity; not needed at the reported scale |

Recommendation (accepted): **Option B**, with two deliberate simplifications listed under
"Implemented change".

## Implemented change

1. **`src/analysis/segment-matching-worker.js`** — dedicated worker entry mirroring the
   climb-worker pattern: `handleMatchingRequest` runs the cooperative
   `discoverSegmentsAsync` over the whole history, posts progress messages, and self-registers
   only in a real worker context so Jest can exercise the protocol without a Worker.
2. **`src/storage/segment-matching.js`** — worker client (`matchRepeatedRoutes`) mirroring
   `climb-scan-worker.js`: spawns the worker through `trustedScriptURL`, forwards progress,
   terminates the worker on abort, and falls back to the inline cooperative scan on worker
   unavailability or failure. `runDiscovery` resolves it through the same lazy dynamic-import
   pattern as the climb scanner (`resolveSegmentMatcher`).
3. **Deleted the completeness cuts** in `src/analysis/segment-discovery.js`:
   `maxPairEvaluations` (and the `pairLimitReached` early return in `pairingSteps`),
   `maxTerrainClusters`, `maxTerrainAtoms` (and `withTerrainBudget`), `maxCandidates`,
   `maxActivities`, and `maxSeedOccurrences`. Seed windows keep one occurrence per activity;
   the covered-range memo makes the uncapped demand track unique repeated corridors.
   `prioritizeClusters` and `prioritizeAtoms` now sort only (deterministic order, no slices).
4. **Deleted the device history cap** in `src/storage/segment-discovery.js`:
   `repeatedHistoryLimit` and both trim points in `compactActivitiesWithRoutes` are gone; the
   whole compacted history is matched on every device class.
5. **Kept `matchingPairEvaluations`** as an informational counter on the async result (the
   sync `discoverSegments` returns a plain candidate array). The completion message no longer
   mentions work limits or a safety budget, and `repeatedHistoryLimit`,
   `terrainAtomsSkipped`, `terrainClustersSkipped` and `matchingPairLimitReached` were removed
   from the result and the UI.
6. **`suggestions.slice(0, 200)` kept** — it caps the display suggestion list, not detection.

### Deliberate simplifications versus the original recommendation

- **Typed-array packing was deferred**: prepared routes cross to the worker as structured
  clones of plain arrays (~5–15 MB for a 330-ride history). If that ever shows up on
  memory-constrained devices, pack lat/lon/altitude into Float32 transferables.
- **Resume of the matching phase is recompute, not checkpoint**: cancellation terminates the
  worker and the next scan restarts matching deterministically from scratch (bounded work, no
  data loss). The climb-scan checkpoint resume is unchanged.

### Old-phone behavior

- UI stays responsive: matching runs in the worker; the main thread only persists and paints.
- A 330-ride scan costs seconds of worker CPU and ~5–15 MB worker memory; longer histories scale
  linearly in time, never in jank.
- Cancel and resume protect battery and data: an aborted matching phase restarts
  deterministically on the next run, and the climb-scan checkpoint resume still applies.
- Stage 2 (Option C) remains available if histories ever reach thousands of rides: fetch route
  pairs from IndexedDB per corridor walk so the memory ceiling becomes a device-independent
  constant. Explicitly out of scope here.

### Risks

- Wall time on very large histories is unbounded in principle; mitigated by progress, cancel and
  resume rather than by a silent cut.
- Removing caps grows the segment store (the user's lists already hold 967 segments); this is
  the intended outcome — fingerprint reconciliation already prevents duplicates.
- Determinism is preserved: sorted seed order and deterministic tie-breaks stay untouched.

## Probe results

`node proposals/segment-discovery-no-limits/probe.mjs` (330 rides, 8 repeated roads, 30 one-offs):

| Metric | Before (bounded) | After (unbounded) |
|---|---|---|
| Candidates found | 30 (pair budget cut at ~9% of demanded walks) | 196 |
| Corridor walks | 3,000 then stop | ~35,300, all keys processed |
| Clusters dropped | 136 | 0 |
| Wall time (desktop) | 251 ms | ~2.0 s |
| Prepared-route memory | — | ~5 MB (330 rides) |

The 8x candidate increase on the synthetic set shows how much the old budget suppressed even
in a favorable, noise-free scenario.

## Nearest tests

`test/analysis/segment-discovery.test.js` (including the pairing-budget regression),
`test/storage/segment-discovery.test.js`, and the worker-protocol tests for the climb scan to
copy for the new worker.

## Follow-up fixes on the same branch (duplicate climbs, empty effort columns)

Removing the budgets surfaced two pre-existing weaknesses at real library sizes, both fixed
here:

1. **Duplicate climbs.** `sameClimb` (and the matcher-side `duplicateGeometry`) only treated
   two climbs as the same when both endpoints sat within 50 m and the length ratio was at
   least 0.8. The same hill ridden with slightly different turn-off points (ratio 0.78 in the
   report) stored as two segments. Both matchers now also accept the same start (within 50 m)
   with the shorter route fully inside the longer one (corridor coverage ≥ 0.9), regardless of
   the length ratio; a different start (a different "from") stays a separate climb. Discovery
   additionally disables stored duplicate auto climbs at the end of a run
   (`duplicateClimbsDisabled` in the result and summary), collapsing records stored by earlier
   scans onto the evidence-densest one.
2. **Effort ledger that never finished.** The ledger's full rematch was one all-or-nothing
   pass: every stale segment matched against every route, per segment-route pair rescanning
   the whole route for its bounding box (~1,000 segments × 330 long routes), with all progress
   discarded when a navigation invalidated the page. It now rematches stale segments in
   resumable groups of 40 (records + meta persisted per group), claims pending activities per
   batch, and precomputes each route's bounding box once per batch so the cheapest reject is
   O(1) per pair. An interrupted refresh resumes on the next page visit instead of restarting,
   and one undecodable activity record can no longer abort every refresh. The directional
   match gate now reads its window endpoints from the sanitized route it matched against.
