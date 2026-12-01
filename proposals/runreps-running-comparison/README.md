# RunReps running comparison

Status: accepted — implemented on branch `feat/running-workflow-recommendations`

Reviewed: 2026-12-01

## Context

[RunReps](https://runreps.com/) is a browser collection of free running calculators, session
generators and fixed training-plan generators. Its running-plan page explicitly describes the
product boundary: plans are generated once from form inputs, are not saved between visits, and
do not adapt or sync to a watch.

Too Many Watts (TMW) is broader but more operational: it plans training locally, adapts it from
history and feedback, executes structured running sessions in the browser, guides pace from
threshold speed, records the result as a treadmill running activity, and can keep the full
history locally or synchronize it through the optional Intervals.icu integration.

This comparison reflects the current `feat/run-trainer` work and the public RunReps pages listed
in [evidence.md](./evidence.md).

## Problem

The two products overlap on pace-based planning and interval generation, but they solve different
primary jobs:

- RunReps answers "calculate a plan, pace or session for me."
- TMW answers "plan, start, perform and record this session with my local training context."

TMW should not imitate RunReps' breadth of 59 tools, health/nutrition calculators, affiliate
content or ready-made paid PDFs. The useful question is which RunReps workflows would make TMW's
running path clearer or easier to hand off without weakening its local, adaptive and executable
model.

## Evidence-based comparison

| Capability | RunReps | Too Many Watts | Assessment |
|---|---|---|---|
| Primary model | Task-specific calculators and fixed generators | Persistent local Coach with plans, sessions, activities and feedback | TMW has the stronger continuous workflow |
| Plan generation | 5K, 10K, half marathon and marathon; level, goal, weeks and training days | Cycling or running goal, dated horizon, per-day availability, experience, run-walk staging, history and safety rules | TMW supports broader and more athlete-specific inputs |
| Plan adaptation | Fixed after generation; page says it does not adapt as the runner trains | Re-evaluates planned work from completed/missed work, feedback and imported history | Clear TMW advantage |
| Plan handoff | Printable PDF through the browser print dialog, CSV and `.ics`; no saved plan between visits | Individual running Coach sessions export as ZWO; local app and backup persist the plan | RunReps is ahead for whole-plan handoff and calendar portability |
| Session generation | Interval Generator and manual Interval Designer | Coach generates running sessions and the library contains 15 authored running workouts | Comparable coverage; RunReps is more discoverable and manually configurable |
| Workout authoring | Manual interval designer with custom goal and parameters | Current workout editor is cycling-oriented (`FTP %`, slope and cadence); no explicit run mode | Clear TMW gap for custom running sessions |
| Pace model | Daniels VDOT-style Easy, Threshold, Interval and Repetition zones; plan pace ranges | One threshold pace in seconds/km, optionally estimated from a recent race; all run steps are fractions of threshold speed | RunReps exposes more named zones; TMW uses fewer concepts and executes them live |
| Live execution | No live workout player; pages point runners toward a GPS watch | Starts library or Coach run sessions, displays live/target pace, next interval and session profile | Clear TMW advantage |
| Movement controls | Not provided by the browser calculator | Positive speed starts/resumes a run; five seconds without speed auto-pauses; power/ERG commands are disabled | TMW already has a useful treadmill/footpod path |
| Recording | Not a recording app | Records running as treadmill in the FIT session and retains local activity history | Clear TMW advantage |
| Beginner progression | Separate Couch to 5K and Run-Walk calculators | Coach selects progressive run-walk stages from recent run duration and safely advances complete pairs | Both useful; TMW integrates the result into a plan and executable session |
| Pace and HR | Dedicated pace, HR-zone and pace-to-HR tools | Running-specific HR zones can be manual or estimated from local history; pacing is threshold-speed based | RunReps has more ad-hoc tools; TMW has more persistent evidence |
| Privacy | Browser-generated plans; no account; analytics and advertising are present | No account, analytics pipeline or application backend; data remains in browser storage | TMW has the stronger privacy position |
| Discoverability | "Training" cards make each task explicit and immediately accessible | Running is visible as a sport filter and plan option, but guidance is embedded in Coach, Settings and workout details | RunReps has better calculator discovery; TMW has better continuity |

## Gaps worth addressing

### 1. Whole-plan handoff

TMW persists and renders its plan, but it does not offer RunReps-style whole-plan CSV, printable
PDF or `.ics` output. This matters for runners who plan inside TMW but need the schedule on a
phone, wall, calendar or external service.

### 2. Running-specific workout authoring

RunReps lets a runner manually design interval sessions. TMW can generate and execute running
workouts, but the table-style editor still asks for power, ramp, slope and cadence. A running
session should instead expose duration, target pace or effort, recovery, repeats and optional
notes.

### 3. One compact pace reference

RunReps exposes several related calculators as separate destinations. TMW already has the data
needed to present one useful reference: current threshold pace, race-derived estimate, easy /
threshold / interval speed fractions and metric or imperial formatting. A single "Running pace
guide" is enough; TMW does not need one page per calculation.

## Options

| Option | Scope | Benefits | Trade-offs |
|---|---|---|---|
| A. Keep the running branch focused on execution | Finish run playback, recording and existing Coach integration | Lowest risk; preserves the largest competitive advantages | Leaves custom authoring and plan handoff weaker than RunReps |
| B. Add a broad RunReps-like calculator catalogue | Multiple pace, VDOT, HR, GAP, nutrition and race tools | High search/discovery surface | Dilutes TMW's product, creates more training-science claims and maintenance than the app needs |
| C. Add a focused "running workflow" layer | Run-mode editor, printable/shareable plan exports, compact pace guide and direct links from Coach/library | Closes the important gaps while reinforcing TMW's plan-to-execution path | Requires coordinated UI, export and editor work plus more test coverage |

## Recommendation

Choose **option C**, in three increments.

1. **Finish the run-trainer boundary first.**
   Treat running as a first-class workout playback mode, not as a calculator feature. Keep the
   existing threshold-speed fractions, speed-sensor movement handling, pace profile and treadmill
   FIT metadata. Do not add treadmill control unless a separately reviewed device protocol supports
   it.
2. **Make running authoring native.**
   Add a run mode to the workout editor. It should accept repeated time blocks, pace or threshold
   speed, and recovery, and should save/export a valid `sportType="run"` ZWO. Cycling fields must not
   leak into running mode.
3. **Borrow RunReps' handoff and discoverability, not its catalogue.**
   Add whole-plan CSV/print and calendar-file export, plus one compact pace-guide entry point from
   running setup, workout details and the Coach. Exports are generated locally and contain explicit
   dates, units and source profile values.

Do not position TMW as a collection of calculators. Its differentiator is that a runner can move
from a transparent local plan into a live, timed, pace-guided session and retain the result.

## Product acceptance criteria

- A runner can filter to running workouts, author a running session, start it and save the result
  without encountering FTP watts, ERG controls or cycling-only fields.
- A running workout without a threshold pace displays effort/threshold-speed guidance rather than
  invented absolute pace.
- The pace guide distinguishes declared threshold pace from a race-derived estimate and retains
  the reference date or source.
- Whole-plan exports identify race/goal, week, local date, session name, duration, distance when
  known, target guidance and metric/imperial units.
- Calendar export uses local training dates and creates no account or server-side event.
- Plan print/PDF, CSV and `.ics` generation are entirely browser-local.
- Running ZWO, FIT and upload behavior preserves `sportType="run"` / running and treadmill
  metadata end to end.
- The live run remains pace-guided; no fake trainer target or power-based auto-pause is used.

## Implementation impact if accepted

| Surface | Likely owner | Work |
|---|---|---|
| `src/views/editor.js` and workout parser/export paths | Application | Add run-mode fields and preserve cycling mode; emit valid run ZWO |
| `src/platform/ui.js`, `src/platform/library.js` | Application | Surface "Create run workout" and one running pace-guide entry point |
| `src/coaching/` and `src/views/training-calendar.js` | Application/Coach | Produce canonical rows for whole-plan CSV/print/calendar export |
| `src/coaching/running.js` | Application/Coach | Keep all pace conversion and threshold provenance in the shared domain module |
| Local file/download helpers | Application | Add CSV, print and `.ics` downloads without a new server |
| `test/coaching/`, `test/platform/`, `test/watch/`, `test/fit/`, `test/workouts/` | Tests | Cover run authoring, plan exports, pace provenance, live movement and FIT metadata |

## Implementation

- The workout editor now switches between cycling and running, accepts threshold-speed percentages
  or absolute pace, saves locally and emits `sportType="run"` ZWO without cycling fields.
- The active Coach plan exports locally to CSV, `.ics`, and a dedicated print view for browser
  "Save as PDF".
- `#/pace-guide` presents one compact reference derived from the saved threshold pace and its
  declared or race-estimated provenance.
- The existing run trainer, speed-driven movement handling and treadmill FIT metadata remain
  unchanged.

## Risks and mitigations

- **More training-science claims than evidence.** Limit the pace guide to the existing
  threshold-speed model; label race-derived values as estimates and avoid presenting VDOT as a
  measured physiological value.
- **Calendar and print exports drift from the live plan.** Build all exports from one canonical
  planned-session mapping used by the UI.
- **Run editor accidentally reuses FTP semantics.** Use explicit running types and unit tests that
  fail if power watts or ERG actions appear in the run flow.
- **Feature breadth overwhelms the app.** Start with one pace-guide view, not separate calculator
  destinations.
- **External-calendar imports leak private data.** Export only what the selected plan contains,
  use no account/network API, and document that downloaded calendar files are user-controlled.

## Artifacts

- [evidence.md](./evidence.md) — review date, public RunReps observations, TMW source/test evidence
  and the verification command.
