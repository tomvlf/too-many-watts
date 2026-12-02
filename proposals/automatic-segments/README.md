# Automatic Segment Discovery

**Status: accepted**

## Context

Segments are currently user-defined: a user opens an activity with a GPS route, names the
segment and stores that activity's entire route. Segment efforts are then found automatically
by matching later activity routes against the stored polyline.

The current implementation is browser-only:

- Activity routes and sensor streams live in the local `activity-data` IndexedDB store.
- User-defined segments live in the `segments` store.
- Existing effort matching uses a 60 m route threshold and accepts a match at 60% of segment
  length.
- Stored routes currently contain latitude/longitude only. Intervals.icu summary data can
  include whole-activity elevation, but that is insufficient for calculating a subroute's grade.
- The provider stream import currently requests only `time`, `watts`, `heartrate` and `cadence`.
  Other advertised streams, including altitude, are not retained.
- The existing matcher is not sport-specific or direction-aware.

This proposal adds automatic discovery without adding an account, backend, geocoding service or
shared segment catalogue.

## Problem

Automatically turning every repeated section of GPS data into a segment would produce noise:
commutes, laps on the same circuit, GPS wander, stop/start areas, intersections, road crossings,
out-and-back routes and short pauses would all become candidates. Elevation cannot be inferred
reliably from latitude and longitude.

The system should instead create only a segment with:

1. a useful minimum length;
2. a clear forward direction;
3. enough repeated evidence from separate activities;
4. a stable geometric corridor;
5. enough altitude evidence to call it flat or a climb; and
6. one sport and one direction, so an incomparable run, ride or reverse effort is not mixed in.

## Requirements

### Functional

- Discover shared subroutes inside activities; do not require the entire activity to repeat.
- Support outdoor cycling and outdoor running.
- Initially classify only `flat` and `climb` candidates. Do not infer other terrain types.
- Auto-create high-confidence segments after repeated evidence.
- Import every available full-resolution activity stream during Intervals.icu history sync rather
  than deferring useful provider data to a later on-demand request.
- Let the user resync Intervals.icu for a selected date range to recover missing activities or
  upgrade existing activities with missing full data.
- Let the user start an automatic segment discovery run manually over all eligible local routes.
- Keep segment creation, discovery, effort matching and user overrides local to the browser.
- Preserve manually created segments and their current backup behavior.
- Let the user rename, delete or disable automatically created segments.

### Data quality

- Do not label a segment flat or a climb without per-sample altitude.
- Exclude indoor activities and activities with unknown sport.
- Exclude a route whose time, distance or altitude arrays cannot be aligned.
- Count a route at most once per activity, regardless of the number of laps.
- Keep missing altitude unavailable; never replace it with zero.
- Keep distance in metres, duration in seconds and grade as a percentage.

## Proposed Initial Classes

| Class | Cycling defaults | Running defaults | Meaning |
|---|---:|---:|---|
| Flat forward | 1,000 m minimum | 400 m minimum | Long, direct, low-variation section |
| Climb | 750 m and 30 m gain minimum | 300 m and 20 m gain minimum | Sustained forward ascent |

The values are product defaults, not physiological constants. They should be named constants in a
dedicated discovery module and adjustable after testing against representative local data.

## Recommended Detection Model

Use a repeated-subroute pipeline rather than comparing only complete activity routes.

### 1. Normalize each eligible activity

An activity is eligible when it is outdoor, has a known supported sport and contains:

- at least two aligned GPS/time samples;
- a usable duration and route distance; and
- altitude for at least 95% of route samples if an elevation class is being evaluated. Altitude
  comes first from the Intervals.icu altitude stream; when that stream is unavailable, use
  aligned altitude points from the activity's GPX export.

Normalize as follows:

1. Validate and sort the samples by their existing time index.
2. Drop invalid coordinates and impossible jumps.
3. Split on large GPS or time gaps, keeping the largest continuous part as one or more route runs.
4. Densify and resample by route distance, initially every 10 to 20 m.
5. Smooth altitude with a short window (for example 30 m) before calculating grade.
6. Derive cumulative route distance, net elevation, positive gain and local grade.

If any sample cannot be aligned safely, the route may remain available for display but must not
enter automatic elevation classification.

### 2. Generate repeated-route candidates

Use a spatial seed index so every pair of long routes does not require point-by-point comparison:

1. Map densified points to the existing approximately 100 m route-grid cells.
2. Index short forward sequences of cells as seeds.
3. When the same directional seed occurs in a different activity of the same sport, validate the
   surrounding coordinates.
4. Expand a valid seed backwards and forwards while at least 85% of corresponding samples remain
   within a strict 30 m corridor.
5. Stop at the end of the shared corridor, at a long pause, or at a meaningful direction/elevation
   change.
6. Reject the candidate if its endpoints are unstable or if it falls below the class minimum.

This keeps discovery incremental: a newly synchronized activity is compared with a bounded,
spatially indexed set of recent same-sport routes instead of scanning every route point against every
other route point.

### 3. Evaluate geometry

A candidate must be forward and stable:

- **Flat-forward directness:** straight-line start-to-end distance divided by route distance is at
  least 0.90.
- **Climb directness:** the same ratio is at least 0.75, allowing natural road curvature.
- **Progression:** at least 90% of distance moves forward along the start-to-end axis.
- **No reversals:** reject self-overlap, an out-and-back section or a heading reversal larger than
  120 degrees that remains for more than 50 m.
- **Stable endpoints:** cluster endpoints from supporting activities within 50 m.
- **Stable corridor:** at least 85% of representative samples are within 30 m of the median route.

"Straight forward" therefore means a monotonic route in one useful direction, not that the segment
must be a literal ruler-straight line.

### 4. Classify elevation

After altitude smoothing:

The elevation source has this strict precedence:

1. the Intervals.icu altitude stream when it is advertised and valid;
2. GPX altitude (`ele`) when the stream is missing, incomplete or invalid; and
3. unavailable, when neither source provides aligned altitude.

Do not concatenate, average or replace source-specific values. Select one complete source for the
activity, record its provenance (`intervals-altitude` or `gpx-altitude`) and retain the chosen
stream alongside the route. GPX time/position points must be aligned to the route before use; if
that alignment cannot be established, GPX altitude is unavailable too. This fallback is local data
parsing, not a reason to silently switch the segment to an unclassified type.

#### Flat forward

All of the following must hold:

- absolute net grade is at most 1.0%;
- positive gain divided by distance is at most 1.5%;
- the 90th percentile of local positive grade is at most 3.0%; and
- no 100 m sub-window has a net grade above 4.0%.

These checks distinguish a genuinely flat effort from a rolling route whose net start/end altitude
happens to be similar.

#### Climb

All of the following must hold:

- minimum gain by sport from the table above;
- average positive grade is at least 3.0%;
- at least 80% of route distance has non-negative local grade; and
- the candidate has no 100 m downhill reversal exceeding 2.0%.

Descent-only candidates are deliberately excluded from the first version.

If altitude is unavailable, inconsistent or too noisy, the candidate is not stored as a flat or
climb segment. Latitude/longitude alone is not evidence of terrain.

### 5. Require repeated evidence

Use the following confidence gates:

| State | Evidence |
|---|---|
| Discarded | only one activity |
| Suggestion | two distinct activities with a matching route |
| Auto-created | at least three distinct activities on at least two local calendar days |

Additional rules:

- one activity contributes at most one piece of evidence to a candidate;
- evidence must use the same sport and direction;
- only the latest 180 days count by default, so an obsolete route does not remain discoverable
  forever;
- the creation decision is deterministic and uses a versioned discovery algorithm;
- a candidate whose geometry shifts after another activity must be re-clustered, not silently
  expanded.

Nested or near-duplicate candidates are collapsed. If two candidates share at least 80% of their
length and 85% of their corridor, retain the longer candidate unless a terrain boundary would
meaningfully split a flat section from a climb.

### 6. Build a representative segment

Store the median centreline, not one arbitrary activity:

1. Align supporting candidate polylines by cumulative distance.
2. For each 10 to 20 m station, use the coordinate median across activities.
3. Store a smoothed altitude profile when available.
4. Recompute length, gain, loss and average grade from that representative profile.
5. Generate a deterministic segment fingerprint from sport, direction, quantized geometry and
   discovery algorithm version.

Generated names should not require external geocoding. For example:

- `Auto cycling flat · 1.2 km`
- `Auto running climb · 0.8 km · 4.6%`

The user can rename the segment. A rename is an override and future discovery must not create a
second segment for the same fingerprint.

The user can disable one automatic segment without deleting it. Disabled segments remain visible
for later review but contribute no leaderboard efforts until re-enabled. The next discovery pass
does not create a duplicate for that fingerprint.

## Automatic Creation and Review

When a high-confidence threshold is reached:

1. Store an automatic segment in the existing segment store.
2. Mark it with `source: "auto"`, sport, direction, classification, discovery version, confidence
   and evidence count.
3. Show a non-blocking status message such as
   `A new 1.2 km cycling flat was found from 3 activities.`
4. Show source/class badges and the supporting activity count on the Segments page.
5. Continue calculating efforts using the existing matcher, extended to respect sport and direction
   for segments that carry those fields.

Automatic discovery should be enabled by default only after a user has opted into importing route
data. A Settings switch can disable it, but should not delete existing automatic segments. Each
automatic segment remains independently deletable.

Two-match suggestions can be shown in a dismissible section. Dismissal suppresses only that
fingerprint for the current discovery algorithm version.

The user can also choose **Discover segments now** on the Segments page. This is a foreground manual
trigger for the same deterministic discovery job, not a relaxed set of criteria:

1. Scan every currently stored eligible route, not only records added since the previous run.
2. Reuse existing automatic segments and suggestions by fingerprint.
3. Apply the same altitude, geometry, sport, direction and evidence thresholds.
4. Show progress, then a result such as `2 segments created, 4 suggestions updated`.
5. Do nothing destructive when no candidates qualify, and report provider/cache gaps separately
   from a successful scan.
6. Disable a second run while one is active, and allow the user to cancel a long scan without
   rolling back segments that were already committed.

Manual discovery does not contact Intervals.icu. It works only with full data already stored
locally, so it is useful after enabling the feature, restoring a backup or completing a resync.

## Directional Effort Matching

The existing effort calculation finds proximity to a polyline but has no direction concept. Automatic
segments need a directional matcher:

1. Keep the matched window indices.
2. Verify that accumulated progress through the segment moves from start toward finish.
3. Reject reverse traversal for a directional segment.
4. Preserve current bidirectional behavior for legacy manual segments.

This prevents a downhill return on the same road from appearing as a climb effort.

## Storage and Provider Data

### Activity-data store and full provider import

When an Intervals.icu activity is imported, request and retain all data types the activity
advertises and the API exposes: every available stream, the map, and GPX when it is needed as an
altitude fallback. The current four-stream allowlist (`time`, `watts`, `heartrate`, `cadence`)
must become an explicit supported-stream registry, not an instruction to ignore unrecognized data.
Unknown provider types are retained in a bounded, validated raw form for future features where
their numeric/sample shape is safe; malformed or unsupported values fail that optional stream
without discarding valid streams or the activity summary.

During the sync:

1. Fetch all advertised streams in one validated full-data pass.
2. Request the map when GPS data is available.
3. Prefer the advertised altitude stream for elevation.
4. If the altitude stream is absent or unusable and a GPX export is available, parse its
   per-track-point time, coordinate and `ele` values and use them only after successful alignment.
5. Store the complete supported result during the same import; do not defer available provider
   data until the user opens **Route & data**.
6. Record data provenance and completeness so a missing optional provider resource is visibly
   different from a failed import.

The activity-data record can store optional quantized altitude and other numeric streams alongside
the existing packed fields. It must preserve the provider stream name, sample count and alignment
reference where needed. Apply per-stream and per-record size bounds before storage, and report a
bounded-data or validation failure explicitly.

Old records remain valid but lack newly supported streams. A `formatVersion` on the activity-data
record is preferable to an IndexedDB object-store migration for these fields:

- version 1 records have the current four supported streams and map;
- version 2 records may contain all advertised supported streams, altitude provenance and GPX
  fallback results;
- sync recognizes when the provider advertises richer data and refreshes an old record.

Without a record format version, the existing cache reuse logic could keep old records forever and
automatic terrain discovery would never receive altitude. Backfill is triggered only when a
provider activity is known to have newer available data; old records remain usable meanwhile.

### Intervals.icu resync

Normal sync remains incremental, but the user can explicitly request a recovery resync from
Settings. The resync accepts an inclusive local date range and performs two related operations:

1. Fetch the provider's activity summaries for that range and import any activity missing from
   local history.
2. Refresh full data for each activity in the range when its local record is absent, incomplete,
   older than the supported data format, or marked as missing required provider resources.

The comparison is additive and idempotent:

- existing activity summaries keep local Coach feedback and provenance;
- a successful full-data refresh replaces only the derived `activity-data` cache record;
- valid local route/stream data is retained when an optional provider resource is temporarily
  unavailable;
- provider 404/400 results are recorded as unavailable, not as proof that the activity has no
  measurement;
- authentication, rate-limit, network and malformed responses fail visibly, while completed
  activities remain available from the partial sync;
- already complete records may be skipped unless the user chooses **Force full-data refresh**;
- after newly stored or upgraded route data commits, enqueue the normal segment discovery job.

This lets the user repair both common gaps without deleting history:

- an activity is present in Intervals.icu but absent locally; or
- an activity is present locally but was imported before altitude, GPX fallback or another
  supported stream was added.

The UI should report separate counts for activities found, summaries updated, full-data records
updated, optional resources unavailable and failures. A successful resync must not imply that an
unavailable provider stream was downloaded.

### Segments store

The current object store is schema-free, so the additive segment metadata does not require a new
object store:

```js
{
    id,
    name,
    latlngs,
    altitude,
    createdAt,
    source: 'manual' | 'auto',
    sport: 'cycling' | 'running' | null,
    classification: 'flat' | 'climb' | null,
    directional: boolean,
    fingerprint,
    evidenceCount,
    enabled: boolean,
    discoveryVersion
}
```

Existing records decode with conservative defaults:

- `source: manual`
- `sport: null`
- `classification: null`
- `directional: false`
- `altitude: []`

The backup validator must accept and validate the optional fields rather than relying only on the
three existing checks. Auto-created segments are user-visible data and remain included in local
backups.

Two-match suggestions and dismissed fingerprints are derived discovery state. They may live in a
separate small object store if recomputation is too expensive; they should not become full backup
content until this need is demonstrated.

## Scheduling and Performance

Discovery should not block route display or Intervals.icu synchronization:

- enqueue discovery after a full-data activity record is stored;
- expose **Discover segments now** as an explicit all-local-routes trigger;
- run a bounded comparison batch during idle time or in a worker;
- yield between candidates and allow cancellation;
- cap the recent route set, initially to 180 days and 500 routes;
- maintain an in-memory spatial index for the current session;
- show explicit failure state if persisted automatic-segment writes fail.

The existing 100 MB activity-data budget means older route data can be evicted. Automatic segments
already stored separately continue to work when a historical route is no longer cached; that
historical activity simply no longer contributes a discoverable effort until its provider data is
refreshed.

## Options Considered

### Option A: Repeated whole activities

Reuse the existing whole-route similarity signature and create a segment when an entire route
repeats.

- Pros: simple, inexpensive and close to "Similar efforts".
- Cons: misses common climbs, road sections and track intervals inside longer, different routes.
- Decision: reject as the primary model; retain whole-route matches as one possible candidate seed.

### Option B: Fixed-length sliding windows

Test every route at fixed lengths such as 500 m, 1 km and 5 km.

- Pros: straightforward to implement and test.
- Cons: arbitrary endpoints, many nested duplicates and missed segments that are only slightly
  longer or shorter than a preset.
- Decision: useful as an initial probe, but not the long-term discovery model.

### Option C: Provider laps and interval summaries

Treat provider-declared laps or intervals as candidate boundaries.

- Pros: semantically meaningful and cheap.
- Cons: provider-specific, often absent and not aligned across later activities.
- Decision: optional quality hint, never the only evidence.

### Option D: Repeated spatial subsequences with expansion

Use cell-sequence seeds, expand the shared corridor, cluster across activities and apply
geometry/elevation thresholds.

- Pros: supports arbitrary start/end points, reuses existing route-grid concepts, and can be
  incremental.
- Cons: more implementation and test work; requires a versioned detector.
- Decision: **recommended**.

## Implementation Plan

### Phase 0: Data-quality probe

- Load representative cycling and running route/altitude fixtures.
- Measure GPS spacing, stream alignment, altitude noise and candidate counts.
- Tune the proposed defaults before implementation.
- Verify that generated thresholds do not classify known laps, crossings or out-and-backs as
  high-confidence segments.

### Phase 1: Elevation-capable activity data

- Expand the Intervals.icu full-data import from the current fixed stream list to every
  advertised, supported stream.
- Add altitude-stream parsing and packed storage, with explicit source provenance.
- Add GPX fallback parsing for time/coordinate/altitude points and require successful route
  alignment before elevation use.
- Add activity-data `formatVersion` handling and a focused refresh/backfill test.
- Keep records without altitude valid.

### Phase 2: Pure discovery module

- Add pure route normalization, classification, seed generation, expansion, clustering and
  deterministic fingerprint functions.
- Cover flat, climb, missing-altitude, reverse-route, loop, crossing, short-route and duplicate-lap
  cases with synthetic routes.

### Phase 3: Directional segment effort matching

- Add conservative sport/direction metadata.
- Preserve behavior for legacy manual segments.
- Test ride/run separation and reverse traversal.

### Phase 4: Local persistence and automatic creation

- Extend segment encoding/decoding and backup validation.
- Write idempotently by fingerprint.
- Add separate suggestion/dismissal state only if recomputation is measurably too expensive.

### Phase 5: Sync scheduling and UI

- Queue bounded local discovery after route synchronization.
- Add a manual **Discover segments now** action with progress, cancellation and result counts.
- Add a date-ranged Intervals.icu resync for missing activity summaries and incomplete full data,
  with an optional force-full-data mode.
- Add the Settings switch, Segments-page auto-source/class/evidence labels and status notices.
- Add loading, failure, rename, delete and disable/discovery controls.

### Phase 6: Validation

- Run focused analysis, storage, Intervals.icu, backup and Segments-page tests.
- Add browser verification for a three-activity discovery flow and for missing-altitude behavior.
- Inspect storage and timing budgets with a 500-route synthetic probe before release.

## Acceptance Criteria

1. Three distinct outdoor cycling activities on at least two days, sharing a direct 1 km route
   section with flat-class elevation, create one automatic flat segment.
2. Two matching activities create only a suggestion, not an automatic segment.
3. The same road traversed in the reverse direction does not count as evidence unless the segment
   is explicitly bidirectional.
4. A route with no altitude does not create an automatic flat or climb segment.
5. Repeated laps within one activity count as one activity of evidence at most.
6. A cycling segment does not combine running evidence, and a running segment does not combine
   cycling evidence.
7. A rolling route with nearly equal start/end altitude is not classified flat.
8. A descent, loop, out-and-back, short crossing or GPS-noisy section is not automatically
   promoted.
9. A manually renamed automatic segment is not duplicated on a later scan.
10. Existing manual segments retain current bidirectional, sport-neutral behavior and continue to
    restore from backups.
11. Discovery never changes the result of a failed storage write into a successful UI state.
12. All thresholds, geometry calculations and migration defaults are versioned and tested.
13. When both Intervals.icu altitude and GPX altitude are available, discovery uses the provider
    altitude stream and records its provenance.
14. When the provider altitude stream is missing or unusable, valid aligned GPX altitude is used.
15. When neither altitude source is available, the activity remains importable but cannot produce
    a flat or climb candidate.
16. Initial history sync stores all advertised and supported activity streams, map data and
    required GPX fallback data without waiting for the user to open **Route & data**.
17. A malformed optional stream or unavailable GPX export does not discard valid measurements or
    the activity summary, and the omission is reported explicitly.
18. A date-ranged Intervals.icu resync imports a missing activity without deleting or duplicating
    existing local history.
19. A resync upgrades an old or incomplete `activity-data` record with newly available streams and
    preserves valid existing data when an optional provider resource is unavailable.
20. **Discover segments now** scans all eligible locally stored routes, uses the normal strict
    thresholds and is idempotent when the same data is scanned repeatedly.
21. A manual discovery run can be cancelled, reports committed results accurately and cannot start
    concurrently with another discovery run.

## Open Decisions

- Should auto-discovery be on by default once route import is enabled, or require explicit opt-in?
- Should the first release show two-match suggestions, or wait for the stricter three-activity
  automatic threshold only?
- Is a 180-day evidence window appropriate, or should it follow the full local route-cache
  budget?
- Should running and cycling share the same geometric segment record with separate leaderboards,
  or remain separate segments from creation onward?
- Should users be allowed to choose a shared section inside a larger automatic route and pin its
  endpoints?

The recommendation is separate sport-specific segments, enabled by default after route import, with
two-match suggestions and three-match automatic creation. This is conservative enough to avoid most
false positives while still making the feature useful without manual route drawing.

