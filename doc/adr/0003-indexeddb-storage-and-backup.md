# 0003: IndexedDB storage layout and versioned-JSON backup invariants

Status: Accepted (retroactive record of an already-settled decision)

## Context

In a browser-only application (ADR 0001) the athlete's browser storage is the
only home for training data. The app needs durable records of rides,
workouts, full activity streams and Coach history; it needs schema changes to
be reviewable; and it needs a portable copy because the browser may evict
site data at any time. Two databases exist today: the main database `store`
(opened through `src/storage/account.js` naming) and the Coach database
`too-many-watts-coaching` in `src/coaching/storage.js`. `src/db.js` is live
page state, not a database. `src/storage/migrations.js` keeps named, frozen
migrations with a single `MAIN_DB_VERSION` constant, and `src/storage/backup.js`
exports and restores a version-2 JSON backup with deliberate exclusions and
hostile-input guards.

## Decision

Durable data lives in IndexedDB. The main database `store` holds sessions,
workouts, the recent-FIT cache, full activity data and segments; Coach state
keeps a separate database, `too-many-watts-coaching`, so coaching history
grows independently of the ride cache. Migrations are named, frozen and
reviewable, and every opener (app startup and backup restore) opens the main
database at the single `MAIN_DB_VERSION` constant. Writes whose success
matters go through the checked helpers (`putChecked`, `putManyChecked`,
`removeChecked`) so callers can distinguish success from failure.

The portable copy is a versioned JSON backup file. Export excludes
integration API keys by design and records a bounded snapshot. Restore
validates before it writes — record counts, per-field shape checks and
byte budgets bound a hand-edited or hostile file before memory is committed —
and each storage system commits on its own, so a restore can be partially
successful; the result reports what was restored instead of silently
converting a failed system into an empty success.

## Consequences

- Schema evolution is reviewable: a migration is a named object in a frozen
  list, and `MAIN_DB_VERSION` is computed from that list so it cannot drift
  from the migrations it describes.
- A second hardcoded version anywhere would break backup on upgraded
  installs with a `VersionError`; the single-constant rule prevents that.
- The separate Coach database isolates Coach history from main-database
  churn, at the cost of two open databases and a restore that must sequence
  both.
- Restore hardening is the app's only untrusted-input boundary for bulk
  data: budgets (`MAX_RECORDS`, per-activity and total byte limits) and
  per-field validators make a hostile file fail closed rather than exhaust
  memory.
- Partial restoration is real behaviour, preserved and explained rather than
  papered over: a coaching failure does not undo restored workouts.
- Data remains origin- and profile-bound; the backup file stays the only
  cross-device copy, and integration keys never travel with it.

## Alternatives considered

- **Local storage for everything.** Rejected: small string-only quotas,
  synchronous access on the main thread, and no indexed record access —
  unusable for FIT recordings and full activity streams.
- **One database for app and Coach state.** Rejected: Coach history grows
  without the seven-recording cache pressure of the main database, and
  mixing them couples two migration cadences and two failure domains into
  one restore.
- **A relational substrate (SQLite in a desktop shell, or OPFS-backed
  stores).** Rejected: no in-browser relational need justifies the
  complexity, and ADR 0001 already rules out the desktop shell; IndexedDB
  with explicit stores covers the access patterns the app actually has.
- **Opaque or binary backups.** Rejected: JSON is inspectable by the athlete
  and diffable by tooling; a binary format would obscure what the backup
  contains without improving the size problem the byte budgets already
  bound.
- **Trust restored JSON as written.** Rejected: an export is a file on
  disk that can be edited, corrupted or crafted; validation before
  writing keeps a restore from becoming an untrusted-deserialization
  problem.
