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
  `encodeRouteLine`/`decodeRouteLine` (delta form), `mergedHeatEdges` (segment merging, below)
  and `heatmapLinesView` (SVG projection of the merged edges).
- `src/views/heatmap.js`: the Leaflet map and the SVG fallback draw the merged edges as thin
  heat-colored lines at every zoom — no block merging needed because line width is in screen
  pixels. Records without a cached line keep the previous cell rectangles (still block-merged
  when zoomed out). Total rendered line vertices are capped at 60k, longest routes first.

## Segment merging (why it is not per-route tracing)

Tracing each recorded activity separately fans a repeatedly-ridden road out into a blurry
bundle of jittered strokes. Instead, like Strava's heatmap, the segments of all rendered
routes merge into consensus road edges (`mergedHeatEdges` in `src/analysis/heatmap.js`):

1. Every route chord is **rastered** into per-cell pieces at the grid lines it crosses, so each
   cell along a ridden road holds its own samples (long chords no longer skip cells).
2. Within a cell, pieces **cluster by similarity** — bearing within 30° of the seed and
   midpoint within ~28 m of the seed's line — so GPS jitter and opposite-direction rides of
   the same road merge into one cluster, while crossing roads stay separate. Similarity
   clustering replaced the earlier fixed 16-sector bearing buckets, which redrew the same road
   whenever a ride's noise crossed a sector line (parallel duplicate strokes).
3. Each cluster collapses into one **consensus edge**: the mean direction through the averaged
   endpoints, spanning the union of its samples.
4. Edges whose endpoints meet within ~55 m with matching direction **chain** into continuous
   polylines (a joint may not run backwards along the road, which keeps the two carriageways
   of a dual carriageway from zig-zagging into one). Chaining replaced the earlier isolated
   per-cell edges, whose independent averaging left a gap at every cell boundary (dashes).

An edge's heat is the visit count of its cell on the shared log-scaled amber→red ramp, so
shared roads keep their full traffic color. Chains split into runs wherever the heat bucket
changes, and group into at most one multipolyline (map) or one multi-subpath SVG path
(fallback) per ramp color.

## Why lines over smaller cells

Finer cells would need a finer signature grid, which is the "Similar efforts" matching
contract (checksum-keyed, `route-signature.js`) and the on-disk cache format. The recorded GPS
route is already stored per activity, so a simplified copy of it gives the real Strava/Komoot
look — thin lines that follow the road — without touching the matching grid.

## Verification

- `test/analysis/heatmap-milestones.test.js`, `test/storage/heatmap-cache.test.js`,
  `test/views/heatmap.test.js`: unit coverage for simplify/encode/decode round-trips, consensus
  merging (same road across jittered and reversed rides collapses into one line, crossing roads
  stay separate, long chords raster into every cell, adjacent cells chain into one unbroken
  line, heat runs split at traffic changes, malformed input), cache v2 parse/rebuild/eviction
  and the merged-line drawing on the map and the fallback.
- `npm run check:affected` on the branch: lint, Jest suites and the `test/e2e/app.spec.js`
  Playwright spec all pass.
- `heatmap-smoke.mjs` (this folder): seeds three synthetic rides — a shared ~8 km road with
  ~3 m per-ride GPS jitter (one ride reversed) plus an individual ~40 km loop each — into a
  running dev server (`npm start -- --port 4174`) and screenshots the page. Evidence:
  `heatmap-map.png` and `heatmap-fallback.png` show one continuous consensus line per stretch
  of road (connected-component analysis of the map screenshot: a single 8686-pixel component
  for the whole road-plus-loops network, no dashes, no parallel strokes), with the shared road
  in hot red (`rgb(224, 30, 27)`, 3 of 3 rides) and the individual loops in pale amber
  (`rgb(255, 210, 58)` at the 0.4 floor).

## Trade-offs

- The per-route line is capped at 2000 points (~100–200 m vertex spacing on very long rides):
  smooth at heatmap zooms, slightly angular at street-level zoom 17+. Full-resolution GPS
  would multiply the persisted cache size.
- The rendered-vertex budget (60k) drops the shortest routes first on very large libraries so
  canvas panning stays smooth; a big course keeps its full track.
