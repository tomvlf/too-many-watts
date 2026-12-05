# Route heatmap visibility when zoomed out

## Context

The Route heatmap page (`#/heatmap`) aggregates every recorded GPS route into ~111 m
route-grid cells and draws each visited cell as a Leaflet rectangle on the shared
log-scaled heat ramp (`src/analysis/heatmap.js`, `src/views/heatmap.js`).

## Problem

A cell rectangle is a geographic square: its on-screen size shrinks with the zoom level.
On a 256-px-tile Web Mercator map one 0.001 deg cell is about 11.7 px wide at zoom 14, but
only ~1.5 px at zoom 11 and ~0.2 px at zoom 8. Filled at the 0.4 opacity floor, the
rectangles faded to invisible below roughly street level: the heat only became visible
after zooming in. Measured with `probe-heatmap-zoom.cjs` on the unpatched code
(synthetic seeded routes, no tiles):

| Zoom step   | Warm pixels | Opaque pixels |
|-------------|-------------|---------------|
| fit         | 836         | 0             |
| out1..out6  | 170, 0, 0, 0, 0, 0 | 0     |
| street      | 3,246       | 52            |

## How other apps solve it

- Strava's global heatmap renders a tile pyramid per zoom level: four child tiles merge
  into their parent, and each level is normalized so the heat stays legible
  (engineering write-ups of the 2014 and 2023 rebuilds).
- `leaflet.heat` renders a density kernel with a radius in screen pixels, constant across
  zoom levels, so the layer looks the same at every zoom.
- Google Maps' `HeatmapLayer` has a `dissipating` option: `false` keeps the point radius
  in pixels when zooming out, so the heatmap does not fade away.

The common idea: express the heat mark size in screen pixels with a floor, and aggregate
source data so lower zooms do not render sub-pixel marks.

## Options

1. **Fixed pixel size per cell** (Google `dissipating: false` analog): pad each cell
   rectangle to a minimum on-screen size around its center. Simple, but the padding is
   not grid-aligned, so unrelated adjacent cells overlap into one blob and the result
   stops representing the actual grid.
2. **Polylines with constant stroke weight** (Strava analog): render the route tracks as
   lines whose weight is in pixels. Best visual fidelity, but the heatmap cache stores
   only cell keys (`src/storage/heatmap-cache.js`), not track points, so it would need a
   new cache format and a much larger persisted payload.
3. **Grid-aligned block aggregation** (Strava tile-pyramid analog): merge power-of-two
   blocks of cells when the zoomed-out cells fall below a pixel floor, summing the visit
   counts per block. Keeps the existing cell cache, keeps blocks grid-true, and total
   traffic is preserved; the count scale is re-normalized per aggregation level.

## Recommendation and implementation

Option 3: `blockFactor`/`aggregateBlocks`/`blockBounds` in `src/analysis/heatmap.js`
compute the power-of-two merging factor for the current zoom (a rendered block stays at
least 6 px wide), and `mountHeatmapMap` redraws the rectangles on `zoomend`, only when
the block size changes. Street-level zoom is unchanged (factor 1 keeps native cells).

## Measurements

Same probe (`node proposals/heatmap-zoom-visibility/probe-heatmap-zoom.cjs`) after the
change, same seeded data:

| Zoom step   | Warm pixels | Opaque pixels |
|-------------|-------------|---------------|
| fit         | 7,592       | 5,295         |
| out1..out6  | 7,052, 3,553, 3,529, 1,760, 1,995, 1,030 | 4,434, 2,181, 2,211, 1,099, 1,121, 571 |
| street      | 13,883      | 9,881         |

Screenshots: `before-fit.png` / `before-zoomed-out.png` (unpatched) and
`after-fit.png` / `after-zoomed-out-2.png` / `after-zoomed-out-4.png` / `after-street.png`.

Known limitation: at very low zoom a block covers more ground than a cell, so parallel
roads inside one block merge into a single mark; the counts (and therefore the color)
still reflect the real traffic in that block.

## Status

Implemented on branch `feat/heatmap-zoom-visibility` (worktree
`too-many-watts-worktrees/heatmap-zoom-visibility`): `src/analysis/heatmap.js`,
`src/views/heatmap.js`, tests in `test/analysis/heatmap-milestones.test.js` and
`test/views/heatmap.test.js`.
