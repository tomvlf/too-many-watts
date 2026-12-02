# Segment discovery: tolerant seed matching and noise-robust classification

**Status: accepted** (implemented: seeding option A and classification option B landed in
`src/analysis/segment-discovery.js`; the `rolling` class option A-class remains open)

## Context

Automatic segment discovery (`src/analysis/segment-discovery.js`) finds repeated subroutes
by seeding on exact grid-cell sequences and then classifying each matched pair as `flat` or
`climb`. After the 2026-12 change that dropped the 180-day window and allowed altitude-less
rides, a user with 200 rides in one area still only got 7 automatic segments. Two gates are
responsible:

- **Problem 3 — jitter-sensitive seeding.** Two rides are only compared when they share an
  identical sequence of 5 consecutive 50 m cells (`seedCells: 5`, `cellFor`). With 20 m
  sampling, 5 cells span only ~80–100 m, so a single GPS wobble crossing a cell border breaks
  the exact match.
- **Problem 4 — strict classification.** Both rides of a pair must independently classify as
  the same class. Rolling terrain classifies as `null`, and the flat thresholds
  (`positiveGrade <= 1.5%`, `percentilePositiveGrade <= 3%`, `maxHundredMeterGrade <= 4%`)
  are defeated by ordinary altitude noise.

Probe: `probe.mjs` (run `node proposals/segment-discovery-seed-classification/probe.mjs`
from the repo root). It simulates 50 rides over one 6 km route with GPS jitter and measures
the real `discoverSegments` / `classifyCandidate` code.

## Probe results

1. 50 jittered rides over one shared **rolling** route -> **0 candidates** (classification
   discards them).
2. Seed pairs formed per variant (50 rides, sigma = 5 m): current 5x50 m -> 9,933 pairs;
   3x50 m -> 53,253; 3x100 m -> 85,456; 2x150 m -> 143,790. Exact seeding is not the only
   blocker but each coarsening multiplies pair comparisons (and runtime) substantially.
3. True profiles: flat -> `flat`, climb (4.5%) -> `climb`, rolling -> `null`.
4. True **flat** route with altitude noise: raw classification fails already at sigma = 2 m;
   a 100 m moving average rescues sigma = 2 m but not sigma = 5 m, because `positiveGrade`
   accumulates noise over the whole segment.

## Options

### Seeding (problem 3)

| Option | Idea | Trade-offs |
|---|---|---|
| A. Coarser cells, shorter seed | 100 m cells + `seedCells: 3` (or 150 m + 2) | Simple, big pairing gain (probe: 8.6x pairs); more false pairs in dense areas and ~8x more `pairCandidate` walks — needs the existing 50-occurrence cap and possibly a corridor pre-check to keep runtime bounded |
| B. Fuzzy seed key | Hash rounded coordinates (e.g. 3 decimals ~ 111 m) of 3 consecutive samples instead of exact cell strings | Jitter-tolerant by construction; rounding boundary still causes cliff effects, just rarer |
| C. Similarity instead of equality | Match seeds whose 5-cell strings differ in <= 1 position (Hamming) | Robust, but needs an index (e.g. per-position lookup) to avoid O(seeds^2); most complex |
| D. Corridor-first | Skip seeding; compare all ride pairs whose bounding boxes overlap, gated by a cheap start-point distance check | O(n^2) over <= 500 activities = 125k cheap checks, acceptable; simplest mental model, but drops the seed structure entirely |

Recommendation: **A** (100 m cells, `seedCells: 3`), keeping the 50-occurrence cap and adding a
30 m corridor pre-check before the full `pairCandidate` walk. If runtime proves out, B/C can
be layered later. D is the fallback if cell logic keeps misfiring.

### Classification (problem 4)

| Option | Idea | Trade-offs |
|---|---|---|
| A. Add a `rolling` class | New class: >= 750 m, directness >= 0.8, |netGrade| <= 3%, positiveGrade <= 5% | Catches the common case the probe shows is fully discarded; requires extending the `flat`/`climb` whitelist in `src/storage/segments.js` `encodeSegment`/`decodeSegment` and any UI badges — storage schema touch |
| B. Classify on smoothed, merged geometry | Smooth altitude over ~200 m and classify the cluster's representative route once (not per-pair) | Directly fixes the probe's sigma = 2 m failure and removes the "both must classify" fragility; no schema change; climbs still need real gain, which smoothing preserves |
| C. Relax flat thresholds | e.g. `positiveGrade <= 2.5%`, `maxHundredMeterGrade <= 5%` | Cheap, but still brittle to noise spikes and widens false-flat matches |
| D. Keep two classes, drop the pair requirement | Classify only the merged cluster; accept if the cluster (not each ride) classifies | Subsumed by B |

Recommendation: **B** first (smooth + classify the merged representative; no schema change,
attacks the measured noise sensitivity), then **A** as a follow-up if rolling segments are
wanted as first-class citizens — that one touches the storage whitelist, so it should be its
own change.

## Suggested order

1. B — smoothed/merged classification (fixes false negatives on real flat routes).
2. A-seeding — 100 m cells + 3-cell seeds with a corridor pre-check (fixes missed pairings).
3. A-class — `rolling` class, only if users ask for non-flat/non-climb segments.

## Status

Accepted and implemented:

- **Classification B** — `finalizeCandidates` now classifies the merged representative route once,
  on a ~200 m moving average of the median altitude (`smoothAltitude`), instead of requiring every
  evidence ride to classify independently. `pairCandidate`, `sameCluster` and `duplicateGeometry`
  no longer compare per-pair classifications.
- **Seeding A** — `DISCOVERY_LIMITS.cellMeters: 100` with `seedCells: 3`, plus a cheap
  `seedsCompatible` corridor pre-check (cell + corridor radius) before each `pairCandidate` walk.
- Regression tests in `test/analysis/segment-discovery.test.js` cover altitude-noise flat segments
  and GPS-jitter pairing. Re-running `probe.mjs` against the implemented code now finds 4
  candidates on the 50-ride rolling route where the old code found 0 (they are 2-evidence
  suggestions; the `rolling` class follow-up would promote them).
