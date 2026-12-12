# Route heatmap redesign

Status: accepted
Implementation: `feat/heatmap-strava-redesign` implements the hardened grid/consensus
recommendation and the route heatmap redesign.

## Context

Too Many Watts has a dedicated `#/heatmap` route with a persistent route-signature cache,
log-scaled visit counts, thin consensus route lines, zoom-dependent blocks and an SVG fallback.
The implementation already matches the main data and privacy boundaries:

- Browser-only, no route upload or account backend.
- GPS activity data remains in IndexedDB.
- The route heatmap cache is derived, versioned and excluded from backups.
- Interactive Leaflet maps are opt-in; the SVG view stays available offline.
- Missing GPS evidence remains unavailable rather than becoming zero.

The current line renderer is close to the desired visual direction, but the page still has
three weak spots: the algorithm's rendering semantics can be hard to explain, the page needs
clearer controls and activity context, and the visual shell does not yet consistently read as
an exploration surface rather than a small analysis card.

## Problem

The target shown in the attached reference is not merely a warm overlay. It is a dark geographic
canvas containing crisp road-like traces. Repeated stretches become brighter and redder while
single stretches remain visible in amber/orange. Sparse roads stay recognizable, and no point
cloud or large blurred patch replaces the route structure.

The redesign must preserve:

- "Times ridden" semantics for repeat counts.
- Local and offline rendering.
- Fast rendering on low-power GSM/mobile devices.
- Existing activity, sport and cache data.
- Storage-failure and stale-cache recovery.

## Sources checked

| Source | Useful result | TMW treatment |
|---|---|---|
| Strava-style reference supplied by the requester | Dark basemap, crisp thin lines, repetition expressed by color/brightness | Target visual behavior; no attribution or source implementation copied |
| [Leaflet/Leaflet.heat](https://github.com/Leaflet/Leaflet.heat) | Weighted `[lat, lng, intensity]`, radius/blur, zoom and gradient options | Candidate radial implementation, not a replacement for exact count semantics |
| [wojlin/gpx-heatmap](https://github.com/wojlin/gpx-heatmap) | Browser GPX upload plus Leaflet.heat visualization | Confirms the radial pattern but does not fit TMW's existing activity storage |
| [remisalmon/Strava-local-heatmap](https://github.com/remisalmon/Strava-local-heatmap) | Local GPX histogram, zoom, Gaussian sigma and histogram equalization | Confirms coarse raster and log/normalized intensity as useful concepts |
| [mshumko/running_heatmap](https://github.com/mshumko/running_heatmap) | Sparse-grid histogram of GPS points and Folium output | Confirms pre-binning, but TMW should stay browser-only |
| Existing [src/analysis/heatmap.js](../../src/analysis/heatmap.js) | Native grid cells, log ramp, line simplification, block aggregation and consensus edges | Strongest starting point; preserve and improve rather than replace |

## Options

### A. Hardened grid/consensus — recommendation

Keep the native route grid and existing cache. Improve the consensus edge renderer and page
composition:

- Draw thin, continuous road-like consensus paths on the full map.
- Use one shared log-scaled amber-to-red ramp for native lines and coarse blocks.
- Keep native repeat counts at ordinary zoom and define coarse block semantics explicitly.
- Preserve opposite-direction roads, but keep parallel roads and crossings separate.
- Bind a selected road or block to the matching activity IDs and existing activity detail route.
- Add date, sport and distance filters without changing the route cache schema.
- Keep the same-source SVG fallback and no-basemap route-only export.

Benefits:

- Closest to the supplied reference.
- Preserves exact repeat information before zoom-based aggregation.
- Reuses the existing cache and no-third-party-heatmap dependency.
- Handles offline and low-power use through bounded routes, existing point budgets and SVG.

Costs:

- The consensus clustering implementation is complex.
- Coarse zoom still needs a clear "summed cell visits" definition.
- Shared roads need explicit activity selection and edge provenance.

### B. Leaflet.heat radial overlay

Add a vendored/plugin heat layer and feed it a point set derived from route cells or tracks.

Benefits:

- Fast familiar implementation.
- Easy blur/radius/gradient tuning.
- The map reads as a density surface from the first view.

Costs:

- At lower zooms the plugin may turn exact repeat counts into a continuous cloud.
- The plugin adds another rendering path and another bundle/extension boundary.
- It can obscure road structure and sparse route traces.
- It is not enough alone for activity links or exact SVG parity.

Recommendation: reject B as the primary renderer. It can be a comparison mode only if a later
prototype proves that users prefer a density view.

### C. Custom canvas/Web Mercator raster

Pre-bin route points into a fixed geographic grid, render a colored field to canvas and redraw
only on zoom/filter changes.

Benefits:

- Fully controlled zoom and blur behavior.
- No Leaflet.heat plugin dependency.
- Potentially efficient for very large route sets.

Costs:

- Highest CSP, accessibility, export and test burden.
- Existing Leaflet pan/zoom infrastructure may be easier to preserve.
- Canvas text and keyboard interaction require more custom code.
- Harder to preserve crisp route-line structure than the consensus renderer.

Recommendation: reject C for the first redesign unless the consensus implementation cannot meet
bounded-work or mobile-redraw targets.

### D. Hybrid consensus + radial mode

Keep the default consensus view and offer a switch to a radial density view.

Benefits:

- Supports different user goals without one semantic compromise.
- Preserves the exact default while allowing broader context.

Costs:

- Two mental models and two render implementations.
- Doubled filter, fallback, export and test requirements.
- Lowest clarity for a user who has not learned the legend.

Recommendation: defer D until a real need is measured; do not ship it as an exploration feature
at the start.

## Semantics

The proposal requires these definitions:

1. **Native repeat count**: each native grid cell may count one visit per activity at that zoom.
2. **Coarse block count**: a block should explicitly mean summed native-cell visits or distinct
   activity IDs. The recommendation is to expose summed visits for a "repetition" legend and
   clearly label it as "visit count in this area," avoiding the false claim that it is a ride
   count.
3. **A road edge**: a set of consensus segments for repeated or similar directions.
4. **Opposite directions**: may merge onto the same road edge only when lateral separation stays
   within the agreed tolerance.
5. **Parallel roads**: stay separate.
6. **Crossings**: remain visually separable; never mix north/south branches through the junction.
7. **Activity links**: select a road/block and resolve all matching activity IDs, then link to
   `#/activity/<id>` rather than choosing one arbitrary representative.
8. **Missing date/distance**: unavailable evidence remains labelled unavailable and is never
   substituted with zero.

## Page and interaction shape

The target page should be an Operate-mode map surface:

- Keep the route title and `#/heatmap` navigation.
- Put the map first; stats and legend support the map rather than competing with it.
- Keep one compact filter row for date preset, sport and distance.
- Use a persistent current selection summary instead of a wall of option cards.
- On mobile, keep the map full width and make touch controls large enough for the 16 px UI scale.
- Keep tiles opt-in. Without interactive maps, retain the same bounded SVG routes and a plain
  route-only export.
- Add one primary export action. It must distinguish "SVG route map" from "PNG with map tiles"
  and must surface failure rather than show success.

No visual world change is proposed. Use the existing Sage light/app shell with the dark basemap
only inside the heatmap host. The route ramp remains amber/orange/red domain data, not a new
brand gradient.

## Re-runnable artifacts

Run the synthetic benchmark from the repository root:

```sh
node proposals/route-heatmap-redesign/probe.mjs
```

Open [strava-style-target.html](./strava-style-target.html) in a browser for an inert visual
target. It uses synthetic routes and no network data.

The benchmark is read-only: it imports the existing heatmap geometry and cache-compatible route
data, constructs synthetic repeated roads, and reports:

- simplified point count;
- native-cell and aggregate-cell counts;
- consensus-edge groups and chain vertices;
- render work for zoom factors 12, 13, 15 and 17;
- elapsed time for 100, 1,000 and 10,000 synthetic route points;
- behavior at a 60,000-point route-line budget.

## Red-team findings

The investigation plan explicitly covers:

- duplicate cache cells;
- eviction during rebuild;
- stale fills and delayed Leaflet loads;
- disjoint GPS jumps;
- cross-origin/canvas-export failure;
- local-date and UTC/time-zone boundaries;
- missing distance and unsupported sports;
- 5,000-cell and 60,000-point budgets;
- mobile 390 px and desktop 1024 px layouts;
- CSP, Trusted Types and tile allowlisting;
- no external route-data upload.

## Recommendation

Implement **Option A: hardened grid/consensus**.

It meets the supplied visual target better than a radial plugin because it preserves road shape,
thin lines and exact repeat structure. The implementation should first improve the existing
renderer and interaction contract, then add a radial or canvas prototype only as an exploratory
alternative with explicit acceptance criteria.

## Status

Status: accepted
