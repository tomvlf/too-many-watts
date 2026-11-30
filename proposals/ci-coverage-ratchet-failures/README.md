# CI builds failing on the coverage ratchet (Publish Docker image workflow)

Status: fixed on master (2026-11-30) — option 1 applied: focused tests added to
`test/coaching/service.test.js` raised `src/coaching/service.js` from 94.15% to 97.49%
(floor 95%); `npm run test:coverage && npm run check:ratchet` now passes. The CodeQL
alert in `src/views/interactive-map.js` (option 3) is still open.

## Context

Several recent GitHub Actions runs of the `Publish Docker image` workflow
(`.github/workflows/publish-image.yml`) failed:

| Run | Ref / event | Commit | Result |
|---|---|---|---|
| #169 | PR #42 `feat/optional-leaflet-map` | d032b96 | failed |
| #170 | push to master (merge PR #42) | c30c64a | failed |
| #171 | PR #43 `feat/continuous-plan-recalculation` | 2affd18 | failed |
| #172 | push to master (merge PR #43) | 7f7e708 | failed |

Earlier failures (#148, #151, #153, #155–#158, Nov 29) were superseded by later
green runs (#159–#168) and are historical.

## Root cause

The `quality` job fails at the step **"Check per-file coverage ratchet"**
(`npm run check:ratchet`, exit code 1 — confirmed by the run annotation on
commit c30c64a's checks page). `scripts/check-coverage-ratchet.mjs` compares
per-file line coverage from `coverage/lcov.info` (written by the preceding
`npm run test:coverage` step) against the floors in
`scripts/coverage-ratchet.json`.

Reproduced locally in clean worktrees (`npm ci --ignore-scripts` then
`npm run test:coverage` + `npm run check:ratchet`):

- At c30c64a (after PR #42): `src/platform/ui.js` **77.99% vs floor 78%** —
  BELOW FLOOR. PR #42 added ~14 untested lines to `ui.js` (maps settings rows
  + `ui:maps-settings-set` dispatch handler).
- At 7f7e708 (current master, after PR #43): **three files below floor**:
  `src/db.js` 52.42% vs 56%, `src/platform/ui.js` 76.34% vs 78%,
  `src/coaching/service.js` 93.79% vs 95%. (Local run also had unrelated
  environment-caused test timeouts; the CI annotation confirms the ratchet
  step itself is what exits 1.)

Secondary, PR-only failure: on PR #42 the CodeQL code-scanning check also
failed with a **High** alert — "Incomplete URL substring sanitization" at
`src/views/interactive-map.js:39` (`host.endsWith('openstreetmap.org')`
matches e.g. `evilopenstreetmap.org`). GitHub's suggested changeset: compare
`hostname === 'openstreetmap.org' || hostname.endsWith('.openstreetmap.org')`.

## Fix options

1. **Add tests (recommended).** Cover the newly added, untested lines in the
   floored files until each is back above its floor: the maps-settings UI
   wiring in `src/platform/ui.js`, the `maps` model event/restore paths in
   `src/db.js`, and the recalculation logic in `src/coaching/service.js`.
   This is the only fix the ratchet script itself sanctions: "Add tests or
   raise coverage; do not lower the floors."
2. **Move code out of the floored files.** E.g. move the maps-settings
   rendering/handling from `src/platform/ui.js` into the new
   `src/views/interactive-map.js` (not in the ratchet list), shrinking
   `ui.js`'s denominator. Works, but fragments settings UI ownership and only
   helps `ui.js`, not `db.js`/`service.js`.
3. **Fix the CodeQL alert** in `src/views/interactive-map.js`
   `attributionForTileUrl()` using exact-host/subdomain matching (removes the
   PR-only check failure).
4. **Not acceptable:** lowering floors in `scripts/coverage-ratchet.json` or
   skipping/weakening the `check:ratchet` step — floors only ratchet upward
   per the file's own contract and `AGENTS.md`.

## Recommendation

Option 1 + option 3: add focused Jest tests for the new `ui.js`/`db.js`/
`service.js` code paths (the in-flight `feat/continuous-plan-recalculation`
work touches exactly these files, so coordinate with that branch), and apply
the exact-hostname fix in `interactive-map.js` to clear the CodeQL High alert.
Note: runs #171/#172 fail on master *and* PR because PR #43's tree still
contains PR #42's `ui.js` regression; fixing all three floored files in one
change clears all four red runs.

## Evidence artifacts

- Actions list: https://github.com/tomvlf/too-many-watts/actions (runs #169–#172 failed)
- Commit checks c30c64a: quality job failed, annotation "Check per-file coverage ratchet — exit code 1"
- Commit checks d032b96 (PR #42): CodeQL High annotation on `src/views/interactive-map.js:39`
- Local repro commands (from a `git worktree` at the respective SHA):
  `npm ci --ignore-scripts --no-audit --no-fund && npm run test:coverage && npm run check:ratchet`
