# Menu horizontal scrollbar investigation

Status: in progress (investigation; fix not landed)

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

## Candidate fix direction (not yet implemented)

1. Add `width: auto` to `.mobile-app .sidebar` (repairs the pill width and the
   4px nav overflow it caused).
2. Guarantee no visible horizontal scrollbar in the menu in every mode:
   - `.mobile-app .sidebar` and `.mobile-app .sidebar nav`: `overflow-x: clip`
     (or `hidden`).
   - `body:not(.mobile-app)` ≤700px nav: keep it scrollable if needed but hide the
     scrollbar (`scrollbar-width: none` + `::-webkit-scrollbar { display: none }`),
     same pattern as `.settings-chips` in `src/css/cyberpunk.css:2262-2267`;
     alternatively prevent the overflow entirely.
3. Re-run the probe after the fix and confirm `hOverflow: false` everywhere and
   sidebar `clientW == innerWidth - 20` at mobile widths.

## Artifacts

- `probe-menu.cjs` — self-contained probe; run from repo root after `npm run build`:
  `node proposals/menu-horizontal-scrollbar/probe-menu.cjs`
- `probe-output.log` — last probe output
- `menu-bar-*.png`, `menu-more-*.png`, `menu-top-*.png` — screenshots per width
