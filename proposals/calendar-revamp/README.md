# Calendar page revamp — design proposal

Status: proposed

## Context

The calendar route (`#/calendar`, `src/views/training-calendar.js`) currently offers a
month grid, a week view and a List view (the List carries the full activity history and
ride-file actions). A selected day renders entries below the grid with start/download/upload
actions. It works, but it is one dense table doing three jobs (planning, history, day
detail), and the visual hierarchy does not separate "what is planned" from "what happened".

Data available per day: locally scheduled workouts, Intervals.icu planned workouts, Coach
plan sessions (scheduled / completed / missed), and recorded activities with
sport/duration/distance/load plus stream charts and file actions.

Brand constraints (brand-guidelines.md): navy `#071827`, ink `#0B1F33`, steel `#53687A`,
electric blue `#1265FF`, cyan `#00C8F8`, background `#F4F7FA`, surface `#FFFFFF`, border
`#D7E1E9`; UI font Inter with the system stack; zone colors are domain data. WCAG 2.2 AA,
700 px mobile breakpoint, keyboard-operable controls, status announcements.

## Inspiration from comparable apps

| App | Pattern | What we can borrow |
|---|---|---|
| Strava training log | Month calendar beside an activity list; mini month picker | Splitting navigation (calendar) from history (list) |
| TrainingPeaks | Week columns with workout blocks sized by duration, per-day load | Week planner where block height = duration, color = zone/family |
| Garmin Connect | Week list with sport icons and daily summaries | Compact day rows with icon + metrics |
| Intervals.icu | Week grid, planned vs completed colored distinctly | Status encoding on planned entries |
| WHOOP journal / Apple Fitness | Chronological journal feed grouped by week | Journal view for history scanning |
| GitHub contributions | Year heatmap of daily intensity | Load density at a glance over a year |
| Google Calendar / Outlook | Three-pane: mini calendar, agenda, detail | Split-rail navigation for planning tools |

## Options (prototypes in this folder)

Each prototype is a standalone HTML file driven by the shared deterministic
`mock-data.js`; validate them all with `node proposals/calendar-revamp/check-prototypes.mjs`
(jsdom: no script errors, lang/viewport/a11y basics, click interaction updates the detail).

1. `prototype-1-month-heatmap.html` — month grid, cell background = day load density,
   dots for planned/completed/missed, day drawer on the right.
2. `prototype-2-journal-feed.html` — reverse-chronological journal grouped by ISO week,
   day cards expand inline, week load sparkline.
3. `prototype-3-week-planner.html` — 7 day columns, workout blocks sized by duration and
   colored by zone/family, per-day load bar, detail drawer.
4. `prototype-4-year-heatmap.html` — whole year as a load heatmap; click a cell for a month
   strip + day detail.
5. `prototype-5-plan-timeline.html` — Coach plan horizon as weeks × weekdays lanes, session
   bars colored by family, status by fill/outline, today line, detail pane.
6. `prototype-6-split-rail.html` — three-pane: mini month rail, agenda (upcoming + recent),
   day detail.

## Trade-offs

| Option | Strengths | Weaknesses |
|---|---|---|
| 1 Month heatmap | Load at a glance; familiar; great for spotting gaps/overload | Day detail needs a drawer; planning (drag) is hard on a dense grid |
| 2 Journal feed | Best for reviewing history; mobile-friendly; fast scanning | Poor for planning ahead; future days are an afterthought |
| 3 Week planner | Best planning surface (blocks, duration, load per day); matches TrainingPeaks mental model | 7 columns squeeze on mobile (needs horizontal scroll); history is secondary |
| 4 Year heatmap | Beautiful long-range overview; motivating | Day-level planning impossible; needs a second view for detail |
| 5 Plan timeline | Shows the Coach plan as a plan (weeks, families, status); today line anchors now vs future | Unfamiliar pattern; not a history view; horizontal scroll |
| 6 Split rail | Keeps the current mental model; calendar + agenda + detail in one screen; easy incremental migration | Three panes crowd below ~1000 px; more chrome to maintain |

## Recommendation

Adopt **option 6 (split rail) as the primary layout**, with **option 3 (week planner) as
the "Week" mode** and an optional **option 4 (year heatmap) as a "Load" insights toggle** on
the Progress page rather than the calendar. Rationale: TMW is a planning + history tool
with Coach plans, so the calendar must keep planning first (mini rail + agenda) while the
detail pane carries day actions; the split rail is the smallest conceptual jump from the
current UI, so migration risk and test churn stay low. The week planner gives the
plan-vs-done comparison per day that the month grid cannot. The journal (2) is best as the
existing List view, restyled; the year heatmap (4) already has a home on Progress (route
heatmap card), so a full-year version can replace/extend it there.

Implementation notes when accepted: keep `training-calendar.js` as the owner, render into
the existing `#/calendar` route, keep the List view for history, reuse the `html`/`setHTML`
helpers and event names, keep ride-file actions and start-workout dispatches unchanged,
and preserve the events/state contract (`test/state/events.test.js`). Port the winning
prototype's CSS into `platform.css`/`schemes.css` with theme tokens (the ride cockpit now
follows the selected scheme, so the calendar must too). Add jsdom tests in
`test/views/training-calendar.test.js` for view switching and day selection, and keep
`test/platform/branding.test.js` green.

## Validation

`node proposals/calendar-revamp/check-prototypes.mjs` — all 6 prototypes PASS (script
errors, a11y basics, click interaction, reduced-motion + 700px rules). Open any
`prototype-*.html` in a browser for a manual pass at desktop and 390 px widths.
