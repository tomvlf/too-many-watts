# Optional interactive Leaflet map (opt-in, tiles off by default)

Status: accepted — implemented on `feat/optional-leaflet-map` (2026-11-30), including the Trusted-Types vendoring described below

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

- **Dependency**: `leaflet` ^1.9.4 pinned in `package.json` (its `dist/leaflet.css` is imported
  lazily). The JS is **vendored**: `src/vendor/leaflet-src.js` is a copy of the npm package's
  `dist/leaflet-src.js` with exactly one patch (documented in its header): the module-scope SVG
  feature detection no longer assigns `div.innerHTML`. Stock Leaflet cannot even be *evaluated*
  under the production CSP (`require-trusted-types-for 'script'` throws on that assignment —
  verified in a real browser against the built `dist/`), so the vendored patch is required, not
  optional. The lazy module imports `../vendor/leaflet-src.js`, so Parcel code-splits it into a
  separate chunk downloaded only when a map is mounted. Jest maps `*.css` to a stub and mocks
  the vendored module. `src/vendor/**` is eslint-ignored, html-sinks-test-excluded and
  `linguist-vendored`; `src/vendor/` has a row in the AGENTS.md routing table.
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
  added **only** when `maps.tileLayerUrl` resolves to this app's **own origin** (absolute or
  relative URL, https except localhost dev) — the production CSP (`img-src`/`connect-src` allow
  only `'self'` plus intervals.icu) blocks every third-party tile host anyway, so the validator
  and the CSP agree: **no tile request can ever leave the origin**. Otherwise the map renders on
  the plain themed background with zero network requests. Custom zoom in/out buttons and the
  tile attribution are rendered with the `html` helper outside Leaflet's DOM. If the Leaflet
  chunk fails to load (e.g. offline with a cold cache), the container falls back to the existing
  SVG sketch.

## Threat model / invariant check

- **Trusted Types**: production CSP is `require-trusted-types-for 'script'` with only the
  `too-many-watts` policy allowed. Stock Leaflet assigns `innerHTML` at module scope (SVG
  detection) — this throws at import time under the CSP, verified in a real Chromium against the
  built `dist/` served with the generated production headers. Fix: the vendored
  `src/vendor/leaflet-src.js` removes that one sink (equivalent `createElementNS` check; the
  legacy VML branch stays inside its try/catch and fails closed). The mount additionally
  disables the built-in zoom/attribution controls (they assign `innerHTML` at runtime), uses the
  canvas renderer, circle markers and polylines only — no popups, no `divIcon` HTML strings, no
  built-in controls — and builds its own buttons and attribution through `src/html.js`. Verified
  in the real browser: patched chunk evaluates, map renders (canvas, polyline, markers,
  fitBounds, zoom) with **zero** TrustedHTML console errors, while stock options
  (`zoomControl: true`) demonstrably throw. Residual risk: a future Leaflet feature needing an
  HTML sink must be patched in the vendor file first; `test/platform/html-sinks.test.js` and
  lint still guard `src/` outside `src/vendor/`, and `test/views/interactive-map.test.js` asserts
  the TT-safe option set.
- **Privacy / network**: with `interactive: false` (default) no Leaflet code or tile request
  exists. With `interactive: true` but empty `tileLayerUrl`, still no network request. Tile
  requests happen only for same-origin tile URLs (self-hosted tiles); third-party tile hosts are
  rejected by `isValidTileLayerUrl` and independently blocked by the CSP, so no outside server
  can ever see where the rider rides. The Settings help text says exactly that.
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

- `test/views/interactive-map.test.js` (mocked vendored module): no tile layer and zero network
  when the URL is empty/invalid/third-party; tile layer added only for a valid same-origin URL;
  TT-safe map options; SVG fallback on chunk-load failure; `initInteractiveMaps` mounts only
  `[data-interactive-map]`.
- Settings model tests (`test/models/models.test.js`) and db handler tests
  (`test/platform/maps-settings.test.js`): defaults `{interactive: false, tileLayerUrl: ''}`,
  invalid input falls back, merge semantics, localStorage persistence round-trip.
- `test/platform/activities.test.js`: route renders SVG when disabled (existing), container
  with payload when enabled.
- Real-browser verification (not committed): built `dist/` served with the generated production
  CSP in Chromium — app boots with zero Leaflet requests by default; the patched chunk mounts a
  working map (canvas renderer, polyline, start/finish markers, fitBounds, zoom) with no
  TrustedHTML violations, while stock Leaflet options throw under the same CSP.
- Gates run: focused Jest, full `npm test -- --runInBand` (1275 passed), lint,
  `npm run test:coverage` + `npm run check:ratchet`, `npm run map:update`, `npm run build`
  (Leaflet chunk + CSS code-split and precached in `offline-assets.json`), `npm run check:links`.

## Out of scope

Interactive heatmap (Progress page stays SVG), photo markers, fly-to, ECharts crosshair sync —
all Dreeve features that need more DOM sinks or more dependencies. Revisit only with a new
proposal.
