# CI builds failing on the coverage ratchet (Publish Docker image workflow)

Status: fixed on master (2026-11-30) — option 1 applied: focused tests added to
`test/coaching/service.test.js` raised `src/coaching/service.js` from 94.15% to 97.49%
(floor 95%); `npm run test:coverage && npm run check:ratchet` now passes. The CodeQL
alert in `src/views/interactive-map.js` (option 3) is still open.

## Context

GitHub Actions runs of the `Publish Docker image` workflow
(`.github/workflows/publish-image.yml`) that failed:

| Run | Ref / event | Commit | Result |
|---|---|---|---|
| #169 | PR #42 `feat/optional-leaflet-map` | d032b96 | failed |
| #170 | push to master (merge PR #42) | c30c64a | failed |
| #171 | PR #43 `feat/continuous-plan-recalculation` | 2affd18 | failed |
| #172 | push to master (merge PR #43) | 7f7e708 | failed |
| #173 | PR #44 `feat/continuous-plan-recalculation` | 49a215d | failed |
| #174 | push to master (merge PR #44) | 4a6e41f | failed |

Earlier failures (#148, #151, #153, #155–#158, Nov 29) were superseded by later
green runs (#159–#168) and are historical. PR #44 shows "6 of 7 checks passed".

## Root cause

The `quality` job fails at the step **"Check per-file coverage ratchet"**
(`npm run check:ratchet`, exit code 1 — confirmed by the run annotation on
commit c30c64a's checks page). `scripts/check-coverage-ratchet.mjs` compares
per-file line coverage from `coverage/lcov.info` (written by the preceding
`npm run test:coverage` step) against the floors in
`scripts/coverage-ratchet.json`. The `codeql` job itself succeeds; lint, e2e
and secret-scan are green.

Reproduced locally in a clean `git worktree` (`npm ci --ignore-scripts`,
`npx jest --coverage`, `npm run check:ratchet`):

- At c30c64a (after PR #42): `src/platform/ui.js` **77.99% vs floor 78%** —
  BELOW FLOOR (PR #42 added ~14 untested lines to `ui.js`: maps settings rows
  + `ui:maps-settings-set` dispatch handler).
- At 7f7e708 (after PR #43): `src/db.js` 52.42% (<56%),
  `src/platform/ui.js` 76.34% (<78%), `src/coaching/service.js` 93.79% (<95%).
- At 4a6e41f (current master, after PR #44): `src/db.js` 56.78% (ok),
  `src/platform/ui.js` 78.02% (ok, but borderline — a run with flaky local
  test timeouts measured 77.58%), `src/coaching/service.js` **94.15% vs floor
  95% — still BELOW FLOOR**. This is the remaining blocker for runs #173/#174.

Secondary, PR-only issue: the CodeQL code-scanning **High** alert "Incomplete
URL substring sanitization" at `src/views/interactive-map.js`
`attributionForTileUrl()` (`host.endsWith('openstreetmap.org')` also matches
`evilopenstreetmap.org`) is still present at master — PR #44 rewrote
`isValidTileLayerUrl()` to same-origin-only but left this line unchanged.

## Fix options

1. **Add tests (recommended).** Cover the newly added, untested lines in the
   floored files until each is back above its floor. After PR #44 only
   `src/coaching/service.js` remains below its floor: 338/359 lines covered
   (94.15%, floor 95%), uncovered lines 33, 50, 116, 211-212, 320, 338, 346,
   394, 404, 491, 607-611, 625, 660-661, 663, 684, 711 — mostly error-throw
   branches and plan-revision push paths of the new continuous-replan code;
   covering any 4+ of them clears 95%. Also add 1-2 tests for the
   `ui.js` maps-settings handler for margin (currently 78.02% vs floor 78%).
   This is the only fix the ratchet script itself sanctions: "Add tests or
   raise coverage; do not lower the floors."
2. **Move code out of the floored files.** E.g. move maps-settings UI wiring
   from `src/platform/ui.js` into `src/views/interactive-map.js` (not floored).
   Works, but fragments settings UI ownership; does not help `service.js`.
3. **Fix the CodeQL alert** in `src/views/interactive-map.js`
   `attributionForTileUrl()` using exact-host/subdomain matching
   (`hostname === 'openstreetmap.org' || hostname.endsWith('.openstreetmap.org')`).
4. **Not acceptable:** lowering floors in `scripts/coverage-ratchet.json` or
   skipping/weakening the `check:ratchet` step — floors only ratchet upward
   per the file's own contract and `AGENTS.md`.

## Recommendation (updated after recheck)

- Add focused Jest tests for the uncovered `src/coaching/service.js` branches
  listed above (this alone should turn runs #173/#174 green, since `db.js` and
  `ui.js` are back above their floors after PR #44).
- Add a small margin of coverage for `src/platform/ui.js` maps-settings code
  (borderline at 78.02%).
- Apply the exact-hostname fix in `interactive-map.js` to clear the CodeQL
  High alert on PRs.

## Evidence artifacts

- Actions list: https://github.com/tomvlf/too-many-watts/actions (runs #169–#174 failed)
- Commit checks c30c64a: quality job failed, annotation "Check per-file coverage ratchet — exit code 1"
- Commit checks d032b96 (PR #42): CodeQL High annotation on `src/views/interactive-map.js`
- PR #44: "6 of 7 checks passed"; codeql job succeeded on 4a6e41f
- Local repro commands (from a `git worktree` at the respective SHA):
  `npm ci --ignore-scripts --no-audit --no-fund && npx jest --coverage && npm run check:ratchet`
