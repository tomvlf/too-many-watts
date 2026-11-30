# Handover — branch `fix/tz-stable-ci`

Working state as of this handover. All changes are **uncommitted** on branch
`fix/tz-stable-ci` (do not commit/push/PR unless the user asks — repo AGENTS.md rule).

Modified files (see `git diff`):

- `src/css/platform.css`
- `src/css/cyberpunk.css`
- `src/views/microcycle-review.js`
- `test/coaching/microcycle-review-ui.test.js`
- `doc/repository-ai-audit.md` (In-Flight Work Registry row added)
- `proposals/menu-horizontal-scrollbar/` (new: investigation record, see below)

## Done in this session

1. **Floating bottom menu (mobile ≤700px)** — `.mobile-app .sidebar` is now a
   floating pill: `inset: auto var(--tab-bar-gap) calc(var(--tab-bar-gap) +
   env(safe-area-inset-bottom, 0px))`, full `1px` border, `border-radius: 18px`,
   drop shadow (`platform.css:623,629`; cyberpunk override `cyberpunk.css:2016`).
   `--tab-bar-height` and `scroll-padding-bottom` now include the 10px gap so
   content, the more-menu overlay, and sticky ride actions still clear the bar.
   - Tests: `test/platform/mobile.test.js`, `test/platform/branding.test.js` pass;
     `npm run build` green.
   - **Suspected regression to fix**: the new rule dropped `width: 100%`, so the
     base `.sidebar { width: 230px }` (`platform.css:37`) now wins (fixed element
     with left+right+width → width wins). Probe measured the bar only 246px wide
     at viewports 320/390/700. Fix: add `width: auto` to `.mobile-app .sidebar`.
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

## In progress: horizontal scrollbar sometimes visible in the menu

User screenshot showed a menu bar with a "Settings" row and a native horizontal
scrollbar. Investigation artifacts live in `proposals/menu-horizontal-scrollbar/`
(README with findings, re-runnable `probe-menu.cjs`, `probe-output.log`,
`menu-*.png` screenshots) — per repo convention these are NOT only in `/tmp`.

Probe findings (dist served on 127.0.0.1:4174, widths 320/390/700 mobile, 701 desktop,
route `#/settings`):

- Mobile: `.sidebar nav` had `scrollWidth 234 > clientWidth 230` (~4px overflow);
  largely caused by the `width: 230px` regression above.
- `@media (max-width: 700px) body:not(.mobile-app) .sidebar nav { display: flex;
  overflow: auto; }` (`platform.css:955`) shows a real horizontal scrollbar when
  the 8 route links don't fit — matches the screenshot; visible pre-boot / during
  the ≤700px classification gap.
- `@media (min-width: 701px)` sets `.sidebar`/`nav` `overflow-y: auto`
  (`platform.css:939-940`), so `overflow-x` computes to `auto` too.
- `.more-menu-panel` (`overflow-y: auto`, `platform.css:641`) measured no
  horizontal overflow when open, but `overflow-x` computes to `auto` there as well.
- The page itself never overflowed (`docScrollW == clientW` at all widths).

Planned fix direction (not implemented yet):

1. Add `width: auto` to `.mobile-app .sidebar` (repairs pill width + the 4px nav
   overflow).
2. Make a visible horizontal scrollbar impossible in the menu: `overflow-x: clip`
   on `.mobile-app .sidebar` and its `nav`; for the `body:not(.mobile-app)` ≤700px
   nav either prevent overflow or hide the scrollbar (`scrollbar-width: none` +
   `::-webkit-scrollbar { display: none }`, pattern at `cyberpunk.css:2262-2267`).
3. Re-run the probe: expect `hOverflow: false` everywhere and sidebar
   `clientW == innerWidth - 20` at mobile widths.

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

- Scratch files from this session still in `/tmp` (copies now in `proposals/`):
  `/tmp/static-server.cjs`, `/tmp/probe-menu.cjs`, `/tmp/probe.out`, `/tmp/menu-*.png`.
- No dev server is left running; port 4174 was freed. Parcel processes were killed.
- `dist/` is current with the uncommitted source changes (built after the edits).
