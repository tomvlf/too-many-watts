# Dreeve analysis features: deep dive and fit assessment for Too Many Watts

Status: implemented (branch `feat/progress-analysis`; high / medium-high / medium items landed)

Date: 2026-11-30. Subject: https://github.com/dreeveapp/dreeve (master @ 497abf1,
v5.9.3). Sources and snapshots in `sources/` (see `sources/SOURCES.md`).

## Context

Follow-up to `proposals/dreeve-comparison/`: Dreeve is a self-hosted Symfony/PHP
server app that analyzes imported activities (Strava/Garmin/Polar/Wahoo/Apple
Health, FIT/TCX/GPX). This repo is a browser-only indoor-training PWA whose data
is recorded live on-device. Question: which of Dreeve's **analysis** features fit
this app's constraints (browser-only, no account/server, data = recorded rides:
power/HR/cadence/time streams, GPS route, distance/elevation summaries, power
zones, Coach state)?

## Dreeve's analysis inventory (from src/Domain + README)

| Area | Dreeve implementation | What it computes |
|---|---|---|
| Dashboard widgets | `Domain/Dashboard/Widget/*`: WeeklyStats, MonthlyStats, YearlyStats, RollingStats (rolling windows), TrainingLoad, TrainingGoals, DistanceBreakdown, WeekdayStats, DaytimeStats, ActivityGrid, AthleteProfile, AthleteWeightHistory, ChallengeConsistency, UpcomingMaintenance; user-configurable layout (`DashboardLayout`, sortablejs) | Per-period totals + rolling averages; training-load chart with TSB, AC ratio (`AcRatio.php`), polarised-training zone shares, rest-day count, forecast projection (`TrainingLoadForecastProjection`), zone-distribution trend |
| Best efforts | `Domain/Activity/BestEffort/*`: `BestEffortsCalculator`, `BestEffortPeriod` (all-time / 4wk / 12wk / 6mo / year), `BestEffortChart`, `BestEffortHistory` | Max power per duration (sprint..hour+), power curve per rolling window, history chart |
| Eddington | `Domain/Activity/Eddington/*`: `EddingtonCalculator`, `FindDistancePerDay`, chart + history (see `sources/EddingtonCalculator.php.excerpt`) | E = largest number with >= E days of >= E distance; per-E completion dates; "days to next E" |
| Heatmap / geography | `Domain/Geography/*`: `Grid/RouteGrid` (100m-ish cells over densified polyline, see excerpt), `ExplorerTile`, Leaflet map; heatmap filterable by gear | Cell visit counts over all routes rendered on a map; explorer tiles visited |
| Segments | `Domain/Segment/*`: custom segments, `FindEffortSummaryPerSegment`, point-to-segment matching (`GeoMath`) | PRs/effort history per segment |
| Milestones | `Domain/Milestone/Discoverer/*`: cumulative distance/elevation/moving-time/count, Eddington, explorer tiles, first-in-country, gear distance, + `FunComparison` | "You rode X km = N x <landmark>" style timeline |
| Rewind | `Domain/Rewind/*`: per-month counts/totals, locations chart, start-times chart, streaks, calories, carbon saved, longest activity | Year-in-review page |
| Calendar | `Domain/Calendar/*`: Days/Weeks/Months, `FindMonthlyStats` | Monthly stats + calendar (this repo already has this) |
| FTP / athlete | `Domain/Ftp/FtpHistory(+Chart)`, `Domain/Athlete/*` (HR zones from bpm ranges, max/resting HR, weight history, date-range formulas) | FTP history chart; HR zone positioning |
| Activity page | `BestEffort`, `FindActivityNeighbours`, `Lap`, `Gap`, photos (`Media`), RPE/feel | Per-activity analysis (this repo: activity-details + similar-efforts) |

Frontend: charts are server-rendered (Twig/SVG), maps via Leaflet, dashboard
rearranged with sortablejs. Server-side CQRS + Doctrine + cache tags.

## What Too Many Watts already has (grounded in src/)

- Training load: `src/coaching/state.js` computes acute/chronic EWMA load per
  sport (power/HR/RPE/duration fallback) — i.e. CTL/ATL already exist; dashboard
  shows weekly load vs Coach target (`src/platform/format.js weeklyLoadChart`,
  `activityStreaks`, `trainingSummary`).
- Calendar with weekly/monthly totals (`src/views/training-calendar.js`).
- Route signature: `src/activity/route-signature.js` — GRID cells, densify,
  waypoints, crc32 checksum, `findRouteMatches` — the **same algorithm as Dreeve's
  RouteGrid** (compare `sources/RouteGrid.php.excerpt`), powering "Similar efforts"
  (`src/platform/similar-activities.js`, route overlay SVG).
- Power profile preview: `summarizePowerProfile` (models.js) = bucketed power
  averages for card charts — NOT a best-efforts curve.
- Stored per activity (`src/storage/activity-data.js`, `src/models/models.js`):
  streams time/watts/heartrate/cadence, GPS route latlngs + signature, distance,
  elevation/ascent, power-zone counts, RPE, load metrics.
- HR estimate in Coach (`src/coaching/hr-estimate.js`).

## Fit assessment

Constraint: everything must derive from on-device recorded rides; no external
platform data, no server, no heavy new deps (SVG charts like existing ones).

| Dreeve feature | Fit | Why / data needed | Where it would live here |
|---|---|---|---|
| Best-efforts power curve (per duration, all-time + 4wk/12wk/6mo/yr, history chart) | **High** | Full power streams are stored for every ride; pure client computation. TMW's `powerProfile` is only bucketed averages. | `src/models/` (calculator) + `src/views/` chart; activity details + dashboard card |
| Training-load PMC: TSB/form, AC ratio, polarisation share, rest days, forecast | **High** | acute/chronic already computed in `coaching/state.js`; add TSB = CTL−ATL, AC ratio, zone shares from stored zone counts, rest-day count, projection. | `src/coaching/state.js` + `src/platform/format.js` chart |
| Eddington number + "days to next E" | **High** | distance per day from activity summaries; algorithm excerpt in sources. | `src/models/` or calendar view |
| Heatmap from GPS routes | **Medium-high** | route cells already computed per activity (`route-signature.js cellsFor`); aggregate cell counts across activities, render as SVG grid overlay (no Leaflet needed) — only outdoor rides have GPS, indoor rides excluded. | `src/activity/route-signature.js` + a new view |
| Milestones (cumulative distance/elevation/time, count, longest ride, Eddington, fun comparisons) | **Medium-high** | all from summaries; cheap, motivating. Skip country/explorer-tile ones (need geocoding). | new `src/views/` section or calendar side panel |
| Rolling stats widget (rolling 4/12wk distance, time, load) | **Medium** | trivial from summaries + load. | dashboard card in `src/platform/ui.js` |
| FTP history / estimate from best efforts (e.g. 95% of 20-min) | **Medium** | today FTP is manual input in Settings; best-efforts curve enables estimate + history chart. | `src/models/models.js` profile + settings |
| Custom segments + best efforts on them | **Medium** | route matching exists (`findRouteMatches`, waypoint drift); needs segment CRUD + point-to-segment matching on stored polylines. Bigger effort. | `src/activity/` + activity details |
| Year-in-review (Rewind-lite) | **Medium** | aggregates exist (streaks, monthly totals, routes → locations approx via cell centroids). Nice seasonal feature. | new view |
| HR zone distribution per activity + max/resting HR | **Medium-low** | HR streams stored; zones configurable already (zone counts in models.js). | activity details |
| Configurable dashboard widget layout | **Low** | Dreeve uses sortablejs; this app's dashboard is deliberately fixed/opinionated. Skip unless users ask. | — |
| Gear stats + maintenance, Strava challenges, photos, badges, explorer tiles/countries, AI assistant, MCP | **No fit** | need external platform data, media storage, server-side AI, or geocoding — all outside the browser-only, on-device rule. | — |

## Recommendation

Prioritized, all client-side and testable with the existing Jest + fake-indexeddb
setup:

1. **Best-efforts power curve** (highest value per watt of effort; turns stored
   power streams into the classic 5s/1min/5min/20min/60min curve with rolling
   windows + history). Foundation for #6.
2. **Training-load PMC** (TSB/form, AC ratio, polarisation, rest days, forecast)
   — extends the existing EWMA in `coaching/state.js` into a chart.
3. **Eddington number** — small, self-contained, uses distance summaries.
4. **Heatmap** from aggregated route cells (reuses `route-signature.js`; SVG,
   no new dependency).
5. **Milestones timeline** (cumulative totals + fun comparisons).
6. **FTP estimate/history** from the best-efforts curve.
7. Later: rolling-stats card, Rewind-lite, custom segments, HR zone distribution.

Explicitly not recommended (would break the browser-only/on-device boundary):
anything needing Strava/Garmin data, photos, gear catalogs, geocoding, or a
server-side AI/MCP — that is Dreeve's territory and the two apps stay
complementary (record here, long-term multi-source analytics there).

## What landed (branch `feat/progress-analysis`)

All on the existing Progress page (`#/progress`, below the Coach cards), computed
client-side from Coach history + stored activity data; pure logic in `src/analysis/`,
rendering in `src/views/analysis.js`, assembly in `src/platform/progress-analysis.js`:

- **Power curve** (`analysis/best-efforts.js`): best observed power per duration from
  1s streams + provider summaries, with period selector (all time / 4wk / 12wk / 6mo / yr),
  SVG curve + table. Dreeve: BestEffort.
- **Load & form chart** (`analysis/load-chart.js`): per-day CTL/ATL/TSB/AC series from the
  Coach EWMA daily loads, 28-day dashed projection, rest-day count, power polarisation
  shares. Dreeve: TrainingLoad widget.
- **Eddington number** (`analysis/eddington.js`): E, completion history, days to next E.
  Port of Dreeve's EddingtonCalculator.
- **Rolling totals** (`analysis/rolling.js`): 28/84-day count, distance, time, load with
  completeness flags. Dreeve: RollingStats.
- **FTP estimate + history** (`analysis/ftp.js`): 95% of best 20-min, per-month history
  chart, explicit "Use estimate as FTP" action (dispatches the existing `ui:ftp-set`).
  Dreeve: FtpHistory.
- **Route heatmap** (`analysis/heatmap.js`): visit counts over the existing route-grid
  cells, rendered as SVG rects — no map dependency. Dreeve: heatmap.
- **Year in review** (`analysis/rewind.js`): per-month distance bars, totals, active/rest
  days, longest streak/ride, start-time histogram. Dreeve: Rewind.
- **Milestones** (`analysis/milestones.js`): cumulative distance/elevation/time, session
  counts, longest ride, Eddington, fun comparisons. Dreeve: Milestone.
- **Segments** (`analysis/segments.js` + `storage/segments.js`, IDB migration v5): save a
  recorded GPS route as a named segment from the activity details, best efforts per segment
  via point-to-segment matching, list/delete on Progress. Dreeve: Segment.
- **HR zones per activity** (`analysis/hr-zones.js`): time-in-zone bar in activity details
  using the Coach zone configuration. Dreeve: Athlete HR zones.

Verified: 44 new unit tests (`test/analysis/`, `test/storage/segments.test.js`,
`test/views/analysis.test.js`, `test/platform/progress-analysis.test.js`); full suite
green except the pre-existing `html-sinks.test.js` Windows failure; coverage ratchet
passes; `npm run build` green; browser smoke of `#/progress` at 390/900px renders all
cards (screenshots `progress-390.png`, `progress-900.png`).

## Artifacts

- `sources/SOURCES.md` — URLs and fetch date.
- `sources/dreeve-src-listing.txt` — Dreeve `src/Domain/*` tree listings.
- `sources/EddingtonCalculator.php.excerpt`, `sources/RouteGrid.php.excerpt`,
  `sources/BestEffortPeriod.php.excerpt` — algorithm snapshots (note RouteGrid
  mirrors this repo's `src/activity/route-signature.js`).
- `progress-390.png`, `progress-900.png` — built-app smoke screenshots of the Progress page.
