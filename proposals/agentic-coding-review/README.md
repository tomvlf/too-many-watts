# Review: making the repository easier to work in for agentic coding

Status: proposed
Date: 2026-11-29
Artifacts: [probe-module-map.mjs](probe-module-map.mjs) (re-runnable from the repo root),
[module-map.snapshot.txt](module-map.snapshot.txt) (captured output, no run needed)

## Context and method

The request: review the repository and propose improvements for agentic coding — i.e. changes
that let an AI coding agent (Claude Code, Copilot, Cursor, Cline, Vibe, ...) navigate, change,
and verify work in this repo with less guessing and fewer mistakes.

Method: read the agent-facing entry points (`AGENTS.md`, `CLAUDE.md`, `.clinerules`,
`.cursor/rules/too-many-watts.mdc`, `.github/copilot-instructions.md`,
`.github/agents/*.agent.md`, `.github/skills/*/SKILL.md`,
`.github/instructions/*.instructions.md`, `doc/code-guide.md`, `doc/repository-ai-audit.md`,
`doc/agent-system.md`, `doc/ai-migration-plan.md`), then measured the code with the probe
script in this folder (170 src JS files, 105 test files, fan-in from the import graph, per-file
coverage from `coverage/lcov.info`). One focused test run
(`npm test -- --runInBand test/platform/router.test.js`) confirmed the documented commands
work as written.

## What already works well (keep it)

- `AGENTS.md` is a strong cross-client entry point: a routing table maps each change area to
  implementation owners and nearest tests, plus the minimal investigation loop and shared
  commands. Verified: the focused test command it documents passes.
- Pointer files for Claude/Cline/Cursor/Copilot instead of duplicated instructions — no drift.
- Five role agents with explicit authority/restriction/escalation sections, eight skills,
  and instruction files with `applyTo` globs.
- Quality gates agents can rely on: `npm run check` = lint + coverage thresholds
  (68/68/65/69) + build + internal-link check; `scripts/check-internal-links.mjs` covers
  `doc/`, `proposals/` and HTML, so doc edits by agents are link-checked.
- Module header comments (e.g. `src/platform/ui.js`, `src/platform/router.js`) and the
  beginner code guide make the event model (`xf`), the `db` live-state vs IndexedDB
  distinction, and unit rules explicit.
- Measured baseline: ~71% line coverage overall; 105 test files; generated FIT profile
  dictionaries are isolated under `src/fit/profiles/`.

## Findings (measured)

| # | Finding | Evidence |
|---|---|---|
| F1 | Event names are mostly scattered string literals: 152 distinct `xf.dispatch/sub/reg` names in `src/`, only 16 centralized in `src/state/events.js`; `DB_EVENTS.field()` exists but is never used, so even `db:*` names are written as literals. | grep over `src/`; `src/state/events.js` |
| F2 | Security-critical syntax is enforced only by prose. ESLint has ~10 core rules; nothing bans `innerHTML`, `insertAdjacentHTML`, `eval`, `new Function`, or `fetch` outside allowlisted origins. Today only `src/html.js` touches those sinks (verified by grep), but an agent can violate the standard without any tool feedback. | `eslint.config.js`, grep over `src/` |
| F3 | No machine-readable module map. No `llms.txt`; the AGENTS.md routing table is hand-maintained and cannot detect drift (e.g. a new `src/` file missing from the table). 93 of 170 src files have no same-named test, so "where is the test for X" needs tribal knowledge. | repo root; probe output |
| F4 | Largest modules are hard to edit in one agent pass: `src/models/models.js` 2141L (fan-in 17), `src/platform/ui.js` 2074L, `src/views/data-views.js` 2040L, `src/ant/message.js` 1678L, `src/workouts/zwo.js` 1189L. | probe output |
| F5 | Coverage passes globally but has per-file blind spots in files agents touch often: `data-views.js` 11% lines (692 coverable), `utils.js` 26%, `db.js` 40%, `models.js` 60%, `physics.js` 58%, `ble/service.js` 0%, `ble/characteristic.js` 0%. | `coverage/lcov.info` via probe |
| F6 | Real-browser evidence is thin: exactly 1 Playwright spec (`test/e2e/app.spec.js`, 33 lines), while `doc/repository-ai-audit.md` itself lists missing real-browser journeys (ride start/save/discard, backup/restore, mobile resize, offline SW). | `test/e2e/`, audit doc |
| F7 | Agent-facing docs overlap and can drift: `doc/agent-system.md`, `doc/agent-ecosystem.html` (a second, HTML rendering), and `doc/repository-ai-audit.md` all describe the agent ecosystem; the audit's counts (97 suites) already differ from the current 105 test files. | `doc/` |
| F8 | Process hygiene: the working tree carried unstaged deletions of prior `proposals/` folders (later committed as `deb57eb`), which the `proposals/` convention says to keep; recent history also has terse commit messages ("x"). Agents working on a dirty tree risk mixing unrelated changes. | `git status`, `git log` |

Update 2026-11-29: the three deleted proposal folders (`backgrounds`, `hr-zones-settings`,
`mobile-menu`) were formally retired — restored from `78d3db8` into the working tree with
`Status: retired` in each README and listed under "Retired proposals" in
`proposals/README.md`.

## Proposals

### P1 — Enforce the security sinks in ESLint, not just in prose (from F2)

Add `no-restricted-syntax` / `no-restricted-properties` rules banning `innerHTML`,
`insertAdjacentHTML`, `outerHTML`, `eval`, `new Function`, and document.write in
`src/**` and `test/**`, with a narrow override allowing them only in `src/html.js`
(the single Trusted Types sink). Optionally ban `fetch(`/`XMLHttpRequest` to origins other
than `intervals.icu` via a custom rule or a contract test.

- Options: (a) ESLint rules — runs in `npm run lint`, agents see failures immediately;
  (b) a contract test that greps `src/` (flexible, but only fails in Jest);
  (c) both. Trade-off: (a) is rigid but this repo wants rigidity at the security boundary.
- Recommendation: (c), ESLint first. Effort: small. Risk: low; grep shows no current violations
  outside `src/html.js`.
- Status: implemented (working tree, uncommitted). The contract test already existed as
  `test/platform/html-sinks.test.js`; this change added the ESLint layer in `eslint.config.js`
  (`no-restricted-syntax` for `innerHTML`/`outerHTML`/`insertAdjacentHTML`/`document.write`/
  `DOMParser`/`parseFromString` in `src/**`, plus worker/`serviceWorker.register` requiring
  `trustedScriptURL`; `no-eval`/`no-new-func`/`no-implied-eval` everywhere; `src/html.js` is the
  only exempt file; tests/scripts keep `innerHTML` for jsdom mounting but not dynamic code).
  Verified: `npm run lint` passes, deliberate violations in `src/` and `test/` fail with clear
  messages, full Jest suite passes (1077 passed / 11 pre-existing skips), link check passes.
  `.github/instructions/too-many-watts-security.instructions.md` now states the bans are
  lint-enforced.

### P2 — Event-name contract test + complete the registry (from F1)

Add `test/state/events.test.js` that statically extracts every `xf.dispatch/sub/reg('...')`
literal in `src/` and fails on any name not present in `src/state/events.js` (plus a small
documented allowlist for dynamic `db:<field>` names). Migrate existing literals incrementally;
use `DB_EVENTS.field(field)` for `db:*` so that helper stops being dead code.

- Options: (a) full migration of all 152 names now (large, churny diff across many modules);
  (b) contract test + incremental migration (agents must register new names, old ones migrate
  as touched). Trade-off: (a) is cleaner long-term but risks regressions in event wiring;
  (b) gives agents a guardrail today with minimal diff.
- Recommendation: (b) now, (a) as background cleanup. Effort: small for the test, medium for
  migration. Risk: low — names are strings, so a missed rename fails loudly in the test.
- Status: implemented (working tree, uncommitted). `src/state/events.js` now also exports
  `DYNAMIC_EVENT_PATTERNS` (glob patterns for template-built names such as `db:*`, `ui:*`,
  `*:connected`) and `UNMIGRATED_EVENTS` (the 147 legacy literals still used directly, a
  documented allowlist that only shrinks). New `test/state/events.test.js` fails on any
  unregistered event literal in `src/`, on dynamic templates outside the patterns, and on
  allowlist entries no longer used; `DB_EVENTS.field('x')` call sites count as registered.
  Verified: test passes; probes with an unregistered literal, an unregistered dynamic pattern,
  and a stale allowlist entry each fail the expected test; AGENTS.md documents the rule.

### P3 — Machine-readable module map + `llms.txt` (from F3)

Adopt the probe in this folder as `scripts/module-map.mjs` with an `npm run map` script that
prints/refreshes `doc/module-map.md`: every `src/` module with lines, fan-in, nearest test
file, and coverage, plus a check that every top-level `src/` area appears in the AGENTS.md
routing table. Add a root `llms.txt` pointing to `AGENTS.md`, the `doc/` guides, and the
module map, so any llms.txt-aware agent gets the map without reading the whole repo.

- Options: (a) committed generated doc (can drift between runs, but reviewable and
  link-checked); (b) script-only, agents run it on demand (always fresh, but requires the
  agent to know it exists); (c) both — generate on demand, commit a snapshot per release.
- Recommendation: (c). Effort: small (script already written here). Risk: low; inert until
  wired into `package.json`.
- Status: implemented (working tree, uncommitted). `scripts/module-map.mjs` (report to stdout,
  `--update-doc` writes `doc/module-map.md`, exits 1 when a top-level `src/` module directory is
  missing from the AGENTS.md routing table — currently 0 missing), `doc/module-map.md` generated,
  root `llms.txt`, and `npm run map` / `npm run map:update` in `package.json`. Drift check passes.

### P4 — Coverage ratchet on changed files + fill the worst blind spots (from F5)

Keep the global thresholds, and add a CI step that fails when a PR lowers coverage of any
*changed* file (jest `--coverage --collectCoverageFrom` on the diff, or a small script).
Separately, queue targeted tests for the five worst offenders: `src/views/data-views.js`
(11%), `src/utils.js` (26%), `src/db.js` (40%), `src/models/models.js` (60%),
`src/physics.js` (58%) — these are exactly the modules an agent edits for UI/state/ride
changes, where missing tests remove the safety net.

- Options: (a) global thresholds only (status quo — passes while individual files rot);
  (b) per-file minimums for all 170 files (brittle, fails on generated FIT profiles);
  (c) ratchet on changed files + targeted backlog. Trade-off: (c) focuses effort where
  agents actually change code without punishing legacy/generated files.
- Recommendation: (c). Effort: medium. Risk: low; does not change app code.
- Status: implemented (working tree, uncommitted), in the pragmatic per-file-floors form:
  `scripts/check-coverage-ratchet.mjs` + `scripts/coverage-ratchet.json` enforce line-coverage
  floors for 9 key modules after `npm run test:coverage`, wired into `npm run check` as
  `check:ratchet`. Targeted tests landed: new `test/views/data-views.test.js` (41 tests) and
  `test/platform/db-state.test.js` (10 tests), extended `test/utils.test.js` and
  `test/physics.test.js`. Line coverage: data-views.js 11%→92%, utils.js 26%→98%, db.js 40%→57%,
  models.js 60%→67%, physics.js 58%→66%; global lines ~78%. The CI diff-based variant (fail when
  a changed file's coverage drops) remains future work; the floors ratchet only upward.

### P5 — Section maps in the five largest modules, splitting only where safe (from F4)

For `models.js`, `ui.js`, `data-views.js`, `ant/message.js`, `zwo.js` add a header "section
map" comment (responsibility + line ranges, regenerable from the P3 script) so an agent can
jump to the right region instead of reading 2000 lines. Only split a module when its sections
are truly independent; `models.js` (fan-in 17) is the one candidate for a real split, and
only after P4 gives it a coverage safety net.

- Options: (a) refactor/split now (big diff, risk of breaking 17 importers);
  (b) section maps first, split later with tests in place. Recommendation: (b). Effort:
  small for maps, large for splits. Risk: (a) high, (b) low.
- Status: implemented (working tree, uncommitted) as comment-only section maps appended to the
  existing header comments of `src/models/models.js`, `src/platform/ui.js`,
  `src/views/data-views.js`, `src/ant/message.js`, `src/workouts/zwo.js` — top-level declarations
  with line numbers and a one-line responsibility each, plus the grep command to regenerate.
  Verified comment-only via `git diff`, lint clean, nearest suites pass (341 tests), and
  `test/state/events.test.js` still passes (no `xf.*('...')`-looking strings in the comments).

### P6 — Expand the Playwright gate for the critical journeys (from F6)

Grow `test/e2e/` beyond the single 33-line spec to the journeys the audit already names:
ride start/interval/save/discard, backup export + partial restore with credential exclusion,
mobile/desktop resize with an active ride, service-worker offline reload, and malicious
ZWO/FIT/backup imports. This is what lets an agent change ride/storage/PWA code with
real-browser evidence instead of jsdom-only confidence.

- Options: (a) jsdom-only (status quo — cheap, but not evidence for Bluetooth/CSP/offline);
  (b) a handful of critical Playwright journeys wired into CI; (c) full e2e matrix (slow,
  flaky). Recommendation: (b), matching the testing standards file. Effort: medium-high.
  Risk: medium (flakiness) — mitigate with `--runInBand`-style serial execution and stable
  selectors (`data-action`, route hashes).
- Status: implemented (working tree, uncommitted). New `test/e2e/journeys.spec.js` adds 5
  headless journeys (library filters + workout detail, settings profile/backup/color-scheme,
  coach panel on a fresh profile, editor route, all-routes reload with zero page errors), using
  only id/data-action/data-tab selectors. `npm run test:e2e`: 8 passed (3 existing + 5 new) in
  ~11 s, verified twice for stability.

### P7 — Agent workflow hygiene: one branch per task, keep proposals, one canonical agent doc (from F7, F8)

- Work on a task branch per change so a dirty master tree (currently 42 deletions + 15
  modifications, including deleted `proposals/` folders that the convention says to keep)
  never mixes into agent output. Restore or formally retire the deleted proposals.
- Adopt a commit-message convention for agent-authored commits (the repo already has
  "do not commit unless asked"; add the format for when committing is requested).
- Make `doc/repository-ai-audit.md` the single canonical agent-ecosystem doc; fold or link
  `doc/agent-system.md` and `doc/agent-ecosystem.html` into it and refresh its counts
  (97 suites → 105 test files) so agents are not misled by stale numbers.

- Effort: small. Risk: none (process only).
- Status: implemented (working tree, uncommitted). AGENTS.md gained an "Agent Workflow Hygiene"
  section (task branch per change; the unstaged `proposals/` deletions must be restored or
  formally retired before agent work; conventional `<type>: <summary>` commit messages for
  agent-authored commits only when asked; never commit/publish unless asked; documents
  `npm run map`, `llms.txt`, `npm run check:ratchet`). `doc/repository-ai-audit.md` is now marked
  canonical, links `doc/agent-system.md` (historical) and `doc/agent-ecosystem.html` (static
  rendering), has refreshed counts (108 test files, 107 passing suites, 1169 tests), and records
  P1/P2 as implemented.

## Suggested rollout order

1. P1 (lint guardrails) and P2 (event contract test) — cheap, immediate agent safety.
2. P3 (`llms.txt` + module map) — makes all later navigation easier.
3. P4 blind-spot tests for the five files, then the CI coverage ratchet.
4. P5 section maps; only then consider splitting `models.js`.
5. P6 e2e journeys; P7 hygiene in parallel.

## Out of scope / not proposed

- No framework or TypeScript migration (explicitly barred by the standards unless the user
  approves); no new runtime dependencies for agent tooling; no server-side anything; no
  changes to `src/` from this proposal (proposals stay inert until accepted).
