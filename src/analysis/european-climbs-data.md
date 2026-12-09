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
- Scope: 2759 climbs / 3992 ascent sides in 8 countries

## Manual additions (outside the pinned revision)

All manual entries come from a third-party European climb catalogue (per-climb
stats plus GPX route exports), which is not covered by the pinned CycleTrip
revision. Added 2026-12-08:

### Belgian climbs

- 63 climbs / 64 sides in total: Berendries plus 62 further climbs from the
  catalogue's Belgian list. `Côte des Sept Meuses` carries two sides (the site documents
  it twice with different start roads), the second as `... (variant)`;
  `Côte de Rochehaut`'s duplicate page (same road, inconsistent stats) was dropped.
- Stats (length, gain, avg/max grade, summit elevation) come from each climb page;
  the track is that page's GPX export (GPSBabel output generated from OpenStreetMap
  routes), subsampled and encoded in the format above. Region is `Flanders` or
  `Wallonia` per the site's split; categories were derived from the dataset's own
  gain distribution (65 m → cat 4, 140/230/350/1000 m thresholds).
- Several GPX exports contain the full recorded route (approach roads included).
  When a track is much longer than the page's climb, it is trimmed back from the
  highest point to the climb portion; the stored length/gain then take the larger
  of the page value and the trimmed-track value. A few short climbs keep the
  page's documented stats even where the GPX elevation data is coarse (e.g.
  `Tenbosse`, whose page documents only the final steep ramp).
- Wikidata `Q2897008` is set for Berendries; the other Belgian climbs have none.

### French climbs

1301 climbs / 1895 sides from the catalogue's French section, same format and
sources:

- 165 climbs that already exist in the vendored dataset (exact name match, e.g.
  Col du Tourmalet, Col de l'Izoard) were never fetched; 33 more were dropped after
  fetching because their summit sits within 1 km of a dataset climb's summit
  (name variants such as `Ballon d'Alsace` vs `Col du Ballon d'Alsace`, or stations
  like `Station de Peyragudes` vs `Peyragudes`). Two near-dataset climbs were kept
  after review: `puy-de-dome` (own summit road above `col-de-ceyssat`) and
  `col-de-guerre` (separate col above La Turbie).
- Seven border passes that the dataset already carries under a neighbouring country
  were dropped: Agnel, Ares, Larche, Petit Saint-Bernard, Manrella, Envalira and
  the Tende tunnel.
- Two unrelated climbs share names with dataset climbs from other countries and
  carry a region suffix: `col-de-joux-monts-du-vivarais`,
  `col-du-pertuis-monts-du-velay`.
- French GPX routes are full rides in arbitrary direction (some start at the
  summit, some cross a higher pass, e.g. the Rochilles route over the Galibier).
  The climb window is located by matching the page's documented summit elevation,
  gain and length against the direction-corrected, smoothed route profile; sides
  whose window cannot approximate the documented climb were dropped (7 of 1980
  parsed sides). 173 sides have no usable GPX on the site and were skipped; those
  climbs are absent unless another side parsed.
- All 1895 sides were verified to round-trip through the matcher and name their
  own climb (a sample is pinned in `test/analysis/european-climbs.test.js`).

### Italian, Swiss and Spanish climbs

612 climbs / 742 sides from the catalogue's Italian, Swiss and Spanish
sections, same format, sources and processing as the French batch. This batch
introduced the first `CH` entries (215 climbs). Notes:

- 70 climbs already in the dataset by exact name (e.g. Monte Zoncolan, Passo
  dello Stelvio, most of the Spanish list) were never fetched; 88 more were
  dropped after fetching because their summit sits within 1 km of a dataset
  climb's summit — all reviewed, all genuine same-pass variants (e.g. `Colle di
  Tenda` vs `Col de Tende`, `Flüelapass` vs `Fl-ela-pass`, `Gran Sasso` vs
  `Campo Imperatore`). No manual keeps were needed.
- The proximity dedup ran against every dataset climb regardless of country, so
  border passes already covered under a neighbour were dropped (Agnel, Larche,
  Montgenèvre, Portillon, La Lombarde, ...).
- Three unrelated climbs share names with dataset climbs and carry a region
  suffix: `col-de-la-croix-alpes-bernoises`, `col-du-mont-cenis-massif-du-mont-cenis`,
  `port-de-bielsa-pyrenees-centrales`.
- 82 sides failed processing (missing or empty GPX exports, or a climb window
  that could not approximate the documented climb, e.g. Zermatt from Visp);
  those climbs are absent unless another side parsed.
- All 742 sides were verified to round-trip through the matcher and name their
  own climb (a sample is pinned in `test/analysis/european-climbs.test.js`).

## Format

Two tables plus metadata; every field is a compact array to keep the asset small
(1140 KB raw after the manual additions; ~430 KB gzipped):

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
