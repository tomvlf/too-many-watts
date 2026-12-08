# European climbs data (vendored)

`european-climbs-data.json` in this folder is a compact, derived copy of the
[European Road Cycling Climbs Dataset](https://github.com/cycletrip/european-climbs-dataset)
by [CycleTrip](https://cycletrip.pro), license
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Attribution is required wherever
the data is used or displayed, including in the app UI:

> Climb data: [CycleTrip](https://cycletrip.pro), CC BY 4.0

Underlying road geometry © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)
(ODbL).

## Pinned source

- Repository: <https://github.com/cycletrip/european-climbs-dataset>
- Revision: `02251d7f8eba5fbe9a5ad8eb6cbb505fee02f54f` (branch `main`)
- Dataset version: 1.0.0, generated 2026-09-15 (per `data/manifest.json`)
- Scope: 783 climbs / 1291 ascent sides in 6 countries

## Format

Two tables plus metadata; every field is a compact array to keep the asset small
(415 KB raw, ~156 KB gzipped):

- `climbs`: `[climb_slug, climb_name, country, region, wikidata_id]`
- `sides`: `[climb_index, side, category, length_km, elevation_gain_m, avg_grade_pct,
  max_grade_pct, summit_elevation_m, summit_lat, summit_lon, start_lat, start_lon, track]`
  - `category` is the dataset's computed category (`HC`, `1`-`4`).
  - `track` is the side's LineString subsampled to points at least 300 m apart, quantized
    to 1e-4 degrees (`quantum`) and delta-encoded as a flat integer array
    `[latQ, lonQ, dLatQ, dLonQ, ...]`; deltas add onto the running coordinates.
  - `cycletrip_url` is not stored: the dataset guarantees it equals
    `https://cycletrip.pro/climbs/<climb_slug>`, so `src/analysis/european-climbs.js`
    reconstructs it.

`src/analysis/european-climbs.js` decodes this asset and matches detected climbs against it.

## Regenerating

Download the pinned revision's `data/climbs.csv`, `data/sides.geojson` and
`data/manifest.json`, then rebuild the asset with a CSV/GeoJSON join, 300 m track
subsampling and 1e-4 delta encoding. Keep the `version`, `generated` and `revision`
fields in sync with the source `manifest.json`, and keep the attribution notice in the
asset (`attribution` field) and in the climb UI unchanged.
