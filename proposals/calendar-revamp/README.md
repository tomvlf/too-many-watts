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

**Start with the [visual gallery](index.html)** to browse all seventeen alternatives.
All seventeen now use the explicit comparison fixtures in `comparison-data.js`,
shared controls and the same visual system. The original `mock-data.js` is retained
as a historical fixture, but no current prototype loads it. Validate them all with
`node proposals/calendar-revamp/check-prototypes.mjs`
(jsdom: no script errors, lang/viewport/a11y basics, click interaction updates the detail).

1. [Month heatmap](prototype-1-month-heatmap.html) — real month grid with known recorded
   load density, separate event markers and shared day detail.
2. [Journal feed](prototype-2-journal-feed.html) — reverse-chronological dates in the
   selected sample week; the selected date expands inline.
3. [Week planner](prototype-3-week-planner.html) — seven columns with duration-scaled
   plan/record blocks and exact event labels.
4. [Year heatmap](prototype-4-year-heatmap.html) — 365-date matrix, explicit sample
   coverage, month navigator and day detail.
5. [Plan timeline](prototype-5-plan-timeline.html) — three week lanes with dated
   event bars, workout-family labels and separate plans/recordings.
6. [Split rail](prototype-6-split-rail.html) — mini month rail, selected-week agenda
   and shared day detail.
7. [Carbon copy](prototype-7-carbon-copy.html) — a paired ledger, with the original
   intention on the left and the recorded training on the right. Practical.
8. [Training line](prototype-8-training-line.html) — a continuous dated journey, where
   filled stations have recordings and open stations carry intentions. Novel.
9. [Effort mirror](prototype-9-effort-mirror.html) — planned minutes extend left from
   each date, recorded minutes right, on one shared scale. Practical.
10. [Training score](prototype-10-training-score.html) — workout families form lanes;
    hollow and solid notes show the planned and recorded rhythm of a week. Novel.
11. [Week orbit](prototype-11-week-orbit.html) — seven clockwise date sectors, with
    plans on an outer ring and recordings on an inner ring. Experimental.
12. [Match board](prototype-12-match-board.html) — separate plan/record ports,
    with connectors only for explicit links. Practical.
13. [Minute tiles](prototype-13-minute-tiles.html) — hollow and solid ten-minute
    tiles, with exact partial final tiles. Novel.
14. [Week climb](prototype-14-week-climb.html) — cumulative minutes as paired
    staircases; recordings stop at sample today. Experimental.
15. [Outcome shelves](prototype-15-outcome-shelves.html) — date-labelled groups
    for linked pairs, unmatched plans, explicit misses and additional training. Practical.
16. [Focus strip](prototype-16-focus-strip.html) — the selected day expands,
    keeping neighbouring dates and their plan/record summaries visible. Novel.
17. [View modes](prototype-17-view-modes.html) — one page with an **Activities / Week /
    Month / Year** switcher: a Dreeve-style activities list (every recording in the
    sample, newest first — selecting one opens the same shared day detail), the
    carbon-copy ledger, the calendar month grid and the year heatmap. Unlike the
    other concepts, it has **no both/plans/recordings filter**: plans and recordings
    are always shown together, and the switcher changes the view, not the data.

### Concept 17: view modes instead of filters

Status: implemented in the app — `src/views/training-calendar.js` renders the
prototype-17 workspace: a segmented Activities / Week / Month / Year switcher in a
shared toolbar (no plans/recordings filter; plans and recordings always show
together), a legend (plan / recording / missed / Intervals.icu / ride / run), and a
two-column layout with the visual panel beside the sticky shared day detail that
splits "The intention" from "What happened". The Week view is the carbon-copy
ledger (7), Month cells carry one sport-icon marker per entry with recorded-load
shading and a `?` for unavailable load, the Year view is the Monday-first week-column
heatmap with a month-label row, per-entry markers, plan/missed cell states and the
month grid plus day strip below, and the Activities view lists every recording
newest first (Dreeve-style) above the existing history table with ride file
actions. Covered by `test/views/training-calendar.test.js`.

The other sixteen concepts keep a Both/Plans/Recordings filter in the toolbar.
Concept 17 removes that option and replaces it with a four-way view switcher —
**Activities**, **Week**, **Month**, **Year** — adding a Dreeve-style activities
list (in the spirit of demo.dreeve.app/activities) on top of the paired ledger (7),
the month grid (1) and the full-year matrix (4), all on the same shared week
navigation, day selection and detail panel. Because there is no filter, every view
always shows both the intention and the recording; mixed days such as Wednesday
keep their linked plan, additional run and unavailable-load label in all three
views. This records the requested prototype direction: filter less, switch lenses.

In the Month view (the month grid shared with concepts 1, 4 and 6), every day
cell now carries one marker per entry with a **sport icon** — a bike for cycling,
a runner for running — inside the plan/record/missed state styling. Entries
sourced from **Intervals.icu** (all such possibilities in the fixture: the
Over-under intervals and the Tempo progression) keep a distinct cyan
`intervals` marker, and the legend gained Intervals.icu, Ride and Run entries.
Cell aria-labels name the sports present, so the icons are not the only encoding.
The **Year** view (concept 4, and the Year option of concept 17) carries the
same sport-icon markers inside each covered year cell, scaled down to 9 px.

## Second exploration: intention versus reality

The requested five additions deliberately span familiar, novel and highly experimental
representations, rather than five skins of the same month grid. These are exploratory
alternatives, not an accepted application redesign. The original six were subsequently
upgraded to the same comparison contract, as recorded below.

### Shared design contract

- **Task:** understand what was intended, what actually happened, and what is next.
  Frequent planning and retrospective review are both supported.
- **Visual system:** inherit the established TMW light workspace, navy structure,
  electric-blue selection, Inter/system UI type and tabular metrics. No replacement
  brand, extra font dependency, decorative motion or external network dependency.
- **Encoding:** dashed outline = plan, solid fill = recording, labelled hatching =
  explicitly missed plan. These are event states, not training-zone colours.
- **First viewport:** the week representation is the main surface, with one day-detail
  panel beside it on desktop and below it on mobile. No marketing hero or fictional
  readiness/compliance score.
- **Interactions:** select a date, filter event types, navigate three bounded sample
  weeks, return to sample today, and switch between all seventeen comparison concepts. No pretend
  Start/Save/Move buttons: production actions are intentionally absent.
- **Verification:** compare actual desktop/mobile renders, keyboard selection, empty
  dates, multiple recordings, explicit missed status, unknown load and date navigation.

### Data and meaning

All seventeen comparison concepts show the same synthetic week, **30 November–6 December 2026**,
with **3 December as sample today**, plus the preceding and following weeks.
The demonstration clock is fixed rather than coupled to the viewer's current date.

Planned sessions and recordings are separate entries. A recording only fulfils a
plan when the fixture explicitly references its `planId`; sharing a date is not a
match. Monday retains both its 60-minute intention and 64-minute recording.
Tuesday has an explicitly missed plan, not an inferred failure. Wednesday has a
linked cycling session and an additional run. Thursday has both a morning recording
and an upcoming interval session. Sunday has no entries; it is not labelled a rest day.
Missing recorded load says **Load unavailable**, never zero.

The footer always names its full-week scope, independent of filters. It deliberately
does not subtract incomplete-week recorded totals from a full-week plan or imply an
adherence percentage.

### Why five different structures?

| Concept | Memorable mechanism | Strength | Honest risk / mobile treatment |
|---|---|---|---|
| 7 Carbon copy | The intention survives beside the evidence | Clearest audit trail; reveals substitutions and extra sessions without erasing a plan | Long lists are less visual; two event columns stack under each date on mobile |
| 8 Training line | Dates become stops on a continuous journey | Strong past-to-future orientation; mixed planned/recorded days remain visible | A filled stop could imply compliance, so the legend and detail explicitly limit its meaning to a recording; becomes a vertical journey on mobile |
| 9 Effort mirror | Each date is the hinge of a minutes comparison | Fastest way to spot time differences | Minutes are not training quality or a matched workout; titles and links live in the day detail; two equal scales remain on mobile |
| 10 Training score | Event notation in workout-family lanes | Reveals the distribution of easy, aerobic, hard and long sessions without a heatmap | New notation needs a legend; small screens intentionally scroll only the labelled score region, not the page |
| 11 Week orbit | An outer intention ring and an inner recording ring | Compact whole-week relationship and memorable cyclical rhythm | Radial scanning is less familiar; visible date buttons provide an alternative to chart interaction on touch and keyboard |

For the quantitative concepts, lengths mean duration, not effort or power.
Effort mirror uses the same linear scale on both sides. Week orbit compensates for
the two ring radii, giving equal **physical arc length per minute**, and labels the
longest represented duration. Training score uses a single per-event scale.

### Working recommendation for the additions

Evaluate **7 (Carbon copy)** as the safest planning/history foundation and
**9 (Effort mirror)** as a compact comparison view. Test **8** for date navigation
and **10** for weekly-pattern review. Keep **11** as the deliberately experimental
option; do not make radial navigation the sole way to inspect dates.
This supplements, rather than replaces, the original recommendation below.

## Third exploration: relationships, volume and attention

The next five extend the same Operate-mode proposal collection, rather than
rebranding the application. The same rider reviews a week on a desktop or phone
in normal room light: retain the light workspace, navy text, blue event encoding
and existing Inter/system type scale. Keep date selection, explicit links,
filters and unavailable-data semantics unchanged.

| Concept | Structure and signature interaction | Strength | Trade-off |
|---|---|---|---|
| 12 Match board | Plans and recordings occupy separate ports; a connector exists only for an explicit link | Makes matched and additional sessions unambiguous | Longer than a conventional grid; connectors become labelled relationships on phones |
| 13 Minute tiles | Every full tile means ten minutes; the final tile keeps its exact remainder | Makes duration tangible without a heatmap or daily score | Comparing very similar durations takes counting; exact text remains available |
| 14 Week climb | A dashed cumulative intention line and solid cumulative recording line share one scale; select a date along the climb | Reveals how time accumulates across a week | Not elevation, load, fitness or adherence; the recording line stops at sample today |
| 15 Outcome shelves | Date-labelled entries move conceptually into linked pairs, plans without recordings, explicitly missed plans and additional training | Answers what is still planned and what happened outside the plan | Chronology is secondary; keep a seven-date selector and date labels on every entry |
| 16 Focus strip | The selected date widens while neighbouring days retain compact plan/record summaries | Gives one day reading space without losing weekly context | Dense weeks need selection; phone layout becomes a vertical expanding strip |

These are five different questions, not just different card treatments:
**what connects, how much time, how time builds, what needs review, and where to focus**.
The first viewport should demonstrate the named mechanism, with the shared detail
panel reserved for sources, exact metrics and explicit linkage. No autonomous motion
is needed; expanding a selected date is immediate and preserves keyboard focus.
All five are exploratory, not accepted application changes.

For this round, compare **12** with the ledger for plan/record provenance and
**16** with the week planner for day-level attention. **15** is more useful as a
review mode than the sole chronological calendar. Keep **13** and **14** optional
time-volume explorations: neither should become an adherence or training-quality score.

### Files and preview

All HTML entry points share `concepts.css`, `concepts.js` and
`comparison-data.js`. Rendering uses DOM construction and text nodes, not HTML
string sinks. No app storage, application modules, accounts, provider calls or
service worker are involved.

Open [index.html](index.html) with a local static server, or open any of the new
HTML files directly. The gallery includes full screenshot cards for all seventeen
comparison concepts, with the six upgraded originals first, followed by 12–17 and 7–11.

Run the browser checks and regenerate all thirty-four desktop/mobile screenshots:

```sh
node proposals/calendar-revamp/check-browser.mjs
```

This uses the existing Playwright dependency, starts a loopback-only temporary
server, closes it when done, and writes captures to [screenshots/](screenshots/).
It checks page overflow at 320, 390, 700, 701 and 1440 px, keyboard selection,
date boundaries, filters, mixed-event details, concept navigation, and the two
ring/linear comparisons plus the score's per-event duration scale. The third round
also checks explicit connectors, exact tile remainders and totals, cumulative
staircase values and equal scales, future-week recording suppression, outcome
classification and focus-strip expansion without losing keyboard focus.
No dependency installation or application build is required.

## Original six: comparison-level upgrade

The original six now receive the same treatment as 7–16, rather than a separate
text-link list. Preserve the month, journal, planner, year, horizon and split-rail
structures; unify their fixtures, chrome, filters, exact detail semantics and
desktop/mobile preview quality. This is still an Operate-mode design comparison,
not a change to the live application.

| Concept | Retained structure | Upgraded behavior and constraint |
|---|---|---|
| 1 Month heatmap | Seven-column, six-row month grid | Recorded-load shading, separate plan/record/missed markers, exact unknown-load labels; only covered dates are selectable |
| 2 Journal feed | Reverse-chronological dates opening inline | All seven dates, including future plans and empty dates; explicit missed labels survive collapse; keyboard focus stays on the date |
| 3 Week planner | Seven duration-block columns | One pixel per minute for every event; separate full labels and family text; labelled, keyboard-scrollable local region on phones |
| 4 Year heatmap | Full-year matrix plus month navigator | Exactly 365 dates with only 21 covered by fixtures; initial and resized views reveal the sample window, and the month supplies larger date controls |
| 5 Plan timeline | Three dated week lanes | Plans and recordings retain separate duration bars and family text; selecting another week updates the summary and detail together |
| 6 Split rail | Month rail, agenda and day detail | Month and agenda selection stay in sync; all seven selected-week dates remain inspectable; panes stack on phones |

The load heatmaps never sum only the known part of a mixed-load date: Wednesday's
known cycling load plus unknown running load is **Load unavailable**, not 18.
Outside-fixture dates are visibly unavailable, never fabricated zero-load/rest dates.
Plan filtering hides recorded-load density. A month is anchored to the selected
week's Thursday to keep cross-month weeks stable; selecting a covered date in
another week updates the bounded week controls and restores focus to that date.
The year remains intentionally sparse because the shared fixture covers three
weeks, not an invented training year.

The upgrade removes the originals' nonfunctional Start/Move/Delete and view-mode
buttons, consistent with the newer proposal-only controls. It also removes
unsupported zone encodings and inferred rest labels. Original HTML URLs remain
unchanged. No application modules, saved data or dependencies change.

## Trade-offs

| Option | Strengths | Weaknesses |
|---|---|---|
| 1 Month heatmap | Load at a glance; familiar; great for spotting gaps/overload | Day detail needs a drawer; planning (drag) is hard on a dense grid |
| 2 Journal feed | Best for reviewing history; mobile-friendly; fast scanning | Poor for planning ahead; future days are an afterthought |
| 3 Week planner | Best planning surface (separate duration blocks); familiar weekly mental model | 7 columns need local horizontal scrolling on mobile; history is secondary |
| 4 Year heatmap | Beautiful long-range overview; motivating | Day-level planning impossible; needs a second view for detail |
| 5 Plan timeline | Shows the sample horizon as weeks, families and explicit status; today anchors now vs future | Dense desktop lanes and a long stacked mobile view; better for horizon review than daily navigation |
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

`node proposals/calendar-revamp/check-prototypes.mjs` checks all 17 prototypes (script
errors, a11y basics, click interaction, reduced-motion + 700px rules), with additional
behaviour checks for all seventeen. Open any
`prototype-*.html` in a browser for a manual pass at desktop and 390 px widths.

Verified for this addition:

- All 17 prototypes pass the jsdom harness.
- All seventeen comparison concepts pass real Chromium 159 checks at 320, 390, 700, 701 and
  1440 px, with no page overflow or browser errors.
- Keyboard selection preserves focus; filters remove the opposite event kind;
  navigation boundaries, sample-today reset, mixed-event details and gallery links work.
- Mirror, orbit and score duration scales are checked against the rendered geometry.
  The score also supports keyboard horizontal scrolling.
- Original month grids retain actual weekday/date positions, unavailable dates and
  partial-load labels. The journal expands the selected date and keeps collapsed
  missed-state labels. Planner heights and timeline widths use common duration
  scales. The full-year matrix has exactly 365 dates and reveals the sample window
  at every tested width. Month/year/timeline cross-week navigation and rail/agenda
  selection stay synchronized. All seventeen gallery images load and all seventeen
  concepts appear in the switcher. Concept 17 keeps plans and recordings visible in
  every view and offers the Activities / Week / Month / Year switcher instead of a
  filter. (Week is the concept-7 carbon-copy ledger, Month the concept-1 month grid
  and Year the concept-4 full-year matrix; those pages keep their own names.)
- Match-board connectors do not join Thursday's unrelated events. Minute tiles
  retain exact durations, including a half tile for a 25-minute run. Week climb
  shares one cumulative time scale, supports keyboard scrolling and draws no
  recording line in the future week. Outcome shelves keep explicit missed plans
  and extra recordings separate. Focus-strip selection widens the selected date,
  keeps keyboard focus and retains missed-state labelling on collapsed dates.
- Desktop (1440 × 1000 viewport) and phone (390 × 844 viewport) full-page captures
  were generated and visually reviewed. See [screenshots/](screenshots/).
- The design detector's only advisories concern repeating stripes. These are retained
  deliberately as the legend's non-colour encoding for explicitly missed plans,
  not decorative backgrounds.

These are static browser prototypes, not a production accessibility certification.
Safari, Firefox, real devices and production calendar integration are not verified here.
