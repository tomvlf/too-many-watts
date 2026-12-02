# Investigation: why Intervals.icu import often fails and which data goes missing

Status: investigation (no code changes). Date: 2026-12-07. Follow-up proposal:
`proposals/intervals-import-resilience/`.
Scope: `src/models/intervals.js`, `src/models/intervals-data.js`, `src/coaching/normalizer.js`,
`src/coaching/service.js` (`importActivities`/`advance`), `src/platform/ui.js` (`syncIntegration`),
`src/storage/activity-data.js`, `test/models/intervals.test.js`.

## Why the import often fails outright

1. **Any single request failure aborts the whole run.** `sync()` loops over 31-day batches
   (`src/models/intervals.js:370-446`). One failed batch request (network error, 25 s timeout at
   line 80, HTTP 5xx) or one failed `service.importActivities(raw)` throws out of the loop and the
   sync ends with `status: 'error'`. A 10-year import is ~118 batch requests plus per-activity
   stream/map fetches, so the probability of at least one failure is high. Progress is checkpointed
   per successful batch (`connection.nextDate`, line 434), but resume only happens on the *next*
   sync — there is no retry/backoff inside a run.

2. **Rate limiting (429) kills the run.** Full-data fetches run 4 at a time
   (`FULL_SYNC_CONCURRENCY`, line 152) and 429 is deliberately rethrown (line 424) so the batch
   aborts instead of hammering the provider. On a large history this is the most common abort.
   The user must retry manually; each retry resumes at `nextDate`.

3. **The profile gate runs before any history is imported.** `syncIntegration()`
   (`src/platform/ui.js:1248-1272`) calls `intervals.syncProfile()` first. If the Intervals.icu
   athlete has no valid `indoor_ftp`/`ftp` on a Ride/VirtualRide sportSetting, or no valid weight,
   `syncProfile` throws "Set a valid cycling FTP and body mass..." (intervals.js:324) and the
   history import never starts. `athleteToSettings` silently defaults both to 0, so a missing
   sportSetting is indistinguishable from a zero value until validation fires.

4. **Strict per-request timeout.** Every request, including `streams.json` with up to 200 000
   samples and the `/map` payload, uses `AbortSignal.timeout(25000)` (line 80). Slow connections
   fail the entire sync with the generic "could not be reached" message.

5. **Environmental guards abort mid-flight.** `checkConnection()` (line 349) throws if another tab
   changed the stored connection; the `syncing` module flag makes a second import/reconnect throw
   "already running" (line 340) — a stale open tab blocks everything. Sync only runs while the page
   is open, so closing the tab mid-import leaves `status: 'error'` until the next manual sync.

## Which activities are skipped entirely (`connection.skipped`)

- `intervalsActivity()` returns null unless the provider record has `id`, `start_date`, and a
  duration: `moving_time >= 1` else `elapsed_time >= 1` (`src/models/intervals-data.js:89-90`).
  Zero-moving-time or sub-second activities (heavily paused trainer sessions, manual entries) are
  dropped and only listed as "missing ID, start time or duration" in Settings.
- `normalizeActivity()` throws — and the activity is skipped — when `start_date` does not match
  `/T.*(?:Z|[+-]\d{2}:\d{2})$/` (normalizer.js:32-33, a zone-less timestamp fails), duration > 7
  days, or no time zone is resolvable: the activity's own `timezone` must pass `validTimeZone()`
  and otherwise the Coach profile's `timeZone` is used; if neither exists the import of that
  activity fails (normalizer.js:39).

## Which data is missing on imported activities, and why it matters

- **No full sensor data when `stream_types` is absent/empty** or lists none of
  time/watts/heartrate/cadence/latlng (intervals.js:392): `hasSensorData` is false, so no
  streams/map are ever fetched and there is no retry marker — the activity is summary-only forever.
- **Full-data fetch failures**: 400/404 on `streams.json`/`map` are swallowed (`optionalRequest`,
  line 122) and other errors are logged and recorded as skipped with a "(full data)" suffix
  (lines 424-428). The activity is still imported, but without `powerProfile`, `heartRateProfile`,
  `maximumPower`, map, or route signature.
- **Re-analysis invalidates the cache**: stored full data is reused only when the provider's
  `analyzed` flag matches (line 401). When Intervals.icu re-analyzes an activity, the stored data is
  treated as stale and refetched; if that refetch fails, the activity degrades to summary-only.
- **Downstream consequences in the Coach** (`normalizer.js`):
  - No `icu_weighted_avg_watts` and no watts stream → normalized power unavailable → intensity and
    TSS are null → `power` load metric missing (warning at line 82). Average power is deliberately
    never substituted.
  - No FTP (neither `icu_ftp` nor profile FTP) → TSS null, "FTP unavailable; power load
    unavailable" (line 83) → CTL/ATL/PMC undercount.
  - No HR stream/summary → `hrLoad` (TRIMP) null, no HR profile.
  - No latlng → no map and no route signature → "Similar efforts" can never match the ride.
  - No RPE → lower `dataLevel` (A needs power+HR streams+RPE) and null session-RPE load.
  - No `icu_joules` and no power → `workKj` null.
- **Storage failure is silent**: if `encodeActivityData`/`putActivityData` throws (e.g. record >
  512 KB), `syncFullActivityData` only `console.warn`s (lines 174-178) — the activity keeps its
  profiles for this run but nothing is cached (next sync refetches) and it is *not* listed in
  `skipped`.

## Minor observations

- The Settings "skipped" label says "missing ID, start time or duration" but the list also contains
  "(full data)" entries (ui.js:1217) — the label undersells what was skipped.
- The 25 s timeout, 4-way concurrency and no in-run retry are the main levers if import
  reliability is to be improved; the skipped/full-data gap is the main lever for completeness.
