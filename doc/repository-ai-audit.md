# Repository AI Operating System Audit

## Audit Scope

This audit covered AI instructions, agents, skills, documentation, source modules, tests, package scripts, Docker/Compose/Caddy/Nginx configuration, GitHub Actions, Dependabot, secret scanning, and browser automation configuration.

No source knowledge was replaced with framework-generic guidance. Repository-specific browser, Coach, storage, protocol, security, and release behavior remains authoritative.

## Canonical Docs

This file is the canonical agent-ecosystem and audit record. [agent-system.md](agent-system.md) is
the historical migration record and [agent-ecosystem.html](agent-ecosystem.html) is a static HTML
rendering of it; do not duplicate their content here. The machine-readable entry points for
agents are the root `llms.txt`, [AGENTS.md](../AGENTS.md), and the generated
[module-map.md](module-map.md) (refresh with `npm run map:update`).

## Implemented Since This Audit

- Security sinks are lint-enforced, not only documented: `eslint.config.js` bans
  `innerHTML`/`outerHTML`/`insertAdjacentHTML`/`document.write`/`DOMParser`/`parseFromString`
  (`no-restricted-syntax`) plus `eval`/`new Function` (`no-eval`/`no-new-func`/`no-implied-eval`),
  with only `src/html.js` exempt; `test/platform/html-sinks.test.js` guards the same boundary at
  source level.
- Event names have a registry with a contract test: `src/state/events.js` groups known names and
  exports `DYNAMIC_EVENT_PATTERNS` plus the shrink-only `UNMIGRATED_EVENTS` allowlist;
  `test/state/events.test.js` fails on unregistered `xf` event literals in `src/`.
- Per-file coverage ratchet: `npm run check:ratchet` (`scripts/check-coverage-ratchet.mjs`)
  enforces floors from `scripts/coverage-ratchet.json` after `npm run test:coverage`, wired into
  `npm run check`.
- Automatic agent and skill picking: the `dispatcher` triage agent
  (`.github/agents/dispatcher.agent.md`), the machine-readable route manifest
  `.github/agents/routing.json`, the `npm run route -- "<task>"` command
  (`scripts/agent-route.mjs`), 11 domain skills under `.github/skills/` whose frontmatter
  descriptions double as auto-pick triggers, and the `test/agentic/routing.test.js` contract
  test that keeps the manifest, dispatcher, and entry-point docs in sync.

See [proposals/agentic-coding-review](../proposals/agentic-coding-review/README.md) for the
review that proposed these.

## Current Inventory

- 6 specialized agents (including the dispatcher for auto agent/skill picking)
- 19 repository skills (8 workflow skills + 11 domain skills)
- 2 shared standards plus testing, DevOps, and product standards
- 126 Jest test files (the generated `doc/module-map.md` header carries the current count)
- Full run on 2026-11-30: 1287 tests — 1273 passing, 11 skipped, 1 skipped suite; two suites (Parcel build timeout, coaching UI timeout) flaked under full parallel load and pass with `--runInBand`
- No snapshots
- 2 Playwright Chromium test files (8 tests)
- 1 hardened publish workflow
- 1 Dependabot configuration
- 1 Gitleaks configuration
- 3 Compose variants and Caddy/Nginx static hosting

## Implemented Consolidation

- `AGENTS.md` is the cross-client entry point.
- Claude, Cline, Cursor, and Copilot use pointer files instead of duplicated instructions.
- Generic agents, instructions, and prompts were removed.
- Shared standards now cover architecture/development, testing, security, DevOps, and product behavior.
- Agent definitions contain responsibilities, authority, restrictions, escalation, inputs, outputs, and reused skills.

## Duplicate and Contradictory Knowledge Resolved

- Generic architecture, clean-code, security, Docker, CI, PRD, task, Vue, and accessibility personas were consolidated by repository role.
- Task instructions no longer imply automatic commits or publishing.
- Repository color and accessibility guidance now follows the existing brand and ride theme.
- Framework-generic backend, SQL, Vue, TypeScript, and server-auth examples are excluded from the browser-only system.

## Test Coverage

Coverage from the full run on 2026-11-30:

- Statements: 78.47%
- Branches: 73.40%
- Functions: 80.01%
- Lines: 79.25%

The Jest threshold gate is set to statements 68%, branches 68%, functions 65%, and lines 69%.

### Highest-Priority Missing Tests

1. Real-browser ride start, interval, recovery, save and discard journeys.
2. Real-browser backup export, partial restore and credential exclusion.
3. Real-browser mobile/desktop resize with active ride state.
4. Malicious ZWO, FIT and backup-import scenarios.
5. Service-worker and offline update behavior in Chromium.
6. Caddy/HTTPS and Compose runtime smoke checks.
7. Re-enable practical FTMS/WCPS encoder cases and historical watch auto-start behavior only when fixtures permit meaningful assertions.

Hardware BLE/ANT+ behavior remains simulated until a real-device gate is available.

## CI/CD State

The workflow now has:

- Workflow lint
- Dependency review
- Secret scanning
- CodeQL
- Jest and coverage
- Per-file coverage ratchet on key modules (`check:ratchet`)
- Parcel build
- Internal documentation link check
- Playwright Chromium
- Docker build and Trivy
- SBOM and provenance
- Cosign signature
- Artifact SHA verification
- Post-push smoke checks
- Scheduled audits

Scheduled runs validate but do not publish.

## Security State

The browser app uses trusted HTML sinks and generated CSP. Intervals.icu credentials remain browser-side and are excluded from backup exports. Container publication uses pinned digests, non-root runtime, immutable actions, signed artifacts, and exact image promotion.

Remaining external settings (need a token with admin scope on the repo, e.g. `GH_TOKEN=...`):

- Master branch protection with required checks and code-owner review. The contexts are the
  `name:` values of the jobs in `.github/workflows/publish-image.yml` that run on pull requests
  to master; `require_code_owner_reviews=true` activates `.github/CODEOWNERS`. Re-run with
  updated contexts when jobs are added or renamed.

  ```sh
  gh api -X PUT repos/tomvlf/too-many-watts/branches/master/protection \
    -f allow_force_pushes=false -f allow_deletions=false -f enforce_admins=true \
    -f 'required_pull_request_reviews[dismiss_stale_reviews]=true' \
    -f 'required_pull_request_reviews[require_code_owner_reviews]=true' \
    -f 'required_pull_request_reviews[required_approving_review_count]=1' \
    -f 'required_status_checks[strict]=true' \
    -F 'required_status_checks[contexts][]=workflow-lint' \
    -F 'required_status_checks[contexts][]=dependency-review' \
    -F 'required_status_checks[contexts][]=secret-scan' \
    -F 'required_status_checks[contexts][]=codeql' \
    -F 'required_status_checks[contexts][]=quality' \
    -F 'required_status_checks[contexts][]=browser-e2e' \
    -F 'required_status_checks[contexts][]=container-security'
  ```

- Prune remote branches that are merged into master (unmerged work such as
  `feat/similar-efforts` is kept; `git branch -d` refuses unmerged branches):

  ```sh
  git fetch --prune origin
  git branch -r --merged master | grep -vE 'origin/(HEAD|master)$' | sed 's|^origin/||' | xargs -r -n1 git push origin --delete
  git branch --merged master | grep -vE '^\*|master$' | xargs -r -n1 git branch -d
  ```

- Production environment reviewers
- Repository secret-scanning and push-protection settings

## Missing Repository Governance

- Pull request and issue templates now exist.
- A coverage threshold now exists.
- A lint gate and Playwright gate now exist.
- `.github/CODEOWNERS` mirrors the AGENTS.md routing table so each change area has a reviewer;
  enabling master branch protection with required checks remains a repository setting.
- Architecture decision records remain optional and should be created only for significant lasting decisions.

## In-Flight Work Registry

Parallel agents coordinate through task branches and this registry instead of editing the same
files at the same time. Before starting a change on a new branch, add a row naming the branch,
the routing-table area being touched, and a one-line summary; mark it `merged` or remove the
row when the branch lands. If your change overlaps an existing row, coordinate first in the PR
or in a [proposal](../proposals/README.md) entry. Keep one branch per task and never work on a
dirty master.

| Branch | Area (AGENTS.md routing table) | Summary | Status |
|---|---|---|---|
| `proposal/ride-screen-prototypes` | Ride cockpit or live readings (proposals only) | 20 ride-screen prototypes (2 rounds: layouts, then alternative visualization idioms) in [ride-screen-prototypes](../proposals/ride-screen-prototypes/README.md); no application changes | merged |
| `feat/run-trainer` | Workout library / ride cockpit / Coach sessions | Run trainer mode: play run workouts in the app with pace guidance (library run ZWOs + Coach run sessions), keep run workouts startable in the library; competitive gaps recorded in [runreps-running-comparison](../proposals/runreps-running-comparison/README.md). Also carries the Coach goal-setup revamp: one-question-at-a-time wizard in `src/views/coaching-panel.js` per [coach-goal-setup](../proposals/coach-goal-setup/README.md) concept 3 | in progress |
| `feat/running-workflow-recommendations` | Workout editor / Coach plan / running pace guidance | Implement the focused [RunReps comparison recommendations](../proposals/runreps-running-comparison/README.md): run-native editor, whole-plan CSV/ICS/print exports and one local running pace guide | in progress |
| `feat/wall-clock-ride-timer` | Ride cockpit / live readings (timer) | Derive ride elapsed from wall-clock worker ticks so throttled tabs cannot lag real time | merged |
| `master` (uncommitted) | Documentation / proposal records | Restore referenced proposal READMEs as retired records so the internal-link quality gate remains valid after cleanup | in progress |
| `feat/workout-library-expansion` | Workout library (`src/workouts/workouts.js`) | Append 40 license-cleared workouts (25 cycling ZWOs from MIT / free-to-share sources with author attribution, 15 originally authored running workouts, sportType run) | integrated locally into master |
| `docs/calendar-five-more-concepts` | Training calendar and activity history (proposals only) | Upgrade originals 1–6 to the same shared fixtures, interactions and screenshot gallery as additions 7–16 in [calendar-revamp](../proposals/calendar-revamp/README.md); no application changes | integrated locally into master |
| `fix/coaching-ui-test-race` | Training calendar and activity history; PWA/security headers | OpenStreetMap standard tiles as the allowlisted interactive-map tile provider (validator + CSP img-src + default setting, OSM attribution link); also carries the coaching UI test deflake | in progress |
| `fix/ci-coverage-ratchet-and-codeql` | Docker/CI, testing; Coach profile, sessions or feedback | Clear the `check:ratchet` CI failures (runs #169–#174): add service.js tests for the 95% floor, fix the CodeQL host-suffix alert in interactive-map.js — see [proposals/ci-coverage-ratchet-failures](../proposals/ci-coverage-ratchet-failures/README.md) | in progress |
| uncommitted (shared tree) | Analysis of recorded rides (heatmap) | Dedicated `#/heatmap` page ported from Dreeve's /heatmap: route-grid cells on the opt-in Leaflet map with SVG fallback, sport filter, stats/legend (`src/views/heatmap.js`, `src/analysis/heatmap.js`, router/ui wiring) | in progress |
| `feat/continuous-plan-recalculation` | Training plan / Coach profile, sessions or feedback | Join-style automatic replan on any change (FTP, outcomes, sync, reconfigure); device FTP follows into the Coach profile; FTP-mismatch guards removed — see [proposals/continuous-plan-recalculation](../proposals/continuous-plan-recalculation/README.md) | merged (PR #44) |
| `chore/parallel-agent-safeguards` | Docker/CI, docs, governance | CODEOWNERS, CI coverage ratchet, this registry | merged |
| `feat/similar-efforts` | Activities and Intervals.icu integration | Similar-efforts route matching, see [proposals/similar-activities](../proposals/similar-activities/README.md) | merged |
| `fix/pin-babel-7` | Docker/CI, dependencies | Pin @babel/* devDeps to ^7 (Babel 8 broke Parcel and the Jest gate); dependabot ignores @babel majors | merged |
| `fix/dashboard-home-test-tz` | Overview / Today dashboard | Make dashboard-home test timezone-independent (profile-less scenario must use today({})) | merged |
| `fix/tz-stable-ci` | Docker/CI, testing | Pin test TZ to UTC unless set, add date-boundary Jest legs to the quality job, add today() boundary contract test | merged (`cba1629`) |
| `fix/tz-stable-ci` | Styles/mobile layout, Coach panel | Floating bottom tab bar, coach "today" block removed, horizontal-scrollbar fix and More-menu overlay collapse fix landed and probe-verified — see HANDOVER.md and [proposals/menu-horizontal-scrollbar](../proposals/menu-horizontal-scrollbar/README.md) | merged (PRs #39/#41) |
| `feat/progress-analysis` | Analysis of recorded rides (routing-table row `src/analysis/`) | Progress-page analysis landed from the Dreeve fit assessment: power curve, PMC, Eddington, rolling totals, FTP estimate, heatmap, rewind, milestones, segments, HR zones — see [proposals/dreeve-analysis-fit](../proposals/dreeve-analysis-fit/README.md) | merged (PR #40) |
| `feat/optional-leaflet-map` | Analysis of recorded rides / views (`src/views/interactive-map.js`, settings, activity route) | Opt-in lazy-loaded Leaflet map with tiles off by default — design + threat model in [proposals/optional-leaflet-map](../proposals/optional-leaflet-map/README.md); compatibility record in [proposals/dreeve-maps-compatibility](../proposals/dreeve-maps-compatibility/README.md) | merged (PR #42) |
| `master` (uncommitted) | Agent ecosystem (`.github/agents/`, `.github/skills/`, `scripts/agent-route.mjs`) | Automatic agent/skill picking: `dispatcher` agent, `routing.json`, 11 domain skills, `npm run route` | open |
| `master` (uncommitted) | Documentation (AGENTS.md routing table, `doc/`, CODEOWNERS, HANDOVER.md) | 2026-11-30 documentation audit fixes: retired-alias note, backup settings list, audit inventory/registry, test counts | open |
| `feat/agentic-auto-pick` | Docs/governance (Agent Ecosystem, llms.txt, pointer files) | Auto agent/skill picking: dispatcher agent, `.github/agents/routing.json` + `npm run route` (`scripts/agent-route.mjs`), 11 domain skills, `test/agentic/routing.test.js` contract test | open |
| `fix/failed-deploy` | Docker/CI | Reproduce and repair the failed master image-build gate without weakening release checks | open |
| `fix/design-review-fixes` | Styles, themes or mobile layout | Full-app design review with the five design skills + rendered screenshots; P0–P2 fixes landed (focus-ring contrast and route-title ring, settings-head focus, mobile hero gap, scheme-aware theme-color, transition:all, img dims, touch-action, text-wrap, eyebrow case, dark hero seam) — record in [proposals/design-review](../proposals/design-review/README.md) | in progress |
| `fix/design-review-fixes` | Training calendar and activity history | Calendar revamp proposal: 6 standalone HTML prototypes + jsdom validation script — record in [proposals/calendar-revamp](../proposals/calendar-revamp/README.md) | in progress |

## Architecture Implementation Status

- Ride hand-offs are exposed through a separate outbox service and structured result report.
- Hash-route parsing is isolated in a reusable router module.
- State and event names have centralized constants and state-slice definitions.
- IndexedDB upgrades use a named migration registry.
- Backup restore now has validation, preparation, commit, and report stages.
- Parcel builds generate a current build asset manifest for service-worker offline caching.

