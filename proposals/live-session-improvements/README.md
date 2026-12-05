# Live session improvements — indoor cycling, outdoor running

Status: proposed

Revision 3 — decision recorded: **running sessions are outdoor, GPS-tracked sessions on the
athlete's phone. Treadmill support is dropped.** This supersedes revision 2's Track B
(treadmill speed targets, FTMS treadmill, RSC footpod) and changes the run comparison set
from treadmill players to outdoor running apps. The cycling session stays as is: indoor
smart-trainer work.

## Context

Too Many Watts is a browser-only PWA. The live session is the `#/player` cockpit
(`player()`/`updateRide()` in `src/platform/ui.js`) driven by `src/watch.js`,
`src/platform/ride.js` and the timer worker. The app is dual-sport: cycling (FTP, power
targets, ERG/resistance/slope trainer control over Web Bluetooth) and running (threshold
pace, `src/coaching/running.js`, run workouts in the editor, coach and library).

Today's run implementation is treadmill-coupled: pace comes from a *cycling* speed/cadence
sensor (BLE 0x1816), the cockpit instructs "Follow the pace target on your treadmill", and
`src/ble/ftms/` can only parse Indoor Bike Data. With the outdoor decision, that whole path
is retired rather than extended. What replaces it — live GPS tracking in the browser — is a
new capability: `navigator.geolocation` is used nowhere in `src/` today. The good news is
that most of the supporting machinery already exists in the codebase (see section "What the
app already has").

## Problem

### A. The session screen is neglected (both sports)

Unchanged from the earlier revisions; sport-neutral findings:

| # | Finding | Evidence |
|---|---|---|
| A1 | The engine computes more than the cockpit shows: speed, distance, kcal, grade, ascent, lap times and elapsed are in `db` (and checkpointed), but the cockpit fills only power/pace, target, cadence, HR, interval countdown. No elapsed/distance readout; a free ride shows a counting-up lap timer and `--`. | `updateRide()` value keys vs `models.session.dbToSession` |
| A2 | Only Skip and Finish on screen. Manual pause is desktop-keyboard-only; `watch.back()` is implemented but reachable only through the legacy hidden `<watch-control>` bar. On a phone there is no pause except auto-pause. | `.ride-actions`; `src/views/watch.js` orphaned |
| A3 | The legacy `watch-control` element plus ~40 hidden lines in `src/index.html` are dead code. | `src/index.html` line 29, 1442–1478 |
| A4 | Finish uses native `confirm()` dialogs. | `src/activity/stop.js` |
| A5 | Audio is one beep at ~4 s. No 3-2-1 countdown, no announcements. | `advanceSecond()`; `src/sound.js` |
| A6 | Auto-start/auto-pause are hard-coded with no Settings surface. | `onPower1s()`/`onSources()` |
| A7 | No session-wide workout intensity bias (only per-step +/- nudges). | `target-up`/`target-down` |
| A8 | Thin cockpit tests: `ride-cockpit.test.js` 2, `ride.test.js` 5, `run-trainer-ui.test.js` 4. Nothing covers manual pause/resume or Back. | test survey |

Keep intact: the wall-clock worker timer with throttled-tab replay, missing-data-never-zero
rules, session checkpoint/restore with unsaved-FIT recovery, wake lock module
(`src/lock.js`), in-place `#ride-*` updates, the proposal-21 layout.

### B. The run session is treadmill-coupled and subtractive

The cockpit branches on `isRunWorkout()` in five places, each *hiding* a cycling feature and
adding almost nothing running-native:

| Element | Cycling | Running today | Problem under the outdoor decision |
|---|---|---|---|
| Live value | Power + delta bar + zone accent | Pace, delta bar `hidden` | No GPS: pace derives from a cycling speed sensor on a treadmill; outdoors there is nothing |
| Effort chip | Power-zone chip | Always `hidden` | `runningPaceGuide()` zones exist but are never shown |
| Profile | Zone-colored bars | Flat blue pace bars | Works for outdoor pace workouts too; needs effort coloring, not treadmill features |
| Trainer panel | ERG/slope + +/- | `hidden` with treadmill copy ("Follow the pace target on your treadmill…") | Copy and tests encode the dropped treadmill path |
| Cadence row | Cadence rpm | Same rpm row | Outdoor runners expect splits and distance here, not trainer cadence |
| Auto-pause | 5 s without power | 5 s without belt speed | Outdoors needs GPS-based auto-pause plus manual pause/resume |
| Terminology | "Ride" | "Ride in progress", "Ride cockpit", bicycle icon | Run users are told they are riding |
| Free session | Lap timer | Same, laps-as-splits never displayed | Outdoor free runs need distance, elapsed, current/avg pace, auto-splits |

And the deeper structural point stands: `player()`/`updateRide()` re-branch on
`isRunWorkout()` element by element (lines 925, 1714, 2655 in `src/platform/ui.js`) with no
per-sport session abstraction, so every feature re-decides what running means.

### C. What the app already has — and what is missing — for outdoor GPS running

Already in the codebase (reusable, no new dependencies):

- Distance math: `haversineDistance`, route densification and grid signatures in
  `src/activity/route-signature.js`; GPX parsing with validation in `src/models/gpx.js`.
- Maps: Leaflet (vendored) with `src/views/interactive-map.js`; activity pages already
  render `[lat, lng]` traces from Intervals.icu (`src/platform/activities.js`), so local
  GPS runs can render identically once stored.
- Synergy: recorded GPS runs would feed the existing similar-activities route matching and
  automatic segment discovery ("similar efforts" needs exactly a latlng trace).
- Recording: the FIT framework (`src/fit/`) uses profile tables that define position
  fields (`start_position_lat` etc. in `global-field-definitions.js`); adding position to
  the record message is an extension, not a rewrite.
- Session resilience: the wall-clock timer replays elapsed seconds after background
  throttling — the same pattern reconstructs distance across GPS gaps.
- Wake lock: `src/lock.js` keeps the screen on during a session.

Missing (new work):

- A GPS source: `navigator.geolocation.watchPosition` wrapper producing a position stream,
  smoothed live pace, accumulated distance, and explicit GPS status (no/weak/waiting fix —
  never silent zeros).
- Run-specific session model, run session screen, splits, audio announcements.
- Position storage in the local activity record and FIT export.
- Retirement of the treadmill path (copy, tests, speed-sensor-as-pace assumption).

## How similar apps handle outdoor running sessions

Comparison set (list): **Strava**, **Nike Run Club**, **Runna**, **Adidas Running**,
**Garmin Connect** (phone recorder), **Polar Beat**, and the closest structured-outdoor
analog **TrainerRoad outdoor workout mode**; cycling-side references
(**Zwift**, **TrainerRoad**, **TrainerDay**, **Wahoo SYSTM**) stay from earlier revisions.
Zwift and Peloton are listed as counter-examples: they have no outdoor GPS recording and
delegate running entirely.

| App | Outdoor run session design | Lesson for TMW |
|---|---|---|
| Strava | Recorder leads with duration/distance/pace; auto-splits, audio announcements, auto-pause on GPS, live map; run and ride recorders share little UI | Distance + pace lead the run screen; the run screen is not the ride screen with units swapped |
| Nike Run Club | Big pace/distance, auto-splits every km/mi, guided audio carries the whole workout, minimal on-screen chrome | Audio is the primary structured-workout channel outdoors; the screen answers "where am I now" |
| Runna | Structured outdoor runs with pace-zone targets and audio cues; displays current pace, target pace, next interval | The pace-zone target model TMW already has (`RUN_PACE_GUIDES`) maps directly |
| Adidas Running / Polar Beat / Garmin Connect | Phone GPS recorders: current pace, avg pace, distance, splits, map, auto-pause; dual-sport apps differ screens per sport | Per-sport screens are the norm (Garmin: separate run and ride data pages) |
| TrainerRoad (outdoor mode) | Structured intervals on the phone with audio cues, guided by power meter; no map needed | Proof that a structured workout player works outdoors with glance + audio; TMW's analog is pace-based |
| Zwift / Peloton | No outdoor GPS recording at all (Zwift Run is treadmill; Peloton outdoor classes are guided video, not tracked) | The outdoor-tracked dual-sport web app is genuinely uncrowded |

### Browser/PWA constraints (must be designed around, honestly stated)

- **Geolocation** requires a secure context and a user grant; the app already serves HTTPS
  and is installed as a PWA, so this is available. Phone browsers deliver OS-fused GPS,
  which outdoors is comparable to what native apps get.
- **Background tracking is the native apps' moat.** iOS and Android suspend or throttle a
  PWA that is backgrounded or screen-locked, and web apps cannot get the persistent
  background location permission native apps have. Consequences, by design:
  the run session is **arm-band/foreground-first**: keep the screen on (wake lock), use the
  wall-clock replay to survive short throttling gaps, and reconstruct distance across gaps
  with haversine between the last and next fix. If the athlete locks the phone, the session
  degrades to gap-tolerant recording rather than pretending to track.
- **Pace from GPS is noisy.** Smooth over a rolling window (e.g., 10–20 s) and prefer the
  platform-provided `speed` when the fix supplies one; show a weak-signal state rather than
  jittery numbers. The missing-data rules apply: no fix means "Waiting for GPS", not 0 km/h.
- **Desktop has no GPS.** Run sessions are phone-first; desktop remains the planning,
  analysis and cycling screen. Scoping the run session to phones is explicit, not an
  accident.
- **Privacy.** GPS traces are sensitive; the app's browser-only, local-data philosophy
  already answers this — traces stay in IndexedDB/FIT exports the user controls, no server.

## Improvement options and trade-offs

### Track A — shared session foundation (both sports)

1. **Session strip: elapsed, distance, speed, kcal** (grade in slope mode) in the cockpit.
2. **Pause/Resume and Back buttons** next to Skip, 44 px touch targets.
3. **Retire the legacy watch-control** (`src/views/watch.js` + hidden markup in
   `src/index.html`).
4. **3-2-1 countdown beeps and end-of-interval tone** behind the existing volume setting.
5. **Settings surface for auto-start/auto-pause**, defaults unchanged.
6. **Workout intensity bias for cycling** (session-only ±%).
7. **Replace finish `confirm()` dialogs** with the app's own dialog markup.
8. **Cockpit test expansion** (pause/resume, Back, strip values, run variants).

### Track B — the outdoor run session

9. **Per-sport session descriptor** in `src/platform/ride.js` (labels, units, live source,
   delta presentation, next-target text per sport); `player()`/`updateRide()` consume it
   instead of scattered `isRunWorkout()` branches. Same rationale as revision 2: it makes
   every item below cheap and keeps cycling untouched. Trade-off: one new module boundary;
   update the routing table and module map.
10. **GPS source module** (`watchPosition` wrapper): position stream, accumulated distance
    (haversine, gap-tolerant), smoothed current pace, GPS status state. Feeds `db.speed`,
    `db.distance` and a new position buffer for recording. Trade-off: the biggest new piece;
    must keep permission-denied and weak-fix states explicit, and stop cleanly on session
    end (release the watch, release wake lock appropriately for the sport).
11. **Outdoor run screen**: distance and elapsed prominent (the Strava/NRC lesson — not the
    interval countdown), current pace, average pace, pace-delta reading against the workout
    target (a seconds-per-km bar, the proposal-14 idiom adapted to pace), effort chip from
    `RUN_PACE_GUIDES`, next-target strip, and optionally a live map strip reusing Leaflet.
    Trade-off: the map costs battery and screen space — make it a collapsible strip, off by
    default, honoring `prefers-reduced-motion` for any live redraw.
12. **Splits**: auto-split every km/mi with per-split pace (last split + average shown), plus
    a manual Split button (the run equivalent of the lap). Trade-off: needs a small
    accumulator on the existing lap events; keep display to last + average.
13. **Auto-pause on GPS** (configurable), plus manual pause/resume from Track A; "paused"
    state must stop accumulating distance even though fixes keep arriving.
14. **Audio announcements**: per-split time and next-target cue, opt-in spoken announcements
    via speech synthesis (NRC/TrainerRoad lesson — outdoors the phone is on an arm).
    Trade-off: voice is polarizing; strictly opt-in, volume setting respected.
15. **Recording GPS runs**: add position (and altitude when present) to the FIT record
    export via the existing profile tables, and store the latlng trace in the local activity
    record so the existing activity map, similar-activities route matching and automatic
    segment discovery work on local runs. Trade-off: position buffers grow the session
    checkpoint; downsample to the FIT-record cadence (1 s) and cap the checkpoint payload.
16. **Retire the treadmill path**: replace the treadmill recovery text and run-workout copy
    ("Connect a speed sensor and run to start. Pauses after 5 seconds without movement."),
    update `test/platform/run-trainer-ui.test.js` expectations, and drop the speed-sensor
    pace assumption. The threshold-speed fraction target model stays unchanged — only the
    live source changes from belt speed to GPS.
17. **HR on outdoor runs (optional)**: a BLE HR strap pairs fine over Web Bluetooth on
    Android; show HR on the run screen when connected. Trade-off: iOS has no Web Bluetooth —
    keep HR optional and degrade explicitly.

### Track C — sport-aware polish

18. **Terminology and chrome**: "Run in progress", "Split" button label, runner icon variant;
    route names unchanged.
19. **Run profile effort coloring**: color run workout bars by pace-zone (walking steps get
    a muted color) instead of flat blue.
20. **Per-sport configurable fields** (Zwift HUD / Garmin data pages) — last, after the fixed
    layouts prove out.

Explicitly **not planned** (superseded by the outdoor decision): treadmill belt-speed
targets, FTMS treadmill data/control, RSC footpod support, treadmill incline display.

## Recommendation

1. **Track A items 1–5 plus tests (8)** first (`feat/ride-session-basics`): presentation
   work on existing fields benefiting both sports.
2. **Item 9 (per-sport descriptor)** next — the enabler that stops the branching problem
   from growing.
3. **Then the outdoor run claim (items 10–16)** as the flagship: GPS source, run screen,
   splits, auto-pause, announcements, GPS recording, treadmill retirement. This is where the
   product differentiates: no surveyed app offers a browser-based, local-first, dual-sport
   trainer with a structured outdoor run player — Zwift and Peloton do not record outdoor
   GPS at all, TrainerRoad's outdoor mode is cycling-only, and the running apps are not
   structured-trainer platforms with full plan/analysis behind them. TMW also uniquely gets
   "similar efforts" and segment discovery for free once local runs carry GPS traces.
4. **Item 17 (run HR)** rides along opportunistically when a strap is present; **Track C**
   items follow. Item 20 (configurable fields) stays last, matching
   `proposals/ride-screen-prototypes/`.
5. Before implementation, confirm the platform constraints on the target phones (Android
   Chrome vs iOS Safari): wake-lock reliability, geolocation behavior while screen-on with
   the app foregrounded, and the PWA install path. These are verification steps for the
   first claim, not reasons to redesign.

New tests per track: Track A in `ride-cockpit.test.js`/`ride.test.js`; the GPS source module
as a pure unit suite with injected fixes (accuracy states, gaps, permission-denied); run
screen in `run-trainer-ui.test.js`; FIT position export in `test/fit/`; route-matching
integration through the existing `similar-activities` tests.

## Status

Proposed. Track A (items 1–8) is implemented on branch `feat/ride-session-basics`: session
strip (elapsed/distance/speed/kcal/grade), manual Pause/Resume and Back controls, legacy
watch-control retirement, 3-2-1 countdown beeps with an end tone, Settings toggles for auto
start/pause, session-wide workout intensity bias (+/- 5% steps, ±20% clamp, cycling), and
the finish confirm() dialogs replaced by the cockpit's own stop dialog. Track B is
implemented on the same branch: the outdoor GPS source (`src/gps.js` — fixes, distance,
smoothed pace, explicit GPS quality, kilometre splits with last-split display, FIT
street-running position export), run effort-zone chip and colored pace profile, GPS-aware
status line, the pace-delta balance (±15 s/km), GPS-driven auto start/pause/resume, opt-in
voice cues (spoken targets and splits), sport-aware status/next-step descriptors in
`src/platform/ride.js`, the Split label for free runs, and the treadmill path retired
(copy, FIT subSport, coach label). Track C items 18–19 landed too: run-aware banner and
aria labels. Still open: the live map strip, free-run GPS (GPS currently starts only for
structured run workouts — a free-run entry point is a product decision), the route-icon
runner variant, and per-sport configurable fields (item 21, deliberately last). No other
`src/` changes from this proposal. Re-runnable artifacts: the mobile-cockpit layout probe
(`probe-mobile-cockpit.mjs`, dev server on 4174); the evidence tables are file/line based
and re-checkable with `grep`/`sed` against the current tree; the app survey rests on public
documentation and reviews (Zwift support/forums, DC Rainmaker's TrainerRoad outdoor-mode and
running articles, Runna and NRC support pages, Strava docs).
