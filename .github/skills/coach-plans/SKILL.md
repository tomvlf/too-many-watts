---
name: coach-plans
description: Work on the Too Many Watts Coach — training plans, microcycles, adaptation, planner, coach panel, or train-now recommendations in src/coaching/ and src/views/coaching-panel.js. Use when a task mentions coach, plan, microcycle, week schedule, taper, or session feedback.
---

# Coach Plans

Use `doc/coaching.md` and `doc/adaptive-microcycle-engine.md` as the domain source of truth.

1. Read the smallest module in `src/coaching/` that owns the behavior (planner, microcycle, adaptation, service, domain) before editing.
2. Preserve training decisions: never weaken physiological rules, never convert missing data into a recommendation.
3. Keep plan rendering in `src/views/plan-schedule.js` and the panel in `src/views/coaching-panel.js` on the `xf` event model.
4. Add or update the nearest test in `test/coaching/` or `test/views/plan-schedule.test.js`.
5. Escalate to the architect on storage schema changes in `src/coaching/storage.js` or rule changes that alter training decisions.
