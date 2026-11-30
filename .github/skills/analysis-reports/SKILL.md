---
name: analysis-reports
description: Work on Too Many Watts ride analysis — power curve, PMC, Eddington, heatmap, segments, milestones, rolling totals, FTP estimate, HR zones, rewind, best efforts in src/analysis/, rendered by src/views/analysis.js and src/platform/progress-analysis.js. Use when a task mentions any of those or the progress/analysis page.
---

# Analysis Reports

1. Read the smallest module in `src/analysis/` that owns the metric before editing; shared math stays in `src/models/` or `src/functions.js`.
2. Charts render through `src/analysis/load-chart.js`; keep units and missing-data rules from the standards file.
3. Segments persist via `src/storage/segments.js`; never imply a partial load is complete.
4. Add or update the nearest test in `test/analysis/`, `test/platform/progress-analysis.test.js`, `test/storage/segments.test.js`, or `test/views/analysis.test.js`.
5. See `proposals/dreeve-analysis-fit/` for the design record behind the progress page.
