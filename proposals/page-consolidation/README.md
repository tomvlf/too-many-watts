# Page consolidation: Today, Coach and Progress

Status: accepted, Coach part reversed (see Reversal below)
Date: 2026-11-30

## Reversal

On 2026-12-08 the Coach piece was reversed by user request: the `<coaching-panel>` plan
dashboard and setup wizard moved back to a dedicated `#/coach` page with its own menu item
(desktop sidebar and the mobile More menu). The `#/coach` route is live again, `#/plan` still
aliases to it, and Today keeps a "Coach guidance" card linking to the page. The other parts of
this proposal (Progress and Today consolidation) remain in effect.
Scope: route structure (`src/platform/router.js`), page renderers (`src/platform/ui.js`,
`src/views/coaching-panel.js`, `src/platform/progress-analysis.js`), shared format/analysis
helpers. No storage, coaching-engine or provider changes.

## Context

The app currently exposes 12 routes (`src/platform/router.js`). Three of them cover the same
subject — "how is my training going?" — and each renders its own copy of the same numbers:

- **Today** (`#/dashboard`, `dashboard()` in `src/platform/ui.js`): readiness ring (form/TSB),
  Coach recommendation hero, daily-goal card and quick goal editor, streak card, "Goals this
  week" bars against the plan week, "This week" summary with a daily-load heat strip, a
  fitness/fatigue/form (PMC) load card, a "Coach guidance" card, and the five most recent rides.
- **Coach** (`#/coach`, `<coaching-panel>`): plan hero (week N of M, goal in X days,
  completed/total, this week minutes, plan progress bar, today's session), attention items and
  missed-session review, the full plan schedule, feedback form, adjust/archive actions, inline
  FTP editor, export tools, "Why this plan" rationale, and history import/backup.
- **Progress** (`#/progress`, `progress()` in `src/platform/ui.js` +
  `src/platform/progress-analysis.js`): a "Last seven days" summary, a "Training load" stats
  card, a "Power profile" table, then the analysis cards (power curve, load and form, Eddington,
  rolling totals, FTP estimate, heatmap link, year review, segments, milestones).

## Problem

The overlap is not just visual; several numbers are computed twice with different code, so the
pages can disagree with each other:

| Data | Today | Coach | Progress | Duplication cost |
|---|---|---|---|---|
| Form (TSB) | Readiness ring (`state.formBalance`, `src/coaching/state.js:314`) and load-card legend | "Readiness" in Why-this-plan facts | "Form (TSB)" from `pmcSeries` (`src/analysis/load-chart.js`) | Two formulas for the same concept; they can disagree |
| PMC chart | `pmcChart`/`weeklyLoadChart` (`src/platform/format.js:104-146`) — weekly, trailing 6-week mean | — | `pmcSeries`/`projectPmc` (daily CTL/ATL/TSB) | Two PMC implementations with different smoothing |
| This-week summary | "This week" card: `trainingSummary` + `weekChart`/heat strip | Hero stat "This week X min" | "Last seven days" card: same `trainingSummary` + same `weekChart` | Identical rendering built twice |
| Plan adherence | "Goals this week" bars + "Plan complete %" | "Completed X/Y" + progress bar | "Plan completion to date %" | Three renderings of the same plan counters |
| Goal countdown | Goal card ("X days remaining") + hero chip | "Goal in X days" | — | Two date-countdown renderings |
| Today's session | Hero via `todayRecommendation` (`src/coaching/microcycle-summary.js`) | Hero via `plan.workouts.find(date === today)` | — | Two different sources for "what should I do today" |
| Power profile | — | — | "Power profile" table (state.powerDuration) **and** Power curve card (`bestEfforts`) | Duplicated on the same page |
| Plan schedule | — | `renderPlanSchedule` (`src/views/plan-schedule.js`) | — | Coaching panel renders a second calendar while `src/views/training-calendar.js` already overlays coached sessions |
| FTP entry points | — | Inline FTP editor | "Use estimate as FTP" button | Plus Settings FTP; three places mutate one value |

Consequences:

1. Users see the "same" metric with different values (form, weekly load, plan progress)
   depending on the page, which erodes trust in all of them.
2. Every new metric or Coach change has to be wired into up to three renderers.
3. Navigation is diluted: on mobile, Today and Coach are tabs while Progress hides in the
   "More" menu, even though the Today page's load card is a teaser for exactly that page.

## Options

### Option A — Dedupe the data, keep three routes

Extract one shared "current training state" component set: one PMC implementation (the daily
`pmcSeries` from `src/analysis/load-chart.js`), one week-summary card, one plan-progress block,
one today-session source. Delete the duplicated cards from Progress ("Last seven days",
"Training load", "Power profile") and let each page keep only its own subject.

- Pros: lowest risk; no route, navigation or test-structure churn; fixes the disagreeing
  numbers immediately.
- Cons: still 12 routes; still three pages telling overlapping stories; the Today page keeps
  cards that only exist to summarize the other two pages.

### Option B — Merge Coach into Today; Progress becomes analysis-only (recommended)

Two changes on top of Option A's dedupe:

1. **Today becomes the single training home.** The Coach page's plan dashboard (hero stats,
   today's session, attention items, missed-session review, adjust/archive, feedback, export)
   composes into the Today page below the existing hero and goal cards, as collapsible sections
   (`<details>`, the pattern `coaching-panel.js` already uses). The setup wizard stays the
   fallback content when no plan exists — Today already owns the quick goal editor, so the
   two entry points merge naturally. The `#/coach` route retires as an alias to `#/dashboard`,
   following the existing precedent (`plan` → `coach`, `activities` → `calendar`,
   `devices` → `settings` in `src/platform/router.js`). `renderPlanSchedule` is dropped from
   the panel; the Training calendar already shows coached sessions.
2. **Progress drops the summary layer.** With Today owning the current week and plan progress,
   Progress keeps only the analysis cards. "Power profile" folds into the Power curve card
   (one best-efforts rendering, one period selector).

Route table: 12 → 11 routes, and the freed mobile tab goes to Progress:
`mobileTabs = [dashboard, calendar, player, progress]`, `moreRoutes = [library, heatmap,
segments, settings]`.

- Pros: one page answers "what now and what's the plan"; every number has exactly one home;
  analysis-heavy content stays off the always-rendered home; matches the established
  route-alias retirement pattern.
- Cons: Today becomes a long page (mitigated by collapsible sections and the fact that the
  panel already uses them); `coaching-panel.js` and its microcycle-review extension need
  re-hosting inside the ui.js dashboard renderer, which is the largest single refactor here.

### Option C — One "Training" page with in-page sections (Today / Plan / Analysis)

Retire all three routes into one `#/training` route with three in-page sections or tabs sharing
a single computed model.

- Pros: maximal route reduction; one data pass per render.
- Cons: the Progress analysis decodes every activity's streams and matches segment efforts
  (`activityRoutes`, `fillProgressSegmentRows`) — that work must never run on the home
  render, so the analysis section needs its own lazy loading, which re-introduces the
  boundaries Option C was meant to remove. Deep links (`#/progress` bookmarks, the E2E
  suite), back-button behavior and the mobile tab bar all need rework for one route.
  High complexity, modest gain over Option B.

### Option D — Merge Progress into Today

Append the analysis cards to the Today page and retire `#/progress`.

- Pros: fewest pages.
- Cons: puts the heaviest computation in the app behind the home route; mixes "act now"
  content with "reflect later" content; long page; worst first-paint risk on phones.
  Rejected.

## Recommendation

**Option B, delivered in two phases** so each phase is independently shippable and testable:

**Phase 1 — single source of truth (no route changes).**

- Replace `pmcChart`/`weeklyLoadChart` usage on Today with the `src/analysis/load-chart.js`
  series (daily CTL/ATL/TSB), so the ring, the load card and the Progress "Load and form" card
  derive from one computation. Keep the "not enough history" placeholder behavior.
- Unify "today's session" on `todayRecommendation` and have the Coach hero consume it.
- Move the week-summary rendering (`trainingSummary` + `weekChart`) into one shared component
  used by both Today and Progress.
- On Progress: fold "Power profile" into the Power curve card; delete the "Last seven days"
  and "Training load" cards (Today and the "Load and form" analysis card own that data).
- Keep the repository invariant: missing data renders "--" or an explicit unavailable state,
  never zero.

**Phase 2 — retire the Coach route.**

- Compose the coaching panel (plan dashboard + setup wizard fallback) into the Today page;
  drop `renderPlanSchedule` in favor of the Training calendar overlay.
- Add `coach: 'dashboard'` to `routeAliases`, remove `coach` from the legacy-route handling in
  `ui.js` (`showLegacy`), and update `mobileTabs`/`moreRoutes` as above.
- Update the "Open Coach" links on Today (hero, coach card) to anchors within the page.

## Affected areas (for the implementing claim)

- `src/platform/router.js` (routes, `mobileTabs`, `moreRoutes`, `routeAliases`),
  `src/platform/ui.js` (dashboard, progress renderers, `showLegacy` handling),
  `src/views/coaching-panel.js`, `src/views/microcycle-review.js`, `src/views/plan-schedule.js`
  (retirement), `src/platform/progress-analysis.js`, `src/platform/format.js`
  (`pmcChart`/`weeklyLoadChart` removal).
- Nearest tests: `test/platform/router.test.js`, `test/platform/ui.test.js`,
  `test/platform/train-now-ui.test.js`, `test/coaching/ui.test.js`,
  `test/views/microcycle-review-ui.test.js`, `test/platform/progress-analysis.test.js`,
  `test/platform/mobile.test.js`, and the E2E suite (`test/e2e/app.spec.js`) for `#/coach`
  and `#/progress` navigation.
- Shared/contract files (router, events) should be serialized through one coordinator per the
  repository agent workflow; this proposal's implementation would be a single
  `feat/` claim covering `src/platform/ui.js` and the coaching views.

## Open questions

1. Should the merged Today page keep the Coach disclaimer ("Training decision support, not
   medical advice") visible at all times, or only inside the plan sections?
2. Does anything link to `#/coach` with a sub-anchor (for example deep links from Intervals.icu
   sync messages) that would need a redirect target more specific than the page top?
3. With Progress promoted to a mobile tab, should `heatmap` and `segments` remain separate
   routes or later fold into Progress as a "Map" section? (Out of scope here; both already link
   from Progress cards.)


## Evidence screenshots

- `today-merged-desktop.png` — the merged Today page (fresh profile): overview cards with the
  hosted coach setup wizard in the plan section below.
- `today-merged-mobile.png` — mobile navigation with Progress as the fourth tab.
- `progress-analysis-only.png` — the Progress page after the summary layer moved to Today.

## Implementation notes (feat/page-consolidation)

Phase 1 and Phase 2 landed together on `feat/page-consolidation`:

- One PMC computation: Today's readiness ring, the load card and the Progress "Load and form"
  card all read `pmcSeries` from `src/analysis/load-chart.js`; the weekly implementation
  `pmcChart` was deleted from `src/platform/format.js`. `weeklyLoadChart` stays: it is pure
  week bucketing for the sparse-history bar fallback, not a second load model.
- The shared `pmcSvg` (src/views/analysis.js) gained partially-measured-day markers, so the
  "incomplete history is never drawn as complete" invariant survived the renderer switch.
- "Today's session" comes from `todayRecommendation` on both the Today hero and the coach
  panel hero.
- Progress keeps only the analysis cards; the "Power profile" table folded into the Power
  curve card as "Modelled from recent history".
- `renderPlanSchedule` and `src/views/plan-schedule.js` were deleted; the Training calendar
  remains the schedule surface. `#/coach` retired as an alias to `#/dashboard` (so `#/plan`
  now chains through to Today), Progress took the freed mobile tab, and "Open Coach" links
  became in-page `show-plan` scroll buttons.
