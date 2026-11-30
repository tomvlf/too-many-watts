# Continuous plan recalculation (Join-style auto-replan)

Status: accepted — implemented on branch `feat/continuous-plan-recalculation`

## Context

Today the Coach treats a plan as a **snapshot** that is only ever changed in two ways:

1. `adaptPlan` (`src/coaching/adaptation.js`) reacts to session outcomes
   (completed/missed/failed/feedback/recovery). It resolves the one targeted workout and applies
   **bounded reductions inside a 7-day window**; every session beyond the window keeps its exact
   planned dose. Probe evidence: a missed session changes 5 of 52 workouts, all inside the
   window — see `probe-current-behavior.mjs`.
2. Any profile/goal/FTP change requires the rider to **archive the active plan, re-run Coach
   setup, and regenerate** (`CoachingService.configure` throws while a plan is active). An FTP
   change is not a replan trigger at all: the only handling is the start guard
   (`profile.ftp !== db.ftp`) that blocks riding the plan or using Train Now.

So the rider experiences: change FTP or miss a session → nothing visibly replans → later a
blocking "FTP mismatch" error (the confusing message fixed in `src/platform/ui.js`).

## Problem

The app's goal is to be as simple as possible. The rider's expectation (Join, TrainerRoad-style):
**when anything changes, the remaining plan is recalculated completely and automatically**, taking
into account current settings, the goal, and the trainings already done. No archive/re-setup/
regenerate ritual, no consent dialog for replanning.

## Decisions taken with the requester (2026, this thread)

- **History stays as recorded.** Each past ride keeps the FTP it was recorded with; only the
  profile FTP (used for future estimates and new plans) follows the device FTP. No silent
  re-normalization of history.
- **Pure rebuild on replan.** The recalculated plan is whatever the planner produces from current
  goal/settings/completed history — the bounded-reduction guardrails (never harden after a
  miss/failure/caution) are *not* carried over into the automatic recalc.
- **Old plan is discarded**, not archived as a revision.
- **Triggers:** FTP change, goal/settings changes, every session outcome (completed/missed/
  failed/substituted), and Intervals.icu syncs.

## Options

| Option | What changes | Trade-offs |
|---|---|---|
| A. Status quo | Nothing | Maximum auditability and consent, maximum friction; the reported confusion |
| B. Continuous full recalculation (this proposal) | New `replan()` path: on any trigger, regenerate all *remaining* scheduled workouts from current profile/goal/state; carry over completed/substituted workouts and their `matchedActivity` links; old plan replaced | Simplest mental model, matches Join. Loses the caution guardrails (accepted) and plan audit history (accepted). Every replan still passes `validatePlan`, so hard limits (weekly hours, spacing, progression caps) remain enforced by the planner itself |
| C. Hybrid: auto-rebase FTP + keep bounded adaptation | FTP/profile changes auto-update the plan; outcomes keep today's 7-day reductions | Less disruptive to the tested adaptation engine, but keeps two behaviors and the rider still sees "nothing replanned" after a miss |

## Recommendation

Option B, with the requester's decisions above, plus two safeguards kept regardless:

- The **adult-athlete confirmation stays a one-time setup gate** (safety attestation, not replan
  consent).
- `validatePlan` still runs on every recalculation, and a short toast/banner announces
  "Plan recalculated" so a replan is visible even though the old plan is discarded.

### Implementation sketch

1. `src/coaching/service.js`: add `replan(trigger, date)` — snapshot state via `estimateState`,
   call `generatePlan` for the remaining horizon, graft completed/substituted workouts (with
   `matchedActivity`, `completionQuality`, …) from the old plan, replace the plan object.
   Call it from `importActivities`, `applyActivity`, `advance`, and a new `updateProfile` path.
2. FTP flow: subscribe to `db:ftp` / handle `intervals:profile` so `profile.ftp` follows
   `db.ftp` **without re-normalizing activities** (decision above), then `replan('ftp-change')`.
3. `configure()` no longer requires archiving an active plan; it updates profile/goal and replans.
4. Remove the now-dead guards: `profile.ftp !== db.ftp` checks in `src/db.js`
   (`ui:coaching:select`) and `src/platform/ui.js` (`train-now`, `start-workout`) — the two
   values can no longer diverge.
5. `adaptPlan` shrinks to outcome *resolution* (status + match evidence); future-shaping moves to
   `replan`. `doc/coaching.md` sections "Adaptation and persistence" / "Train Now" get rewritten.
6. Tests: `test/coaching/planning.test.js`, `microcycle.test.js`, `service.test.js`,
   `test/platform/train-now-ui.test.js`, `test/platform/ui.test.js`; coverage ratchet floors in
   `scripts/coverage-ratchet.json` adjusted after `npm run test:coverage`.

## Risks and mitigations

- **Silent intensity increase on FTP rise**: workouts are %FTP fractions, so watts auto-scale at
  ride time. Under option B this is deliberate — the plan is re-prescribed against the new FTP —
  but it is still a real behavioral change; the "Plan recalculated" notice and the per-ride FTP
  history (kept as recorded) preserve the evidence trail.
- **Lost auditability** (old plan discarded): accepted by the requester; the JSON export/backup
  still captures full coaching state including revisions if that changes.
- **Replan loops**: guard against replanning on every keystroke — triggers are discrete events
  (sync completion, outcome commit, profile save, `db:ftp` change), not field edits.
- **Calendar/player references**: future workouts get new ids on replan; `ui:coaching:select`
  must re-validate against the *current* plan (it already does).

## Artifacts

- `probe-current-behavior.mjs` — run from the repo root with
  `node proposals/continuous-plan-recalculation/probe-current-behavior.mjs`; drives the real
  planner/adaptation on the shared fixtures and prints what a missed session and an FTP change
  do today.
