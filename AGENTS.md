# Agent Instructions

Read this file first, then load only the shared or agent-specific instructions needed for the task.

## Repository Reality

Too Many Watts is a browser-only indoor training application. It is Parcel-bundled ES-module JavaScript, with no TypeScript or application backend. Training logic, Coach plans, rides, IndexedDB data, and settings execute in the browser. Intervals.icu is an optional direct browser integration.

The application must also run well on low-power GSM/mobile devices with limited CPU and memory. Keep implementation choices, startup work, hot loops, caches, timers, polling, and dependencies lightweight and bounded; prefer lazy work, early exits, and disposal over sustained resource use.

Every page must load quickly. Do not calculate data on page load or in a hot render path when it can be determined ahead of time. Precompute and persist derived values at the owning write, import, build, or update boundary, invalidate or refresh them on relevant changes, and reuse the stored result.

## Required Reading

- For project conventions: `.github/instructions/too-many-watts-standards.instructions.md`
- For settled irreversible decisions: `doc/adr/`
- For security-sensitive work: `.github/instructions/too-many-watts-security.instructions.md`
- For testing: `.github/instructions/too-many-watts-testing.instructions.md`
- For Docker, CI/CD, and releases: `.github/instructions/too-many-watts-devops.instructions.md`
- For product/domain and brand behavior: `.github/instructions/too-many-watts-product.instructions.md`
- For the task's architecture or domain: `README.md`, `doc/code-guide.md`, `doc/coaching.md`, `doc/backend.md`, or `doc/intervals-guide.md`
- For the selected role: `.github/agents/<agent>.agent.md`
- For automatic agent and skill picking: run `npm run route -- "<task>"` (scores `.github/agents/routing.json`, guarded by `test/agentic/routing.test.js`) or load `.github/agents/dispatcher.agent.md`

## Fast Repository Routing

Start with the smallest relevant source and test. Do not read large unrelated modules.
`src/platform/ui.js` is the route renderer and action coordinator, not the owner of every
domain rule. Use these route and behavior boundaries before searching broadly.

| Change area | Implementation owners | Nearest tests / evidence |
|---|---|---|
| App startup, navigation or hash routes | `src/platform/start.js`, `src/platform/router.js`, `src/platform/ui.js` | `test/platform/router.test.js`, `test/platform/ui.test.js`, `test/platform/guest.test.js` |
| Overview / Today dashboard | `src/platform/ui.js` dashboard and recovery cards | `test/platform/ui.test.js`, `test/platform/train-now-ui.test.js` |
| Workout library or workout details | `src/platform/library.js`, `src/platform/ui.js`, `src/workouts/workouts.js`, `src/workouts/zwo.js` | `test/platform/library.test.js`, `test/workouts/library.test.js`, `test/workouts/zwo.test.js` |
| Workout editor | `src/views/editor.js`, `src/workouts/workouts.js`, `src/workouts/zwo.js` | `test/views/imported-workout-xss.test.js`, `test/workouts/workouts.test.js` |
| Training calendar and activity history | `src/views/training-calendar.js`, `src/platform/activities.js`, `src/platform/similar-activities.js`, `src/storage/activity-data.js`, `src/coaching/storage.js`, `src/platform/ui.js` | `test/views/training-calendar.test.js`, `test/platform/activities.test.js`, `test/platform/similar-activities.test.js`, `test/storage/activity-data.test.js`, `test/platform/ui.test.js` |
| Training plan or plan rendering | `src/views/coaching-panel.js`, `src/views/microcycle-review.js`, `src/platform/ui.js`, `src/coaching/planner.js`, `src/coaching/adaptation.js` | `test/coaching/planning.test.js`, `test/coaching/microcycle.test.js`, `test/coaching/microcycle-review-ui.test.js`, `test/coaching/ui.test.js` |
| Coach profile, sessions or feedback | `src/views/coaching-panel.js`, `src/coaching/service.js`, `src/coaching/domain.js`, `src/coaching/planner.js` | `test/coaching/service.test.js`, `test/coaching/ui.test.js`, `test/coaching/planning.test.js`, `test/views/activity-details.test.js` |
| Ride cockpit or live readings | `src/platform/ui.js`, `src/platform/ride.js`, `src/watch.js`, `src/timer.js`, `src/gps.js`, `src/views/data-views.js` | `test/platform/ride.test.js`, `test/platform/ride-cockpit.test.js`, `test/watch/watch.test.js`, `test/watch/timer.test.js`, `test/gps/` |
| Activity save, discard or recovery | `src/activity/`, `src/watch.js`, `src/storage/ride-outbox.js`, `src/storage/ride-sync.js` | `test/watch/discard.test.js`, `test/watch/stop.test.js`, `test/watch/pedal.test.js`, `test/server/ride-sync.test.js` |
| Activities and FIT recordings | `src/platform/activities.js`, `src/activity/`, `src/fit/`, `src/models/models.js` | `test/platform/activities.test.js`, `test/fit/`, `test/models/activity.test.js` |
| Analysis of recorded rides (power curve, PMC, Eddington, heatmap, segments, milestones) | `src/analysis/`, `src/platform/progress-analysis.js`, `src/views/analysis.js`, `src/views/segments.js` (Segments page, Dreeve `/segments` port), `src/storage/segments.js` | `test/analysis/`, `test/platform/progress-analysis.test.js`, `test/storage/segments.test.js`, `test/views/analysis.test.js`, `test/views/segments.test.js` |
| Settings, profile, backup or restore | `src/platform/ui.js`, `src/storage/`, `src/db.js`, `src/models/models.js` | `test/storage/`, `test/server/backup.test.js`, `test/platform/profile-sync.test.js` |
| Intervals.icu integration | `src/models/intervals.js`, `src/models/intervals-data.js`, `src/models/api.js`, `src/platform/ui.js` | `test/models/api.test.js`, `test/models/intervals.test.js`, `test/platform/profile-sync.test.js` |
| Bluetooth or FTMS/WCPS equipment | `src/ble/`, `src/views/connection-switch.js`, `src/platform/ui.js` | `test/ble/` |
| ANT+ equipment | `src/ant/`, `src/views/ant-device-scan.js` | `test/ant/` |
| Styles, themes or mobile layout | `src/css/base.css`, `src/css/platform.css`, `src/css/cyberpunk.css`, `src/platform/ui.js` | `test/platform/mobile.test.js`, `test/platform/branding.test.js` |
| Vendored third-party code (patched Leaflet) | `src/vendor/` — re-vendor from the pinned `leaflet` npm package and re-apply the header patch; never edit it by hand | `test/platform/html-sinks.test.js` (vendor excluded), `test/views/interactive-map.test.js` |
| PWA, offline caching or service worker | `src/platform/pwa.js`, `src/sw.js`, `src/platform/start.js`, `src/manifest.webmanifest` | `test/platform/sw.test.js`, `test/platform/security-headers.test.js` |
| Docker, Nginx, Caddy or image release | `Dockerfile`, `nginx.conf`, `Caddyfile`, `compose*.yaml`, `scripts/`, `.github/workflows/` | `test/platform/security-headers.test.js`, `test/platform/version-build.test.js` |
| Browser E2E behavior | `test/e2e/app.spec.js` and existing `test/platform/` coverage | `npm run test:e2e` |

Retired route aliases in `src/platform/router.js`: `#/activities` lands on `#/calendar` (the
calendar's List view is just the recording list; each recording opens `#/activity/<id>`, which
carries the activity details and ride file actions), `#/devices`
lands on `#/settings`, and `#/plan` lands on `#/coach`, the Coach page that hosts the coaching
panel (plan dashboard and setup wizard) as its own menu item.

## Event and Storage Tracing

- Hash routes: `src/platform/router.js` defines route names and aliases; `src/platform/ui.js`
  dispatches the matching renderer.
- A button or custom element: search `xf.dispatch(...)`, `xf.sub(...)`, `xf.reg(...)`, or
  the matching `data-action` name. Existing event names are API-like boundaries.
- New event names must be registered in `src/state/events.js` before use (add them to an event
  group; use `DB_EVENTS.field(name)` for new `db:<field>` subscriptions). The contract test
  `test/state/events.test.js` fails on unregistered literals in `src/` and on dynamic templates
  outside `DYNAMIC_EVENT_PATTERNS`; legacy literals still await migration in
  `UNMIGRATED_EVENTS`, which only shrinks.
- Live page state: `src/db.js` owns `db`; nested mutations do not emit top-level `db:<field>`
  updates.
- Saved browser data: `src/storage/` and `src/coaching/storage.js`; `src/db.js` is not
  IndexedDB even though it is named `db`.
- Reusable UI widgets: `src/views/` custom elements; `src/platform/` routes compose the widgets.
- Shared calculation or format rules: `src/models/`, `src/coaching/`, `src/functions.js`,
  `src/utils.js`, or `src/platform/format.js`, depending on ownership.

## Minimal Investigation Loop

1. Read `AGENTS.md`, the standards, and only the role/shared instructions matching the task.
2. Locate the route, event, custom element or storage key using the table above.
3. Read the smallest source function/component and its nearest test.
4. Read the relevant guide only when domain or data-format rules are involved.
5. Add or update the focused test, then run the smallest command before a broader suite.

## Proposals and Investigations

- When a request asks for proposals, alternatives, comparisons, or an investigation with
  artifacts (mockups, screenshots, probe scripts, measurements), record them in
  `proposals/<topic>/` following `proposals/README.md`: one folder per topic with a
  `README.md` (context, problem, options, trade-offs, recommendation, status) and
  re-runnable artifacts next to it.
- Do not leave such artifacts only in `/tmp` or the session scratchpad; the copy under
  `proposals/` is the record.

## Agent Workflow Hygiene

- Work on a dedicated task branch and isolated Git worktree per change, not on a dirty master
  or a checkout shared with another agent. Plan the claim with `npm run agent:task -- plan`,
  create the worktree with `npm run agent:task -- create`, and inspect overlap with
  `npm run agent:task -- check`. Owned claim paths are literal files or directories; shared
  route, configuration and contract files must be serialized through one coordinator.
- During implementation, run `npm run check:affected -- --dry-run` to inspect the selected
  lint, Jest, link, build and E2E commands, then run `npm run check:affected` for frequent
  focused feedback. This development loop does not replace the complete `check:prepush`
  integration gate.
- Conclude a task with a single `npm run check:prepush` (not a bare full-suite `npm test`
  run): the gate is stage-cached in the common Git directory, so worktrees, completion and
  pre-push reuse verified passes and output artifacts over unchanged inputs. Heavy validation
  commands share a repository-wide lease. Build-emitting Jest suites run serially after ordinary
  coverage, and Playwright uses a worktree-specific port. A `check:affected` run before a
  requested commit is sufficient when the gate already passed over the same content.
- Install the shared repository hooks with `npm run hooks:install`. The pre-commit hook blocks
  direct commits on `master`/`main`, files outside the active claim, and visual snapshot-only
  updates. The pre-push hook runs the full integration gate.
- Keep a claim active until its branch is complete, then mark it with
  `npm run agent:task -- complete --id <task-id>`. Completion requires a clean committed
  worktree, a branch based on current `master`, and a successful `npm run check:prepush`.
  Use `npm run agent:task -- doctor` when claim state or overlap needs diagnosis.
  Commit and push the resulting claim-only change with the task so other coordinators can
  discover it through remote branch refs.
- If a `proposals/`
  folder is missing, restore it or formally retire it (mark `Status: retired` in its
  `README.md`) before agent work, because `proposals/` is the record per
  `proposals/README.md`; `proposals/backgrounds/`, `proposals/hr-zones-settings/` and
  `proposals/mobile-menu/` were formally retired on 2026-11-29 (removal committed in
  `deb57eb`, folders restored from `78d3db8` as record). Do not restore or delete anything
  on your own initiative; when you find such deletions, document the rule and escalate to
  the user.
- Task claims are the active coordination lock. Keep the "In-Flight Work Registry" table in
  `doc/repository-ai-audit.md` as a human-readable audit (branch, routing-table area,
  summary), especially for merged or externally visible work.
- Agent-authored commits (only when the user explicitly asks for a commit) use a short
  conventional message `<type>: <summary>` (for example `feat: coach taper factor per week`
  or `fix: ...`), with an optional body and no co-author trailers unless the user asks.
- Whenever the user asks an agent to commit, run `npm run check:affected` immediately before
  staging or committing. Do not stage or commit if it fails. The full integration gate stays at
  push and completion time: the pre-push hook, `npm run agent:task -- complete`, and CI on pull
  requests and `master` all enforce `npm run check:prepush`, which is stage-cached
  (`scripts/gate.mjs` skips stages whose inputs are unchanged; `npm run check:prepush:fresh`
  forces a full run).
- Never commit, push, open a PR, or publish unless the user explicitly requests it.
- Repository tooling for navigation and verification:
  - `npm run map` runs `scripts/module-map.mjs` and prints the `src/` module map.
    `node scripts/module-map.mjs --update-doc` refreshes `doc/module-map.md` after adding or
    removing `src/` modules. The script also exits 1 when a top-level `src/` directory is
    missing from the "Fast Repository Routing" table above.
  - The root `llms.txt` is the agent entry point; it points to this file, the `doc/` guides,
    and the module map.
  - `npm run check:ratchet` runs `scripts/check-coverage-ratchet.mjs`, which enforces the
    per-file coverage floors from `scripts/coverage-ratchet.json` after `npm run test:coverage`;
    it is wired into `npm run check`.

## Agent Ecosystem

- `dispatcher`: triage only — picks the role agent and skills for a task (automatic agent/skill picking)
- `architect`: requirements, architecture, planning, and task decomposition
- `app-engineer`: application implementation across UI, Coach, storage, devices, FIT, workouts, and ride logic
- `security`: SAST/SCA, secrets, browser security, supply chain, and security review
- `devops`: Docker, Compose, Nginx/Caddy, GitHub Actions, releases, and observability
- `reviewer`: correctness, test quality, accessibility, performance, documentation, and merge readiness

### Auto Agent and Skill Picking

1. Describe the task, then run `npm run route -- "<task>"` (or load the `dispatcher` agent).
2. The command ranks the routes in `.github/agents/routing.json` by keyword signals and mentioned paths, and prints the recommended agent, skills, instruction files, docs, nearest tests, and a suggested task branch.
3. Load `.github/agents/<agent>.agent.md` and the listed `.github/skills/<skill>/SKILL.md` files, then work the task. Skill descriptions are written as auto-pick triggers, so agents and tools can also select skills directly from them.
4. `test/agentic/routing.test.js` keeps the manifest valid: every referenced agent, skill, instruction, doc, test, and path must exist, and the dispatcher must mention every role agent.

## Shared Commands

- Install: `npm ci --ignore-scripts --no-audit --no-fund`
- Development: `npm start`
- HTTPS development: `npm run starttls`
- Focused test: `npm test -- --runInBand test/platform/ride.test.js`
- Test by name: `npm test -- --runInBand test/platform/ride.test.js -t "test name"`
- Full tests: `npm test -- --runInBand`
- Serialized build integration tests: `npm run test:build`
- Production build: `npm run build`
- Optional local container check: `npm run check:container`
- Container build: `podman build -t too-many-watts:local .` or `docker build -t too-many-watts:local .`

## Local Test Hosting (workspace `coding.vanliefde.eu` only)

When the user asks to host the app for testing in this code-server workspace, use the
prepared procedure instead of debugging hosting from scratch. Agents share this
workspace, so each hosting session picks its own random free port instead of a fixed
one; sessions are keyed per repo/worktree path, and concurrent agents never collide:

- `bash ~/tmw-host/host.sh --rebuild` builds the production bundle with relative asset
  URLs (`parcel build --public-url ./` plus the repo's post-build scripts) and serves
  the current worktree's `dist/` on `0.0.0.0:<random-port>`; drop `--rebuild` to reuse
  the existing `dist/`. A live session is reused on re-run; `host.sh --status` shows
  the session's port and URL, `host.sh --stop` stops it, and `--port <n>` forces a
  port when a specific one is genuinely needed.
- `node ~/tmw-host/verify.mjs` boots the app headless on its own random port through a
  prefix-stripping proxy simulation and fails on any broken request (absolute asset
  URLs fail here, which is exactly what would break behind the real proxy).
- The app is then at `https://coding.vanliefde.eu/proxy/<port>/` (the URL that
  `host.sh` prints); tell the user to hard-refresh (Ctrl+Shift+R).

Settled constraints (full background in `~/tmw-host/README.md`): code-server's
`/proxy/<port>/` strips the prefix, so absolute asset URLs never work; Parcel's dev
server cannot serve behind that proxy (`npm start` is for direct local access only);
the static production build above is the only supported path. If `~/tmw-host/` is
missing (fresh workspace), re-create it from that README before hosting.

Workspace shell quirk: code-server injects its own bundled directory into
`LD_LIBRARY_PATH` for every shell it spawns, which makes the system `node` fail with
`GLIBCXX`/`CXXABI` loader errors. In this workspace, run Node commands with
`env -u LD_LIBRARY_PATH` (for example
`env -u LD_LIBRARY_PATH /usr/bin/node node_modules/.bin/jest --runInBand ...`) or
unset `LD_LIBRARY_PATH` once per shell; outside this workspace no workaround is needed.

## Execution Rules

- Preserve browser-only and local-data behavior. Do not introduce an account server or server-side Coach.
- Follow the smallest relevant test first, then the build or runtime check that covers changed behavior.
- Do not silently convert unavailable sensor/provider/history data into zero or an empty success.
- Preserve unit, ID, storage, Trusted Types, mobile-layout, and backup invariants in `.github/instructions/too-many-watts-standards.instructions.md`.
- Do not commit, push, open a PR, alter GitHub Settings, or publish an image unless the user explicitly requests that operation.
- Stop and escalate when requirements are ambiguous, data formats or storage schemas may change incompatibly, security boundaries are unclear, or repository settings are required.

