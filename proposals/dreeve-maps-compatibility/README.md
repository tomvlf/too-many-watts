# Compatibility: Dreeve's Leaflet map stack vs Too Many Watts map rendering

Status: accepted — option B selected by the user on 2026-11-30; design + threat model and implementation tracking in [proposals/optional-leaflet-map](../optional-leaflet-map/README.md)

Date: 2026-11-30. Sources: `https://github.com/dreeveapp/dreeve` (`master`, v5.9.3 era:
`package.json`, `webpack.config.js`, `public/js/features/maps/*`,
`public/js/features/heatmap/*`, `src/Application/AppShell.php`,
`src/Domain/Settings/MapsSettings.php`, `src/Infrastructure/Config/Leaflet/LeafletConfig.php`,
`templates/html/dashboard/activity-map-card.html.twig`, `templates/html/heatmap.html.twig`)
and this repository's `src/platform/activities.js`, `src/analysis/heatmap.js`,
`src/activity/route-signature.js`, `src/views/analysis.js`,
`src/platform/progress-analysis.js`, `package.json`, `src/privacy.html`, `README.md`.
Related: [proposals/dreeve-comparison](../dreeve-comparison/README.md) (whole-app comparison),
[proposals/dreeve-analysis-fit](../dreeve-analysis-fit/README.md) (Progress-page port).

## Context

User asked how dreeveapp/dreeve implements maps and how compatible that approach is with
Too Many Watts.

## What Dreeve does

- **Library**: Leaflet 1.9.4 (`"leaflet": "^1.9.4"` in `package.json` devDependencies,
  vendored copy also in `public/libraries/leaflet/`), bundled by webpack
  (`public/js/app.js` -> `public/js/dist/app.min.js`), loaded lazily per page via
  `import(/* webpackChunkName: "leaflet" */ 'leaflet')`. Raster tiles by default
  (`https://tile.openstreetmap.org/{z}/{x}/{y}.png`); tile URLs are configurable.
- **Config flow**: server-side YAML settings -> `MapsSettings::fromArray()` ->
  `LeafletConfig` (JsonSerializable: `polylineColor`, `tileLayerUrls[]`,
  `enableGreyScale`, `requireCtrlToZoom`) -> Twig global `javascriptWindowConstants` in
  `AppShell.php` -> `window.dreeve.leafletConfig` in `templates/html/layout/app-shell.html.twig`.
- **Templates**: plain `<div data-leaflet='{{ leafletOptions|json_encode }}'>` (e.g.
  `activity-map-card.html.twig`) carrying `polylineUrl` (a JSON endpoint), zoom bounds,
  `imageOverlay`/`bounds` (Zwift), `interactive`, start/end markers, photo markers.
- **JS**: `map-manager.js` scans `[data-leaflet]`, builds `LeafletMap`
  (`features/maps/leaflet-map.js`): `L.map` with `preferCanvas`, one `L.tileLayer` per
  configured URL, `addRoutes()` fetches polyline JSON and draws `L.polyline` per route,
  start/end circle markers, `L.imageOverlay` + `setMaxBounds`, `fitBounds`, custom
  controls (`leaflet-controls.js`), a ctrl/⌘-scroll zoom handler (`ctrl-scroll-zoom.js`),
  and an ECharts hover -> map marker sync (`connectToEChart`). The heatmap page
  (`features/heatmap/*`) adds route polylines, a countries layer, "explorer tiles" with
  max-cluster stats, browser geolocation, and click-to-find-nearby-routes via vendored
  turf.js. Admin pages use `admin-leaflet-map.js` (hardcoded OSM tiles, maxZoom 17).

## What Too Many Watts does today

- **No mapping library and zero runtime dependencies** (`package.json` has only
  devDependencies; Parcel-bundled ES modules, browser-only PWA, IndexedDB, service
  worker). No tile server is ever contacted.
- **Routes as inline SVG**: `projectRoutes()` / `routePath()` / `sampleRoute()` /
  `renderActivityRoute()` in `src/platform/activities.js` project `[lat, lng]` routes with
  an equirectangular approximation (cos-lat corrected) into a shared SVG viewBox and draw
  the path plus start/finish circles. Covered by `test/platform/activities.test.js`.
- **Heatmap as SVG rects**: `src/analysis/heatmap.js` aggregates the E5 route-grid cells
  from `src/activity/route-signature.js` — itself a port of Dreeve's `RouteGrid` — into
  visit counts and projects them to SVG rectangles (`heatmapView`/`heatmapSvg` in
  `src/views/analysis.js`), rendered as the "Route heatmap" card on Progress
  (`src/platform/progress-analysis.js`). Its header comment says explicitly: "like
  Dreeve's heatmap (Geography/Grid + Leaflet) ... no map tiles or new dependency. Pure
  functions." Covered by `test/analysis/heatmap-milestones.test.js`.

## Compatibility assessment

| Dreeve piece | Portable to TMW? | Notes |
|---|---|---|
| Grid/heatmap math (`RouteGrid`, cell aggregation) | **Already ported** | `src/activity/route-signature.js`, `src/analysis/heatmap.js` — pure functions, no DOM, no network. This was the valuable part and it is done (see proposals/similar-activities, proposals/dreeve-analysis-fit). |
| Config-as-data (`leafletConfig` JSON consumed by JS) | Yes, with a different source | Dreeve injects server settings into `window.dreeve`; TMW's equivalent is settings read from `src/db.js`/IndexedDB at render time. Same pattern, local source. |
| `data-leaflet` attribute contract on map containers | Yes, conceptually | Maps to TMW's `data-*` attribute + custom-element/`data-action` conventions (`src/platform/ui.js`, `src/views/`). |
| `polylineUrl` JSON endpoint per map | Yes, with in-memory data | TMW has no endpoints; routes come from IndexedDB activity records (`src/storage/activity-data.js`) rendered client-side. |
| Leaflet itself + webpack lazy chunk | Technically yes, against repo invariants | Parcel supports dynamic `import()` code splitting, so the lazy-loading pattern transfers. But it adds the first runtime dependency (~40 kB min) to a bundle that currently has none. |
| Raster tile layers (OSM/MapTiler/...) | **Conflicts with privacy posture** | Every tile request is a third-party network call from the browser revealing IP + ridden locations. `src/privacy.html` promises no training-state uploads and the app is deliberately browser-only with no server; a self-hosted tile server would reintroduce infrastructure the architecture excludes. Offline (service worker precaches the app shell only; README: offline is best-effort) would not cover tiles. |
| Pan/zoom interactive map, fly-to, photo markers, ECharts sync, explorer-tile stats, click-nearby (turf) | Not present | These are rendering-layer features; none exist in TMW's SVG approach. The turf-style "nearby routes" math could be ported as pure functions onto `route-signature.js` if ever wanted. |

## Options

- **A. Status quo (recommended)**: keep dependency-free SVG route sketches + grid heatmap.
  The portable 90% of Dreeve's map stack (grid math, config-as-data, attribute contract,
  JSON routes) is either already ported or trivially adaptable; the remaining 10% is the
  Leaflet rendering layer, which conflicts with the zero-dependency / no-third-party-requests
  invariants.
- **B. Optional Leaflet, opt-in only**: add Leaflet as the single runtime dependency, load
  it lazily, and keep tile requests strictly off by default with a user-chosen tile
  provider (or self-hosted tiles) in Settings. Preserves privacy by default but grows the
  bundle and adds a settings surface; needs a new proposal with a threat-model note.
- **C. Vector tiles (MapLibre) + own tile hosting**: same trade-offs as B, heavier; only
  makes sense if TMW ever gains a server component, which the architecture forbids.
- **D. Port more pure math only**: e.g. turf point-to-line distance for "nearby routes"
  on the heatmap, country/tiles layers as SVG overlays. No dependency, consistent with A.

## Recommendation

Stay with A. Dreeve's approach is compatible at the data/algorithm layer (already reused),
not at the rendering layer: adopting Leaflet + tile servers would break the repo's
zero-runtime-dependency, browser-only, no-third-party-request posture for marginal gain
(indoor-training users mostly see ERG/live data; GPS routes are secondary). If an
interactive map is ever wanted, pursue B as a separate proposal with tiles opt-in and
offline behavior specified.

## Status

Investigation record; no code change proposed. If option B is ever pursued, open a new
proposal and link it here.
