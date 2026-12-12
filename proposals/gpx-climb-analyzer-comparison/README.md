# GPX climb analyzer comparison

**Status: proposed**

## Context

[aihtn2708/gpx-climb-analyzer](https://github.com/aihtn2708/gpx-climb-analyzer)
is a small, browser-only, dependency-free JavaScript project that parses GPX
tracks and finds ranked climbs. Its latest reviewed commit is
[`3cf17b07`](https://github.com/aihtn2708/gpx-climb-analyzer/commit/3cf17b07dc951a965f43fc44049f7e04c638fa8e),
dated 2026-12-10. The repository is MIT licensed.

Too Many Watts (TMW) already detects climbing terrain in
[climbs.js](../../src/analysis/climbs.js), samples activity routes in
[segment-discovery.js](../../src/analysis/segment-discovery.js), merges
matching climb evidence in [route-corridor.js](../../src/analysis/route-corridor.js),
and persists repeated-route and activity evidence in
[segment-discovery.js](../../src/storage/segment-discovery.js).

This comparison does not imply that TMW should import or mirror the external
project. The products have different jobs: the external project is an
interactive GPX/course poster and CLI, while TMW is a browser activity
history that turns recurring routes into persistent, evidence-backed segments.

## Problem

TMW climb detection is sound but fragmented. One path detects climb atoms
directly from an activity, another discovers repeated terrain atoms across the
activity history, and both need consistent smoothing, edge trimming,
classification, and route merging.

The external project offers a complete one-GPX pipeline with a clear
single-course data model: resample, smooth, find hysteresis turning points,
merge legs, trim flat ends, rank segments, and compute window and FIETS
statistics.

The useful question is therefore: which external mechanics can improve TMW
climb boundaries and ranking without losing TMW's repeated-route evidence,
worker safety, offline storage, or low-power browser behavior?

## Measured comparison

The external repository includes a 55 km Prenn Trail GPX fixture and reports
12 climbs by default. The external CLI was run against that fixture at commit
`3cf17b07`. TMW's direct detector was run against the same parsed points and
altitudes using TMW's normal 20 m route sampling.

The external engine used 10 m resampling, 60 m smoothing, 10 m hysteresis,
50 m minimum gain, and 3% minimum average grade. TMW used 20 m route
sampling, approximately 200 m altitude smoothing for repeated discovery,
a 200 m cycling minimum length, 30 m minimum gain, 3% net-grade floor,
80% non-negative step share, and a minimum 100 m window grade.

| Metric | External analyzer | TMW direct scan |
|---|---:|---:|
| GPX points | 18,101 | 18,101 |
| Profile / detection grid | 5236 points at 10 m | 2619 sampled points at 20 m |
| Detected climbs | 12 | 18 |
| Major overlap 1 | 2.66-5.78 km | 2.54-5.84 km |
| Major overlap 2 | 12.33-14.18 km | 12.22-14.30 km |
| Major overlap 3 | 19.08-21.81 km | 19.02-22.00 km |

TMW's direct extents were close to the external analyzer for the three
largest visible climbs, but TMW produced additional small or fragmentary
climbs and kept different boundary conventions. Examples include the external
analyzer's 7.02-8.18 km climb versus TMW's separate 7.00-7.42 and
7.52-8.30 km climbs. The external engine merges small dips and trims flat
lead-in/run-out, while TMW currently ends runs from 100 m grade and low-grade
stretch rules.

The same route also showed 12 external segments versus 18 TMW direct
candidates, so candidate count is not evidence of correctness. TMW may find
real shorter hills; the external engine applies course-wide 50 m gain and 3%
average thresholds more aggressively.

Run `node proposals/gpx-climb-analyzer-comparison/compare-prenn.mjs` from the
repository root after cloning the external repository and setting
`GPX_CLIMB_REFERENCE` to its local directory.

## Algorithm differences

| Concern | GPX Climb Analyzer | TMW current climb detector |
|---|---|---|
| Input | One GPX track or route | Stored activity routes plus aligned route-point altitude |
| Resampling | Even 10 m grid by default | TMW discovery samples route geometry at 20 m |
| Smoothing | Prefix-sum centred elevation window, 60 m default | TMW direct 5-point window and 200 m 100 m-grade windows |
| Turn detection | Zig-zag hysteresis turning points with 10 m tolerance | 100 m window grade with climb-confirm and flat/dip hysteresis |
| Dip/merge | Joins neighbouring legs with net-rise and bounded dip/gap gates | Tolerates flat shelf and shallow dip while extending a run |
| Boundary trim | Maximizes/minimizes `ele - tailGrade * index` over the whole leg | Backtracks a run's start and uses run end rules |
| Minimum | 50 m gain and 3% average | 200 m distance, 30 m gain, 3% net grade, 80% non-negative share |
| Ranking | FIETS index | TMW category labels only, without a FIETS score |
| Category | Distance x average grade thresholds: Cat 4 through HC | Ranges by distance, gain and average grade, plus mountain-pass and standard/short-hill labels |
| History | Single course | Repeated corridor matching and activity/day/effort evidence |
| Output | Segments, checkpoints, profile, CSV, poster | Persistent indexed segments and ride efforts |
| Missing elevation | Interpolates then returns no segments if none exists | Rejects climb candidates where aligned real altitude coverage is insufficient |
| Platform | Dependency-free browser and Node | Browser workers plus IndexedDB persistence |

## Reusable ideas

1. **Whole-leg trimming.** The external `s(i) - tailGrade * i` boundary search
   is a better primitive for cutting flat lead-in/run-out than fixed end checks.
2. **FIETS ranking.** FIETS is a useful secondary diagnostic and stable ranking
   key, separate from TMW's existing category labels.
3. **Steepest windows.** Explicit 100 m / 500 m / 1 km windows provide
   understandable stats and are not currently the same as TMW's 100 m window
   used by detection.
4. **Explicit segment statistics.** TMW could precompute the same length,
   cumulative gain, net gain, average grade, and extrema at persist/update
   boundaries rather than deriving them on route pages.
5. **Turn-and-merge model.** A hysteresis turning-point pass can clarify
   boundaries and merge short dips, but it should remain configurable and
   evidence-backed.

## Per-activity precalculation architecture

Yes. A GPX-derived climb pass can be performed once per activity and then
reconciled incrementally with TMW's existing canonical segment records.

The strongest fit is to add a rebuildable per-activity climb store beside
`activity-data`, rather than to copy the external app's GPX UI or its GPX
parser into TMW. TMW should analyze the route that is already aligned and
stored in [activity-data-codec.js](../../src/storage/activity-data-codec.js),
including `route.latlngs` and `route.altitudes`. Re-fetching the provider GPX
for every comparison would be unnecessary.

A derived record can contain:

- `activityId`
- `sport`
- `detectionVersion`
- `altitudeSource`
- `routeFingerprint`
- climb candidates with stable local fingerprint, route coordinates, altitude,
  length, gain, average grade, FIETS value, steepest windows and category
- optional `segmentId` after matching

The existing `segments` store remains the canonical linked record. It can keep
its current `activityIds`, `activityDays`, evidence counts and confidence fields
as the reverse side of the link. Matching a per-activity climb to a canonical
segment writes the `segmentId` onto the activity record and the activity ID onto
the canonical segment. This is a two-way derived index, not a new account or
server-side relationship.

The write flow is:

1. Store or update the activity route and real altitude.
2. Calculate each activity's climb candidates in a worker.
3. Persist the per-activity candidate record as an activity-data-derived cache.
4. Match each candidate against existing canonical segments using TMW's route
   corridor and start/end direction rules.
5. Create or update canonical segments and their evidence links.
6. Refresh the existing segment-effort ledger incrementally.

No page load or climbs page should repeat this pipeline. Steps 1-3 belong at
the activity write/import boundary. Steps 4-6 belong to the existing
cooperative worker and lock-serialized discovery pipeline.

The external core can supply pure GPX profile and segment primitives, but TMW
should not accept external XML directly into the new store. TMW's
[alignGpxAltitude](../../src/models/gpx.js) validation and
[activity-data-codec.js](../../src/storage/activity-data-codec.js) route bounds
remain the security and storage authority.

For a GPX import that has no stored activity route yet, parse it once, align
its altitude to TMW's route coordinates, store the aligned activity data, then
run the per-activity pass. Imported GPX may not need to keep a third copy of
the raw XML after alignment if the route and altitude evidence are sufficient.
This also keeps missing altitude unavailable instead of converting it to zero.

### Storage and migration

The per-activity climb record should be rebuildable, not backup-authoritative:

- Give it a `climbDetectionVersion` independent of the main activity format
  version.
- Store it as a new IndexedDB object store, for example `activity-climbs`, or
  as a derived field in `activity-data`; a separate store is clearer while the
  design is evolving.
- A separate store requires a named main-database migration after version 7.
- Backups should continue to include canonical segments and the activity
  evidence IDs because they are user-visible state. Per-activity candidates
  should be excluded and re-derived after restore.
- Evict or rebuild per-activity records consistently with provider
  `activity-data` eviction. Retained local recordings must keep their climb
  evidence or be re-derived from their stored route.
- Bound each activity to a fixed number of candidates and route points, and
  reject malformed, unsorted or overlong records.
- When detection or schema version changes, preserve canonical segments and
  rerun only affected activities instead of deleting user evidence.

### Incremental matching

Cross-activity matching should not compare every candidate with every other
candidate on every visit. The existing 100 m spatial corridor and start/end
rules can index canonical candidates by coarse route cells. A new activity
climb then:

- checks nearby canonical candidates only;
- matches by direction, sport, corridor coverage and start/end distance;
- adds the activity ID to the canonical segment;
- recalculates evidence count, evidence days and confidence;
- leaves unmatched candidates provisional until repeated evidence is found.

The existing `segmentEffortLedgerPlan` in
[segment-efforts.js](../../src/storage/segment-efforts.js) can then rematch only
changed or newly seen activities and stale canonical segments.

## Options

### A. Replace TMW detection with the external engine

**Advantages**

- Fewer home-grown segmentation branches.
- Stronger whole-profile boundary logic.
- Built-in FIETS ranking and steepest-window data.
- The external core is dependency-free and already has Node tests.

**Trade-offs**

- Would lose TMW repeated-route evidence and direct per-activity fallbacks
  unless a separate TMW integration remains.
- It is optimized for one GPX/course, not TMW's route samples and multiple
  GPS sources.
- TMW category semantics differ from the external distance/grade table.
- A wholesale adaptation could increase splitting or merging in ways the
  existing activity-history tests do not cover.

### B. Borrow the boundary and ranking primitives

**Advantages**

- Improves visible climb boundaries and stats while preserving TMW route,
  evidence, storage, and confidence models.
- The FIETS function and 100 m/500 m/1 km windows are low-risk pure helpers.
- Hysteresis trimming can be unit-tested separately against synthetic profiles.

**Trade-offs**

- Two mechanisms remain until TMW migrations consolidate terminology.
- Values require an explicit compatibility and fixture comparison before any
  persisted segment version changes.
- Repeated-route support may still need TMW-specific projection and merging.

### C. Keep TMW unchanged

**Advantages**

- No migration or category compatibility risk.
- TMW already passes local tests for switchbacks, flat shelves, missing
  altitude, repeated evidence, reverse geometry, and GPS offsets.
- The external tool solves a single-course use case rather than TMW's segment
  history use case.

**Trade-offs**

- TMW retains potentially inconsistent boundaries and no FIETS rank.
- The external project's clear whole-leg trimming remains unavailable.
- Repeated-route or direct detection may remain more fragmented than needed.

### D. Precalculate each activity, then incrementally link matches

**Advantages**

- Climb detection happens once at the activity write/import boundary.
- Stored per-activity candidates avoid re-running route analysis on page loads.
- Canonical segments can be updated incrementally instead of rescanning the
  entire history for every small change.
- Existing route, effort, evidence, Worker, IndexedDB and backup boundaries can
  remain intact.
- The external GPX engine contributes pure, dependency-free analysis primitives
  without becoming TMW's parser or persistence authority.

**Trade-offs**

- Requires a derived store or a format-bumped field in `activity-data`.
- Requires migration, eviction, restore/rebuild and interrupted-write handling.
- Per-activity candidate bounds and canonical merge rules must be versioned.
- Matching still needs the existing TMW repeated-route safeguards and tests.
- It reduces repeated work but is more implementation than borrowing only a
  FIETS or trimming helper.

## Recommendation

Choose **option D** as the target architecture, but implement it with **option
B** mechanics rather than replacing TMW's detector wholesale.

The target is a two-tier model:

- **Per-activity cache:** a rebuildable store of each activity's detected
  climbs.
- **Canonical segments:** the existing persistent segment records, linked to
  activity IDs and updated incrementally.

The first implementation should be limited to:

1. Adapt only the external pure profile/segment primitives that pass TMW tests;
   keep TMW's GPX alignment and missing-altitude guards.
2. Add a whole-leg tail-grade trimming helper and synthetic trimming tests.
3. Add a FIETS calculation and 100 m/500 m/1 km steepest-window helpers.
4. Persist per-activity candidates behind a detection version and schema
   migration, initially as a rebuildable store.
5. Incrementally match new candidates to canonical segments and persist only
   changed evidence.
6. Add a comparison fixture against the Prenn sample to measure boundary drift
   before changing stored discovery versions.

Do not replace TMW repeated-route matching or confidence rules, and do not
change TMW category semantics in the first implementation.

## Main compatibility risks

- **Extent changes:** extending or trimming stored climb coordinates changes
  efforts, fingerprinting, and route overlap.
- **Altitude sampling:** external resampling assumes a complete altitude array;
  TMW must continue to reject unavailable altitude rather than fabricate zero.
- **Category score:** external and TMW category models differ; keep FIETS and
  TMW category fields separate.
- **Low-power cost:** external resampling and windows are linear in profile
  size, but TMW must keep its matching worker and bounded UI rendering.
- **License:** external MIT code may be adapted, but MIT notice/attribution
  should be preserved in source history or documentation for any copied logic.
- **Data migration:** changing detection versions requires a measured update
  and evidence-preserving merge, as TMW discovery versions already do.

## Sources

- [GPX Climb Analyzer README](https://github.com/aihtn2708/gpx-climb-analyzer)
- [External core: analyze.js](https://github.com/aihtn2708/gpx-climb-analyzer/blob/main/src/core/analyze.js)
- [External core: profile.js](https://github.com/aihtn2708/gpx-climb-analyzer/blob/main/src/core/profile.js)
- [External core: segments.js](https://github.com/aihtn2708/gpx-climb-analyzer/blob/main/src/core/segments.js)
- [External core: stats.js](https://github.com/aihtn2708/gpx-climb-analyzer/blob/main/src/core/stats.js)
- [TMW direct climb detector](../../src/analysis/climbs.js)
- [TMW activity route sampling](../../src/analysis/segment-discovery.js)
- [TMW corridor matching](../../src/analysis/route-corridor.js)
- [TMW climb persistence](../../src/storage/segment-discovery.js)
- [TMW direct detector tests](../../test/analysis/climbs.test.js)
- [TMW discovery tests](../../test/analysis/segment-discovery.test.js)
