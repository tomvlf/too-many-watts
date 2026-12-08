# Activity detail view redesign

Status: proposed

## Context

The standalone activity page (`renderActivityDetailPage` in `src/platform/activities.js`,
rendered at `#/activity/<id>`) currently stacks everything in one flat column:

1. Hero header: activity icon + name, date/type/source line, five stats (duration,
   distance, avg power, avg HR, load/feedback) and a back button.
2. The recorded power profile (`src/views/power-profile.js`).
3. `renderActivityDetails` (`src/views/activity-details.js`): up to six highlight
   metrics, description, Train Now reasoning, HR-zone bars, then a collapsed
   "All metrics" list with roughly fifty `dt/dd` rows, plus a "Save route as segment"
   details block.
4. File actions (Download FIT, Send to Intervals.icu, Delete).
5. On-demand panels: route sketch or opt-in interactive map plus power/HR/cadence
   stream charts and a CSV export; then the "Similar efforts" comparison panel.

The nearest tests are `test/views/activity-details.test.js` and
`test/platform/activities.test.js`.

Meanwhile the analysis layer already computes richer material that the detail page
never surfaces: best efforts for fixed durations (`src/analysis/best-efforts.js`),
segment matching over stored routes (`src/analysis/segments.js`), PMC series and power
curves (`src/views/analysis.js`), per-second streams and GPS routes loaded on demand
(`src/storage/activity-data.js`), and similar-effort comparisons
(`src/platform/similar-activities.js`).

## Problem

1. The page reads as a settings table, not a ride report: the strongest moment of the
   training day is a fifty-row definition list behind a `<details>` toggle.
2. It is a single linear column on every screen size; the route sketch, the best
   charts, and the numbers never relate to each other spatially.
3. Data the app already owns (best efforts, segment matches, PMC impact, splits from
   streams) is computed elsewhere (Progress, Segments) but absent from the moment the
   user actually reviews the ride.
4. There is no narrative: nothing answers "what did this ride do for my fitness?" in
   the way Strava's summary, SYSTM's ride report, or Zwift's ride report do.

## Options

Each option is independently shippable and stays browser-only; none requires an
account server. Intervals.icu fields stay optional — every card omits itself when its
inputs are missing rather than showing zeros. Wireframes: `mockups.md` (ASCII) and
`mockups/` (high-fidelity HTML, see below).

### 1. Strava-style hero and map-first layout

**Inspiration:** Strava activity page — title/ownership header, map as the visual
anchor, stat strip beneath it.

Rework `renderActivityDetailPage` into a two-region layout: a compact hero (name,
date, type, source) and, for outdoor activities with a route, a large route card
(interactive map when `options.maps.interactive` is on, otherwise the existing SVG
sketch scaled up with start/finish markers). The hero stat strip becomes a
`stats`-style grid (duration, distance, elevation, avg power, avg HR, load) with the
primary metric enlarged. Desktop shows map and stat grid side by side; mobile stacks
map first.

**Uses:** existing `renderActivityRoute`, `projectRoutes`, hero `stat` markup.
**Trade-offs:** pure layout work, no new data; indoor trainer rides have no route, so
the layout needs a chart-first fallback (power profile takes the map's slot).

### 2. Strava-style splits and laps

**Inspiration:** Strava Splits/Laps sections — per-kilometre or per-lap rows with
pace/power and elevation deltas.

Add a Splits card: for activities with full streams, compute fixed distance or time
splits locally (km splits for outdoor rides, 5-minute splits for trainer rides; if
Intervals supplied `lapCount`/lap data, prefer named laps). Each row shows split
index, time, avg power, avg HR, and elevation delta; the best split gets a subtle
highlight.

**Uses:** `streams.watts`/`heartrate` from `activity-data`, `d.lapCount`; new pure
helper (e.g. `splitRows(streams, ...)`) next to `activity-details.js`.
**Trade-offs:** needs a small aggregation helper and tests; distance splits need
`streams.latlngs` (or a distance stream), so trainer rides fall back to time splits;
split table can get long — keep it collapsed after the first rows.

### 3. Local segment matches on the activity

**Inspiration:** Strava segment matches with times and local PR badges.

The app already matches a ride's route against stored segments
(`segmentEfforts`, `findSegmentWindow` in `src/analysis/segments.js`) and computes
effort comparisons. Add a "Segments on this ride" card listing matched segments with
elapsed time, avg power, and whether this ride set the rider's best-known effort on
that segment (all local data; no public leaderboards, consistent with the
browser-only architecture).

**Uses:** existing segment analysis plus `src/storage/segments.js`.
**Trade-offs:** matching is already throttled (see `proposals/climb-scan-throttling/`,
`segment-discovery-pair-budget/`); re-running it on demand for one activity must
respect those budgets and show explicit "no segments matched / route unavailable"
states.

### 4. Interactive multi-series analysis chart

**Inspiration:** Strava "Analysis" and Zwift's ride charts — power, HR and cadence
aligned on one time axis with a shared cursor.

Upgrade the three separate `renderStreamChart` figures into one aligned chart: shared
x-axis (time), stacked lanes for power/HR/cadence, FTP reference line on the power
lane, and a pointer-driven crosshair that reads out time + all lane values. Keep the
existing per-series figures as the no-JS/print fallback.

**Uses:** existing streams; new rendering next to `projectRoutes` or in
`src/views/graph.js`.
**Trade-offs:** the largest front-end effort of the ten (pointer interaction, axis
alignment, mobile touch); must keep the "samples held only in this session" data flow
and break lines at gaps as today; CSP/Trusted Types rules apply to any scripting.

### 5. SYSTM/Sufferfest-style rider report

**Inspiration:** Wahoo SYSTM ride report — the ride judged against the rider's
4DP-style profile, with best-effort powers relative to FTP.

Add a "Ride report" card: the ride's best efforts for fixed durations
(5 s, 1 min, 5 min, 20 min via `slidingBest` over `streams.watts`, falling back to
`bestEfforts` history) rendered as a horizontal bar profile with the FTP line drawn
across it; plus the ride's headline ratios already available from Intervals details
(intensity, variability index, efficiency factor, W' depletion, work above FTP) as
labeled verdict chips. Where Intervals details are absent, show only what streams
can support (best efforts, avg/max) and omit the rest.

**Uses:** `slidingBest`, `BEST_EFFORT_PERIODS`, `activity.ftp`, Intervals `details`.
**Trade-offs:** best-effort computation over full streams is CPU work in the browser;
compute once per page load, not per render; durations without recorded streams (pure
Intervals summary activities) degrade to the history-based curve.

### 6. Zwift-style Ride Report tabs

**Inspiration:** Zwift's ride report with General / Timeline / Critical Power tabs —
one activity page, several focused lenses.

Wrap the page body in the existing tab pattern (`src/views/tabs.js` if reusable, or
the `.tabs` markup used elsewhere): **Summary** (hero, stats, report card),
**Analysis** (multi-series chart, splits, zones), **Route & segments** (map, segment
matches, similar efforts), **Files** (FIT/CSV/delete/segment-save actions). Hash-free
tab state keeps the single `#/activity/<id>` URL.

**Uses:** existing components; only composition changes.
**Trade-offs:** tabs hide context — a reviewer must click to see load data; the
no-JS fallback should keep everything in one long article; adds routing/keyboard
focus tests. Good companion to options 1-5 rather than a standalone design.

### 7. Zwift-style local achievements

**Inspiration:** Zwift achievement badges — a few celebratory facts per ride.

Add an "Achievements" strip on the detail page and the post-save confirmation:
locally computed highlights such as "longest ride", "biggest climb", "new best
5-minute power (previous best: X W)", "highest TSS/load week so far". Everything is
computed from history the browser already has; each badge names the comparison basis
so it cannot be mistaken for a public record.

**Uses:** history activities, `bestEfforts` comparisons, `activity.elevation`.
**Trade-offs:** comparison scope must be honest ("best this year", "best on this
device"); adds one pure predicate module plus tests; novelty effect fades if badges
appear on every ride — cap at three.

### 8. Intervals.icu-style load impact card

**Inspiration:** Intervals.icu and SYSTM's DTL summary — what this ride did to
fitness, fatigue and form.

Add a "Training impact" card: this ride's load in the selected scale
(power/session-RPE/HR load via `loadAndFeedback`), the day-over-day form change from
the PMC model (`chronicLoad`, `acuteLoad`, `formBalance`, `rampRate` already exist on
`state`), and a one-line plain-language verdict ("raises fatigue, form dips to -8;
recovery ride recommended tomorrow"). Modelled numbers stay labelled as modelled, as
the activities overview already does.

**Uses:** coaching PMC state (`renderActivityOverview` precedent), `loadMetrics`.
**Trade-offs:** the PMC model is cycling-only and excludes device-only rides — the
card must repeat that caveat or stay hidden for unsupported activities; plain-language
verdicts are physiological-ish claims, so wording rules belong in one tested helper.

### 9. Zone distribution histograms as a centerpiece

**Inspiration:** Strava/Zwift time-in-zone bars — the ride's physiological shape at
a glance.

Promote zones from text rows (`zones(d.powerZoneTimes)` — "Z1 12:30 · Z2 45:00 · …")
to visual histograms: power, HR and pace zone bars in the style of the existing
`hrZoneBars`, using Intervals zone times when present or computing power-zone time
from `streams.watts` and the profile FTP when not. Percentage labels and total time
per zone; missing zones are omitted, not zeroed.

**Uses:** `hrZoneBars` pattern, `d.*ZoneTimes`, `streams.watts`.
**Trade-offs:** the current HR-zone bars already exist on the page — this replaces
three text rows with richer visuals, at the cost of CSS for three histogram styles
that must work in both themes (`--platform-*` tokens only); stream-derived zone time
adds the same one-time aggregation cost as option 5.

### 10. Plain-language ride verdict

**Inspiration:** Garmin "primary benefit", Whoop strain context, SYSTM fitness
verdicts — one sentence that tells the rider what kind of ride this was.

Add a short generated verdict under the hero, derived only from local fields:
work above FTP, intensity, decoupling, HR drift and duration classify the ride
(recovery / endurance / tempo / threshold / vo2 / sprint-sparse) and its freshness
cost. The same helper can feed the post-ride "Ride saved" card and the Train Now
reasoning already stored on the activity. Each verdict names its inputs ("threshold
session: 18 min above 95% of FTP").

**Uses:** existing summary fields and Intervals details.
**Trade-offs:** cheapest of the ten (one pure function + tests), but classification
thresholds are heuristics — keep them configurable in code, label them as
heuristics in the UI, and never let a verdict replace the raw metrics. Escalation
note: physiological rule changes normally require a product decision per the
app-engineer restrictions; thresholds here are display heuristics only, not training
logic.

## High-fidelity mockups

`mockups/` holds self-contained HTML mockups rendered with the real app
stylesheets: one page per option, a composed `recommended.html` for the first
wave, and a gallery `index.html`.

- Open `mockups/index.html` in a browser inside a checkout of this repository;
  the pages link `src/css/base.css`, `platform.css`, `cyberpunk.css` and
  `schemes.css`, so they show the actual product look. A toolbar on every page
  switches color scheme and the mobile layout; the tabs in option 6 are
  clickable. Chart and stream data are synthesized samples, not real rides.
- `mockups/generate.mjs` regenerates all pages deterministically
  (`node proposals/activity-detail-redesign/mockups/generate.mjs`).
  `mockups/screenshot.mjs` re-renders every page in headless Chromium, verifies
  requests, tab switching and chart geometry, and writes review PNGs to
  `mockups/png/` (`node proposals/activity-detail-redesign/mockups/screenshot.mjs`).
- The ASCII wireframes in `mockups.md` remain as the lightweight record.

## Trade-offs (cross-cutting)

- All options must keep the "missing means missing, not zero" invariant and the
  distinction between local, Intervals and Strava-archive sources.
- Two themes and a 700 px mobile breakpoint apply to every new card; the bento-grid
  lesson from `proposals/progress-page-redesign/` (content-sized cards,
  `align-items: start`) should be reused instead of the equal-height `.dashboard-grid`.
- Stream-dependent cards (2, 4, 5, 9) need the existing on-demand data-load flow; they
  must render honest loading/absent states, and heavy aggregation must run once per
  activity, not per re-render.
- The "Save route as segment" creator and file actions survive in every option; they
  move into a consistent actions region rather than disappearing.

## Recommendation

Adopt option 1 as the structural base, then layer in this order: 10 (verdict, tiny
effort, immediate payoff), 9 (zone histograms, replaces existing text rows), 2
(splits), 8 (load impact), and 5 (rider report). Options 3 and 4 are the second wave
because they depend on matching budgets and a new interactive chart respectively;
option 6 (tabs) only if the single-page layout proves too long after options 1-5, and
option 7 last as polish. A concrete first implementation change: rework
`renderActivityDetailPage` into the hero/map/stats layout plus the verdict line, with
`test/platform/activities.test.js` extended for the new regions and honest-empty
states.
