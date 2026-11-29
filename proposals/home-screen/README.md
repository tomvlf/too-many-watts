# Proposal: home screen ("Overview") redesign

Status: option A implemented (branch `feat/home-stats-dashboard`); options B and C remain proposed
Date: 2026-12-20 · implemented 2026-12-20

Implementation of option A (stats-first dashboard, Dreeve-inspired):

- `src/platform/ui.js` — `dashboard()` now renders a 12-column bento: compact `.overview-today`
  strip (all `dailyPrimaryView` states unchanged), `.overview-streak`, `.overview-goals`
  (weekly target bars from `plan.weeks` + the nested daily-goal card), `.overview-week`
  (stats + 7-day load heat strip from `state.dailyLoad`, falling back to the old minutes
  `weekChart` without a Coach profile), `.overview-load` (8-week load chart from
  `weeklyLoadChart`), `.overview-coach`, `.overview-activities` (recent rides table with a
  planned-today row). The old "Coming next" card was removed; upcoming sessions live in the
  calendar (linked from the table card).
- `src/platform/format.js` — new `activityStreaks()` and `weeklyLoadChart()` helpers.
- `src/platform/activities.js` — `loadLabels` exported for the table header.
- `src/css/platform.css`, `src/css/cyberpunk.css` — component + theme styles for the strip,
  heat strip, goal bars, load chart, bento grid (12-col > 1100px > single column at 700px).
- Tests: `test/platform/dashboard-home.test.js` (full layout + unavailable/paused/partial
  fallbacks), `test/platform/format.test.js` (streak and weekly-chart units).
- Verified: full jest suite 1194 passed, coverage ratchet ok (`ui.js` 80.13% vs 78% floor),
  `npm run build` ok, real-browser render (seeded Coach data) in
  [shots/implemented-desktop.png](shots/implemented-desktop.png) and
  [shots/implemented-mobile.png](shots/implemented-mobile.png), no console errors.
Research: [research.md](research.md) — 18 comparable apps + a deep dive of
[dreeveapp/dreeve](https://github.com/dreeveapp/dreeve) (demo inspected at
<https://demo.dreeve.app/>), with sources.
Artifacts (self-contained HTML, open directly in a browser; not wired into `src/`):

- [mockup-a-dreeve-stats.html](mockup-a-dreeve-stats.html) — Option A, stats-first dashboard
- [mockup-b-plan-hero.html](mockup-b-plan-hero.html) — Option B, plan-first "Today" hero
- [mockup-c-hybrid-bento.html](mockup-c-hybrid-bento.html) — Option C, hybrid bento (recommended), responsive
- [shots/](shots/) — rendered screenshots of the mockups (desktop 1440px and mobile 390px),
  regenerated with `node proposals/home-screen/screenshot-mockups.mjs` from the repo root
  (uses the repo's Playwright chromium; verified: 6 shots, no console errors)

## Context

The home route is `#/dashboard` ("Overview"), rendered by `dashboard()` in
`src/platform/ui.js:487` with layout rules in `src/css/cyberpunk.css` (`.overview-page`,
`.overview-lead`, `.overview-bottom`) and component rules in `src/css/platform.css`.
Today it stacks: a full-height hero card (`overview-today hero`, min-height 455px) with the
Coach recommendation and Start action, a goal panel beside it on desktop, a "This week"
stats card with the 7-day bar chart, then "Coming next" + "Coach guidance" side by side.

## Problem

- The hero card consumes the whole first screen (455px min-height) even though its content is
  one title, one sentence and two buttons; on a laptop the weekly stats and next sessions are
  below the fold.
- The page shows no plan context: no week strip, no adherence, no streak — the glanceable
  status layer that WHOOP (one color-coded grade), Runna (7-cell week strip + "Week 1/6") and
  Dreeve (streaks, goal progress bars, heatmap) all put above the fold.
- No mini power profile on the hero, so "what am I about to ride" requires opening the
  workout detail page.
- The stats that do exist (ride time, rides, adherence, load) are one row inside one card;
  Dreeve/Garmin Connect/Intervals.icu show that users expect glanceable numbers as tiles.

Research conclusion (see [research.md](research.md)): across 18 apps the durable patterns are
(1) one primary start action above the fold, (2) a glanceable status layer (week strip /
streak / grade), (3) progress visible near the top, (4) personalized or coach content below
the action — never above it, and (5) recent-activity anchoring. TMW is ride-first, so
analytics must stay one tap away (`#/progress`), not compete with the Start button.

## Options

| | A — Stats-first dashboard (Dreeve-style) | B — Plan-first Today hero (TrainerRoad/Runna-style) | C — Hybrid bento (recommended) |
|---|---|---|---|
| Layout | Compact ride CTA strip on top, then streak / goal bars / week heatmap / load chart / recent-activities table | One dominant hero (session, profile, Start) + week strip + plan progress; stat tiles below | Hero (span 7) + week strip and stat rows in a right rail (span 5); below: upcoming, coach note, last ride |
| Primary action | Present but demoted to a strip | Dominant | Dominant, inside the hero |
| Glanceable status | Strong (streak, heatmap, goals) | Strong (week strip, adherence) | Strong (week strip + 3 stat rows) |
| Data richness | Highest (table, load chart) | Lowest | Medium (last-ride card with mini bars) |
| Mobile (<=760px) | Stacks, but table scrolls horizontally; CTA strip wraps | Clean single column, hero first | Clean single column, hero first |
| Effort to implement | High (new heatmap, load chart, table on dashboard) | Low (rearrange existing cards) | Medium (new grid + week strip + stat rows; reuses existing data) |
| Risk | Violates "don't bury the start action" (Strava 2025 backlash); reads as analytics app, not ride app | Thin for athletes without a plan (empty week strip) | Slightly denser first screen than B |

Trade-offs in words:

- **A** borrows most directly from Dreeve, which the project already treats as a reference
  (see `proposals/similar-activities/`). But Dreeve is a stats product; TMW is a ride-first
  indoor trainer. Putting a recent-activities table above the Start action inverts the job
  of the home screen.
- **B** is the clearest "what do I do today" screen and cheapest to build, and it matches how
  the Coach plan is the product's spine. Its weakness is the unconfigured athlete: without a
  plan there is no week strip, and the hero already covers the fallback copy that
  `dailyPrimaryView` handles today.
- **C** keeps B's hero as the single dominant element and adds A's glanceable status layer
  (week strip, three stat rows) in a right rail, plus a last-ride card that anchors recent
  activity without a full table. All data already exists in `dashboard()` (`trainingSummary`,
  `state`, `todayRecommendation`, upcoming list, `db.elapsed`), so no new data plumbing is
  needed.

## Recommendation

**Option C (hybrid bento)**, with these details:

1. Hero keeps the current `dailyPrimaryView` states (planned / review / rest / unconfigured)
   but gains the mini power-profile SVG (reuse `profileGraph()` from the workout detail
   view) and the intensity/duration/RPE chips.
2. Right rail: 7-cell week strip (done = tinted, today = accent outline, planned = outline,
   rest = hollow) fed from `summary.upcoming` + calendar entries, plus stat rows for ride
   time vs weekly goal, load (with source + confidence, as on `#/progress`), and streak.
3. Bottom row: "Coming next" (existing), "Coach guidance" (existing), and a "Last ride"
   card (last cycling activity: duration, avg power, load, mini power-variation bars) —
   only rendered when history exists; the existing ride-recovery banner (`db.elapsed > 0`)
   stays on top of the grid.
4. Mobile (<=900px, the existing `.mobile-app` breakpoint): single column, hero first, then
   week strip, stats, upcoming, coach, last ride — same order as today's mobile stack, so no
   navigation surprise.
5. Empty/unconfigured states reuse the current copy paths; nothing fabricates a streak or
   load without history (repo rule: never convert missing data into zero or empty success).

## If accepted, implementation would touch

- `src/platform/ui.js` — `dashboard()` / `dailyPrimaryView()` restructure; new week-strip
  and stat-row markup; last-ride card from activity history.
- `src/css/cyberpunk.css` — replace `.overview-lead`/`.overview-bottom` with the bento grid
  and rail rules; keep `.overview-today hero` styling for the hero card.
- `src/css/platform.css` — component rules for `.week-strip`, `.stat-rows`, chips.
- `test/platform/ui.test.js` — dashboard rendering cases per `daily` status, mobile order,
  empty-history behavior.
- Color schemes in `src/css/schemes.css` inherit automatically via the existing
  `--platform-*` / `--tmw-*` tokens; mockups use the brand-light tokens only.

Not in scope: dashboard widget reordering (Garmin/Dreeve-style customization) — a possible
follow-up; the bento order is fixed for v1.
