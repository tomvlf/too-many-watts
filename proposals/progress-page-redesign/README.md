# Progress page redesign

Status: implemented (progress page rework: power-curve/FTP fix, segments and route-heatmap cards
removed, bento layout)

## Context

The Progress page (`src/platform/progress-analysis.js` + `src/views/analysis.js`, styled in
`src/css/platform.css`) assembled eight cards into the shared `.dashboard-grid` two-column grid:
power curve, load/form (PMC), Eddington, rolling totals, FTP estimate, route heatmap, year
review, segments, milestones. Users reported that with 500+ activities the power curve and the
FTP estimate rendered empty, and that short cards such as the FTP estimate stretched to match
taller neighbours, leaving large dead whitespace.

## Problem

1. The power curve and FTP estimate computed only from Coach history activities
   (`activity.streams.power` / `activity.bestEfforts`). History entries often carry summaries
   only, while the full one-second stream lives in the activity-data store decoded as
   `streams.watts`. `bestEffortForDuration` read only `streams.power`, so the curve, the FTP
   estimate and the FTP history were all empty even when full streams were stored.
2. Segments and the route heatmap duplicated the dedicated `#/segments` and `#/heatmap` pages.
3. `dashboard-grid` stretches every card in a row to equal height, so content-light cards
   showed whitespace.

## Options

- **A. Fix data join only, keep the grid.** Smallest change, but keeps the duplicated cards and
  the whitespace problem.
- **B. Remove the duplicated cards, keep the two-column grid.** Fixes duplication; whitespace
  remains because grid rows still equalize card heights.
- **C. Remove the duplicated cards and move to a content-sized bento grid (chosen).** A dedicated
  `.progress-grid` with `align-items: start` lets each card size to its content; wide cards
  (`panel--wide`) carry the power curve, year review and milestones; the FTP estimate becomes
  the page's single oversized hero number. The power curve chart sits beside its duration table
  on wide screens.

## Trade-offs

- Bento layout depends on new `.progress-grid` CSS; the shared `.dashboard-grid` stays for other
  uses. Both themes (dark default, cyberpunk light) keep working because all new rules use the
  `--platform-*` tokens.
- The segments card removal also drops the cooperative background effort-matching pass from the
  progress page; `#/segments` keeps the full matching behavior.
- The FTP hero number is the one deliberate "big number" moment on the page; everything else
  stays quiet per the frontend-design guidance.

## Recommendation

Option C, plus the root-cause fix in `best-efforts.js` (accept `streams.watts` alongside
`streams.power`, matching `analysis/segments.js`) and a `withPowerStreams` join in
`progress-analysis.js` so decoded record streams feed the curve, the FTP estimate and the FTP
history.
