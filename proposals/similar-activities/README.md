# Proposal: "Similar efforts" route matching (ported from Dreeve's "Similar activities"), on top of full-activity Intervals.icu sync

Status: implemented on branch `feat/similar-efforts` (all six tasks landed: route-signature
matcher, `activity-data` store + schema v4, full-activity sync + read-through, "Similar efforts"
UI, docs, tests). Reference artifact below stays for review.
Date: 2026-12-20
Artifacts: [reference-implementation.mjs](reference-implementation.mjs) — a plain-JS port of
Dreeve's matcher with self-tests, re-runnable from the repo root via
`node proposals/similar-activities/reference-implementation.mjs` (verified passing; the `src/`
module in step 1 is this file minus the self-test block).

This document is written to be picked up and executed directly: exact files, schemas, constants,
code sketches, task order and verification commands are below.

## Context

Integrate the "similar analysis" feature of [dreeveapp/dreeve](https://github.com/dreeveapp/dreeve),
and extend the Intervals.icu sync so full activities — including the GPS route — are downloaded and
kept on-device during sync, not just summaries.

In Dreeve, "Similar activities" lives on the activity detail page and lists other activities that
follow (nearly) the same route, ranked fastest-first with Recent and Pace/Speed sort options.
In Too Many Watts we label the feature **"Similar efforts"** (Dreeve also uses "efforts" for its
segment matching). Dreeve sources (read from a shallow clone of `dreeveapp/dreeve@main`):

| Dreeve file | What it does |
|---|---|
| `src/Domain/Geography/Grid/RouteGrid.php` | Route signature: ~111 m grid cells (`GRID_SIZE = 100` E5 units), densify step `0.0005°` (~55 m, max 25 000 points), 7 arc-length-equidistant waypoints, crc32b checksum |
| `src/Domain/Geography/Grid/RouteWaypoints.php` | Max pairwise haversine drift between waypoint sets |
| `src/Infrastructure/ValueObject/Geography/GeoMath.php` | Haversine (`EARTH_RADIUS = 6371000 m`) |
| `src/Domain/Activity/Route/Match/FindRouteMatches/FindRouteMatchesQueryHandler.php` | Candidate filter + scoring (constants below) |
| `src/Application/Import/CalculateActivityMetrics/Pipeline/CalculateActivityRouteSignatures.php` | Signatures computed for every imported activity at import time |
| `templates/html/activity/_route-matches.html.twig` | UI: collapsible section with count badge, Fastest/Recent/Pace sort, rank + name + date + time + distance + pace rows |
| `tests/Domain/Activity/Route/Match/FindRouteMatches/FindRouteMatchesQueryHandlerTest.php`, `tests/Domain/Geography/Grid/RouteGridTest.php` | Test vectors (reused in our tests) |

Dreeve matching algorithm, exactly as implemented there:

1. Signature per activity: sanitize polyline, densify to ≤ `0.0005°` steps (max 25 000 points),
   collect the set of 100 m-grid cell keys the route passes through, plus 7 waypoints at `n/8`
   arc-length fractions (E5 ints), plus a checksum of params + polyline.
2. Match query for a subject: candidates must have the same activity type and world type (real vs
   virtual), distance within `[d*0.9, d/0.9]`, `cellCount >= 10` and within
   `[subject*0.75, subject/0.75]`; then cell-set intersection `>= 0.75 * max(cellCount_a, cellCount_b)`;
   then max waypoint drift `<= min(0.10 * min(distance), 2000 m)`.
3. Results ordered by moving time (fastest first), plus `recencyRank` and `speedRank` for UI
   re-sorting (Dreeve issue #2983).

## Current state in Too Many Watts (verified in source)

- `src/db.js:551`: `await idb.start(accountDatabase(), 3, ['session', 'workouts', 'activity']);`
  — main IDB `store` (name prefixed by account scope, see `src/storage/account.js`), version 3.
  Migrations are explicit named entries in `src/storage/migrations.js` (`mainDatabaseMigrations`,
  applied by `runMainDatabaseMigrations` when `oldVersion < version <= newVersion`; `createStore`
  is a no-op with a console.warn if the store exists).
- `src/storage/idb.js` checked helpers: `getChecked`, `getAllChecked`, `putChecked`,
  `putManyChecked`, `removeChecked` (plus non-checked variants). Store keyPath is `id`.
- `src/storage/backup.js:40` opens the main DB with hardcoded version `3` — **must be bumped to 4**
  with the schema change, otherwise backup/restore throws `VersionError`. Backup v2 covers only
  `workouts` + `activity` stores, coaching, calendar, allowlisted settings; API keys are excluded.
- `src/storage/erase.js:46` deletes the whole `accountDatabase()` by name, so a new store inside it
  is erased automatically.
- `src/models/intervals.js`: `request(path, {query, body, method, connection})` sends
  `Authorization: Basic base64(API_KEY:...)`, `credentials: 'omit'`, 25 s timeout, translates
  401/403/429 into user-facing errors and attaches `error.status`. `activityData(activityId)`
  (takes the **provider** id) fetches `/activity/{id}/streams.json?types=watts,heartrate,cadence,time`
  and `/activity/{id}/map` (returns `map.latlngs`; validated ≤ 200 000 points, |lat| ≤ 90,
  |lon| ≤ 180, nulls allowed in streams and filtered from latlngs) via a local `optional()` helper
  that turns 400/404 into `null`. Result is cached only in the session `activityDataCache` Map in
  `src/platform/ui.js` (~line 211, cleared at ~1108).
- `sync(service, onProgress)` imports history in 30-day batches (`cursor` … `through`), per item:
  `intervalsActivity(item, now)` → `normalizeActivity` → reuse previous profiles when
  `previous.details?.analyzed` is unchanged, else if `item.stream_types` includes
  `watts`/`heartrate` fetch `streams.json?types=watts,heartrate` for 120-bucket `compactProfile`s.
  Progress is checkpointed per batch via `saveProgress()` with a competing-tab guard
  (`checkConnection()`). Normalized ids: `intervals:<providerId>` (or the legacy local uuid for
  `too-many-watts:` external ids); `externalId` keeps the provider id.
- Activity metadata for matching comes from Coach history: `coachingData().data.activities`
  (`src/coaching/service.js`) — fields include `id, name, start, day, sport, activityType, indoor,
  distance` (metres), `duration`/`movingTime` (seconds), `averagePower`, `averageHeartRate`,
  `details.averageSpeed` (m/s) — plus local recordings in `db.activity` (summaries only).
- UI surfaces: history rows `historyActivityRow` in `src/platform/activities.js` (~line 239,
  with `data-load-activity="${externalId}"` button + `.activity-stream-panel` in the row) and
  calendar entries `renderEntry`/`activityActions` in `src/views/training-calendar.js` (~line 559,
  614). The `data-load-activity` click handler is in `src/platform/ui.js` (~line 1575): toggles the
  panel, loads via `intervals.activityData`, `setHTML(panel, renderActivityStreamData(data))`.
  Route sketch: `renderActivityRoute` (`src/platform/activities.js:296`) — hand-projected SVG,
  viewBox 320×140. Styles: `src/css/platform.css:193-195`, theme overrides `src/css/cyberpunk.css:667-671`.
- Calendar day selection: `training-calendar.js:951` — clicks on any `[data-date]` inside the
  calendar element set `this.selectedDate` and re-render. So a "Similar efforts" row rendered
  inside the calendar can navigate days with a plain `data-date="YYYY-MM-DD"` button; no new xf
  event is needed.
- Events contract (`src/state/events.js`, enforced by `test/state/events.test.js`): all new
  `xf.dispatch/sub/reg` literals must be registered first. **This plan needs no new xf events** —
  everything rides the existing delegated `data-*` click pattern in `ui.js`.
- Tests: Jest + jsdom, `fake-indexeddb` for storage (`test/storage/idb.test.js` sets
  `window.indexedDB = indexedDB` from `fake-indexeddb`); intervals tests fake `global.fetch`
  (`test/models/intervals.test.js`). Coverage floors in `scripts/coverage-ratchet.json` ratchet
  upward only; run `npm run test:coverage` + `npm run check:ratchet` at the end. After adding
  `src/` modules run `node scripts/module-map.mjs --update-doc` to refresh `doc/module-map.md`.
- Units (standards): activity distance is metres, durations seconds, `details.averageSpeed` m/s.
  Missing values stay unavailable — never zero.

## Maps

Maps are **not** integrated in Too Many Watts today, and this plan does not add a tile map:

- Current: the "Route & data" panel draws the GPS route as a hand-projected SVG path — no map
  library, no tile requests; the only network calls in the app go to the user-configured
  Intervals.icu connection (see `src/privacy.html`).
- Dreeve does have real maps: Leaflet 1.9.4 on the activity page. Base tiles are **not** proxied —
  the browser calls `L.tileLayer(url)` straight against the configured URL(s), default
  `https://tile.openstreetmap.org/{z}/{x}/{y}.png` (`public/js/features/maps/leaflet-map.js`,
  `MapsSettings`), while route geometry is served by Dreeve itself as cache-tagged JSON from
  `/api/internal/activities/{id}/polylines` and drawn as `L.polyline`; heatmap/explorer layers are
  Dreeve-generated raster tiles from its own `/api/internal/...` endpoints.
- Plan: the "Similar efforts" section renders matched routes as overlaid SVG paths on the current
  activity's existing route sketch (same equirectangular projection, one path per match, current
  activity highlighted) — all from locally synced latlngs, still zero external requests. A
  Leaflet/OSM-tile map like Dreeve's would be the app's first third-party tile request (Dreeve has
  no proxy to copy); if wanted later, add it as an opt-in, default-off settings toggle and document
  the new external request in `src/privacy.html`.

## Design decisions (locked in)

| Decision | Choice | Why |
|---|---|---|
| Feature label | "Similar efforts" | User request; matches Dreeve's effort vocabulary |
| Storage | One new object store `activity-data` in the main `store` DB, keyPath `id` = normalized activity id, schema version 4 | One migration, one eviction policy; coaching JSON blob stays small |
| What is persisted per activity | Packed full streams (time/watts/heartrate/cadence), packed GPS route, derived route signature | Source of truth stays the provider; store is a derived cache rebuilt on re-sync |
| Backup | Backup v2 unchanged; `activity-data` excluded (derived). `backup.js` open version bumped 3→4 | API keys aren't backed up either, so restore is always followed by reconnect + re-sync from `connection.oldest`, which rebuilds the store |
| Matching scope | Same `sport` category + same `indoor` flag (replaces Dreeve's activityType + worldType); GPS activities only | Our history stores broad sport (`sportForType`) and an `indoor` boolean; local indoor rides have no GPS and simply never match |
| Input to signature | Raw `latlngs` from `/map` (not an encoded polyline) | That is what Intervals.icu returns; checksum hashes quantized latlngs |
| Maps | SVG overlay only, no tiles (see Maps) | Preserves local/offline posture |

## Data schema

`activity-data` record (all binary fields base64 of packed typed arrays; helpers
`packTypedArray`/`unpackTypedArray` in `src/storage/activity-data.js`, chunking like `base64()` in
`src/storage/backup.js`):

```js
{
  id: 'intervals:12345',            // normalized activity id (store key)
  externalId: '12345',              // provider id used in /activity/{id}/... URLs
  analyzed: 1732000000,             // provider analyzed flag, to skip unchanged re-fetches
  start: '2026-11-19T07:00:00Z',
  bytes: 123456,                    // decoded byte size, for the eviction budget
  streams: {                        // each optional; sentinel = null (watts: -1, hr/cadence: 255)
    time:     '…b64 Uint32Array…',  // seconds since start
    watts:    '…b64 Int16Array…',   // clamp 0..3000, -1 = null
    heartrate:'…b64 Uint8Array…',   // 0..254, 255 = null
    cadence:  '…b64 Uint8Array…',   // 0..254, 255 = null
  },
  route: { latlngs: '…b64 Int32Array…', count: 18000 },  // interleaved latE7, lonE7, nulls dropped
  signature: { checksum, cellCount, cells: '…b64 Int32Array…', waypoints: '…b64 Int32Array…' }, // optional
}
```

Quantization: lat/lon × 1e7 rounded (fits Int32: 180e7 = 1.8e9 < 2^31). Route capped at 50 000
points (stride if more); signature densify caps at 25 000 anyway. Validation on ingest reuses the
`activityData()` bounds (≤ 200 000 samples/points, |lat| ≤ 90, |lon| ≤ 180, finite numbers or null).
Budgets: `MAX_RECORD_BYTES = 512 * 1024` decoded, `TOTAL_BUDGET_BYTES = 100 * 1024 * 1024`;
`evictActivityData()` evicts oldest-first by `start` (via `getAllChecked` + `removeChecked`) and runs
after each sync batch and after each put.

## Task checklist (in order)

### 1. Pure matcher — `src/activity/route-signature.js` + `test/activity/route-signature.test.js`

- Copy the algorithm from [reference-implementation.mjs](reference-implementation.mjs) (drop the
  self-test `process.exit` block, keep the functions exported, add the repo-style module header
  comment). Exports: `GRID` (constants exactly: `GRID_SIZE: 100`, `DENSIFY_STEP_IN_DEGREES: 0.0005`,
  `DENSIFY_MAX_COORDINATES: 25000`, `THRESHOLD: 0.75`, `MIN_CELL_COUNT: 10`,
  `MAX_DISTANCE_RATIO: 0.9`, `WAYPOINT_COUNT: 7`, `MAX_WAYPOINT_DRIFT_RATIO: 0.10`,
  `MAX_WAYPOINT_DRIFT_IN_METER: 2000`), `haversineDistance`, `sanitize`, `densify`, `cellsFor`,
  `waypointsFor`, `checksumFor`, `signatureFor`, `maxWaypointDriftMeters`, `findRouteMatches`.
  `findRouteMatches(subject, candidates)` takes `{signature, activity}` pairs where `activity` has
  `{id, name, sport, indoor, distance (m), movingTime (s), averageSpeed (m/s), start}` and returns
  matches fastest-first with `{rank, recencyRank, speedRank, isCurrentActivity}`.
- Test file mirrors the reference self-test cases (synthetic 10 km route helper): signature shape
  (cellCount ≥ 10, 14 waypoint ints, checksum stable + route-sensitive), densify cap, sanitize
  (drops |lat| > 90, wraps lon), same-route ranking + `isCurrentActivity`, rejections (other route /
  other sport / indoor / distance 20 km / mirrored / 4 km detour / cellCount 3), 450 m detour still
  matches, distance band (9.5 km in, 8.9 km out), recency/speed ranks independent of time rank.
- Verify: `npm test -- --runInBand test/activity/route-signature.test.js`.

### 2. Storage — schema v4 + `src/storage/activity-data.js` + tests

- `src/storage/migrations.js`: append
  `{version: 4, name: 'add-activity-data-store', apply({createStore}) { createStore('activity-data'); }}`.
- `src/db.js:551`: change to `await idb.start(accountDatabase(), 4, ['session', 'workouts', 'activity']);`
  and update the `// IndexedDB Schema Version 3` comment. Keep the store list unchanged so fresh
  installs don't double-create via v1 (v4 creates `activity-data` on both fresh installs and upgrades).
- `src/storage/backup.js:40`: bump `indexedDB.open(accountDatabase(), 3)` → `4`; keep the
  `['workouts', 'activity']` store check (deliberately not `activity-data`).
- New `src/storage/activity-data.js`: `packTypedArray`/`unpackTypedArray`, `encodeRecord(raw)`
  (raw streams/route from `activityData`-style validation → packed record incl. `bytes`),
  `decodeRecord(record)` (→ `{streams, map: {latlngs}}` shape used by `renderActivityStreamData`),
  `getActivityData(id)`, `getAllActivityData()`, `putActivityData(record)` (put + evict),
  `evictActivityData()`, constants `MAX_RECORD_BYTES`, `TOTAL_BUDGET_BYTES`, `MAX_ROUTE_POINTS = 50000`.
- Tests `test/storage/activity-data.test.js` (fake-indexeddb): pack/unpack round-trip incl.
  sentinels → null; encode/decode shape; eviction order and budget; `idb.start(..., 4, ...)` creates
  the store. Update version references in `test/storage/erase.test.js`, `test/storage/idb.test.js`,
  `test/server/backup.test.js` (3 → 4) and assert backup excludes `activity-data`.
- Verify: `npm test -- --runInBand test/storage test/server/backup.test.js`.

### 3. Full-activity sync — `src/models/intervals.js` + tests

- Hoist the `optional()` 400/404 helper from `activityData` to module scope so `sync()` can use it.
- In `sync()`'s per-item loop (after `normalizeActivity`, around line 300-325): collect items needing
  full data into a `pendingFull` array — an item needs it when there is no stored record with the
  same `analyzed` flag. After the loop, process `pendingFull` in chunks of 4 (`Promise.all`) via a
  new `syncFullActivity(item, activity)`:
  1. `types` = `['time','watts','heartrate','cadence']` ∩ `item.stream_types`; if non-empty, fetch
     `/activity/{id}/streams.json?types=…` (400/404 → skip streams); validate exactly like
     `activityData` does today.
  2. If `item.stream_types` includes `latlng`, fetch `/activity/{id}/map` via `optional()`; validate
     `latlngs` as today (≤ 200 000, bounds, drop nulls, stride to ≤ 50 000).
  3. Compute `signatureFor(latlngs)` when a route exists; `encodeRecord(...)`; `putActivityData`.
  4. Derive `activity.powerProfile`/`heartRateProfile` via the existing `compactProfile()` from the
     **stored** full streams (replaces the current separate `watts,heartrate`-only fetch branch);
     keep `maximumPower` derivation as-is. Failures of the full-data fetch: `console.warn` +
     append to `connection.skipped` (same as invalid items), never throw — the summary sync must
     complete regardless.
- `activityData(activityId)` becomes read-through: resolve the normalized id from Coach history
  (`coachingData().data.activities.find(a => a.externalId === String(activityId))?.id`), try
  `getActivityData(normalizedId)`; on a hit with streams, `decodeRecord` and return
  `{streams, map}` (skipping the network); on a miss, fetch as today, then `putActivityData` and
  return. Session `activityDataCache` in `ui.js` stays as L1.
- Tests in `test/models/intervals.test.js` (fake `global.fetch` pattern already there): sync stores
  packed streams + route for `stream_types` activities; skips re-fetch when `analyzed` unchanged;
  400 on `/map` → record stored without route; 429 → error surfaces, batch still completes;
  compact profiles derived from stored streams; `activityData` hits the store before any fetch
  (assert `fetch` not called).
- Verify: `npm test -- --runInBand test/models/intervals.test.js`.

### 4. Matching + UI — `src/platform/similar-activities.js`, `ui.js`, views, CSS + tests

- `src/platform/similar-activities.js`:
  - `async function loadSimilarEfforts(activity)` — `getActivityData(activity.id)`; if no signature
    but a route exists, compute + persist; if no record and `activity.source === 'intervals'`,
    fetch via `intervals.activityData(activity.externalId)`, store, compute. Then
    `getAllActivityData()`, build candidates from records with a signature, join metadata from
    `coachingData().data.activities` + `db.activity` (local summaries) by id, call
    `findRouteMatches({signature, activity}, candidates)`. Returns `{matches, reason}` where
    `reason` is `'no-route' | 'no-matches' | null`.
  - `renderSimilarEfforts(activity, result)` — `html` tagged template mirroring Dreeve's
    `_route-matches.html.twig`:
    ```
    <section class="similar-efforts" data-sort="rank">
      <header><h3>Similar efforts</h3><span class="similar-efforts--count">N</span>
        <div class="similar-efforts--sort" role="group" aria-label="Sort">
          <button data-similar-sort="rank" aria-pressed="true">Fastest</button>
          <button data-similar-sort="date" aria-pressed="false">Recent</button>
          <button data-similar-sort="speed" aria-pressed="false">Pace|Speed</button>  <!-- Pace for running/walking/hiking -->
        </div></header>
      <ul> per match: <li style="--r:1;--d:2;--s:3" class="is-current?">
        <span class="similar-efforts--rank">1</span>
        <button data-goto-activity="id" data-date="YYYY-MM-DD">name</button>  <!-- current activity: plain span -->
        <time>start date</time><span>moving time</span><span>distance km</span><span>pace/speed</span>
      </li></ul>
    </section>
    ```
    Sorting without re-render (Dreeve's CSS trick): `ul` is `display:flex; flex-direction:column`;
    rows carry `--r/--d/--s`; CSS `.similar-efforts[data-sort="date"] li { order: var(--d); }` etc.
    Empty states: `no-route` → "No GPS route was recorded for this activity, so there are no similar efforts.";
    `no-matches` → "No similar efforts yet — ride the same route again."
  - Route overlay: extend `renderActivityRoute` usage — in the similar-efforts panel, render the
    current activity's route SVG with one extra `<path>` per matched route (reuse the same
    projection code; factor it into a shared helper in `src/platform/activities.js`).
- Buttons/panels: add `<button class="secondary" data-load-similar="${activity.id}" aria-expanded="false">Similar efforts</button>`
  next to the existing `data-load-activity` button in `historyActivityRow`
  (`src/platform/activities.js:244`) and in `activityActions` (`src/views/training-calendar.js:614`),
  shown when `connected && intervalsId` (intervals-sourced rows); add `<div class="activity-similar-panel" hidden></div>`
  next to `.activity-stream-panel` in both places.
- `src/platform/ui.js` (~line 1575, next to the `data-load-activity` handler): delegated handler for
  `[data-load-similar]` — toggle panel, `loadSimilarEfforts(activity)`, `setHTML(panel, renderSimilarEfforts(...))`,
  `aria-expanded`. Handle `[data-similar-sort]` clicks (set `data-sort` on the section + `aria-pressed`).
  Handle `[data-goto-activity]`: inside the calendar it also carries `data-date`, so the calendar's own
  `[data-date]` handler navigates; in the history list, scroll to the row containing
  `[data-load-similar="<id>"]` and open its panel. No new xf event names.
- CSS: add `.similar-efforts` styles in `src/css/platform.css` next to `.activity-stream-panel`
  (line ~193); theme overrides in `src/css/cyberpunk.css` next to line 667. Mobile breakpoint
  `innerWidth <= 700`: rows wrap (flex-wrap), matching existing patterns.
- Tests: `test/platform/similar-activities.test.js` — `loadSimilarEfforts` with seeded fake-idb
  records + stubbed coaching data; `renderSimilarEfforts` asserts count badge, sort buttons, current
  activity flagged and not a button, explicit empty-state texts, and that a name containing
  `<script>` renders as text. Extend `test/views/training-calendar.test.js` and
  `test/platform/activities.test.js`: button + panel render for connected intervals rows only.
- Verify: `npm test -- --runInBand test/platform test/views`.

### 5. Docs + module map

- `doc/intervals-guide.md`: sync now downloads and stores full streams + GPS route per activity
  (budgets, eviction, 400/404 tolerance, `activityData` read-through); backup semantics unchanged.
- `node scripts/module-map.mjs --update-doc` to refresh `doc/module-map.md`; update
  `doc/code-guide.md` if it lists modules; add the new files to the "Training calendar and activity
  history" row in `AGENTS.md`.

### 6. Full verification

- `npm test -- --runInBand` (whole suite), `npm run test:coverage` + `npm run check:ratchet`
  (global floors 68/68/65/69; ratchet floors only go up — add floors for new files if coverage is
  high), `npm run build`, `node scripts/check-internal-links.mjs`, and `npm run check`.

## Options considered

| # | Option | Trade-offs |
|---|---|---|
| A | Full-activity sync + signature matching on top (this plan) | Offline after one sync; costs a new store with budgets and extra provider requests during sync. **Recommended.** |
| B | Signatures only during sync (fetch `/map`, store just the signature) | Much smaller storage, but routes/streams stay online-only. Fallback if the storage budget is a concern. |
| C | Match on sport + distance ±10% + duration only (no GPS) | No new data, but misleading — not what Dreeve does. Rejected. |
| D | Port Dreeve issue #2597's comparison graph/groups, or a Leaflet tile map | Optional later phase; phase 1 makes streams local, so the overlay graph is cheap afterwards. Tile maps would add the app's first third-party requests. |

## Invariants and risks

- **Privacy/browser-only**: everything stays on-device; the only network use is the existing
  Intervals.icu connection, now also fetching streams + `/map` during sync for activities that
  advertise the relevant `stream_types`.
- **Unavailable vs empty**: no route / no matches render explicit text; missing distance/speed on a
  candidate excludes it, never zero; a failed or disconnected provider never wipes stored data.
- **Provider limits**: sync stays in 30-day batches with progress; full-data fetches are pooled
  (≤ 4 in flight), 400/404-tolerant, 429 surfaced as an error; skipped records are counted.
- **Storage**: one new store, version 4 named migration; packed binary fields; per-record 512 KB
  and total 100 MB budgets with oldest-first eviction; erase covers it automatically (whole-DB
  delete); backup v2 unchanged (derived cache, rebuilt on re-sync).
- **Size estimate**: 5 h ride at 1 Hz ≈ 18 k samples ≈ ~90 KB packed streams + ≤ 200 KB capped route.
- **Security/standards**: `html` tagged templates + `setHTML` only (no `innerHTML`), provider names
  escaped as text, Trusted Types/CSP tests (`test/platform/trusted-types.test.js`,
  `html-sinks.test.js`) stay green, mobile breakpoint respected, no new xf event literals.

## Status

Proposed. Not wired into `src/` — per the proposals convention this folder stays inert until
accepted. First implementing change: task 1 (`src/activity/route-signature.js` +
`test/activity/route-signature.test.js`, taken from
[reference-implementation.mjs](reference-implementation.mjs)).
