# Handover — branch `agents/implement-all-priorities`

## Current handover

The branch contains a broad reliability and test-hardening pass. The requested final review
found one startup-blocking recovery issue, which was fixed before handover.

### Completed work

- Deduplicated simultaneous stopped-ride save attempts in `src/db.js`.
- Added recovery-checkpoint shape validation and checked cleanup of empty checkpoints.
- Invalid checkpoints now remain untouched, emit `activity:recovery:error`, and do not block
  application startup; `src/platform/ui.js` surfaces the error to the rider.
- Backup restore now reports partial completion per storage system when settings, calendar,
  planned workouts or Coach restoration fails after the IndexedDB file transaction commits.
- Added save-failure, retry, discard, backup/restore, Coach reload and provider-authentication
  browser journeys.
- Added keyboard, focus and 200% reflow browser checks.
- Added a separate production-build service-worker/offline Playwright journey and test server.
- Added physical-device/provider qualification documentation.
- Consolidated order-dependent tests and removed impossible skipped examples.

### Review fixes applied

1. A corrupt recovery checkpoint originally threw during startup, causing a permanent
   "application could not be opened" state. It now dispatches the registered recovery error,
   leaves the checkpoint untouched, and allows the rest of the application to open.
2. The partial backup-restore test now binds the original `localStorage.setItem` receiver,
   so it reaches the intended calendar-write failure instead of throwing from an unbound host
   method.

### Validation performed

- `git diff --check`: passed.
- Changed-file ESLint, including the new event, source, Jest, Playwright and server files: passed.
- Focused recovery/backup/event Jest run: 37 tests passed.
- All directly changed Jest suites: 163 tests passed.
- `npm run check:affected -- --dry-run`: completed and selected the expected Jest, links,
  build and E2E surfaces.
- `npm run check:affected`: lint, affected Jest, links and build completed; E2E then stopped
  because the Playwright Chromium binary was missing.
- Chromium was installed with `npx playwright install chromium`.
- The rerun of `npm run check:affected` was started, then deliberately stopped by the user.

### Not completed

Resolved in the follow-up session (work is committed on `master` as `48d849b`):

- The affected E2E rerun completed: `npm run test:e2e` — 88 passed (2.7m). The Playwright
  Chromium system libraries were missing (`libnspr4.so` etc.); fixed with
  `npx playwright install-deps chromium`.
- `npm run test:e2e:pwa` — 1 passed (production build, service worker activates, dashboard
  reloads offline).
- `npm run check:prepush` — exit 0, all stages passed: lint, important (cached), coverage
  (176 suites / 1859 tests), ratchet, build, links.
- The branch is therefore fully verified through the final integration gate.

### Important files

- Recovery behavior: `src/db.js`, `src/models/models.js`, `src/platform/ui.js`,
  `src/state/events.js`
- Restore reporting: `src/storage/backup.js`, `test/server/backup.test.js`
- Browser journeys: `test/e2e/critical-journeys.spec.js`, `test/e2e/accessibility.spec.js`
- Production PWA smoke test: `test/e2e-pwa/offline.spec.js`,
  `playwright.production.config.js`, `scripts/serve-production-test.mjs`
- Qualification and testing docs: `doc/hardware-qualification.md`,
  `doc/testing-strategy.md`, `doc/code-guide.md`

## Previous historical handover

**Status: historical (superseded).** Everything described below was committed on `master`
(`cba1629 fix`, the scrollbar/Menu fixes via PRs #39/#41); this file is kept as the session
record, not as a description of the current working tree. Current uncommitted work on
`master` is registered in [doc/repository-ai-audit.md](doc/repository-ai-audit.md)
(In-Flight Work Registry). Do not commit/push/PR unless the user asks — repo AGENTS.md rule.

Working state as of this handover. The earlier session's changes were committed as
`cba1629 fix` on `master`; the scrollbar fix below was uncommitted on `master` at the time.

Modified files vs `cba1629` (see `git diff`):

- `src/css/platform.css` (scrollbar fix: `width: auto` + `overflow-x: clip` rules,
  hidden scrollbar on the ≤700px non-mobile nav; `.more-menu a` selectors de-coupled
  from `.sidebar`)
- `src/css/cyberpunk.css` (same `.more-menu a` selector change)
- `src/platform/ui.js` (`#more-menu` overlay moved out of `aside.sidebar` to a direct
  child of `#platform`, synced on 700px resize — the pill's `backdrop-filter` collapsed
  the fixed overlay to a ~29px sliver)
- `doc/repository-ai-audit.md` (registry row updated to "fix landed")
- `HANDOVER.md` (this file)

## Done in this session

1. **Floating bottom menu (mobile ≤700px)** — `.mobile-app .sidebar` is now a
   floating pill: `inset: auto var(--tab-bar-gap) calc(var(--tab-bar-gap) +
   env(safe-area-inset-bottom, 0px))`, full `1px` border, `border-radius: 18px`,
   drop shadow (`platform.css:623,629`; cyberpunk override `cyberpunk.css:2016`).
   `--tab-bar-height` and `scroll-padding-bottom` now include the 10px gap so
   content, the more-menu overlay, and sticky ride actions still clear the bar.
   - Tests: `test/platform/mobile.test.js`, `test/platform/branding.test.js` pass;
     `npm run build` green.
   - **Regression fixed**: the new rule had dropped `width: 100%`, so the base
     `.sidebar { width: 230px }` (`platform.css:37`) won (fixed element with
     left+right+width → width wins); the bar measured only 246px wide at 320/390/700.
     Fixed with `width: auto` on `.mobile-app .sidebar` — probe now measures
     `innerWidth - 22` (10px gap + 1px border per side). See the scrollbar section below.
2. **Coach page "today" block removed** — the `data-today-recommendation` card
   ("TODAY / Recovery and rest today / Evidence snapshot / Feeling like riding
   today?") is gone from the Coach page: `todayRecommendationView()` and its call
   in `planView` were deleted from `src/views/microcycle-review.js`, along with
   the now-unused snapshot computation. The similar home-dashboard card in
   `src/platform/ui.js` was intentionally left alone. Tests updated in
   `test/coaching/microcycle-review-ui.test.js` (now asserts the block is absent).
   - Tests: all 23 `test/coaching/` suites (256 tests), `test/platform/ui.test.js`,
     `test/platform/train-now-ui.test.js`, `test/views/`, `test/state/events.test.js`
     (142 tests) pass; `npm run build` green.

## Done: horizontal scrollbar sometimes visible in the menu

User screenshot showed a menu bar with a "Settings" row and a native horizontal
scrollbar.

Pre-fix probe findings (dist served on 127.0.0.1:4174, widths 320/390/700 mobile,
701 desktop, route `#/settings`):

- Mobile: `.sidebar nav` had `scrollWidth 234 > clientWidth 230` (~4px overflow);
  largely caused by the `width: 230px` regression above.
- `@media (max-width: 700px) body:not(.mobile-app) .sidebar nav { display: flex;
  overflow: auto; }` (`platform.css:955`) showed a real horizontal scrollbar when
  the 8 route links didn't fit — matches the screenshot; visible pre-boot / during
  the ≤700px classification gap.
- `@media (min-width: 701px)` sets `.sidebar`/`nav` `overflow-y: auto`
  (`platform.css:939-940`), so `overflow-x` computed to `auto` too.
- `.more-menu-panel` (`overflow-y: auto`, `platform.css:641`) had no horizontal
  overflow when open, but `overflow-x` computed to `auto` there as well.
- The page itself never overflowed (`docScrollW == clientW` at all widths).

Fix landed in `src/css/platform.css` (uncommitted on `master`):

1. `width: auto` on `.mobile-app .sidebar` — repairs the pill width (the base
   `.sidebar { width: 230px }` was winning over the fixed left+right insets) and
   the 4px nav overflow it caused.
2. `overflow-x: clip` on `.mobile-app .sidebar`, `.mobile-app .sidebar nav`,
   `.mobile-app .more-menu-panel`, and the ≥701px `body:not(.mobile-app)`
   `.sidebar`/`.nav` — a visible horizontal scrollbar is now impossible in every
   menu mode while the vertical axis stays scrollable.
3. ≤700px `body:not(.mobile-app) .sidebar nav` keeps `overflow-x: auto` (links
   stay touch-scrollable) but the scrollbar is hidden: `scrollbar-width: none` +
   `::-webkit-scrollbar { display: none }` (pattern from `cyberpunk.css`).

Post-fix probe (re-run after `npm run build`):

- Mobile 320/390/700: `.sidebar` clientW 298/368/678 (= `innerWidth - 22`: 10px gap
  + 1px border per side; was stuck at 246), `hOverflow: false` on sidebar, nav, tab
  and more-menu panel (also with the More menu open), `overflow-x: clip` computed.
- 701 desktop: no horizontal overflow. Page never overflowed at any width.
- Pre-boot fallback (`.mobile-app` removed at ≤700px):
  nav computes `scrollbar-width: none`, `overflow-x: auto / overflow-y: hidden`,
  no classic scrollbar can render.
- `probe-menu.cjs` repo-root path fixed (was `'..','..','..'` — one level too
  many — so the checked-in script runs from its own location).
- Tests: focused suites (mobile, branding, microcycle-review-ui) pass;
  `npm run build` green. Full `npm test -- --runInBand`: 1194 passed, 1 failed —
  `test/platform/html-sinks.test.js`, a PRE-EXISTING failure on the committed tree
  (verified via `git stash`): on Windows `path.relative` returns `src\\html.js`
  which misses the `src/html.js` allowlist. Unrelated to this work; not fixed here.

### Second bug in the same area: More menu opened as a tiny sliver — fixed

While verifying, the open-More-menu screenshots showed the overlay missing. Geometry
probe (before fix, 320/390/700): `#more-menu` lived inside `aside.sidebar`, whose
`backdrop-filter: blur(18px)` (cyberpunk.css, always loaded) turns `position: fixed`
into pill-relative — menu rect `h: 0`, panel 29px of 183px scrollHeight.

Fix in `src/platform/ui.js`: `#more-menu` is now a direct child of `#platform`
(after `</aside>`), built by a `moreMenu()` template and synced in the resize
handler; CSS selectors `.sidebar .more-menu a…` → `.more-menu a…` in platform.css
and cyberpunk.css. After fix: overlay covers the viewport above the tab bar
(`h = 800 − 75`), panel fully visible (`scrollHeight == clientHeight`). Focused suites
(mobile, ui, branding, events) pass; full suite unchanged (1194 pass, same 1
pre-existing failure).

## How to reproduce / verify

- Focused tests: `npm test -- --runInBand test/platform/mobile.test.js
  test/platform/branding.test.js test/coaching/microcycle-review-ui.test.js`
- Full: `npm test -- --runInBand`; production build: `npm run build`.
- E2E: `npm run test:e2e` (Playwright, starts parcel on 4174 itself; Chromium is
  installed). Note: `parcel` dev-server cold start was very slow in this session —
  prefer serving `dist/` statically for quick probes.

## Repo rules to respect (from AGENTS.md / ~/.vibe/AGENTS.md)

- Browser-only app, no backend; keep unit/ID/storage/Trusted Types invariants.
- Never commit, push, open a PR, or publish unless explicitly asked.
- Register in-flight work in the "In-Flight Work Registry" in
  `doc/repository-ai-audit.md` (row for this branch/UI work already added).
- New `xf` event names must be registered in `src/state/events.js`
  (`test/state/events.test.js` enforces).
- After `npm run test:coverage`, `npm run check:ratchet` enforces per-file coverage
  floors (`scripts/coverage-ratchet.json`); it is wired into `npm run check`.

## Environment notes

- `node_modules` was reinstalled this session (`npm ci --ignore-scripts --no-audit
  --no-fund`) and Playwright Chromium installed (`npx playwright install chromium`)
  — both were missing after the fresh checkout.
- Scratch file from this session: `probe-preboot.cjs` in the OS temp dir.
- No dev server is left running; ports 4174/4175 were freed by the probes.
- `dist/` is current with the uncommitted source changes (built after the edits).
- Known pre-existing failure (not caused by this work, verified via `git stash` on
  `cba1629`): `test/platform/html-sinks.test.js` fails on Windows because
  `path.relative()` yields `src\\html.js`, missing the `src/html.js` allowlist entry.
