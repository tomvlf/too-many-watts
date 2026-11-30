# Optional interactive Leaflet map (opt-in, tiles off by default)

Status: accepted — implementation in progress on `feat/optional-leaflet-map`

Date: 2026-11-30. Follow-up to [proposals/dreeve-maps-compatibility](../dreeve-maps-compatibility/README.md)
(option B there). User selected option B: "optional Leaflet map".

## Context

Dreeve renders activity routes and its heatmap with Leaflet 1.9.4 plus raster tile layers
(`proposals/dreeve-maps-compatibility/README.md`). Too Many Watts deliberately renders routes
and the route heatmap as dependency-free inline SVG (`src/platform/activities.js`,
`src/analysis/heatmap.js`). This proposal adds an **opt-in** interactive map without breaking
the repo invariants: zero runtime dependencies by default is no longer true once Leaflet is
bundled, so the mitigations below keep the default experience (bundle, network, offline,
Trusted Types) unchanged unless the rider explicitly enables the feature.

## Design

- **Dependency**: `leaflet` ^1.9.4 as the single runtime dependency in `package.json`. It is
  only ever loaded through a dynamic `import('leaflet')` inside `src/views/interactive-map.js`,
  so Parcel code-splits it into a separate chunk that is downloaded only when a map is mounted.
  `leaflet/dist/leaflet.css` is imported by the same lazy module (Parcel emits it with the
  chunk); Jest maps `*.css` to a stub.
- **Setting**: new `maps` model (`src/models/models.js`) persisted as one JSON string in
  localStorage via `LocalStorageItem` — `{interactive: false, tileLayerUrl: ''}` — exposed as
  `db.maps`, restored at startup in `src/db.js`, included in backups via the `SETTINGS` list in
  `src/storage/backup.js`, and edited in Settings → Appearance ("Interactive maps" checkbox +
  "Tile URL" text input). New UI event `ui:maps-settings-set` registered in
  `src/state/events.js` (`UI_EVENTS`).
- **Rendering contract**: `renderActivityStreamData(data, {maps})` /
  `renderActivityRoute(map, {maps})` in `src/platform/activities.js` keep returning the SVG
  sketch by default. When `maps.interactive` is true and the route has >= 2 points, they render
  a `<div class="activity-route-map" data-interactive-map='...json...'>` carrying the sampled
  route and the (possibly empty) tile URL. After `setHTML`, `src/platform/ui.js` calls
  `initInteractiveMaps(panel)` from `src/views/interactive-map.js`, which finds
  `[data-interactive-map]` containers and mounts a Leaflet map into each.
- **Mount** (`src/views/interactive-map.js`): dynamic `import('leaflet')`, then
  `L.map(container, {zoomControl: false, attributionControl: false, preferCanvas: true, ...})`,
  one `L.polyline` for the route, circle markers at start/finish, `fitBounds`. A tile layer is
  added **only** when `maps.tileLayerUrl` is a non-empty `https:` URL (validated with the `URL`
  constructor); otherwise the map renders on the plain themed background with **zero network
  requests**. Custom zoom in/out buttons and the tile attribution are rendered with the `html`
  helper outside Leaflet's DOM. If the Leaflet chunk fails to load (e.g. offline with a cold
  cache), the container falls back to the existing SVG sketch.

## Threat model / invariant check

- **Trusted Types**: production CSP is `require-trusted-types-for 'script'` with only the
  `too-many-watts` policy allowed, and Leaflet's default zoom/attribution controls assign
  `innerHTML`. The mount therefore disables both controls (`zoomControl: false`,
  `attributionControl: false`), uses the canvas renderer, circle markers and polylines only —
  no popups, no `divIcon` HTML strings, no built-in controls — and builds its own buttons and
  attribution text through `src/html.js`. Residual risk: a future Leaflet feature that needs an
  HTML sink must be wrapped first; `test/platform/html-sinks.test.js` and lint still guard `src/`.
- **Privacy / network**: with `interactive: false` (default) no Leaflet code or tile request
  exists. With `interactive: true` but empty `tileLayerUrl`, still no network request. Tile
  requests happen only when the rider enters an `https:` tile URL; the Settings help text states
  that tile requests go to that provider and can reveal the locations ridden. Non-`https` URLs
  are rejected (transport security rule).
- **Offline / service worker**: `scripts/write-offline-manifest.mjs` precaches every emitted
  `dist` asset, so the Leaflet chunk and CSS join the offline shell automatically once built;
  if a cold offline load fails, the SVG fallback above applies. Build smoke check required
  (security/PWA rule: real build for PWA-affecting changes).
- **Supply chain**: one pinned npm dependency (`leaflet@^1.9.4`, no install scripts); `npm ci
  --ignore-scripts --no-audit --no-fund` gates remain; Trivy policy unchanged.
- **Untrusted data**: the tile URL and route coordinates are treated as untrusted — URL is parsed
  and scheme-checked before use, coordinates are only ever passed to Leaflet as numeric
  latlngs, and the data attribute payload is produced by `json_encode`-style serialization of
  already-validated numbers.
- **Backups**: `maps` joins the `SETTINGS` allowlist, so backups carry it as a string and
  restore validates the key allowlist and string type like other settings.

## Tests

- `test/views/interactive-map.test.js` (mocked `leaflet`): no tile layer and zero network when
  URL empty/invalid/non-https; tile layer added only for valid https URL; TT-safe map options;
  SVG fallback on chunk-load failure; `initInteractiveMaps` mounts only `[data-interactive-map]`.
- Settings model tests: defaults `{interactive: false, tileLayerUrl: ''}`, invalid input falls
  back, persistence round-trip.
- `test/platform/activities.test.js`: route renders SVG when disabled (existing), container
  with payload when enabled.
- Focused runs first, then the related areas, then full `npm test -- --runInBand`, lint,
  `npm run map:update`, `npm run build`.

## Out of scope

Interactive heatmap (Progress page stays SVG), photo markers, fly-to, ECharts crosshair sync —
all Dreeve features that need more DOM sinks or more dependencies. Revisit only with a new
proposal.
