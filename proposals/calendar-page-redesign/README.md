# Calendar page redesign — per-view visual overhaul

Status: implemented (see `src/views/training-calendar.js` and the calendar section of
`src/css/base.css`; covered by `test/views/training-calendar.test.js` and the calendar
block of `test/e2e/app.spec.js`)

## Context

The calendar route (`#/calendar`) renders four views behind one command bar:
**Activities** (full recording history), **Week** (intention vs. what happened ledger),
**Month** (grid with plan/record markers and load shading) and **Year** (heatmap). The
structure came from `proposals/calendar-revamp` concept 17 (view modes instead of
filters) and works, but the views still look like four different generations of the
same page: dense table chrome, raw load numbers, and text-heavy markers. This redesign
re-skins every view with one design language while keeping each view's goal and the
whole behavioural contract (class names, aria labels, event actions) intact.

## Inspiration (comparable apps and sites)

| Source | Pattern | Borrowed |
|---|---|---|
| Strava training log | Month grid with sport-marked activity circles, history list beside it, mini-month navigation | Sport dot per marker; history list with filters |
| TrainingPeaks | Week planner with per-day workout blocks and a weekly totals strip | Week summary as a stat-tile strip |
| Garmin Connect | Week list with sport label and daily metrics | Compact day rows with explicit sport label |
| Intervals.icu | Planned vs. completed encoded distinctly; week actual-vs-planned totals | Dashed plan / solid record / dotted missed states (kept) |
| Google Calendar / Notion Calendar | Event chips inside day cells, "+N more" overflow, selected-day emphasis, snappy view switch | Marker chips with a "+N more" overflow; quiet selection ring |
| GitHub contributions | Year heatmap with a continuous legend | Gradient-scale legend under the heatmap |

Design rules applied from `brand-guidelines.md` ("The Cleared Road Ahead"), the
`design-skill` and `ui-ux-pro-max` skills: light cards on ride-paper background,
hairline `--tmw-line` borders, 14–18px radii, navy only for the primary switcher thumb
and primary actions, electric blue for selection/hover, tabular numerals for all
metrics, 44px minimum touch targets, status always encoded by shape + label, never
color alone, empty states that say what to do next, motion limited to transform and
opacity with reduced-motion respected.

## Per-view goals and what changed

- **Shared command bar** (goal: navigate periods and switch views without moving
  controls). Kept one toolbar row: chevron icon buttons, display-weight range heading,
  quiet "Today" pill, segmented Activities/Week/Month/Year switcher with a solid navy
  thumb on the active view, and the period summary as inline stat text under it.
  Positions stay pixel-identical across views (e2e-pinned).
- **Month** (goal: month overview of plans, recordings and load). Day cells are now
  rounded white cards with a hover lift; today gets a filled blue day-number pill;
  the selected day gets a 2px blue ring. Markers are event chips (sport dot + sport +
  truncated name) with a "+N more" overflow when a day holds more than three entries;
  the recorded-load total renders as a small pill with a mini bar instead of a bare
  number. Legend becomes labelled swatch chips.
- **Week** (goal: compare intention with reality for the selected week). The ledger
  keeps its two columns ("The intention" / "What happened") but rows are roomier
  (48px+ targets), entries are card-like chips with a status label, and the week
  summary below is a strip of stat tiles (Completed / Time / Distance / Load /
  Fitness / Fatigue / Form, plus the model source line) instead of inline text.
- **Year** (goal: year-at-a-glance density). GitHub-style heatmap kept (cell size is
  e2e-pinned at 18px desktop / 24px mobile), cells get slightly larger radii, the
  metric switcher becomes pill buttons, and the legend becomes a continuous
  low-to-high scale with band labels.
- **Activities** (goal: browse and open the full recording history). Filter bar is a
  toolbar (search field + sport + period selects); rows are list cards with the sport
  label in a bordered chip, the name, metric line (time · distance · load) and the
  source line; newest first, infinite scroll sentinel unchanged.
- **Day interaction** (goal: act on a day). Unchanged behaviour: one recording opens
  the activity page; several recordings open the chooser card (restyled); planning,
  coaching and file actions live on the activity page.

## Trade-offs

- DOM structure and class names were kept (tests and e2e pin them), so the redesign is
  delivered through CSS plus small additive markup (sport dots, "+N more"); a deeper
  structural rewrite would have churned the test contract for no user gain.
- The year-cell size and level-0 color are pinned by e2e, so the heatmap keeps 18px
  cells and the `#9ca3af` empty-cell color.
- Markers keep text sport labels (Ride/Run) instead of icons because e2e asserts the
  calendar page renders no `.activity-icon` elements.
