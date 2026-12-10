# Segment discovery: pairing budget starvation on large histories

**Status: accepted** (implemented in `src/analysis/segment-discovery.js`: star pairing with a
covered-range memo, sorted seed order, and evidence consolidation in the finalize dedup. The
landed pairing budget was 3,000 walks, not the 30,000 proposed here; the budget and all other
completeness caps were later removed entirely by
`proposals/segment-discovery-no-limits/`.)

## Context

After the seed/classification fix from `proposals/segment-discovery-seed-classification/`
landed, a user with ~200 rides concentrated in one area still reported only 3 automatic
segments: "this is not possible as I'm sure there are a lot of routes I ride multiple times".

## Problem

`DISCOVERY_LIMITS.maxPairEvaluations` was a global budget of 6,000 `pairCandidate` calls, and
every seed window paired its occurrences with each other: a window shared by 25 activities
(the `maxSeedOccurrences` cap) costs C(25,2) = 300 corridor walks. Seed keys were visited in
`seeds` map insertion order, which is activity-major with the newest activities first.

Probe (`probe.mjs`, deterministic; 200 rides over 6 roads with 5 m GPS jitter and 1 m
barometric noise):

- Pair comparisons demanded by shared seed keys: **82,994 vs a 6,000 budget** — the loop
  starved after ~7% of shared keys.
- Which keys survive is an accident of day ordering: the budget was spent on the newest rides'
  routes, so repeated roads that happened to be covered early won and everything else was
  silently dropped. In the probe the two climb roads produced **zero** candidates in the mixed
  set while still working in isolation.
- Evidence stayed fragmented: candidates carried evidence 2–7 out of 33 rides per road, so most
  candidates were `suggestion` confidence and never became stored segments.

## Options

| Option | Idea | Trade-offs |
|---|---|---|
| A. Raise the budget | Keep C(n,2) pairing, raise `maxPairEvaluations` | Demand grows ~quadratically with history; a 500-activity history would need >100k walks (minutes of main-thread work); still cuts an arbitrary prefix |
| B. Per-key pair cap | Take only the first N pairs of each window | Simple, but the arbitrary-pairs cut splits evidence arbitrarily; keeps quadratic demand |
| C. Star pairing | Pair each occurrence with the window's anchor only (O(n) per window) | 24 walks instead of 300 per saturated window; the anchor's own overlap limits candidate length for partners that share a longer corridor |
| D. Covered-range memo | Skip `pairCandidate` when this activity pair's corridor around this window was already walked | One walk per pair per shared corridor instead of one walk per window per pair; the walk is maximal in both directions, so later windows inside it are redundant; needs the walk's sample ranges from `pairCandidate` |
| E. Sorted seed order | Visit seed keys in sorted (roughly geographic) order | If the budget ever cuts, it now cuts spread over the whole area instead of only the newest rides' routes |
| F. Stride over windows | Sample every k-th seed window | Scales, but a shared corridor shorter than the stride can lose all its windows; superseded by D (the memo already removes the per-window redundancy) |

Recommendation: **C + D + E**, with a raised but still bounded budget (A). The memo (D) is the
decisive piece: it removes the per-window redundancy that made demand grow with
`activities x windows`, so the budget rarely binds at all.

## Implemented change

1. **Star pairing** — each seed window pairs its occurrences against the window's anchor
   (first occurrence), not with each other.
2. **Covered-range memo** — `pairCandidate` returns the walked sample ranges; a pair whose
   window already lies inside a walked range of both activities is skipped. One popular road
   costs one walk per anchor-partner pair.
3. **Sorted seed keys** — deterministic geographic spread if the budget ever cuts.
4. **A bounded `maxPairEvaluations` budget** counting actual corridor walks (landed at 3,000,
   later removed entirely by `proposals/segment-discovery-no-limits/`).
5. **Evidence consolidation** — when the finalize dedup drops a duplicate candidate
   (`duplicateGeometry`), its evidence joins the kept candidate and
   evidenceCount/evidenceDays/confidence are recomputed, so popular roads reach `automatic`
   confidence instead of splitting evidence across fragments.
6. The sync and async paths now share one `pairingSteps` generator (the async loop previously
   duplicated the pairing logic inline).

## Probe results (same 200-ride set, before -> after)

| Metric | Before | After |
|---|---|---|
| Candidates on 200 rides / 6 roads | 32 (mostly `suggestion`, max evidence 7, zero climbs) | 58 (all `automatic`, max evidence 17, both climb roads found) |
| 20 noisy rides over one climb (isolated) | 18 fragmented candidates (max evidence 7) | 13 candidates (max evidence 11) |
| Common home exit shared by all 200 rides | not measured (would starve) | flat segment with evidence 67, climbs with evidence 27, 484 ms |
| Runtime | 548 ms | 562 ms |

Rolling terrain still classifies as `null` — that is the known open `rolling`-class follow-up
from `proposals/segment-discovery-seed-classification/`, untouched here.

## Re-running

```sh
node proposals/segment-discovery-pair-budget/probe.mjs
```

The probe also prints the pre-fix C(n,2) demand (82,994) versus the post-fix budget so the
starvation margin stays visible. Regression tests:
`test/analysis/segment-discovery.test.js` ("pairing budget" and "consolidates evidence"), both
of which fail against the pre-fix implementation.
