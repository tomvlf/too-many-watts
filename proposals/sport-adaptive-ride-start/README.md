# Sport-adaptive ride start

Status: accepted (implemented on branch `fix/sport-adaptive-ride-start`)

Implementation notes:

- The cockpit fallback Start control shows for bike sessions only when
  `autoStart` is off (not also when no power source is connected): the status
  line "Pedal to start" stays truthful while the trainer connects, and the
  actions row keeps its compact default layout. Runs always show the manual
  start while the watch is stopped.
- Open question 1 resolved the same way: no setting is forced; the button
  appears instead.
- Open question 2 resolved as "Open ride" for bike entry buttons.
- Follow-up request: the navigation entry for `#/player` (desktop sidebar link and
  mobile tab, both from `src/platform/router.js`) was renamed from "Ride" to
  "Train now"; the ride-screen copy ("Ride cockpit", "Ride controls", banners)
  keeps the sport-based wording.

## Context

The ride cockpit (`#/player`, `player()` in `src/platform/ui.js`) is already partially
sport-aware. The sport of the linked workout comes from two places:

- ZWO metadata: `isRunWorkout()` in `src/coaching/running.js`
  (`workout?.meta?.sportType === 'run'`); missing metadata means bike.
- A planned Coach session with `sport === 'running'`
  (`ui.js` `details()` and dashboard cards).

From that flag the cockpit already swaps labels ("Live pace" vs "Live power"),
units (pace/km vs W), hides the trainer mode and intensity adjusters for runs,
and shows sport-specific status copy in `sessionStatus()`
(`src/platform/ride.js`): "Pedal to start" vs "Run to start".

The start machinery also already exists:

- `evaluatePedalState()` in `src/activity/pedal.js` starts a **stopped** watch on
  the first positive 1-second power reading, resumes a paused one, and
  auto-pauses after five zero-power seconds. It is gated by the
  `db.sources.autoStart` / `autoPause` settings (default on).
- `src/watch.js` routes power to that state machine for bike workouts
  (`onPower1s`) and GPS speed for run workouts (`onSpeed` via
  `movementReading({runMode: true, ...})`).

What is not sport-aware is the **start flow**. Both entry points start the watch
immediately, for both sports:

- `data-action="start-workout"` (workout detail page, dashboard "Start training"
  / "Start run" cards, `ui.js` ~2766): dispatches the workout, navigates to
  `#/player`, then dispatches `WATCH_EVENTS.start` + `WATCH_EVENTS.workoutStart`.
- The Train Now path (`ui.js` ~2755) does the same.

Because the button always starts the watch, the existing pedal-to-start path
only fires when the cockpit is opened directly from the nav "Ride" item with a
stopped watch. The cockpit itself has no start control — `ride-actions` is
Back / Pause / Skip / Finish — so a stopped bike session cannot be started from
the cockpit except by pedaling, and a stopped run session (for example GPS
denied, or a treadmill with no speed source) cannot be started at all from the
cockpit.

## Problem

Make the rider screen adaptive: its start affordances and appearance should
follow the sport of the linked workout.

- Indoor cycling: starting a workout should not start the clock or show a
  prominent "start" action; the ride should begin when the rider pedals, with
  the existing "Pedal to start" status as the affordance. Pedal power is
  instant and reliable, so this is the natural start signal.
- Running: keep the visible start affordance. GPS speed is slow to acquire,
  permission-gated, and absent on a treadmill, so an immediate, explicit start
  must stay available.

The gap today: the start button is shown and acts identically for both sports,
and there is no per-sport start control on the cockpit.

## Options considered

| Option | Description | Trade-off |
|---|---|---|
| A. Sport-driven start semantics at entry | For bike workouts, `start-workout` arms the session: dispatch the workout and navigate to `#/player`, but do not dispatch `WATCH_EVENTS.start`/`workoutStart`. The watch stays stopped; the first pedal stroke starts it through the existing `evaluatePedalState` path. Run workouts keep the current immediate start. | Detail-page button no longer starts the ride for bike, so its label ("Start workout") would be wrong — relabel to "Open ride". Tests in `test/platform/ui.test.js` (~254-286, ~650-660) pin the current event order and must be updated. |
| B. Cockpit start control, sport-conditional | Add a Start control to the cockpit `ride-actions` row, rendered only when the watch is stopped AND (the sport is run OR `autoStart` is off OR no power source is connected). For bike sessions with autoStart on, the status line "Pedal to start" (already rendered from `sessionStatus()`) is the only affordance. | New cockpit control touches the 700px mobile layout (`test/platform/mobile.test.js`) and needs its own tests. Reuses existing `WATCH_EVENTS.start`/`workoutStart` events, so no new event registration unless a new `data-action` name needs wiring in the central click handler. |
| C. Countdown auto-start for bike | Reuse the vestigial `auto-start-counter` element (`src/views/data-views.js`, reset to 3 on stop in `src/watch.js` but never actually counted down): entering an armed bike session shows 3-2-1, then starts even without pedaling. | Starts while the rider is not ready, which is exactly what the request wants to avoid; reviving dead machinery for little gain. Rejected. |
| D. Keep it purely setting-driven | Leave the flow as-is and let the global `autoStart` setting decide. | Rejected: the request is explicitly sport-adaptive, and the two sports have structurally different sensor realities — a default that fits a trainer (pedal-start) fails a treadmill runner (no speed source at all). |

## Recommendation

Combine A and B:

1. **Bike: arm, don't start.** In the `start-workout` handler (and the Train Now
   handler), when the resolved workout is a bike workout, skip the
   `WATCH_EVENTS.start` / `WATCH_EVENTS.workoutStart` dispatches after
   navigating to `#/player`. The watch stays stopped; `sessionStatus()` already
   renders "Pedal to start", and `watch.onPower1s` starts the session on the
   first positive power second. The workout remains fully selected (targets,
   profile, text events) so the cockpit looks the same as today except the clock
   has not started.
2. **Bike: relabel the entry button** on the workout detail page and dashboard
   cards to "Open ride" (run keeps "Start run"), so the label does not promise a
   start that no longer happens.
3. **Run: unchanged immediate start** on entry, since movement-based start is
   unreliable outdoors and impossible on a treadmill.
4. **Cockpit fallback start control** (option B): render a Start button in
   `ride-actions` when the watch is stopped and pedaling/movement cannot start
   it — run sessions always (treadmill/GPS-denied case), and bike sessions when
   `autoStart` is off or no power meter is connected. This guarantees the rider
   is never stranded on an armed session that cannot start.
5. **Appearance** stays with the existing per-sport differences (labels, units,
   hidden trainer adjusters, status copy); the only new appearance rules are the
   conditional Start control and the relabeled entry button.

No changes to `src/activity/pedal.js` or `src/watch.js` start semantics are
needed: the state machine already handles a stopped watch per sport. The
decision lives entirely in `src/platform/ui.js` (two handlers plus the
`player()` template) plus the relabels.

### Affected code and tests

- `src/platform/ui.js` — `start-workout` and Train Now handlers, `player()`
  `ride-actions` row, `details()` and dashboard button labels.
- `src/views/data-views.js` — none expected; leave `auto-start-counter` alone.
- `src/state/events.js` — only if the new cockpit control needs a new event
  name (reusing `WATCH_EVENTS.start`/`workoutStart` avoids this).
- CSS: `ride-actions` responsive layout (`src/css/platform.css`,
  `src/css/cyberpunk.css`) for the extra conditional button on mobile.
- Tests to update: `test/platform/ui.test.js` (start-workout event order and
  labels), `test/platform/dashboard-home.test.js` and
  `test/platform/run-trainer-ui.test.js` (button labels/events),
  `test/platform/ride-cockpit.test.js` (cockpit start control visibility),
  `test/platform/mobile.test.js` (actions row layout).
  `test/watch/pedal.test.js` should keep passing unchanged — it pins the
  behavior we now actually exercise for bike.

## Mockup (cockpit states)

```
Bike, armed (autoStart on, power connected)      Run, stopped (GPS denied)
+-------------------------------------------+   +-------------------------------------------+
| App   Dijon                [Devices]     |   | App   Threshold run     [Devices]     |
|       Pedal to start                      |   |       Running - location access denied |
|                                           |   |                                           |
|  INTERVAL BAR        05:00                |   |  INTERVAL BAR        05:00                |
|  Target --   Remaining --  Elapsed 00:00 |   |  Target --   Remaining --  Elapsed 00:00 |
|                                           |   |                                           |
|  LIVE POWER   --   Waiting for power      |   |  LIVE PACE   --   Waiting for speed      |
|                                           |   |                                           |
| Back  Pause  Skip            [Finish]     |   | Back  [Start]  Pause  Skip  [Finish]    |
+-------------------------------------------+   +-------------------------------------------+
  clock starts on first pedal stroke             Start button always visible for runs

Bike, autoStart off or no power meter: same as the run row — Start button visible.
```

## Open questions

1. When `autoStart` is off for a bike session, should the cockpit show the
   manual Start button (recommended, option B) or should arming force autoStart
   on for that session? Recommendation: show the button; forcing a setting
   silently contradicts the user's explicit choice.
2. Should the relabel be "Open ride", or keep "Start workout" wording for
   familiarity even though it no longer starts the clock?
3. Treadmill runs: with no GPS and no foot pod there is no speed source, so run
   sessions always get the visible Start control; worth confirming that is the
   desired look for outdoor runs with good GPS too (the control is harmless
   there — pressing it starts immediately, which is the current behavior).

## Status

Proposed. No code wired into `src/`; nothing implemented yet.
