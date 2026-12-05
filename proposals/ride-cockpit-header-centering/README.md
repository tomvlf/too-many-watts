# Ride cockpit header centering

Status: implemented (uncommitted working-tree change to `src/css/cyberpunk.css`)

## Context

On the ride cockpit (`#/player`), the top bar is a flex row: the "App" exit button,
the title block (workout name plus status line), and the "Devices" button. The title
block had `flex: 1` and a start-justified grid, so the workout name ("Dijon" in the
report) and the status line ("Pedal to start") sat left-aligned next to the exit
button instead of centered on the screen.

## Problem

Center the workout name and status line in the ride cockpit top bar on every
viewport, without letting long workout names or status strings overlap the two side
buttons.

## Options considered

| Option | Trade-off |
|---|---|
| Keep flex, center inside the `flex: 1` block | Off-center by half the width difference of the two side buttons (measured ~11.5 px with "App" vs "Devices"); not truly centered |
| Grid `1fr minmax(0, max-content) 1fr` | Truly centered for short names, but a long name grows the middle track past the available space and spills over both buttons (measured: name box from -75 px to 465 px on a 390 px viewport) |
| Grid with three equal `minmax(0, 1fr)` tracks | Truly centered; the middle third is the title area, so long text ellipsizes inside it and can never overlap the buttons |

## Recommendation (implemented)

`grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr)` on
`.ride-topbar`, with the exit button `justify-self: start` and the devices button
`justify-self: end`. The title block centers its children
(`justify-items: center`), and both the name and `#ride-status` get
`max-width: 100%` (plus the existing overflow/ellipsis rules, and nowrap on the
status) so long strings clip inside the middle third instead of spilling.

Changes live in `src/css/cyberpunk.css` under the existing
`body.platform-app[data-route="player"]` ride cockpit rules.

## Measurements

From `verify-header-center.mjs` (re-runnable with the dev server on
`http://127.0.0.1:4174`):

- Mobile 390x844 and desktop 1024x768: name and status centers land exactly on the
  top bar center (0.0 px offset both before and after forcing long strings).
- Long workout name: clipped with ellipsis inside the middle track, no overlap with
  the exit or devices buttons on either viewport.
- Long status string ("Workout complete - finish to save"): ellipsized on mobile,
  fits as-is on desktop, centered on both.
- `npm test -- --runInBand test/platform/branding.test.js test/platform/mobile.test.js`:
  26 passed.
- `npm run test:e2e -- test/e2e/visual-matrix.spec.js`: 60 passed against the
  existing baselines (the header shift stays inside the 2% diff tolerance, so no
  baseline recapture was needed).
