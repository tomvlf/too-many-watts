# Fine-grained route heatmap (GPS track lines)

Status: implemented on `feat/heatmap-route-lines` (claim `heatmap-route-lines`).

## Context

The `#/heatmap` page rendered the aggregated route-grid cells as filled ~111 m rectangles and,
zoomed out, merged them into even larger power-of-two blocks (`blockFactor`). On a big course
viewed as a whole this reads as blocky blobs instead of the thin GPS-track lines Strava and
Komoot draw for their activity heatmaps. Request: make the heatmap more fine grained, closer to
those apps.

## What changed

- `src/storage/heatmap-cache.js`: cache document version 2 stores, per activity, the signature
  cells plus a simplified route polyline — E5-quantized, capped at 2000 points per route,
  delta-encoded as flat integers so the JSON stays compact next to the cells. Old (v1)
  documents are rebuilt automatically; `putActivityData` updates cells and line incrementally.
- `src/analysis/heatmap.js`: pure helpers — `simplifyRouteLine` (stride + E5 quantization),
  `encodeRouteLine`/`decodeRouteLine` (delta form), `lineHeatSegments` (splits a line into runs
  of equal heat bucket, count from the cell under the segment midpoint, shared boundary
  vertices) and `heatmapLinesView` (SVG projection of the heat runs).
- `src/views/heatmap.js`: the Leaflet map draws one thin polyline per heat run (weight 3 px,
  ramp color + opacity from the bucket) at every zoom — no block merging needed because line
  width is in screen pixels. Records without a cached line keep the previous cell rectangles
  (still block-merged when zoomed out). The SVG fallback draws the same heat runs as
  polylines. Total rendered line vertices are capped at 60k, longest routes first.

## Why lines over smaller cells

Finer cells would need a finer signature grid, which is the "Similar efforts" matching
contract (checksum-keyed, `route-signature.js`) and the on-disk cache format. The recorded GPS
route is already stored per activity, so a simplified copy of it gives the real Strava/Komoot
look — thin lines that follow the road — without touching the matching grid.

## Verification

- `test/analysis/heatmap-milestones.test.js`, `test/storage/heatmap-cache.test.js`,
  `test/views/heatmap.test.js`: unit coverage for simplify/encode/decode round-trips, heat-run
  splitting with shared boundary vertices, cache v2 parse/rebuild/eviction, line drawing on
  the map and the fallback.
- `npm run check:affected` on the branch: lint, 64 Jest suites (494 tests) and the
  `test/e2e/app.spec.js` Playwright spec all pass.
- `heatmap-smoke.mjs` (this folder): seeds three synthetic rides (a shared ~8 km road plus an
  individual ~40 km loop each) into a running dev server (`npm start -- --port 4174`) and
  screenshots the page. Evidence: `heatmap-map.png` (Leaflet, tiles off) and
  `heatmap-fallback.png` (SVG fallback) show thin heat-colored track lines — the shared road
  in hot red (`rgb(224, 30, 27)`, 3 of 3 rides), the individual loops in pale amber
  (`rgb(255, 210, 58)` at the 0.4 floor).

## Trade-offs

- The per-route line is capped at 2000 points (~100–200 m vertex spacing on very long rides):
  smooth at heatmap zooms, slightly angular at street-level zoom 17+. Full-resolution GPS
  would multiply the persisted cache size.
- The rendered-vertex budget (60k) drops the shortest routes first on very large libraries so
  canvas panning stays smooth; a big course keeps its full track.
