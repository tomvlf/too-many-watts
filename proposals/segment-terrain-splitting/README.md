# Automatic segments: terrain-first sprint and climb splitting

**Status: accepted** (v2 terrain splitting and v3 Climbs page implementation complete on
`agents/how-to-fix-and-make-sure-climbs-are`, pending integration)

## Context

Automatic segment discovery currently:

1. matches repeated GPS corridors;
2. expands each match to the maximum shared geometry;
3. merges supporting rides into one representative route;
4. smooths altitude; and
5. classifies the complete representative as either `flat` or `climb`.

This works well for repeated whole-road flats, but an altitude change cannot terminate a
candidate. A sustained hill embedded in a longer repeated route is therefore classified with
the approaches, summit, descent and the rest of the ride around it. The average grade and
non-negative share normally fail the climb rules.

The supplied backup (`too-many-watts-backup.json`, saved 2026-12-06) demonstrates the problem:

- 212 full activity-data records;
- 181 outdoor records with a decodable GPS route;
- 173 cycling routes, of which 168 pass activity preparation;
- 179 Intervals.icu altitude streams and 2 GPX altitude streams;
- 74 stored automatic segments, all version-1 `flat`;
- 50 pending suggestions, all `flat`;
- a fresh run of the current discovery code finds 112 candidates, all `flat`;
- 3,440 raw clusters exist before the 1,500-cluster finalization cap; and
- exactly one raw cluster passes the current climb rules:
  - 1.48 km;
  - 47.2 m gain;
  - 3.19% net grade;
  - 100% non-negative samples;
  - two rides from 2025-05-17 and 2025-06-22;
  - finalization rank 1,569, so the cluster is not considered.

Altitude import is therefore not the cause. The current evidence includes a real climb, but the
algorithm never turns it into a candidate.

The baseline measurements are reproducible:

```sh
node proposals/segment-terrain-splitting/probe-backup.mjs <path-to-too-many-watts-backup.json>
```

## Problem

### Whole-corridor classification dilutes climbs

A common 45 km loop can contain 200 m of climbing and still average close to 0% from start to
finish. Current climb classification requires all of the following on the complete candidate:

- at least 30 m gain for cycling;
- at least 3% net grade;
- at least 80% non-negative samples; and
- no 100 m downhill reversal worse than 2%.

The values are defensible for a climb segment. They are not defensible when the candidate contains
unrelated approach roads and descents.

### The finalization cap can hide valid lower-rank terrain

Raw clusters are sorted by evidence and whole-route distance before only 1,500 are classified.
The qualifying climb in the export has only two rides and ranks 1,569. A climb must currently be
both terrain-valid and high-ranking at the whole-corridor stage before it is even examined.

### `flat` does not explain the intended use

The requested two automatic categories are:

- **Sprint**: a repeated, directionally stable, straight and consistently flat route suitable for
  comparing maximal or hard efforts; and
- **Climb**: a repeated, directionally stable sustained ascent suitable for comparing uphill
  efforts.

"Sprint" describes the route class only. TMW cannot infer that an activity's effort was a sprint
from route geometry and altitude. The UI must continue to make that distinction clear.

## Goals

1. Detect climb subsegments inside longer repeated GPS corridors.
2. Emit only two automatic terrain classes: `sprint` and `climb`.
3. Stop large loops from swallowing a valid hill or short flat.
4. Require repeated, stable geometry and altitude across activities.
5. Make the supplied two-ride climb visible as a suggestion, even though it has too little
   evidence to become automatic.
6. Preserve every manual segment and every backup field.
7. Keep discovery deterministic, cancellable and browser-only.

## Non-goals

- Inferring effort intensity or deciding that a particular ride was genuinely a sprint.
- Detecting descents in this change.
- Adding elevation from an external map or geocoding service.
- Relaxing the evidence rule merely because a candidate looks like a climb.
- Replacing the existing route signature or effort matcher.
- Adding shared or remote segments.

## Options

### Option A: Split terrain inside each activity before GPS matching

Convert every activity into altitude-classified runs first, then index and compare only runs of
the same terrain class.

**Advantages**

- Bounding a climb happens early.
- Pairing work is reduced to same-class runs.
- The algorithm is easy to explain from one activity.

**Disadvantages**

- Individual sensor noise changes the start and end of a run.
- GPS and barometric variation can produce different boundaries on otherwise identical rides.
- A slightly different break in two profiles prevents their terrain keys from matching.

This rejects the design if run boundaries are required to agree before rides are matched.

### Option B: Split each matched corridor, then project boundaries to its evidence

Keep broad GPS matching, but materialize a median route and altitude profile before terrain
classification. Split that profile into homogeneous terrain atoms, project each atom's cumulative
start/end distance onto every supporting route, and classify the resulting atoms using the
existing geometry and altitude rules.

**Advantages**

- Boundaries are derived from repeated evidence, not one noisy ride.
- The existing corridor matcher remains useful for finding shared roads.
- A hill inside a loop becomes its own candidate.
- Geometry and altitude can be checked after splitting on every supporting activity.
- The implementation can share the existing representative, classification and effort-matching
  code.

**Disadvantages**

- Representative routes and altitude must be materialized before the existing 1,500-cluster
  cutoff.
- A broad corridor still needs bounded work and deterministic prioritization.
- Boundary projection requires cumulative-distance alignment and endpoint stability checks.

### Option C: Add an independent climb finder and keep current flat discovery

Run the current algorithm for flats, and add a second pass that searches each altitude profile
for climb windows before matching them by GPS.

**Advantages**

- Smallest conceptual change.
- Existing flat segment behavior is preserved.
- Climb rules can be tuned independently.

**Disadvantages**

- Duplicates the route pairing, clustering and evidence logic.
- Altitude-only windows will disagree across rides.
- The system can emit overlapping flat and climb segments from the same corridor.
- `sprint` and `climb` cease to be two outcomes of one discovery model.

### Option D: Relax climb thresholds on whole-route candidates

Lower net grade, non-negative share and downhill reversal limits so a long route with a hill counts
as a climb.

**Advantages**

- Very small code change.

**Disadvantages**

- Misclassifies rolling and looped routes as climbs.
- Produces giant "climb" segments whose approach and descent dominate the distance.
- Does not fix the ranking or boundary problem.

Do not choose this option.

## Recommendation: Option B

Use one repeated-corridor pipeline with terrain atoms.

### 1. Keep broad GPS corridors as the evidence source

Retain:

- 100 m cells and three-cell directional seeds;
- the 30 m corridor;
- stable 50 m endpoints;
- sport-specific matching;
- the star pairing and covered-range memo; and
- the three-activity/two-day automatic confidence rule.

Broad corridors are allowed to be mixed terrain. They are not allowed to become final segments
until they have been split.

### 2. Build and smooth the repeated representative before ranking final candidates

For every raw cluster selected for consideration:

1. align supporting polylines by cumulative distance;
2. create the median centreline and altitude profile;
3. smooth altitude over a roughly 100 m window for terrain-state detection;
4. keep the existing approximately 200 m half-window smoothing for final grade calculations; and
5. emit atomic `sprint`/`climb` runs from the median profile.

The existing 1,500 limit must apply to **bounded terrain atoms**, not raw broad corridors. If work
must be capped, process atoms in deterministic evidence-then-geometry order and report the number
skipped. A valid terrain atom must not be lost because an unrelated 40 km raw corridor ranked
above it.

### 3. Detect terrain runs with hysteresis

Use hysteresis so ordinary altitude noise does not flicker between states:

| State | Enter | Remain | Exit |
|---|---|---|---|
| Climb | 100 m grade at least +2.5% for at least 60 m | trailing grade remains at least +1.5% | at most +1.5% for at least 100 m, or a stable descending transition |
| Sprint | absolute 100 m grade at most 1.5%, with low cumulative variation | flat state remains valid and geometry stays forward | climb threshold is entered, or the route is no longer sufficiently straight |
| Unclassified | neither state qualifies | retain gap if it is short enough to smooth | never becomes a final segment |

These are candidate-building thresholds, not physiological constants. Final classification still
uses the strict existing climb and flat-grade gates:

- cycling climb: at least 200 m, 30 m gain, 3% net grade, 80% non-negative distance, and no
  100 m downhill reversal below -2%;
- running climb: at least 300 m, 20 m gain, with the same grade/profile checks;
- sprint: the existing flat directness and grade limits, with one extension: detect stable flat
  runs rather than classifying only the whole shared corridor.

Short flat gaps up to 40 m may remain inside a climb atom, avoiding endpoint fragmentation.
Longer gaps split the candidate.

### 4. Project atoms onto each evidence ride and validate support

For each proposed atom:

1. project its start and end cumulative distance onto every supporting activity;
2. reject an evidence ride if projection is ambiguous or outside the corridor;
3. require endpoint spread within 50 m and corridor coverage within 30 m;
4. recompute the merged representative from the projected support;
5. apply the final class rules once more; and
6. retain only evidence with the same supported sport and direction.

An atom is valid only if the supporting rides agree on terrain after projection. One noisy profile
must not destroy a candidate with otherwise stable median evidence, but one weak activity must not
count toward the repeated-evidence threshold unless it passes projection.

### 5. Deduplicate terrain atoms across raw clusters

Apply deduplication after terrain splitting:

- merge candidates with at least 80% length overlap and 85% corridor overlap;
- keep the longest candidate in a nested set;
- merge only same-class candidates;
- never merge a `sprint` atom with a `climb` atom;
- prefer a boundary supported by more evidence, then the stable longer route; and
- sort final candidates by evidence, class, distance and fingerprint for deterministic writes.

This allows several broad raw clusters to represent the same climb without splitting the evidence
counter across them.

### 6. Persist only `sprint` and `climb` for new automatic segments

Increment `SEGMENT_DISCOVERY_VERSION` to `2`, add `sprint` to segment/backup classification
validation, and generate v2 names such as:

- `Auto cycling sprint · 1.2 km`
- `Auto cycling climb · 1.5 km · 3.2%`

Keep `flat` readable for existing v1 backups and stored manual/automatic segments. Do not rewrite
history while loading or restoring a backup.

For the next manual or automatic discovery pass:

1. Match v2 candidates by fingerprint and geometry.
2. Create or update v2 candidates normally.
3. Disable an old `source: auto`, v1 `flat` segment only when a v2 candidate geometrically covers
   the same corridor.
4. Never disable or rename a manual segment.
5. Show a one-time result reporting how many legacy autos were superseded.

Disabled legacy autos remain recoverable and visible until a later deliberate cleanup. Discovery
must be idempotent and backup/restore must preserve both the old and new records.

## Expected result for the supplied export

The implementation should make the known climb measurable:

- the 1.48 km / 47.2 m climb with 3.19% grade must appear as a `climb` suggestion;
- it must remain a suggestion because only two rides support it;
- it must no longer be excluded by the 1,500 raw-cluster cap;
- repeated flat subroutes must be emitted as `sprint` candidates;
- no resulting sprint candidate may contain a sustained climb qualifying under the final climb
  rules;
- the existing 74 manual/automatic records must remain readable; and
- rerunning discovery without changing data must not create duplicate v2 records.

The export proves a climb suggestion can be expected. It does **not** prove a three-ride automatic
climb exists. A third repeated ride on two separate local days is still required for automatic
creation.

## Implementation result

The implemented v2 pipeline was re-run against the supplied 78.5 MB export:

| Metric | Result |
|---|---:|
| Final candidates | 200 |
| Sprint candidates | 198 |
| Climb candidates | 2 |
| Automatic candidates | 94 |
| Suggestion candidates | 106 |
| Terrain atoms skipped by the 5,000-atom cap | 0 |
| Probe elapsed time | about 7.3 s |

Both climb candidates remain suggestions because they have only two supporting activities:

| Distance | Gain | Net grade | Evidence |
|---:|---:|---:|---:|
| 1.391 km | 44.4 m | 3.19% | 2 rides / 2 days |
| 1.147 km | 47.9 m | 4.17% | 2 rides / 2 days |

The first is the climb identified in the original investigation. It no longer appears at raw
cluster rank 1,569 because terrain atoms are materialized before the final ranking and work cap.

The original discovery probe completed in about 3.9 s on the same file and peaked around 626 MB
resident memory; the terrain-splitting probe completed in about 7.3-7.5 s and peaked around
626-660 MB. Most memory is already consumed by parsing and decoding the backup. The UI uses the
cooperative async path, which yields during seed matching, classification and deduplication, so
cancellation remains available during the added work.

The v3 Climbs extension then adds direct one-activity detection, category metadata, provisional
confidence, a dedicated `#/climbs` page and category map:

| v3 export metric | Result |
|---|---:|
| Persistable climb candidates | 5 |
| Provisional, one-ride climbs | 0 |
| Suggested, two-ride climbs | 5 |
| Automatic, three-ride/two-day climbs | 0 |
| Short hills | 2 |
| Standard climbs | 2 |
| Unclassified climbs | 1 |

The repeated climbs now include:

- 612.9 m / 31.8 m / 5.19% — suggested Short hill;
- 746.7 m / 40.5 m / 5.42% — suggested Short hill;
- 904.9 m / 64.4 m / 7.12% — suggested but unclassified because 750–1000 m is a deliberate
  category gap;
- 1.053 km / 53.7 m / 5.10% — suggested Standard climb; and
- 1.239 km / 53.8 m / 4.34% — suggested Standard climb.

The stricter final alignment requires real source/distance alignment, so this export currently has
no provisional-only climb. New one-ride climbs still appear immediately and upgrade in place when
a later matching ride provides repeated evidence. Browser GPS altitude is stored separately from
virtual trainer altitude. Missing GPS altitude can use the
Open-Meteo/Copernicus DEM only after the user enables the default-off Settings option.

## Acceptance criteria

### Analysis and unit behavior

- A synthetic 10 km repeated route containing one 1.5 km / 45 m climb yields one climb atom and
  one or more sprint atoms; the climb atom does not include the descent.
- A 20 m GPS difference and ordinary barometric noise do not shift matched atom boundaries by
  more than 50 m.
- A rolling 10 km route does not become a sprint or climb unless a qualifying contiguous atom
  exists.
- A 2 km climb split by one 40 m low-grade plateau remains one climb; a 150 m descent creates a
  split.
- A route without altitude can still contribute geometry for a sprint but never becomes a climb.
- A candidate with fewer than 95% valid altitude samples remains ineligible for climb
  classification.
- A reverse route remains distinct from its forward counterpart.

### Evidence and persistence

- Two qualifying activities produce one dismissible climb/sprint suggestion.
- Three qualifying activities on at least two local days create one automatic segment.
- Duplicate raw clusters consolidate into one evidence count.
- The terrain split happens before the finalization cap.
- Existing v1 backup records continue to validate and restore.
- Manual segments are never changed by v2 migration.
- Legacy auto segments are disabled only when a v2 geometric replacement exists.
- The 200-suggestion and 500-dismissal bounds remain enforced.

### UI and reporting

- Settings copy says the system finds repeated `sprint` and `climb` sections.
- The Segments page identifies the terrain class and the number of supporting activities.
- Discovery reports separately:
  - routes scanned;
  - sprint/climb candidates created or updated;
  - suggestions;
  - routes without usable GPS;
  - routes without usable altitude for climb detection;
  - raw/terrain candidates skipped by work bounds; and
  - legacy automatic segments superseded.
- Help text explains that `sprint` means a flat, straight route class, not proof that the rider
  actually sprinted.

### Regression probe

For the supplied export:

- baseline public discovery returns 112 v1 candidates, all flat;
- after implementation, the known 1.48 km climb is present as a suggestion;
- no old segment or activity data is lost;
- idempotent rerun writes zero additional records; and
- discovery completes without blocking the UI long enough to break cancellation/progress.

## Implementation plan

1. Add a pure terrain-run splitter under `src/analysis/` with grade-state hysteresis and no
   persistence.
2. Add synthetic fixtures for an embedded climb, long flat, rolling route, noisy boundaries and
   direction reversal.
3. Refactor representative construction so raw clusters produce terrain atoms before the
   finalization cap.
4. Project atom boundaries onto evidence and recompute support.
5. Extend automatic classification to `sprint`/`climb` while retaining v1 `flat` compatibility.
6. Version fingerprints and discovery state to v2.
7. Add idempotent v1-to-v2 automatic-segment supersession without touching manual records.
8. Update storage/backup validation, segment UI copy and discovery result reporting.
9. Expand the supplied-export probe with a fixture or local path test that verifies the known
   1.48 km climb survives classification and finalization.
10. Run focused segment analysis/storage/view tests, the affected gate, then the full pre-push
    gate.

## Risks

- Too many terrain atoms can replace one performance problem with another. The cap must be
  applied deterministically after atom creation, with visible reporting.
- A very gradual hill can pass 3% final grade without entering the 2.5% detector cleanly if
  smoothing is wrong; two-scale grade metrics and the synthetic fixtures guard this.
- A long straight flat route can produce many overlapping sprint fragments. Same-class overlap
  deduplication and evidence-first selection must keep one stable representative.
- Altitude profiles may be inconsistent across devices. Median merging and per-evidence
  projection are deliberately stricter than trusting a single ride.
- Renaming the old `flat` category can break restored backups if validation drops v1 values.
  V1 compatibility is a release-blocking test requirement.

## Decision requested

Approve Option B and the two v2 automatic terrain classes `sprint` and `climb`.

The first implementation should retain the existing strict final climb thresholds and the
three-ride automatic confidence rule. Lower thresholds or different evidence rules should be
separate measured follow-ups, not bundled into the terrain-boundary fix.
