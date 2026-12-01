# Implementation plan: wall-clock ride timer (drift- and throttle-proof)

- **Status:** proposed
- **Date:** 2026-06-24
- **Based on:** `proposals/worker-ride-timer/README.md` (investigation + measurements)
- **Scope:** ride timing only. No changes to workout model, recording format, Coach, or UI
  layout. No new `xf` event names, so `src/state/events.js` and its contract test are untouched.

## Goals

1. Elapsed ride time, workout step countdowns, saved activity duration and the 60-second
   recovery checkpoint all derive from the **wall clock**, not from counting worker ticks.
   Under background-tab timer throttling (hidden tab, locked phone, frozen tab) they stay
   correct; today they lag by up to ~59 s per throttled minute.
2. Remove the measured ~0.5 % `setInterval` drift (~4.5 min over a 90 min ride) by
   scheduling worker ticks at absolute wall-clock second boundaries.
3. When the tab becomes visible again, resync immediately instead of waiting for the
   next scheduled tick.

## Non-goals

- Sub-second precision. Browser timer scheduling is not a stopwatch; the worker header
  already says so, and it stays true.
- Changing what the worker decides. It still only sends ticks; `watch.js` still owns
  workout progression and recording.
- Changing the FIT format, the `session` checkpoint schema (it keeps storing `elapsed`,
  now wall-clock-derived), or any storage migration. Old checkpoints remain valid because
  `elapsed` keeps its meaning (seconds of riding).

## Current state (verified in code)

- `src/timer.js`: worker sends `'tick'` every 1000 ms via `setInterval`.
- `src/watch.js:19`: worker created with `trustedScriptURL(new URL('./timer.js', ...))`.
- `src/watch.js` `onTick()`: `elapsed = self.elapsed + 1`, `lapTime/stepTime -= 1`,
  beep at `lapTime == 4`, dispatches `watch:elapsed`, `watch:lapTime`, `watch:stepTime`,
  calls `step()` when `stepTime <= 0`.
- `src/watch.js` `start()`/`resume()` post `'start'` and record a `watch:event` with
  `Date.now()`; `pause()` posts `'pause'`; `stop()` posts `'stop'` and resets elapsed to 0.
- `xf.reg('watch:elapsed', models.session.elapsed)` (`src/watch.js:568`):
  `src/models/models.js` `session.elapsed(x, db)` appends one sensor record per call,
  backs up the session checkpoint every 60 elapsed seconds, and
  `session.createFromCurrent` saves `duration: db.elapsed`.
- Session restore: `session.restore` → `sessionToDb` copies `elapsed/lapTime/stepTime`
  into `db`; `restoreWorkout()` pauses the clock so reopening never silently resumes.
- `test/watch/timer.test.js` is a placeholder; `test/watch/watch.test.js` is skipped.
  `watch.js` instantiates a real `Worker` at module load, which jsdom does not provide —
  tests need a fake `Worker` (see test plan).

## Design

Keep the architecture; change what a tick means.

- The worker tick becomes `{ type: 'tick', ts: <worker Date.now()> }`.
- `Watch` keeps two extra fields: `elapsedBase` (accumulated whole seconds already
  counted while running) and `startStamp` (wall clock at the moment the clock was last
  (re)started). Wall-clock elapsed while running is
  `elapsedBase + floor((ts - startStamp) / 1000)`.
- `onTick` loops once per whole elapsed second from `elapsed + 1` up to the wall-clock
  value. Each iteration runs exactly the current per-second logic (dispatch
  `watch:elapsed/lapTime/stepTime`, beep check, `step()` check). A burst of throttled
  ticks therefore replays as several fast, correct seconds — one record per second,
  one step transition per step — and no invariant changes.
- `pause()` folds the wall-clock elapsed into `elapsedBase` before stopping the worker;
  `resume()` sets `startStamp = Date.now()` and keeps `elapsedBase`; `stop()` resets both.
- Session restore initializes `elapsedBase` from the restored `db.elapsed` (the clock
  starts paused, so `startStamp` stays unset until `resume()`).
- Worker scheduling: replace `setInterval` with a self-correcting `setTimeout` loop
  anchored to absolute `Date.now()` second boundaries (prototype in
  `probe/timer-v2-worker.js`). A late wakeup never shifts later ticks.
- New worker command `'sync'`: replies with an immediate tick. `watch.js` sends it on
  `visibilitychange` when the document becomes visible and the clock is running, so a
  throttled tab corrects at once instead of at the next scheduled tick.

## Change list

### 1. `src/timer.js` (worker)
- Replace `setInterval(..., 1000)` with a deadline loop: `nextDeadline = Date.now() + 1000`;
  on each wakeup, if `now >= nextDeadline` post `{type:'tick', ts: now}`, advance
  `nextDeadline += 1000` (resync to `now + 1000` if a long stall made it stale), and
  re-arm `setTimeout(loop, max(0, nextDeadline - Date.now()))`.
- Add `case 'sync'` that posts one immediate tick (without disturbing the schedule).
- Keep `'start'/'pause'/'stop'` semantics. Update the header comment: ticks carry a
  wall-clock timestamp; still not a precision stopwatch.

### 2. `src/watch.js`
- Constructor: add `this.elapsedBase = 0; this.startStamp = 0;`.
- `init()`: keep `timer.addEventListener('message', ...)`; in the handler, accept both the
  legacy string and the new object and read `e.data.ts ?? Date.now()` (defensive during
  rollout). Add `document.addEventListener('visibilitychange', ...)` → if
  `document.visibilityState === 'visible' && this.isStarted()` then
  `timer.postMessage('sync')`.
- `db:elapsed` subscription: also set `self.elapsedBase = elapsed` when the clock is not
  running (covers session restore; while running, ticks own the value).
- `start()` / `resume()`: set `this.startStamp = Date.now()` before/after posting
  `'start'` (elapsed base is already folded in by `pause()`/restore).
- `pause()`: before posting `'pause'`, fold: `this.elapsedBase = this.wallElapsed(Date.now());`
  then post. (`wallElapsed(ts) = elapsedBase + max(0, floor((ts - startStamp)/1000))`
  when running, else `elapsed` from db.)
- `stop()`: post `'stop'`, reset `elapsedBase = 0; startStamp = 0;` alongside the existing
  `watch:elapsed` 0 dispatch.
- `onTick()`: compute `const wall = this.wallElapsed(tickTs)`; then
  `for (let e = self.elapsed + 1; e <= wall; e++) { <existing per-second body using e> }`.
  The existing body becomes a small private method (e.g. `advanceSecond(e)`) so the loop
  stays readable; it dispatches the three `watch:*` events and runs the beep/`step()`
  logic unchanged.
- No changes to `lap()`, `step()`, `back()`, `dispatchStep`, event messages — they already
  use `Date.now()`.

### 3. `src/models/models.js`
- No change required: `session.elapsed`, checkpoint backup every 60 s, and
  `duration: db.elapsed` all consume the `watch:elapsed` value, which is now wall-clock.
  Verify in tests that a wall-clock jump produces one record per second (via the
  `onTick` loop) and a correct final duration.

### 4. Tests
- `test/watch/timer.test.js`: replace the placeholder with real tests. Add a controllable
  fake `Worker` (capture the instance, expose `postMessage` spy and a `emit(ts)` helper)
  via a jest module mock or by mocking the global before importing `watch.js`. Scenarios:
  1. normal ticks at 1 s intervals → `db.elapsed` increments 1 per tick (regression guard);
  2. late tick (5 s late) → elapsed jumps by 5, five records appended, lapTime/stepTime
     decremented by 5;
  3. burst after a simulated 300 s throttled gap → elapsed jumps to wall clock, workout
     steps advance the correct number of times, `watch:elapsed` never exceeds wall time;
  4. pause folds wall clock into base; resume continues from base (no double counting, no
     reset);
  5. restore path: seed `session` checkpoint with `elapsed > 0`, restore, resume → elapsed
     continues from the checkpoint;
  6. stop → duration passed to `stopRide` equals wall-clock elapsed (use the existing
     `stop.test.js` pattern);
  7. `visibilitychange` to visible while started sends `'sync'` to the worker.
  Use fake timers and fake `Date.now` (jest `setSystemTime`) per the testing standards;
  assert observable state transitions, not internal calls.
- Worker scheduling logic: keep `src/timer.js` thin and test the deadline math through the
  fake-Worker harness by simulating the worker message handler (or extract a pure
  `nextDelay(now, deadline)` helper into `src/utils.js` and unit-test it if extraction
  stays trivial).
- `test/state/events.test.js`: must keep passing unchanged (no new xf events).
- Keep `test/watch/watch.test.js` skipped status as-is unless the new harness makes the
  legacy scenario revivable; do not count it as coverage.

### 5. Verification commands (in order)
1. `npm test -- --runInBand test/watch`
2. `npm test -- --runInBand test/platform/ride.test.js test/platform/ride-cockpit.test.js test/state/events.test.js`
3. `npm test -- --runInBand` (full suite; global thresholds: statements/branches 68 %, functions 65 %, lines 69 %)
4. `npm run test:coverage && npm run check:ratchet` (per-file floors in `scripts/coverage-ratchet.json`)
5. `npm run build` (Trusted Types / worker bundling smoke check)
6. `npm run test:e2e` (Playwright ride journey)
7. Manual headed-browser check: re-run `proposals/worker-ride-timer/probe/measure.mjs`
   against a build with the new worker, hidden tab > 5 min, to capture the real-world
   throttling number this environment could not produce headlessly.

## Rollout and risks

- **Backward compatibility:** in-flight sessions and checkpoints store plain `elapsed`
  seconds; meaning unchanged. A ride in progress during an app update resumes from the
  checkpoint with wall-clock elapsed — correct by construction.
- **Burst replay cost:** a long freeze (e.g. 10 min) replays 600 loop iterations once.
  Each appends one record and dispatches events; bounded and one-off. Acceptable; if it
  ever matters, cap the loop and let the next tick continue (elapsed still correct).
- **Auto-pause interplay:** zero-power auto-pause calls `pause()`, which now folds wall
  clock — the auto-pause threshold (5 s) is unaffected because it keys off `power1s`
  events, not ticks.
- **Beep timing:** the `lapTime == 4` beep fires on the replayed second that crosses 4 —
  correct under wall clock; if the tab was hidden, the beep may sound on return, which
  is the intended "interval ending now" semantics.
- **Worker message shape change:** keep the defensive `e.data.ts ?? Date.now()` read so a
  cached old worker or new page never breaks mid-deploy (service worker serves both).
- **No new permissions/APIs:** `visibilitychange` is standard; no SW or CSP changes.

## Acceptance criteria

- All new `test/watch/timer.test.js` scenarios pass; full suite green; coverage ratchet
  passes; build and e2e pass.
- In the fake-tick harness: elapsed equals wall-clock seconds in every scenario
  (normal, late, burst-after-gap, pause/resume, restore); saved duration equals
  wall-clock elapsed; one FIT record per elapsed second.
- `probe/measure.mjs` on a headed browser shows drift ≈ 0 when visible and correct
  elapsed after a hidden period.
