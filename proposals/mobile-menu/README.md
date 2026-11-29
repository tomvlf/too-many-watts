# Mobile navigation menu: half-visible "More" menu and alternatives

- Date: 2026-11-29
- Status: retired — 2026-11-29: removed from the active proposal set (commit `deb57eb`);
  the folder is restored and kept as the record per [proposals/README.md](../README.md)
- Scope: mobile shell (`body.mobile-app`, `innerWidth <= 700`), tab bar and More menu

## Problem

On mobile the bottom tab bar (Today / Calendar / Ride / Coach / More) renders, but the
"More" open-up menu only shows part of its items: with a 390x844 viewport the third
entry (Settings) is cut off behind the tab bar, and on shorter screens more than half
of the menu is invisible. There is also no dimmed scrim over the page, so
tap-outside-to-close does not work as intended.

## Root cause

`src/css/cyberpunk.css:1994` (inside `@media (max-width: 700px)`) applies
`backdrop-filter: blur(18px)` to `.mobile-app .sidebar`. Any ancestor with a
`backdrop-filter` other than `none` becomes the containing block for `position: fixed`
descendants. `#more-menu` is rendered inside `.sidebar nav` (`src/platform/ui.js`) with
`position: fixed; inset: 0 0 var(--tab-bar-height)` (`src/css/platform.css`), so its
`inset` resolves against the 66px-tall sidebar instead of the viewport.

Measured with `menu-probe.mjs` at 390x844:

- `.more-menu` rect: `y=778, height=1` (expected: `y=0, height=779`)
- `.more-menu-panel` height: 29px, `overflow-y: auto` scrolls inside that 28px box
- "Settings" link rect `y=799..851` -> behind the tab bar (`y=778..844`), not visible
- `document.elementFromPoint(195, 100..700)` hits page content, not the menu scrim

The Jest suite does not catch this because jsdom performs no layout; only a real
browser check (Playwright e2e) would.

### Minimal fix (keeps the current design)

Either render `#more-menu` outside `.sidebar` (e.g. as a direct child of `#platform`),
or drop `backdrop-filter` from `.mobile-app .sidebar` — its background is already
`rgba(7, 24, 39, .98)`, so the blur is barely visible anyway.

## Options

Screenshots are in `screenshots/`, generated from `mockups.html` by `mock-shots.mjs`.

### A — Five tabs with a central Ride action (Strava pattern)

`mock-a-closed.png`, `mock-a-small.png` (320x568 check)

Tabs: Today, Calendar, Ride (raised round button, blue-to-cyan brand gradient), Coach,
Workouts. Progress and Settings move to a "⋮" menu in the page header.

- Pros: every primary destination is one tap away; no overflow menu; Ride as the
  central action fits a ride-first app; still fits at 320px.
- Cons: five labels are tight on narrow screens; introduces a second entry point
  (header menu) for the remaining routes.

### B — Keep 4 tabs + More, but as a real bottom sheet (iOS action sheet)

`mock-b-open.png`

Scrim over the full screen, sheet sliding up with a grabber, `max-height: 72vh`,
two-column grid, tap-outside / Escape closes. Requires the minimal fix above so the
fixed positioning resolves against the viewport.

- Pros: smallest change; familiar iOS pattern; menu can grow without layout surprises.
- Cons: the three secondary pages stay one extra tap away.

### C — More opens a full-screen overlay (intervals.icu / Garmin Connect style)

`mock-c-open.png`

Full-screen navy overlay with large rows (icon + label + chevron) for every route,
plus a footer with version info.

- Pros: everything visible at once, no scroll/cut-off, room for secondary actions.
- Cons: duplicates the tab bar and costs an extra tap.

### D — Detailed Apple HIG / Material 3 specification

`mockup-hig-material.html` renders both platform patterns with spec annotations and a
comparison table; screenshots in `screenshots/`:

- `hig-tabbar.png` / `hig-more-open.png` — Apple HIG tab bar on iPhone 390x844:
  translucent bar (blur) of 49pt + safe-area, max 5 tabs, 25pt icon above a 10pt label,
  selected tab in the tint (#1265FF) with a filled glyph, 44pt minimum tap height. More
  than 5 destinations go in the "More" tab as a grouped list with a checkmark and Edit.
- `m3-navbar.png` / `m3-drawer-open.png` — Material 3 navigation bar on Android 360x800:
  80dp bar, 24dp icon inside a 64x32dp pill indicator in the primary color, 12sp label,
  48dp touch target, 3-5 destinations; with 7 routes the extras (Progress, Settings) go
  to a modal navigation drawer behind a scrim in front of the bar.
- `hig-vs-m3-overview.png` — both phones side by side plus the full spec table
  (HIG vs M3 vs current app).

Notes:

- The current tab bar's active pill (52x30px in the accent color) is already
  Material-3-like; HIG would instead tint the icon/label without a pill.
- Brand mapping: bar surface navy `#071827`, active blue `#1265FF` (the blue-to-cyan
  gradient is allowed for selected state per brand guidelines), cyan `#00C8F8` stays
  reserved for progress accents.
- Whichever pattern is chosen, the overflow overlay must be rendered outside the
  `backdrop-filter`-ed `.sidebar` (see root cause) or the bar must lose its blur —
  otherwise any `position: fixed` overlay is clipped to the 66px bar.

## Inspiration from comparable apps

- Strava: five bottom tabs with a raised central action button — model for A.
- Garmin Connect: bottom bar plus a "More" overflow for stats/settings — model for B/C.
- intervals.icu: bottom bar with secondary pages behind a More/full-screen menu — model for C.
- TrainingPeaks: top hamburger — not recommended here: a ride-first app wants the
  thumb at the bottom, and a top bar costs vertical space.
- Apple HIG / Material Design: bottom tab bar for 3-5 primary destinations; use a
  "More" overflow at 6+. The app has 7 primary routes (dashboard, calendar, player,
  coach, library, progress, settings), so either 4 tabs + More (B/C) or 5 tabs plus a
  header menu (A). Current tab targets are 52px high, above the 44px WCAG minimum.

## Recommendation

1. Ship the minimal fix now (menu outside `.sidebar`, or remove the sidebar
   `backdrop-filter`) so option B works correctly immediately.
2. Adopt option A as the target mobile navigation: `mobileTabs` in
   `src/platform/router.js` becomes five entries and `moreRoutes` shrinks to
   progress + settings, exposed through a small header menu.
3. Add a Playwright e2e check that at <=700px the open More menu is at least 50% of
   the viewport height and all its links fall inside the viewport — jsdom cannot
   catch this class of bug.
4. Use option D as the detailed spec when implementing: it maps every measurement
   (bar height, pill, icon, label, tap target, safe-area) to the brand tokens for both
   Apple HIG and Material 3.

## Reproduce

```bash
npm start -- --port 4174 &
node proposals/mobile-menu/menu-probe.mjs            # evidence screenshots + measurements
node proposals/mobile-menu/mock-shots.mjs            # options A-C from mockups.html
node proposals/mobile-menu/mock-hig-material-shots.mjs  # option D from mockup-hig-material.html
```

`TMW_URL=http://localhost:3000 node proposals/mobile-menu/menu-probe.mjs` probes
another server.
