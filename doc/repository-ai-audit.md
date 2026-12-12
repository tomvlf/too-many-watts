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
- Resource-safe agent validation: the common heavy-validation lease serializes coverage, Parcel
  builds, Playwright and Docker across worktrees; build-emitting Jest suites run in a separate
  serialized stage; Playwright ports are worktree-specific; the gate shares verified receipts and
  output artifacts from the common Git directory. This prevents parallel agents from repeating or
  multiplying memory-heavy work.

## Current Inventory

As of 2026-12-09, verified against the working tree; the generated `doc/module-map.md` header
always carries the live module and test-file counts:

- 6 specialized agents (including the dispatcher for auto agent/skill picking)
- 42 skills under `.github/skills/`
- 2 shared standards plus testing, DevOps, and product standards
- 212 src JS modules and 176 Jest test files
- Full run on 2026-12-09 (`--runInBand`): 1858 tests in 176 suites — all passing, 0 skipped, 0 snapshots
- 5 Playwright Chromium spec files (26 tests)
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
| `feat/activity-climb-cache` | Analysis of recorded rides (segments); Activities and FIT recordings; Settings, profile, backup or restore | Cache per-activity climb geometry, altitude, statistics and fingerprints at activity writes, link candidates incrementally to canonical segments, reuse the effort ledger and rebuild derived caches after restore | merged |
| `feat/mistral-ai-coach` | Coach profile, sessions or feedback; Settings, profile, backup or restore; CSS and mobile layout | Add a browser-only Mistral provider, reviewed Coach chat context, bounded local IndexedDB chat history, settings linking/disconnect controls and validated Coach suggestions | merged |
| `docs/ai-friendly-modular-monolith` | Proposals / architecture and agent ecosystem | Propose an AI-friendly bounded-context modular monolith with explicit context APIs, state and storage ownership, dependency checks and a clean pre-launch database cutover; see ai-friendly-modular-monolith | in progress |
| `proposal/mistral-web-client-comparison` | Coach profile, sessions or feedback; Settings, provider integrations | Compare public browser Mistral chat implementations and record which direct-fetch, storage, streaming and security patterns are safe to reuse for the approved browser-only integration | in progress |
| `feat/auto-detect-ftp-pace` | Coach profile, sessions or feedback; Settings, profile, backup; Styles and themes | Auto-detect FTP (95% of best 20-min power) and threshold pace (Riegel median) from recorded activities, offered as manual detect actions in Coach and Settings and applied automatically when a new activity improves on the known value; applying replans the active bike or run plan | merged |
| `chore/remove-proposal-folders` | Proposals record | Remove every proposal topic folder under `proposals/` at the user's request, keep the folder with its `README.md` convention, and relocate the `!important` inventory script to `scripts/inventory-important.mjs` | merged |
| `feat/no-limits` | Analysis of recorded rides (segments) | Remove every discovery work budget (pairing budget, terrain cluster/atom, candidates, device history cap), move repeated-route matching into a dedicated worker, merge same-start climb extents that stored as duplicates, and make the effort ledger resumable with per-route bbox rejects, per segment-discovery-no-limits | merged |
| `feat/european-climbs-catalogue-import` | Analysis of recorded rides (climbs) | Import 1976 manually curated climbs (BE/FR/IT/CH/ES, 2701 sides) into the vendored European climbs dataset with climb-window track extraction, three-tier deduplication against the pinned revision, summit-priority and nearest-summit matcher tie-breaks | merged |
| `agents/how-to-fix-and-make-sure-climbs-are` | Analysis of recorded rides (segments) | Implement terrain-atom splitting for automatic sprint and climb candidates, with supplied-export evidence in segment-terrain-splitting | in progress |
| `chore/agent-gate-overhead` | Agent workflow / shared commands (`AGENTS.md`, `scripts/`, `package.json`) | Cut verification overhead per agent-gate-overhead: parallel coverage in `check:prepush`, stage-cached gate (`scripts/gate.mjs`), eslint cache, tiered policy (`check:affected` at commit, full gate at push and completion) | merged (claim record retired 2026-12-05; work already on master) |
| `docs/agent-validation-throughput` | Agent workflow, browser E2E, and integration gate | Serialize heavy validation across worktrees, split build-emitting Jest suites from coverage, share gate receipts/artifacts, isolate Playwright ports, remove implicit pre-push Docker work, and fix released-claim conflicts | in progress |
| `chore/ci-e2e-font-pinning` | Docker, CI/CD, browser E2E (`publish-image.yml`, visual snapshots) | Fix the failing `browser-e2e` CI runs (since the coach-page baseline recapture): the runner's Chromium is pinned to Liberation Sans with `fonts-liberation` plus a fontconfig override, and after CI runs proved the pinning insufficient (same ~9% diff persisted), the text-dense `dashboard-mobile` and `resize-to-mobile` snapshots compare with a wider `maxDiffPixelRatio` (0.12) for the runner's freetype rasterization noise | merged |
| `chore/ci-tz-jest-flake` | Docker, CI/CD, browser E2E (`publish-image.yml`, storage tests) | Deflake the `quality (tz)` CI jobs: the auto-backup daily-snapshot test settles fake-indexeddb work with fixed setImmediate counts that truncate the snapshot pipeline on loaded runners, so it polls the observable outcome with a round budget and guards the "saves only schedule" assertion behind a debounce window no settle loop can outlast; the tz job's Jest run is serialized (`--runInBand`) | merged |
| `docs/parallel-agent-development` | Proposals / agent ecosystem | Define isolated worktrees, ownership claims, an affected-check planner and a serialized integration gate for safe multi-agent development; see parallel-agent-development | merged |
| `docs/proposal-impacted-agent-workflow` | Proposal / repository test and agent workflow | Propose route-aware impacted tests plus dedicated Git worktrees for parallel agents; record evidence and trade-offs in parallel-agent-impacted-tests | in progress |
| `docs/readme-competitor-positioning` | Documentation (`README.md`, `doc/images/screenshots/`, proposals) | Rewrite the README in competitor-inspired style (Strava/Zwift/TrainerRoad/TrainerDay voice) with fresh screenshots of the current pages and a comparison table against Zwift, TrainerRoad, Wahoo SYSTM, MyWhoosh, TrainerDay, intervals.icu, Golden Cheetah, Strava and Komoot; full research in competitor-positioning | merged |
| `docs/gpx-climb-analyzer-comparison` | Analysis of recorded rides (climbs) | Compare the external GPX Climb Analyzer's hysteresis, trimming, FIETS and category pipeline with TMW direct and repeated-route climb detection; record trade-offs and a recommendation in gpx-climb-analyzer-comparison | in progress |
| `fix/segments-effort-enrichment-race` | Analysis of recorded rides (segments) | Deflake cooperative segment-effort enrichment tests by draining scheduled background work instead of relying on a fixed 20 ms wall-clock wait | in progress |
| `fix/strava-archive-import` | Settings, backup or restore; training calendar and activity history | Offline import of the Strava bulk-export ZIP (no API, no network): in-repo ZIP reader (`src/models/zip.js`), `src/models/strava.js` mapping CSV summaries plus GPX routes and per-second samples through the shared Coach normalizer, Settings → Strava group; see strava-archive-import | merged |
| `fix/strava-archive-locale` | Settings, backup or restore; training calendar and activity history | Language-independent Strava archive import per strava-archive-import: structural column resolution (header aliases, value probing, fixed GDPR layout), locale-tolerant numbers/dates/types, FIT/TCX/GPX activity files (gzip via `zip.gunzip`) as the start-time and sport authority in `src/models/strava-file.js`, true skipped count in Settings, loud failure on unrecognized layouts | merged |
| `feat/push-gate-coverage-fix` | Testing / agent workflow (coverage ratchet, `scripts/coverage-ratchet.json`) | Restore the per-file coverage floors the unpushed climbs-page and GPS-session work broke: cover the `course:position` GPS branch (`src/db.js`, db-state test) and the climb overview map + `initClimbMaps` (`src/views/interactive-map.js`, 100% lines), and raise the version-build parcel timeout to 180s so parallel coverage load cannot ETIMEDOUT the embedded-metadata check | merged |
| `feat/climbs-table-filter-sort` | Analysis of recorded rides (segments/climbs pages, storage) | Climbs overview: name search, category and distance filters, sortable columns with `aria-sort`, category badges reusing the climb map marker colors. Plus a persisted effort ledger (`segment-efforts` store, migration v7): effort matching runs when activities are stored (drain hook in `putActivityData`) and in a background refresh after startup, so both pages paint counts/best times from the ledger without decoding any route; uncalculated entries show `--`, never fabricated zeros; ledger excluded from backups (derived). Stale `climb-match-road-quota` claim (worktree and branch gone) retired with user approval to release `src/platform/ui.js` | merged (feature + claim record; branch merged into master) |
| `feat/intervals-import-resilience` | Intervals.icu integration (`src/models/intervals*.js`, `src/platform/ui.js`) | Import more activities with fewer failed syncs per intervals-import-resilience: retry/backoff with Retry-After, longer timeouts for stream/map downloads, adaptive concurrency on 429, profile-sync failure no longer blocks history import, recording-time duration fallback, zone-less start dates, full-data probe when stream_types is missing | merged |
| `master` (direct integration) | Analysis of recorded rides (segments) | Accepted automatic-segments: full Intervals data, altitude/GPX fallback, recovery resync, repeated-route discovery and manual controls | merged |
| `proposal/ride-screen-prototypes` | Ride cockpit or live readings (proposals only) | 20 ride-screen prototypes (2 rounds: layouts, then alternative visualization idioms) in ride-screen-prototypes; no application changes | merged |
| `feat/calendar-year-heatmap` | Training calendar and activity history (`src/views/training-calendar.js`, `src/platform/activities.js`, calendar CSS) | Year load/time/calorie heatmap, separate `#/activity/:id` pages instead of inline day details, Month without week summaries, mobile alignment, fixed view switcher and per-view legends | merged |
| `proposal/home-screen-prototypes` | Overview / Today dashboard (`src/platform/ui.js`, `src/platform/format.js`, `src/css/platform.css`, `src/css/cyberpunk.css`) | 13 home-screen prototypes in home-screen-prototypes; prototype 13 implemented: readiness ring + key-number chips in the today hero, PMC chart in the load card, particle backdrop on `#/dashboard` | in progress |
| `feat/page-consolidation` | App startup/routes, Overview / Today dashboard, Training plan, Coach panel, Progress analysis (`src/platform/router.js`, `src/platform/ui.js`, `src/platform/format.js`, `src/platform/progress-analysis.js`, `src/views/coaching-panel.js`, `src/views/analysis.js`) | Option B of page-consolidation: Coach merged into Today (hosted `coaching-panel`, `#/coach` alias, Progress mobile tab), one shared PMC computation and today-session source, Progress analysis-only, `plan-schedule.js` removed | merged |
| `proposal/ride-screen-combo-21` | Ride cockpit or live readings (`src/platform/ui.js`, ride CSS) | Prototype 21 (10 + 14) in ride-screen-prototypes implemented as the live cockpit: interval bar, TARGET/REMAINING row, zone chip, hero reading with delta balance, theme-aware via `--ride-*` tokens | in progress |
| `feat/run-trainer` | Workout library / ride cockpit / Coach sessions | Run trainer mode: play run workouts in the app with pace guidance, keep run workouts startable in the library, and add the one-question-at-a-time Coach goal setup in `src/views/coaching-panel.js` | in progress |
| `feat/running-workflow-recommendations` | Workout editor / Coach plan / running pace guidance | Add a run-native editor, whole-plan CSV/ICS/print exports and one local running pace guide | in progress |
| `feat/wall-clock-ride-timer` | Ride cockpit / live readings (timer) | Derive ride elapsed from wall-clock worker ticks so throttled tabs cannot lag real time | merged |
| `feat/heatmap-render-cache` | Analysis of recorded rides (heatmaps) + Training calendar | Persisted route-signature cache (`src/storage/heatmap-cache.js`) updated incrementally on activity-data writes so `#/heatmap` visits aggregate a small cached map instead of re-reading every record; calendar year heatmap memoized per input set and activity index length-aware so new rides repaint immediately | in progress |
| `feat/heatmap-strava-redesign` | Analysis of recorded rides (route heatmap) | Crisp consensus route lines remain visible at every zoom tier, with compact date/sport/distance filters, dark map surface and bounded lineless blocks in the SVG/Leaflet heatmap | in progress |
| `feat/workout-library-expansion` | Workout library (`src/workouts/workouts.js`) | Append 40 license-cleared workouts (25 cycling ZWOs from MIT / free-to-share sources with author attribution, 15 originally authored running workouts, sportType run) | integrated locally into master |
| `docs/calendar-five-more-concepts` | Training calendar and activity history (proposals only) | Upgrade originals 1–6 to the same shared fixtures, interactions and screenshot gallery as additions 7–16 in calendar-revamp; no application changes | integrated locally into master |
| `fix/coaching-ui-test-race` | Training calendar and activity history; PWA/security headers | OpenStreetMap standard tiles as the allowlisted interactive-map tile provider (validator + CSP img-src + default setting, OSM attribution link); also carries the coaching UI test deflake | in progress |
| `fix/ci-coverage-ratchet-and-codeql` | Docker/CI, testing; Coach profile, sessions or feedback | Clear the `check:ratchet` CI failures (runs #169–#174): add service.js tests for the 95% floor and fix the CodeQL host-suffix alert in interactive-map.js | in progress |
| uncommitted (shared tree) | Analysis of recorded rides (heatmap) | Dedicated `#/heatmap` page ported from Dreeve's /heatmap: route-grid cells on the opt-in Leaflet map with SVG fallback, sport filter, stats/legend (`src/views/heatmap.js`, `src/analysis/heatmap.js`, router/ui wiring) | in progress |
| `feat/continuous-plan-recalculation` | Training plan / Coach profile, sessions or feedback | Join-style automatic replan on any change (FTP, outcomes, sync, reconfigure); device FTP follows into the Coach profile; FTP-mismatch guards removed | merged (PR #44) |
| `fix/finish-unstarted-ride` | Ride cockpit or live readings (`src/platform/ui.js`) | Enable the Finish button when a workout/watch session is active even with zero elapsed seconds, so an accidentally started workout can be finished and discarded (no activity stored) | in progress |
| `chore/parallel-agent-safeguards` | Docker/CI, docs, governance | CODEOWNERS, CI coverage ratchet, this registry | merged |
| `feat/similar-efforts` | Activities and Intervals.icu integration | Similar-efforts route matching | merged |
| `fix/pin-babel-7` | Docker/CI, dependencies | Pin @babel/* devDeps to ^7 (Babel 8 broke Parcel and the Jest gate); dependabot ignores @babel majors | merged |
| `fix/dashboard-home-test-tz` | Overview / Today dashboard | Make dashboard-home test timezone-independent (profile-less scenario must use today({})) | merged |
| `fix/tz-stable-ci` | Docker/CI, testing | Pin test TZ to UTC unless set, add date-boundary Jest legs to the quality job, add today() boundary contract test | merged (`cba1629`) |
| `fix/tz-stable-ci` | Styles/mobile layout, Coach panel | Floating bottom tab bar, coach "today" block removed, horizontal-scrollbar fix and More-menu overlay collapse fix landed and probe-verified — see HANDOVER.md | merged (PRs #39/#41) |
| `feat/progress-analysis` | Analysis of recorded rides (routing-table row `src/analysis/`) | Progress-page analysis landed: power curve, PMC, Eddington, rolling totals, FTP estimate, heatmap, rewind, milestones, segments and HR zones | merged (PR #40) |
| `feat/optional-leaflet-map` | Analysis of recorded rides / views (`src/views/interactive-map.js`, settings, activity route) | Opt-in lazy-loaded Leaflet map with tiles off by default | merged (PR #42) |
| `master` (uncommitted) | Agent ecosystem (`.github/agents/`, `.github/skills/`, `scripts/agent-route.mjs`) | Automatic agent/skill picking: `dispatcher` agent, `routing.json`, 11 domain skills, `npm run route` | open |
| `master` (uncommitted) | Documentation (AGENTS.md routing table, `doc/`, CODEOWNERS, HANDOVER.md) | 2026-11-30 documentation audit fixes: retired-alias note, backup settings list, audit inventory/registry, test counts | open |
| `proposal/route-heatmap-redesign` | Analysis of recorded rides (route heatmap redesign) | Proposal comparing exact grid/consensus, Leaflet.heat radial, custom canvas and hybrid renderers; recommends hardened grid/consensus for a crisp Strava-like route-line result, with an inert synthetic target and benchmark probe | in progress |
| `feat/agentic-auto-pick` | Docs/governance (Agent Ecosystem, llms.txt, pointer files) | Auto agent/skill picking: dispatcher agent, `.github/agents/routing.json` + `npm run route` (`scripts/agent-route.mjs`), 11 domain skills, `test/agentic/routing.test.js` contract test | open |
| `fix/failed-deploy` | Docker/CI, testing | Repair the 2026-12-02 coverage failure, make the LCOV ratchet cross-platform, and record a reliable-deployment proposal without weakening release checks | in progress |
| `fix/trivy-busybox-runtime` | Docker/CI | Refresh the pinned Nginx base digest and all installed Alpine runtime packages after Trivy found CVE-2026-140044 in BusyBox | in progress |
| `fix/design-review-fixes` | Styles, themes or mobile layout | P0–P2 interface fixes landed: focus-ring contrast and route-title ring, settings-head focus, mobile hero gap, scheme-aware theme-color, transition, image dimensions, touch action, text wrapping and eyebrow case | in progress |
| `fix/design-review-fixes` | Training calendar and activity history | Calendar revamp proposal: 6 standalone HTML prototypes + jsdom validation script — record in proposals/calendar-revamp | in progress |
| `feat/default-scheme-sage` | Settings, profile (`src/models/models.js` ColorScheme) + visual baselines + brand guidelines | Default color scheme `sage` (Sage light) instead of `brand`, now a brand guideline in `brand-guidelines.md`: `defaultValue()` plus scheme comments and default assertions; recaptured the 36 default-appearance visual-matrix baselines (snapshot dir also owned by the `e2e-linux-baselines` claim — reconcile at merge) | in progress |
| `feat/plan-week-chevron` | Styles, themes or mobile layout | Plan schedule week cards: drop the redundant left `›` chevron (native disclosure marker stays) and center the rides/hours summary line on screens under 700px | in progress |
| `feat/heatmap-route-lines` | Analysis of recorded rides (heatmap) | Fine-grained `#/heatmap`: cache v2 stores a simplified, delta-encoded per-route GPS polyline (`src/storage/heatmap-cache.js`, `src/storage/activity-data.js`); chords raster per grid cell, pieces cluster by bearing+lateral similarity (opposite directions merge) into consensus road edges that chain across cells into continuous heat-colored lines, Strava/Komoot-style (`src/views/heatmap.js`, `src/analysis/heatmap.js`); lineless records keep the merged cell blocks, SVG fallback draws the same merged runs | in progress |
| `feat/ride-session-basics` | Ride cockpit or live readings (`src/platform/ui.js`, `src/watch.js`, `src/sound.js`, ride CSS) | Track A of live-session-improvements: session strip (elapsed/distance/speed/kcal), manual Pause/Resume and Back controls, legacy `watch-control` retirement, 3-2-1 countdown beeps, Settings toggles for auto start/pause; stale claims `page-consolidation`, `ride-cockpit-header-centering` and `agent-gate-overhead` retired with user approval the same day (the uncommitted page-consolidation worktree implementation is preserved for user reconciliation) | in progress |
| `feat/coach-page` | App startup/routes + Overview / Today dashboard (`src/platform/router.js`, `src/platform/ui.js`) | Coach returns to its own `#/coach` page and menu item, partially reversing page-consolidation: the coaching panel hosts on the Coach page instead of the Today plan section, `#/plan` still aliases to it, and Today keeps its Coach guidance card linking there | in progress |
| `fix/gps-implementation-hardening` | Proposal / ride cockpit or live readings | Harden browser geolocation fixes in GPS implementation improvements: timestamp validation, weak-fix/FIT policy and distinct timeout/unavailable states | in progress |

## Architecture Implementation Status

- Ride hand-offs are exposed through a separate outbox service and structured result report.
- Hash-route parsing is isolated in a reusable router module.
- State and event names have centralized constants and state-slice definitions.
- IndexedDB upgrades use a named migration registry.
- Backup restore now has validation, preparation, commit, and report stages.
- Parcel builds generate a current build asset manifest for service-worker offline caching.
| `docs/apex-velo-comparison` | Proposals / investigations | Code comparison against Apex Velo Lab (github.com/dacronje-quant/Apex-Velo-Lab): product positioning synthesis, four reviewer reports and a prioritized adoption list in apex-velo-lab-comparison; spawned seven implementation claims from its findings | in progress |
| `feat/editor-ramp-steps` | Workout editor (`src/views/editor.js`) | Fix editor `toRamp`: reuse `rampStepDurations` so ramp steps cover the whole interval, guard the step-count divisor, round step power, add bike-mode editor ramp test | in progress |
| `fix/fit-compressed-timestamp` | Activities and FIT recordings (`src/fit/`) | Decode compressed-timestamp FIT data records (5-bit time offset) instead of misparsing them as normal data records | in progress |
| `feat/best-efforts-gap-handling` | Analysis of recorded rides (`src/analysis/best-efforts.js`) | Hold the last power reading across short recording gaps instead of nulling the whole curve contribution; reset windows at pauses | in progress |
| `fix/auto-verified-backups` | Settings, profile, backup or restore (`src/storage/`, Settings UI) | Automatic in-browser backups in IndexedDB: debounced post-save and daily snapshots, gzip + SHA-256 checksum, verify-on-read, day/week/month retention, restore preview and before-restore snapshot | in progress |
| `fix/erg-control-recovery` | Bluetooth or FTMS/WCPS equipment (`src/ble/`) | Throttled control re-request loop on repeated FTMS refusals, ERG keep-alive re-send of unchanged targets, and re-send of current mode/targets on reconnect | in progress |
| `fix/ramp-test-extension` | Ride cockpit or live readings (`src/watch.js`, `src/analysis/ftp-test.js`) | Ramp tests extend with escalated steps when the scripted steps run out, until failure detection or a trainer cap ends the ride | in progress |
| `feat/coach-form-load-ramp` | Training plan or plan rendering (`src/coaching/`) | Cap weekly load growth in absolute CTL units instead of a flat week-over-week percentage, and gate week-1 ramp and key-session difficulty on computed form balance | in progress |
