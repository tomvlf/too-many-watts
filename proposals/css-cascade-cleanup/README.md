# CSS cascade cleanup: eliminate all `!important` declarations

Status: implemented

## Context and problem

The app loads four stylesheets in a fixed order via `<link>` tags
(`src/index.html:18-21`): `base.css` (legacy components) -> `platform.css`
(current layout) -> `cyberpunk.css` (visual theme) -> `schemes.css` (selectable
color schemes). Later files win only at equal or higher specificity, so overrides
fight the cascade with specificity (`.mobile-app #platform .button`, documented at
`doc/code-guide.md:254-255` and `src/css/platform.css:747-751`) or with
`!important` where specificity alone cannot win.

Today there are 45 lines carrying `!important` (50 individual declarations):
`base.css` 5, `platform.css` 27, `cyberpunk.css` 13, `schemes.css` 0. Inventory:
`node proposals/css-cascade-cleanup/inventory-important.mjs` (exits 1 while any
remain, so it doubles as the end-state ratchet).

Representative sites:

- `src/css/platform.css:360-363` — ride-cockpit power-state colors; each
  `data-target-state` rule must beat the base `color: var(--platform-muted)` on
  the same selector specificity.
- `src/css/platform.css:410-419` — `#legacy-slot` `[hidden]` and route display
  rules beating legacy `base.css` rules.
- `src/css/platform.css:467-737` — route-visibility rules
  (`body[data-route=...] ... { display: ... !important }`).
- `src/css/platform.css:1141`, `src/css/cyberpunk.css:2326-2328` —
  `prefers-reduced-motion` kill-switches.
- `src/css/platform.css:1216-1220` — print stylesheet for the Coach plan.
- `src/css/cyberpunk.css:443-448, 527, 728-730, 750, 1548` — theme overrides of
  platform component colors.

Why this is a project and not a hygiene pass: the Jest suite
(`test/platform/mobile.test.js`, `test/platform/branding.test.js`) asserts
classes and DOM, never rendered pixels, and recent history shows this area
regresses (`f693458` "fit mobile ride cockpit to viewport", `a8b2254` "improve
calendar layout"). Any cascade change is only safe against a visual regression
net.

## Goal, non-goals and invariants

Goal: zero `!important` declarations in `src/css/*.css`, with rendered output
pixel-identical to the pre-change baseline across the full route x viewport x
scheme matrix.

Non-goals:

- No visual redesign; no color, spacing, or layout changes.
- No changes to JS behavior, storage keys, or unit rules.
- No change to the four-file load order in `src/index.html`.

Invariants that must never break:

- `body.mobile-app` is added at widths <= 700px (`src/platform/ui.js:164,270-274`,
  re-toggled on resize); mobile overrides must keep winning on mobile only.
- The ride cockpit (`data-route="player"`) follows the user's selected color
  scheme (decision confirmed by the requester: the `schemes.css:3` header is
  correct; the `doc/code-guide.md` "fixed light surfaces" wording is outdated and
  is corrected in slice 7).
- Color scheme switching via `data-color-scheme` on `<body>` (8 named schemes:
  charcoal, dusk, graphite, paper, plum, sage, slate, volt — plus the default
  brand look) must keep working; `models.colorScheme` / localStorage key
  `colorScheme` untouched (`src/models/models.js:2181`, mirrored by `ui.js:144`
  as `data-color-scheme` on `<body>`).
- `[hidden]` elements stay hidden everywhere, including `#legacy-slot`.
- `prefers-reduced-motion: reduce` still disables animations/transitions.
- Print output of the Coach plan still shows only the print document.

## Confirmed decisions and assumptions

Decisions confirmed with the requester (Tier 3 planning session):

1. Tier 3 (Deep) planning: architectural shift, high blast radius.
2. End state: eliminate all 45 `!important` lines, not an allowlist.
3. Verification: Playwright screenshot matrix as the regression net.
4. Artifact: this `proposals/` entry; implementation stays inert until accepted.

Assumptions (to be validated in slice 1):

- `@layer` (CSS cascade layers) is safe for the supported browser set of this
  PWA and survives Parcel's CSS pipeline/minifier.
- Unlayered author styles beat layered ones, so every rule in all four files
  must move into a layer; nothing may remain unlayered.
- Playwright's `toHaveScreenshot` baselines can be committed and run in CI with
  the existing single-chromium project setup (`playwright.config.js`).

## Verified contracts, callers and APIs

- Stylesheet load order: `src/index.html:18-21` (four `<link>` tags).
- Mobile class: `body.mobile-app` at <= 700px, set by `src/platform/ui.js`;
  convention documented at `doc/code-guide.md:251-253` and
  `src/css/platform.css:747-751`.
- Routes (12 + editor): `src/platform/router.js` `routes` — dashboard, calendar,
  coach, library, pace-guide, workout, activity, player, progress, heatmap,
  segments, settings; aliases devices->settings, plan->coach, activities->calendar.
- Schemes: `src/css/schemes.css` `body.platform-app[data-color-scheme="..."]`
  for the 8 named schemes; default brand look otherwise. Mirrored by `ui.js` from
  `models.colorScheme` (`src/models/models.js:2180`).
- E2E setup: `playwright.config.js` — chromium project, `baseURL
  http://127.0.0.1:4174`, webServer `npm start -- --port 4174`, existing journeys
  in `test/e2e/app.spec.js` (route switching, 390px mobile nav, 1024px desktop,
  calendar at 320/700/701/1024/1440px).
- Check chain: `npm run check` = lint + test:coverage + check:ratchet + build +
  check:links (`package.json:28`); `npm run check:prepush` adds `--runInBand`.
- Current `!important` inventory: `proposals/css-cascade-cleanup/inventory-important.mjs`.

## Architecture and tradeoffs

Chosen design: CSS cascade layers (`@layer`).

- Declare `@layer styles, overrides;` once, first, in `base.css`.
- Wrap all four stylesheets in the shared `styles` layer. Keeping them in one
  layer preserves their existing source-order and specificity interactions.
- Move declarations that previously used `!important` into `overrides` at the
  end of `schemes.css`. The later layer reproduces the escape-hatch priority
  without any `!important` declarations.
- Route-visibility and `[hidden]` rules retain their former selectors and move
  to `overrides` where they previously depended on `!important`.

Rejected alternatives:

- One layer per stylesheet: later layers beat earlier layers regardless of
  specificity, which flipped mobile layout rules and failed the visual matrix.
- Keep files unlayered and raise specificity per override: does not eliminate the
  45, just moves the fight; rejected because the goal is zero `!important` via a
  mechanism that makes order explicit.
- CSS modules / per-component scoping: huge rewrite of a legacy stylesheet,
  disproportionate; rejected.
- Removing `!important` without layers: silently flips colors/visibility; rejected
  (this is the documented risk in `doc/code-guide.md`).

Tradeoff accepted: one mechanical layer wrapper per stylesheet plus a centralized
override layer, in exchange for an explicit, testable cascade. Parcel handles
`@layer` in modern targets; the build and visual matrix verify the result.

## Vertical-slice implementation plan

Verification model (corrected after plan-critic audit): pixel identity is the
end-state gate. A separate layer per stylesheet would let later layers beat
earlier selectors regardless of specificity and flip the existing cascade.
Keeping all four files in one `styles` layer preserves their original source
order and specificity; only the former `!important` escape hatches move to the
final `overrides` layer. One baseline is captured up front, and the final gate
requires the full matrix to remain green.

1. Baseline regression net. Add `test/e2e/visual-matrix.spec.js` using
   `toHaveScreenshot`: routes (all 12 from `router.js` + `#/editor`) x viewports
   (390x844 mobile, 1024x768 desktop) x schemes (default brand, `paper`, `volt`),
   plus a full 9-scheme sweep on dashboard/player/settings, the 320/700/701px
   calendar breakpoints already covered in `app.spec.js`, a
   `reducedMotion: 'reduce'` context, a `page.emulateMedia({media: 'print'})`
   check on `#/coach`, and one resize-within-session journey (1024px -> 390px
   and 390px -> 1024px, covering the 700/701px boundary). Commit the baselines.
   Also verify `npm run build` output: grep `dist` for `@layer` order and for
   `@keyframes`/`@font-face` (these are not cascade-layered and must survive the
   wrap). Verify: `npm run test:e2e` green on unmodified CSS.
2. Layer skeleton. Add the `@layer` order declaration at the top of `base.css`;
   wrap all four files in the shared `styles` layer with no rule changes. Run the
   matrix and resolve all diff regressions. Verify: `npm run build`, `npm test -- --runInBand
   test/platform/mobile.test.js test/platform/branding.test.js` (branding parses
   raw CSS rule text, which is unchanged by wrapping).
3. `platform.css` cleanup. Remove the 27 `!important` lines: route-visibility,
   `[hidden]`, coach-list and warning rules become normal rules in `styles` and
   former escape hatches move to `overrides`. Deliberately delete the dead
   `body[data-route="devices"]` rules (`platform.css:460-465, 735-738` —
   `parsePlatformRoute` maps devices->settings before `data-route` is set).
   Verify: matrix green vs post-slice-2 baselines + `npm run lint`.
4. `cyberpunk.css` cleanup. Remove the 13 `!important` lines and reproduce those
   theme escape hatches in `overrides`. Verify: same as slice 3.
5. `base.css` cleanup. Remove the 5 `!important` lines (e.g. `.ant-not-supported`
   at `base.css:2140`) and reproduce the escape hatches in `overrides`. Verify:
   same as slice 3.
6. Escape-hatch conversions. Reduced-motion (`platform.css:1141`,
   `cyberpunk.css:2326-2328`) and print (`platform.css:1216-1220`) move into an
   `@layer overrides` `@media` block without `!important`; the ride-cockpit state
   colors (`platform.css:360-363`) become same-specificity rules in `overrides`.
   Verify: matrix green including reduced-motion and print contexts.
7. Ratchet and docs. Wire `inventory-important.mjs` (exit 1 on any
   `!important`) into `npm run check`; update `doc/code-guide.md` styles section
   to document the layer order as the single source of truth. Verify:
   `npm run check:prepush` fully green and the inventory exits 0.

## Open questions

- Resolved during planning: the ride cockpit follows the user's selected color
  scheme (requester decision). Player-route baselines are locked per scheme.

## Edge cases and failure modes

| Scenario | Expected behavior | Handled in | Test |
|---|---|---|---|
| Mobile <=700px overrides | Mobile rules win, desktop unchanged | `overrides` layer + `.mobile-app` selectors; `ui.js` sets the class | Matrix mobile viewport; `test/platform/mobile.test.js` |
| Ride cockpit in dark schemes | Follows the selected scheme | Shared scheme variables under `data-route="player"` | Matrix player route x all schemes |
| `[hidden]` anywhere | Stays `display:none`; UA `[hidden]` loses to any author `display` rule, so every author rule must be beaten explicitly | `overrides`-layer rule must beat the strongest competing author rule per element: `#legacy-slot .wrapper[hidden]` (platform.css:410), `coaching-panel [hidden]` (platform.css:476), `#ride-progress[hidden]` / `#ride-unsaved[hidden]` (~platform.css:399,407), `.wrapper[hidden]` (src/index.html:33) | One matrix/visibility assertion per element above |
| Layer switch flips a specificity pair | Original source-order/specificity result remains | Shared `styles` layer | Full visual matrix |
| `!important` reversal during transition | No silent color/visibility flips at end state | Slices 3-6 remove them; final matrix green | Full matrix at end state |
| `@keyframes`/`@font-face` inside wrapped files | Still emitted, not layered | Slice 1/2 `npm run build` output grep | dist inspection |
| Resize across 700/701px in one session | `mobile-app` toggles, layout follows | `ui.js:270-280` | Resize e2e journey in matrix |
| `prefers-reduced-motion` | No animations/transitions | `@media` in `overrides` | Playwright `reducedMotion: 'reduce'` context |
| Print Coach plan | Only `.plan-print-document` visible | `@media print` in `overrides` | `emulateMedia({media:'print'})` screenshot |
| Partial layer adoption | Unlayered rules would beat layered ones and flip UI | All four files use the shared `styles` layer | `npm run build` + matrix |
| Service worker caching old CSS | Stale stylesheet after deploy | Existing `src/sw.js` cache versioning; bump on merge | Manual check after deploy |
| Scheme variable cascade | Variables still resolve per scheme (variables are not layer-scoped) | `schemes.css` in `styles` layer | Matrix scheme sweep |
| `forced-colors: active` rules (platform.css:1142-1144) | Stated blind spot: no emulation context in matrix | Accepted limitation | Optional: add `forcedColors: 'active'` context |
| Ratchet evasion | Multi-line `property: value !important` would evade the inventory script | Accepted limitation (all current 50 declarations are single-line) | inventory script output reviewed at slice 7 |

## Verification plan

- Up front (slice 1): `npm run test:e2e` green on unmodified CSS against the new
  screenshot baselines; `npm run build` with dist grep for layer order and
  keyframes.
- Per commit: matrix diff triaged against the triage log; Jest mobile/branding
  tests, `npm run lint`, `npm run build`.
- Final gate: full matrix green at the end state, plus `npm run check:prepush`
  (lint + full Jest + coverage ratchet + build + link check), plus `node
  proposals/css-cascade-cleanup/inventory-important.mjs` exiting 0 (zero
  `!important`).
- Manual spot check after merge: desktop + mobile x each of the 9 scheme states,
  ride cockpit, print preview of a Coach plan, resize across the 700/701px
  boundary.
