# Storage, import and analysis review

Reviewer: storage (Apex Velo Lab clone at /tmp/apex-velo, 2026-12-08).
Counterpart files: Apex `js/velo-storage.js`, `js/velo-db.js`, `js/velo-metrics.js`,
`js/velo-power.js`, `js/velo-ftp-model.js`, `js/velo-trends.js`, `js/velo-importer.js`,
`scripts/sqlite-store.cjs`, `server.js` vs TMW `src/storage/`, `src/db.js`,
`src/analysis/`, `src/fit/`, `src/platform/activities.js`.

## Apex better

**1. Automatic verified backups with retention and restore-preview.**
Apex: `scripts/sqlite-store.cjs:387` `writeSnapshot` embeds a SHA-256 checksum
(`storageBackup:{version,checksum,reason}`), writes to a `.tmp` file, **reads it
back and verifies before renaming**; `pruneBackups()` (:496) keeps 14 recent +
first-of-day/week/month (30/12/12) + migration + last 5 pre-restore snapshots;
`scheduleBackup()` (:513) debounces auto-backups after every mutation plus a
daily check (:532); `verifySnapshot` (:423) rejects bad checksums; `backups()`
lists each with `{rides, reason, verified, corrupt}` and `server.js:1289` exposes
a read-only `/api/storage/preview`. TMW: `src/storage/backup.js:179/223/291` is
manual download/restore only — no checksum, no snapshot history, no auto-backup;
a restore also takes no safety snapshot of current data first.
**Adoption (fully in-browser):** add an IndexedDB `backups` store: after saves
(debounced) and daily, serialize the v2 backup payload, gzip via
`CompressionStream('gzip')`, hash with `crypto.subtle.digest('SHA-256')`, store
`{name, bytes, checksum, reason, at, counts}`; on read, decompress + re-hash and
flag `corrupt`; apply Apex's day/week/month retention; show a preview (counts +
verified flag) from `prepareBackupRestore` before `commitBackupRestore`, and
write a `before-restore` snapshot first. Since IDB is evictable, keep prompting
users to download — the IDB copies protect against corruption/bugs, downloads
against site-data clearing.

**2. FIT decoder: compressed-timestamp records.**
Apex `js/velo-importer.js:388` decodes compressed-timestamp data messages
(`headerByte & 0x80`, 5-bit time offset) correctly. TMW
`src/fit/record-header.js:19-20` explicitly "does not support Compressed
Timestamp Header"; `src/fit/fitjs.js:66-101` then treats such a byte as a normal
data record with the wrong local-message-type, silently misparsing many Garmin
FIT files in Strava archives. **Adoption:** port Apex's ~10-line
compressed-header branch (offset math included) into `fitjs.decode`.

**3. Power-curve robustness: null-poisoning and pauses.**
Apex `js/velo-metrics.js:99` `toOneHz` holds the last reading across
smart-recording gaps (≤10 s) so NP/MMP stay correct, and `velo-power.js:79` `mmp`
windows never span pauses (segment `starts`). TMW
`src/analysis/best-efforts.js:30-38` `slidingBest` returns **null for the whole
activity if any sample is non-finite**, while `src/models/strava-file.js:37-60`
deliberately null-fills gaps — so imported activities with any gap contribute
nothing to the power curve, and windows span pauses. **Adoption:** skip-or-hold
nulls (≤10 s hold like Apex) instead of bailing, and reset windows at detected
pauses.

**4. MMP efficiency: compute once, merge envelopes.**
Apex computes a per-ride curve once (Float64Array prefix sums,
`velo-power.js:79`) and merges cached curves via `envelope()` (:111) with
per-ride attribution. TMW `src/platform/progress-analysis.js:75` re-runs
`slidingBest` over every in-period activity's full stream on each render.
**Adoption:** cache per-activity best efforts at save/import time (like provider
`bestEfforts` summaries already are).

**5. CP model & gated FTP tracking.**
Apex `velo-power.js:213` `fitModel`: coverage checks, envelope-weighted
work-time regression, plausibility bounds, RMSE gate, explicit failure reasons;
`velo-ftp-model.js` adds a Kalman-smoothed 90-day-curve FTP history. TMW
`src/analysis/ftp.js:13` reports 0.95 × best 20-min with **no coverage/quality
gating**. **Adoption:** at minimum gate `estimateFtp` on effort quality; the
~40-line 2-parameter CP fit is pure JS and browser-ready.

**6. Crash-recovery checkpoint cadence.**
Apex `velo-storage.js:281/360` checkpoints the live ride every 5 s with
change-dedup and a visible toast on failure. TMW `src/models/models.js:1600`
checkpoints only every 60 s of elapsed time via `idb.put`, whose failure is
swallowed (`src/storage/idb.js:138` returns `[]`). **Adoption:** 5-10 s cadence +
`putChecked` + user-visible warning.

## Where TMW is equal or better — do not copy

- Strava import hardening: XXE/DOCTYPE rejection, size/point bounds, gzip
  members, honest null timeline (`strava-file.js:13-33, 37-60`) — stronger than
  Apex's regex XML scanner.
- Restore validation is two-step and bounds-checked (`backup.js:223`); dedupe by
  stable IDs is solid (`platform/activities.js:23-40`, `ride-sync.js:13`).
- Atomic multi-store writes already exist (`idb.js:216` `putManyChecked`);
  Apex's revision/operationId replay machinery solves a multi-tab-server problem
  IndexedDB doesn't have — **not applicable**.
