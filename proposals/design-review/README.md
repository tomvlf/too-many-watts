# Full-Application Design Review

Status: implemented on branch `fix/design-review-fixes` (see "Fixes landed" below)

## Context

Review of the whole platform UI (dashboard, calendar, coach, library, workout detail,
progress, settings, ride cockpit, mobile tab bar and More sheet, plus the `volt` and
`paper` color schemes) against the five installed design skills — `frontend-design`
(Anthropic), `web-design-guidelines` (Vercel, pinned snapshot), `ui-ux-pro-max`,
`impeccable`, `accessibility` (WCAG 2.2) — and the repo's own `brand-guidelines.md` and
`.github/instructions/too-many-watts-product.instructions.md`, which override generic
guidance.

Method: static read of `src/index.html`, `src/css/{base,platform,cyberpunk,schemes}.css`,
`src/platform/ui.js`, plus rendered screenshots of every route at 1440x900 and 390x844
(see `screenshots/`, re-runnable via `shoot.js` with `npx parcel --port 4173`). The app
was served with Parcel 2.16 dev server and captured with Playwright Chromium.

## What already passes (do not churn)

- Brand invariants verified in screenshots and guarded by `test/platform/branding.test.js`:
  backdrop motifs come from `images/backgrounds/` (never the logo), light schemes
  (paper/sage) swap to the dark logo mark, the ride cockpit (`data-route="player"`) hides
  the backdrop and stays light and flat with hairline-separated metrics.
- Skip link exists (`platform.css`), `#platform-message` is `role="status" aria-live="polite"`,
  viewport allows zoom, `prefers-reduced-motion` disables animation/transition
  (`platform.css:1009`, `cyberpunk.css:2232`), tab bar uses `env(safe-area-inset-*)`,
  the More sheet uses `overscroll-behavior: contain`.
- Buttons are `min-height: 46px` (passes the 44px touch target), metrics use
  `font-variant-numeric: tabular-nums`, type is Inter with system fallback at 780–850
  headline weight per brand, panels use 16–18px radii with quiet 1px borders, primary
  actions are navy, mobile tab bar has exactly 5 labeled items.
- Empty states are written well and honor the "missing evidence stays unavailable"
  boundary (e.g. Progress: "No inferred fitness score is shown without sufficient data").

## Findings

### P0 — defects / accessibility

1. **Focus ring painted around the page H1 on every route change.** `ui.js:1327` calls
   `root.querySelector('#route-title').focus()` (also `:1596` for `#main-content`, `:1613`
   for the More menu) on elements with `tabindex="-1"`, and the global rule
   `cyberpunk.css:136` `#platform :focus-visible { outline: 3px solid var(--tmw-cyan) }`
   matches script focus in Chromium, so every route shows a 3px cyan box around the
   title (visible in every screenshot, desktop and mobile). Fix: keep the programmatic
   focus (good for screen readers) but suppress the visual ring on these non-interactive
   targets — `#route-title:focus, #main-content:focus { outline: none; }` — or scope the
   global rule to real interactive elements
   (`#platform :is(a, button, input, select, textarea, summary, [tabindex]:not([tabindex="-1"])):focus-visible`).
2. **Focus-ring contrast fails WCAG 1.4.11 on light surfaces.** Cyan `#00C8F8` on the
   paper background `#F4F7FA` is ~1.9:1 (3:1 required for focus indicators); the
   duplicate rule `platform.css:23` uses `#87cfff`, even lower. The brand guide itself
   says to reserve cyan for dark surfaces. Fix: use `--tmw-blue` (`#1265FF`, ~4.5:1 on
   paper) for the focus ring on light schemes, keep cyan on dark schemes, and drop the
   duplicate `platform.css:23` rule.
3. **`settings-group--head:focus { outline: none }`** (`cyberpunk.css:2323`) removes the
   focus indicator on the interactive settings section heads with no replacement; its
   specificity beats the global `:focus-visible` rule, so keyboard users lose the
   indicator there (WCAG 2.4.7). Fix: delete the rule or give it a visible style.
4. **Mobile dashboard hero has a ~250px dead gap** between the copy and the buttons
   (`screenshots/mobile-dashboard.png`). Cause: `.overview-today-main { flex: 1 1 380px }`
   (`cyberpunk.css:374`) was written for the row layout; once the hero switches to
   `flex-direction: column` on mobile (`cyberpunk.css:2079`), the 380px becomes a
   vertical flex-basis. Fix: `.mobile-app .overview-today-main { flex: 0 0 auto; }`.

### P1 — guideline-level polish (Vercel web-design-guidelines)

5. `theme-color` meta is hardcoded `#f4f7fa` (`index.html:7`); the six dark schemes keep
   a light browser toolbar. Fix: update the meta from JS when `data-color-scheme`
   changes (compare/privacy pages already use a dark value).
6. `transition: all 0.2s` on legacy `.btn`, `.page`, `.request-btn` (`base.css:133,157,513`)
   violates "never `transition: all`" and the brand rule that motion animates only
   transform/opacity. Legacy-only, but cheap to scope to `background-color, border-color, color`.
7. The `base.css` reset sets `outline: none` on `a:focus`, `button`, `input` — currently
   compensated inside `#platform`, but any control rendered in `#legacy-slot` that relies
   on base.css alone has no focus ring (only `navigation-action` has a replacement at
   `base.css:1791`). Audit legacy controls or add a base-level `:focus-visible` fallback.
8. `<img class="app-connection--icon">` (`index.html:724`) has no `width`/`height` — CLS
   risk. Add dimensions or a CSS size.
9. No global `touch-action: manipulation` on buttons/links (only the More sheet) —
   ~300ms double-tap delay on mobile. Add `touch-action: manipulation` for coarse pointers.
10. `color-scheme: dark` is set on `body.platform-app[data-color-scheme=...]`
    (`schemes.css:22`) but not on `html` — set it on the root element too so the page
    canvas/scrollbars follow.
11. Add `text-wrap: balance` to `.hero-title`, `#route-title`, and panel `h2`s (currently
    only `nowrap` uses exist) to prevent widow lines.

### P2 — style options (frontend-design / ui-ux-pro-max / impeccable), not mandates

12. **All-caps tracked eyebrows above every heading** (`platform.css:30` `.eyebrow`:
    `text-transform: uppercase; letter-spacing: .12em`) plus the sidebar chrome
    ("INDOOR TRAINING", "TRAIN WITH INTENTION."). `frontend-design` explicitly flags the
    tracked-out caps eyebrow as a generic AI tell; the brand guide does not pin it, so
    this is a free axis. The caps stat labels (RIDE TIME / RIDES) are fine in a data UI.
    Option: sentence-case route eyebrows and sidebar tagline, keeping caps only for stat
    labels — a one-rule CSS change, easy to A/B. Trade-off: caps eyebrows scan well at a
    glance; the current treatment is at least consistent everywhere.
13. On the `volt` dark scheme a hard horizontal seam is visible across the hero panel
    (edge of the page-backdrop mask showing through the panel). Check
    `--tmw-panel-art-opacity`/`--tmw-bg-art-opacity` interplay for dark schemes; minor.
14. On the ride cockpit, "Finish" renders as a grey secondary button while the brand
    reserves navy for primary actions. Verify it already has a confirmation step
    (destructive action rule); if it is the end-of-ride commit, consider navy or a
    confirmed danger style. Skip/Finish placement bottom-right is fine.

## Recommendations

Prioritized fix list if accepted: P0 items 1–4 first (two are WCAG failures), then P1
items 5–11 (all small, CSS/HTML-level), then decide on P2 items 12–14 as a style pass.
None of these touch brand-pinned assets (logo set, backdrop motifs, cockpit layout,
zone colors), so `test/platform/branding.test.js` should stay green; add a regression
screenshot of the mobile hero and a keyboard-focus test for the settings heads.

## Artifacts

- `screenshots/` — 13 rendered captures (all routes desktop + mobile, More sheet, two
  color schemes) plus `after-*.png` verification shots taken after the fixes. Key
  evidence: `mobile-dashboard.png` (finding 4, before) vs `after-mobile-dashboard.png`
  (fixed), `desktop-dashboard.png` (finding 1, before) vs `after-dashboard.png` (fixed),
  `scheme-volt.png` (finding 13, before) vs `after-volt.png` (fixed).
- `shoot.js` — re-runnable capture script; run from repo root with
  `npx parcel --port 4173` up, then `node proposals/design-review/shoot.js`.

## Fixes landed (branch `fix/design-review-fixes`)

| Finding | Fix | Verified by |
|---|---|---|
| 1 ring on `#route-title`/`#main-content` | `outline: none` on those programmatic-focus targets (`cyberpunk.css`) | `after-dashboard.png`, `after-mobile-dashboard.png` |
| 2 ring contrast 1.9:1 on light | new `--tmw-focus-ring` token: `--tmw-blue` on light, `--tmw-cyan` in the six dark schemes (`cyberpunk.css`, `schemes.css`, `platform.css`) | keyboard Tab probe: `outline: solid 3px rgb(18,101,255)`; `after-focus.png` |
| 3 settings heads lost focus indicator | removed the `outline: none` override (`cyberpunk.css`) | contract test |
| 4 mobile hero 380px dead gap | `.overview-today-main { flex: 0 0 auto }` in the ≤700px block (`cyberpunk.css`) | `after-mobile-dashboard.png` |
| 5 static light `theme-color` | `applyColorScheme()` in `ui.js` sets root `color-scheme` and the `theme-color` meta per scheme (dark → `#071827`) | contract test |
| 6 `transition: all` | scoped to background/border/color in `base.css` (3 legacy rules) | contract test |
| 7 base focus fallback | `:focus-visible` fallback added after the reset in `base.css` | contract test |
| 8 img without dimensions | `width="124" height="124"` on the connection icon (`index.html`) | contract test |
| 9 double-tap delay | `touch-action: manipulation` on interactive elements (`base.css`) | contract test |
| 10 `color-scheme` on body only | root `color-scheme` set in `applyColorScheme()` | contract test |
| 11 no heading wrap control | `text-wrap: balance` on `#platform h1/h2` and `.hero-title` | contract test |
| 12 caps page chrome | `#route-subtitle`, `.brand-tagline`, `.sidebar-bottom` sentence case; card stat labels stay uppercase | `after-dashboard.png`, `after-volt.png` |
| 13 volt hero seam | dark schemes get an opaque `--tmw-hero-today` override at the end of `schemes.css` | `after-volt.png` |
| 14 Finish button | no change needed: it is the primary navy button and only looked grey while disabled; Discard keeps its confirmation | code inspection |

Contract tests: `test/platform/design-review-fixes.test.js` (10 tests). Full suite:
1315 passed; the only 2 failures (`html-sinks`, `sw-build-output`) also fail on the base
commit without these changes. `npm run lint` and `npm run build` pass.

## Follow-up: flat mobile calendar (user-reported)

A mobile screenshot showed the calendar's month view wrapped in table chrome: cell
borders on every day, a tinted weekday header row, a bordered grid card, a bordered
"Month overview" details card, and a bordered outer container — with text (the summary
label, the dashed "Nothing scheduled" empty state) pressed against those borders.

Fix (mobile ≤700px only; desktop keeps its card): the outer `.training-calendar`
container, the grid-wrap, all `th`/`td` cell borders, the thead background, the week-row
line and the month-overview details card are now borderless and transparent
(`platform.css`, `cyberpunk.css`); the selected-day panel stays a card with symmetric
16px radius and 16px padding; the empty state gets 12px 14px padding; the details summary
gets 12px 2px padding; the mobile day-cell focus ring uses `--tmw-focus-ring` instead of
low-contrast `#a8fff2`. Evidence: `screenshots/cal-before.png` vs `cal-after.png` /
`cal-after-crop.png`. Contract tests added to `design-review-fixes.test.js` (12 tests
total); platform suite 146 passed with only the 2 pre-existing base-commit failures.

## Follow-up: stray background line (user-reported)

A 1px fully opaque top row (plus stray left-edge pixels) in all four
`src/images/backgrounds/bg-*.png` exports rendered as a crisp horizontal line at the
top edge of the masked `body.platform-app::before` backdrop wherever content above it is
transparent — the "small line in the background" next to "About these totals".

Fix: regenerated all four PNGs from their SVG masters (headless Chromium render at the
original pixel dimensions, `omitBackground` for true alpha) and re-encoded as palette
PNG8 with a tRNS ramp (the artwork is pure white + alpha, so this is lossless and keeps
files small). Row 0 is now transparent for ridge/profile and only the designed partial
artwork for streaks/topo. Evidence: `screenshots/line-zoom.png` (before) vs
`line-final.png` (after). Contract test added: no backdrop PNG may have a fully opaque
top row (`design-review-fixes.test.js`, 16 tests total). Platform suite: 150 passed,
same 2 pre-existing base-commit failures; lint and link check pass.
