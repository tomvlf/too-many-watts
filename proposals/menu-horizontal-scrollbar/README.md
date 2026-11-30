# Menu horizontal scrollbar investigation

Status: fixed (landed in `src/css/platform.css`; verified by re-running the probe)

## Context

User report: "sometimes there is a horizontal scrollbar visible in the menu" — a
screenshot showed a dark menu bar with a "Settings" row (accent left bar) and a
native horizontal scrollbar underneath.

Related in-flight change on branch `fix/tz-stable-ci`: the mobile bottom tab bar
(`.mobile-app .sidebar`) was just restyled into a floating pill (inset from the
edges, full border, `border-radius: 18px`) in `src/css/platform.css:629` and
`src/css/cyberpunk.css:2016`.

## Findings (probe: `probe-menu.cjs`, output in `probe-output.log`, screenshots `menu-*.png`)

Probe served `dist/` on 127.0.0.1:4174 and measured menu elements at viewports
320 / 390 / 700 (mobile) and 701 (desktop), route `#/settings`:

- At all mobile widths the sidebar measured only 246px wide (clientW), identical
  at 320/390/700 — expected `viewport - 20px`. Cause: the new
  `.mobile-app .sidebar` rule dropped `width: 100%` and the base `.sidebar`
  (`src/css/platform.css:37`) still sets `width: 230px`; with `left`+`right`+`width`
  set on a fixed element, `width` wins and `right` is ignored. **Suspected
  regression from the floating-pill change — fix: add `width: auto` to the mobile
  rule.**
- `.sidebar nav` at mobile widths: `scrollWidth 234 > clientWidth 230` (~4px
  horizontal overflow inside the tab bar, so tabs can stick out of the pill).
- Desktop narrow fallback `@media (max-width: 700px) body:not(.mobile-app)
  .sidebar nav { display: flex; overflow: auto; }` (`src/css/platform.css:955`)
  shows a real horizontal scrollbar when the 8 route links do not fit — this
  matches the user screenshot (text links + accent bar + scrollbar). This mode is
  visible before JS adds `mobile-app` (boot/resize gap at ≤700px).
- `@media (min-width: 701px)` gives `.sidebar`/`nav` `overflow-y: auto`
  (`platform.css:939-940`), which makes `overflow-x` compute to `auto` as well.
- `.more-menu-panel` (`overflow-y: auto`, `platform.css:641`) measured no
  horizontal overflow when open at 320–700px, but `overflow-x` also computes to
  `auto` there.
- Page itself never overflowed horizontally in the probe (`docScrollW == clientW`
  at all widths).

## Fix (implemented)

In `src/css/platform.css`:

1. `.mobile-app .sidebar` now has `width: auto` — the base `.sidebar` rule
   (`width: 230px`, platform.css:37) no longer wins over the fixed pill's
   left+right insets, so the bar spans `viewport - 2 * --tab-bar-gap` again.
2. `overflow-x: clip` on `.mobile-app .sidebar`, `.mobile-app .sidebar nav`,
   `.mobile-app .more-menu-panel`, and on the ≥701px `body:not(.mobile-app)`
   `.sidebar`/`.nav` (where `overflow-y: auto` used to make `overflow-x` compute
   to `auto`). `clip` keeps the other axis scrollable while making a horizontal
   scrollbar impossible.
3. ≤700px `body:not(.mobile-app) .sidebar nav` (the pre-boot/resize-gap fallback,
   the mode in the user screenshot): kept horizontally scrollable
   (`overflow-x: auto; overflow-y: hidden`) but the scrollbar is hidden with
   `scrollbar-width: none` + `::-webkit-scrollbar { display: none }`, the same
   pattern as `.settings-chips` in `src/css/cyberpunk.css`.

## Post-fix probe results (`probe-output.log`, re-run after `npm run build`)

- Mobile 320/390/700: `.sidebar` clientW 298/368/678 = `innerWidth - 22`
  (10px gap + 1px border per side; previously stuck at 246), `hOverflow: false`
  on `.sidebar`, `.sidebar nav`, `.sidebar nav .tab` and `.more-menu-panel`
  (also with the More menu open), `overflow-x: clip` computed everywhere.
- 701 desktop: no horizontal overflow; `overflow-x: clip`, `overflow-y: auto`.
- Page never overflowed (`docScrollW == docClientW` at all widths).
- Pre-boot fallback (`.mobile-app` removed at ≤700px, screenshots
  `menu-preboot-*.png`): nav computes `scrollbar-width: none`,
  `overflow-x: auto / overflow-y: hidden`, `offsetW - clientW <= 2` → no classic
  scrollbar can render even when the links overflow.
- `test/platform/mobile.test.js`, `test/platform/branding.test.js`,
  `test/coaching/microcycle-review-ui.test.js` pass; `npm run build` green.

Note: `probe-menu.cjs` had an off-by-one in its repo-root path
(`'..', '..', '..'` from `proposals/menu-horizontal-scrollbar`); fixed to two
levels up so the committed script is re-runnable from its checked-in location.

## Second bug found while verifying: More menu opened as a tiny sliver

Status: fixed (same change set; verified by geometry probe + screenshots).

User report: "opening of the menu wasn't working great, only a small part of the
menu was visible."

Root cause: the `#more-menu` overlay was rendered inside `<aside class="sidebar">`
(`src/platform/ui.js`), and the always-loaded `cyberpunk.css` gives the mobile
pill `backdrop-filter: blur(18px)` (`cyberpunk.css:2022`). A `backdrop-filter` on
an ancestor makes `position: fixed` descendants resolve against that ancestor
instead of the viewport, so `.more-menu { position: fixed; inset: 0 0
var(--tab-bar-height) }` collapsed to **zero height** at the bottom of the ~59px
pill. Measured before the fix (320/390/700, menu open): menu rect `h: 0` at
`y: 723`, panel `h: 29` with `scrollHeight: 183` — a 29px sliver of a 183px menu.

Fix: move the overlay out of the sidebar in `src/platform/ui.js` — `#more-menu`
is now a direct child of `#platform` (after `</aside>`), created by a `moreMenu()`
template and synced in the 700px resize handler; the four
`.mobile-app #platform .sidebar .more-menu …` selectors in `platform.css` /
`cyberpunk.css` became `.mobile-app #platform .more-menu …`.

Post-fix measurements (menu open, 320/390/700): menu rect `0,0 → viewport width,
h = 800 − 75` (full overlay above the tab bar), panel full width, bottom-anchored,
`scrollHeight == clientHeight` (nothing clipped), `visibleFraction: 1`.
Screenshots `more-open-*.png` show the dimmed full-screen overlay with all More
links visible above the tab bar. All 17 `hOverflow` measurements in
`probe-output.log` remain `false`.

## Artifacts

- `probe-menu.cjs` — self-contained probe; run from repo root after `npm run build`:
  `node proposals/menu-horizontal-scrollbar/probe-menu.cjs`
- `probe-output.log` — last probe output
- `menu-bar-*.png`, `menu-more-*.png`, `menu-top-*.png` — screenshots per width
- `menu-preboot-*.png` — ≤700px `body:not(.mobile-app)` fallback state screenshots
- `more-open-*.png` — More menu open at 320/390/700 after the overlay fix (before the
  fix it rendered as a ~29px sliver; measured geometry in the README above)
