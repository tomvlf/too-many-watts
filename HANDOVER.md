# Handover — branch `fix/tz-stable-ci`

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
- `proposals/menu-horizontal-scrollbar/` (README status/results, probe path fix,
  refreshed `probe-output.log` + `menu-*.png`, new `menu-preboot-*.png` + `more-open-*.png`)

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
scrollbar. Investigation + fix artifacts live in `proposals/menu-horizontal-scrollbar/`
(README with findings and post-fix results, re-runnable `probe-menu.cjs`,
`probe-output.log`, `menu-*.png` screenshots) — per repo convention these are NOT
only in `/tmp`.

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

Post-fix probe (re-run after `npm run build`, output in
`proposals/menu-horizontal-scrollbar/probe-output.log`):

- Mobile 320/390/700: `.sidebar` clientW 298/368/678 (= `innerWidth - 22`: 10px gap
  + 1px border per side; was stuck at 246), `hOverflow: false` on sidebar, nav, tab
  and more-menu panel (also with the More menu open), `overflow-x: clip` computed.
- 701 desktop: no horizontal overflow. Page never overflowed at any width.
- Pre-boot fallback (`.mobile-app` removed at ≤700px, `menu-preboot-*.png`):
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
(`h = 800 − 75`), panel fully visible (`scrollHeight == clientHeight`), screenshots
`proposals/menu-horizontal-scrollbar/more-open-*.png`. Focused suites
(mobile, ui, branding, events) pass; full suite unchanged (1194 pass, same 1
pre-existing failure). Details in `proposals/menu-horizontal-scrollbar/README.md`.

## How to reproduce / verify

- Build + probe the menu:
  `npm run build` then `node proposals/menu-horizontal-scrollbar/probe-menu.cjs`
  (serves `dist/` itself on 127.0.0.1:4174, writes screenshots + `probe-output.log`
  next to the script).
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
- Investigation/proposal artifacts belong in `proposals/<topic>/`, not only in
  `/tmp` or a scratchpad — done for the scrollbar probe.
- New `xf` event names must be registered in `src/state/events.js`
  (`test/state/events.test.js` enforces).
- After `npm run test:coverage`, `npm run check:ratchet` enforces per-file coverage
  floors (`scripts/coverage-ratchet.json`); it is wired into `npm run check`.

## Environment notes

- `node_modules` was reinstalled this session (`npm ci --ignore-scripts --no-audit
  --no-fund`) and Playwright Chromium installed (`npx playwright install chromium`)
  — both were missing after the fresh checkout.
- Scratch file from this session: `probe-preboot.cjs` in the OS temp dir (one-off
  pre-boot nav probe; its screenshots were saved into `proposals/menu-horizontal-scrollbar/`).
- No dev server is left running; ports 4174/4175 were freed by the probes.
- `dist/` is current with the uncommitted source changes (built after the edits).
- Known pre-existing failure (not caused by this work, verified via `git stash` on
  `cba1629`): `test/platform/html-sinks.test.js` fails on Windows because
  `path.relative()` yields `src\\html.js`, missing the `src/html.js` allowlist entry.
