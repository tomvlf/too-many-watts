# Worker-timed ride player: throttling investigation and prototype

- **Status:** implemented on branch `feat/wall-clock-ride-timer` (see
  `implementation-plan.md`); full suite, coverage ratchet and build green.
- **Date:** 2026-06-24
- **Motivation:** the polarized.cc comparison (`proposals/polarized-cc-comparison/`)
  flagged their "worker-timed player that holds intervals with the tab in the
  background" as worth checking against TMW's timer under tab throttling.
- **Artifacts:** `implementation-plan.md` (detailed change/test plan),
  `probe/timer-probe.html` (side-by-side timer strategies),
  `probe/measure.mjs` (visible/hidden measurement, Playwright),
  `probe/measure-freeze.mjs` (CDP lifecycle-freeze worst case),
  `probe/timer-v2-worker.js` (prototype drift-corrected worker),
  `probe/results.json`, `probe/results-freeze.json` (measured output).

## What TMW does today

- `src/timer.js` is already a dedicated Web Worker sending one `tick` per second via
  `setInterval(…, 1000)`; `src/watch.js` loads it with
  `new Worker(trustedScriptURL(new URL('./timer.js', import.meta.url)), {type:'module'})`.
  So the "worker-timed player" idea is present in kind, not missing.
- But `watch.js onTick()` advances time by **counting ticks**:
  `let elapsed = self.elapsed + 1`. Elapsed is tick-derived, not wall-clock-derived.
- That elapsed is load-bearing: `src/models/models.js:905` saves the activity as
  `duration: db.elapsed`, the session checkpoint (`putChecked('session', {elapsed})`)
  restores it on resume, and workout step transitions (`stepTime <= 0 → step()`)
  are driven by tick counts.
- `test/watch/timer.test.js` is an explicit placeholder ("asserts only that 1 equals
  1 … must not be counted as evidence of timing accuracy").

## Measured results (headless Chromium, Playwright; run `node probe/measure.mjs`)

| phase | wall(s) | strategy | ticks | counted elapsed | drift |
|---|---|---|---|---|---|
| visible 20 s | 20.0 | mainThread / workerInterval / workerDeadline | 20 | 20 | 0.0 s |
| hidden 90 s | 110.6 | all three | 110 | 110 | 0.6 s |
| visible 20 s | 130.6 | all three | 130 | 130 | 0.6 s |
| hidden 330 s | 335.5 | all three | 335 | 335 | 0.5 s |
| frozen 60 s (CDP) | 70.0 | all three | 70 | 70 | 0.0 s |

Findings:

1. **Headless Chromium does not throttle timers** in hidden or CDP-frozen tabs —
   main-thread and worker ticks ran at full rate for 5.5 min hidden and 60 s frozen.
   So the worst case could not be reproduced in this environment; the 1/min
   intensive wake-up throttling that headed Chrome applies to hidden pages after
   ~5 min (and mobile browsers apply more aggressively) is documented browser
   behavior, not something this probe could trigger headlessly.
2. **Even with zero throttling there is measurable drift**: `setInterval(1000)`
   delivered 110 ticks in 110.6 s of wall time (~0.5 %). Tick-counted elapsed
   therefore lags wall clock by ~0.5 % on a normal visible ride — about 3 s per
   10 min, ~4.5 min over a 90 min workout — purely from interval drift.
3. Under real-world throttling the effect is much larger: if ticks are clamped to
   1/min while hidden, tick-counted elapsed falls behind wall clock by up to ~59 s
   per hidden minute, stretching every workout step and under-recording activity
   duration in the saved FIT file.

## Prototype (probe/timer-v2-worker.js)

Two changes, both small and local to the timer path:

1. **Deadline-scheduled ticks.** Schedule each tick at the next absolute second
   boundary from `Date.now()` with `setTimeout`, resyncing after any long stall.
   A late wakeup no longer shifts subsequent ticks (kills the 0.5 % drift).
2. **Wall-clock-derived elapsed.** The tick message carries `ts: Date.now()`; the
   page computes `elapsed = floor((tickTs - startTs)/1000)` instead of `elapsed + 1`,
   and a `visibilitychange` resync recomputes elapsed from wall clock when the tab
   becomes visible again. Under throttling, ticks may arrive late or in bursts, but
   elapsed stays correct; step transitions can then be evaluated against wall-clock
   step deadlines rather than tick counts.

The worker still only supplies ticks — no workout logic, no recording — preserving
the current separation of concerns.

## Recommendation

- Adopt the wall-clock-derived elapsed (change 2) first: it fixes both the measured
  0.5 % drift and the unmeasured throttling case, and it is a small, testable change
  in `watch.js onTick()` plus the timer message shape.
- Deadline scheduling (change 1) removes interval drift at the source and keeps
  beeps/step boundaries aligned to wall seconds.
- Replace the placeholder `test/watch/timer.test.js` with a real test that injects
  synthetic tick timestamps (late, bursty, after a 5 min gap) and asserts
  wall-clock-derived elapsed, step transition, and saved duration stay correct.
  Do not claim sub-second precision: browser scheduling is not a stopwatch.

## Caveats

- Throttling behavior is browser- and version-specific; the 1/min figure is
  documented Chrome intensive-throttling behavior, not measured here (headless did
  not throttle). Re-run `probe/measure.mjs` on a headed desktop/mobile browser for
  a real-world number.
- Auto-pause on zero power (`watch.js` ~line 148) already mitigates "tab hidden while
  not pedaling" for the recording, but workout step timing still keys off ticks.
