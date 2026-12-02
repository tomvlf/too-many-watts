# Performance regression investigation (Dec 2026): slow pages and freezes after segments/heatmap/calendar features

Status: investigated and fixed in `src/` (see git history); probes kept here as the measurement record.

## Problem

After the segments page, route heatmap, automatic GPS segment discovery and the calendar
Year view landed, users reported slow page loads (especially `#/segments`), sluggish pages
generally, and freezes. Target: an average mobile phone (roughly 3-5x slower than desktop Node).

## Measurements (desktop Node, synthetic worst case: 400 activities x 2500 GPS points, 15 segments)

| Workload | Before | After |
|---|---|---|
| Segments page core (`segmentEfforts` over all segments x all activities) | 12,760 ms | 1,390 ms |
| Automatic segment discovery (`discoverSegmentsAsync`, 400 activities) | 11,270 ms | 1,560 ms |
| Full-store decode (`decodeActivityData` x 400 records) | 91 ms + 103 MB heap | avoided on heatmap/segments/progress via selective decode |

Probe scripts: `perf-probe.mjs` (end-to-end timings), `perf-probe2.mjs` (discovery seed/pair
counts: 632k seeds, 190k pair evaluations for 400 activities), `perf-probe3.mjs` (matching-only).

## Root causes

1. `src/analysis/segments.js`: per (segment, activity) pair, `findSegmentWindow` re-densified
   the segment and recomputed every edge's sin/cos trigonometry per route point, with string
   cell keys per lookup. O(segments x activities x routePoints) trig on the main thread.
2. `src/analysis/segment-discovery.js`: unbounded pairwise `pairCandidate` work (190k pairs in
   the probe) plus a linear `clusters.find` per candidate.
3. `src/views/training-calendar.js`: the Year view rescanned the whole activity history per
   date (365x per render) and rebuilt `calendarEntries()` per date in `periodSummary`.
4. `activityRoutes()` fully decoded every sensor stream of every stored ride on the segments,
   heatmap and progress pages.

## Fixes

- `segments.js`: segment geometry (edges, buckets, padded bbox) precomputed once per segment;
  squared-distance comparisons (no hypot per edge); numeric cell keys; bbox prefilter per point
  and per activity. Matching decisions are unchanged (bbox padding provably covers the 60 m
  threshold).
- `segment-discovery.js`: O(1) cluster merge via start-endpoint cell index; deterministic
  `maxPairEvaluations` budget (6000) and `maxSeedOccurrences` cap (25).
- `training-calendar.js`: activities indexed by local date, rebuilt only when the source arrays
  change; `periodSummary` accepts a shared entries array.
- `activity-data.js` / `progress-analysis.js`: `decodeActivityData(record, {streams, includeRoute})`
  selective decode; heatmap decodes signatures only, segments/progress only `time`/`watts`.

## Round 2: segments overview paints instantly, efforts fill in progressively

Follow-up after the first round: the overview still computed efforts for **every** segment x
activity before painting, so the list itself was the slow part. Now (`src/views/segments.js`):

- `fillSegments` renders the overview immediately from `lightSegmentRows` (metrics only; effort
  columns show `--`), then matches efforts in a fire-and-forget cooperative pass (yields between
  segments) and fills the painted cells in place via `applyEffortCells` (`tr[data-row-id]` +
  `td[data-cell]`). `fillSegments` resolves as soon as the list is painted.
- The detail view (`#/segments/<id>`) matches efforts for the **selected segment only**.
- A reference-keyed `overviewCache` makes re-renders (e.g. after every `coaching:changed`) free
  when segments/records/activities are unchanged.

Result: time-to-first-paint of the list no longer depends on route matching at all; the heavy
work happens in the background per segment and is cached.
