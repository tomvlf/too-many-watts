# Process & Data Tooling Review: Cyclotron vs Too Many Watts

Reviewer report (2026-12-06). Cyclotron clone at /tmp/cyclotron; TMW at
the repository root.

## 1. FIT encode/decode

**Cyclotron** (`packages/core/src/fit/`, 394 lines) wraps the official
`@garmin/fitsdk`: `activity.ts` (206) encodes records/laps/timer events,
`decode.ts` (99) turns any maker's FIT into 1 Hz samples (enhanced-field
fallbacks, semicircle→degrees, lap→segment mapping, duplicate-second skip,
timezone from `localTimestamp`), and `device.ts` (89) is a genuinely clever
trick: rewriting its own files as an "Edge 830" with a fresh serial plus
estimated training-effect fields so Garmin Connect counts the training
load. Tests are round-trips through the SDK decoder (`fit-decode.test.ts`
58 lines, `fit-device.test.ts` 95 lines) — small but strong.

**TMW** (`src/fit/`, 13 files, ~12,000 lines incl. ~10,000 lines of
generated profiles) is a full hand-written codec: binary encode *and*
decode, course import (`local-course.js`), HRV records, developer fields.
Tests (`test/fit/`, 461 lines) assert byte-exact sizes, header CRC, file
CRC, encode/decode idempotence, and decode of a frozen legacy byte fixture
predating current layouts.

**Verdict:** TMW is far more complete (courses, HRV, developer fields)
with byte-level tests Cyclotron can't match; Cyclotron is more *provably
correct* (Garmin's own SDK as oracle) and 30x smaller to maintain. TMW
wins completeness and test rigor; Cyclotron wins testability and
maintenance risk.

## 2. Data persistence

**Cyclotron** (`db.ts` 192, `rides.ts` 378, `data.ts` 157, `prefs.ts` 21):
SQLite via Node's built-in `node:sqlite` (no native rebuild for Electron),
numbered migration array applied transactionally with
`pragma user_version`, WAL + foreign keys, `ride_samples` `without rowid`,
`prefs.ts` whitelists keys by regex and caps value size. Backup is
`vacuum into` a snapshot with `workouts.json` embedded and secrets
stripped (`SECRET_KEYS`).

**TMW** (`src/db.js` 644, `src/storage/` ~2,850): IndexedDB with *named,
frozen* migrations (`migrations.js`), a single-source `MAIN_DB_VERSION`,
and a documented VersionError pitfall. `backup.js` (385) exports versioned
JSON with deliberate credential exclusion and — notably —
hostile-backup guards (record/byte budgets, per-field validation) before
restore.

**Verdict:** Cyclotron has the stronger substrate for analysis (relational
schema, aggregates in `analytics.ts`, atomic SQLite snapshots). TMW's
migrations are more reviewable and its backup/restore is the *only* one
that validates untrusted input. Split decision: schema/querying to
Cyclotron; migration reviewability and restore hardening to TMW.

## 3. External integrations

**Cyclotron** (`intervals.ts` 384, `strava.ts` 310, `garmin.ts` 405): all
tokens live in Electron main, encrypted with `safeStorage` (OS keychain),
never passed to the renderer or logged. Strava OAuth uses a temporary
local HTTP listener with each rider's *own* API app, so no secret ships
with the open-source app. Garmin sync has token-renewal margin, paging,
overlap, and own-upload dedup. Error *codes* (typed unions) let the
renderer localize.

**TMW** (`models/intervals.js` 684, `api.js` 22): one integration
(Intervals.icu), browser-direct. The API key sits in `localStorage` (with
a nice sessionStorage "session-only" option), `status()` never returns the
key, and stored-JSON parse errors avoid quoting the key. But it's
structurally exposed: any XSS steals it. No Strava/Garmin (CORS makes that
impossible without a backend).

**Verdict:** Cyclotron's design is categorically safer (secrets in a
keychain outside the render surface) and 3x the capability. TMW does the
best possible within browser constraints, and its outbox/restart-point
sync design is good.

## 4. Testing discipline

**Cyclotron**: 28 vitest files in `packages/core` — **zero test files
anywhere under `apps/`** (the renderer and the entire Electron main — db,
IPC, all three integrations — are untested). CI (`ci.yml`) runs
test/typecheck/lint/format on push+PR. No coverage gates, no e2e.

**TMW**: 155 Jest files (~1,287 tests), global coverage thresholds, a
**per-file coverage ratchet** (floors only go up, 100 % on analysis
modules), Playwright e2e (dashboard, routes, 390 px mobile),
timezone-matrix Jest runs, plus CI security jobs: actionlint, CodeQL,
gitleaks, dependency-review, weekly scheduled audit, SHA-pinned actions.
`doc/testing-strategy.md` honestly lists what the tests *don't* prove.

**Verdict:** TMW by a wide margin. Cyclotron's only structural edge is
TypeScript typechecking in CI, which TMW lacks entirely.

## 5. Docs and agent instructions

**Cyclotron**: `DESIGN.md` (519) is the best single artifact either repo
has — numbered decisions (D15-D33) *with rejected alternatives*, and code
comments cite them ("DESIGN.md D31", "E9-5"). But `CLAUDE.md` is a giant
dated status log that will rot, and `docs/reviews/` has one file.

**TMW**: layered `AGENTS.md` + 5 per-concern instruction files, agent
routing (`npm run route` scored via `routing.json`, itself guarded by
tests), 31 `proposals/` kept as measurement records, 18 `doc/` guides.

**Verdict:** TMW's system scales better for parallel/future (especially
multi-agent) development. Cyclotron's ID-cited traceability from code to
design decisions is the discipline TMW should adopt.

## 6. Release engineering

**Cyclotron**: `scripts/release.mjs` (127) bumps version, folds CHANGELOG
"Unreleased", tags; `release.yml` verifies tag≡version, creates one draft
release, builds Win/mac/Linux via a matrix with `latest*.yml` for
auto-update and optional signing secrets. **TMW**: `publish-image.yml`
doubles as full CI + `ghcr.io` image publish with security validation of
the container.

**Verdict:** Different scopes — Cyclotron solves the harder problem
(versioned 3-OS installers with auto-update) and does it cleanly; TMW's
pipeline is more security-hardened (SHA-pinned actions, CodeQL/gitleaks;
Cyclotron's CI uses floating `@v4` tags).

## (a) 3 ideas TMW should copy from Cyclotron

1. **Use the official `@garmin/fitsdk` as a test oracle** against its
   hand-rolled codec (its 7,397-line `global-type-definitions.js` is a
   silent-drift risk).
2. **A decisions log with rejected alternatives, cited by ID from code
   comments** (DESIGN.md's Dxx pattern) — TMW's proposals record *what
   was done*, not what was rejected and why.
3. **Typed error codes instead of thrown English strings**
   (`FitImportError.code`, `GarminError` codes) — keeps core logic
   translatable and testable against codes, not message text.

## (b) 3 things TMW already does better

1. **Test infrastructure**: per-file coverage ratchet, timezone matrix,
   e2e, and CI that actually runs it all — Cyclotron's entire Electron
   layer is untested.
2. **CI security hardening**: SHA-pinned actions, CodeQL, gitleaks,
   dependency-review, scheduled audits; Cyclotron's CI is a plain
   floating-tag pipeline.
3. **Restore-path validation**: TMW treats a backup file as hostile
   input with byte/record budgets; Cyclotron's restore path is far more
   trusting.

## (c) Risky things noticed

- **TMW**: Intervals.icu API key in `localStorage` — the single
  highest-value secret in the app, one XSS away from theft (CSP/Trusted
  Types mitigate but don't eliminate).
- **Cyclotron**: zero tests under `apps/` — the riskiest code (SQLite
  migrations, IPC, token handling, OAuth callback server in `strava.ts`)
  ships unverified.
- **Cyclotron**: `CLAUDE.md`'s "current status" log embeds transient state
  with hard dates; it's already stale-prone and will mislead future agents.
- **Both**: Cyclotron's installers are unsigned by default; TMW's Jest
  suite has acknowledged flaky suites under parallel load (documented in
  `testing-strategy.md`).
