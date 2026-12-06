# Training-Logic Review: Cyclotron vs Too Many Watts

Reviewer report (2026-12-06). Cyclotron `packages/core` at /tmp/cyclotron;
TMW at the repository root.

## 1. Workout model & ZWO import fidelity — TMW

Cyclotron's model is 120 lines: five step kinds, repeats kept as
structured `repeat` nodes, ramps as continuous `fromPct→toPct` (model.ts).
Import is a 139-line regex scanner (`zwo.ts`) — DOM-free and portable, but
it drops text events, sim slopes and distance, silently substitutes
defaults (`OnDuration ?? 60`), and treats a `Cooldown` as always descending
via `Math.max/min` (robust, lossy). TMW's `zwo.js` (1,233 lines) is
DOM-based but round-trips: text events with offsets
(`readTextEvents`/`assignMessages`), Sim slope CSV lists, cadence ranges,
distance, bounded attribute validation (0-86400 s, 0-50 FTP), and a
DTD/entity rejection guard. Ramps are quantized to 10 s steps, matching
Zwift's own ERG behavior. TMW is more faithful; Cyclotron is more
portable and structurally cleaner.

## 2. Player / ERG execution — Cyclotron (design), TMW (features)

Cyclotron's `WorkoutPlayer` (150 lines) is a pure state machine: the
caller injects `advance(dtS)` — no clock, no I/O, fully deterministic;
output is a data `TrainerControl` (`erg`/`simulation`/`free`), plus
intensity (0.5-1.5), `nudgeTarget`, `skip`/`skipTo`. TMW's `watch.js`
(731 lines) is a stateful singleton over a global event bus (`xf`),
driven by a timer worker, with wall-clock catch-up replay per second
(survives throttled tabs), auto-pause/start from power/speed, beeps, text
events, and a session-wide `workoutBias` (±%). TMW executes more;
Cyclotron's design makes execution trivially testable (see
workout.test.ts's 12 precise assertions vs watch.test.js's setup-heavy
tests).

## 3. FTP tests — Cyclotron, decisively

Cyclotron has real test design: `RAMP_TEST`/`TWENTY_MIN_TEST` as data,
`analyzeFtpTest` computing 75 % of best rolling 1-min (ramp) or 95 % of
the 20-min average using only `effort`-flagged segments, a 19-min slack
check, and `RampFailureDetector` (power < 80 % of target for 10 s, or
cadence < 40 rpm for 5 s) so the test ends itself. TMW ships static ZWO
library workouts (`workouts.js:470, :792`) and even disables auto-pause
for "Test" category rides (`watch.js`), but there is **no auto-stop and
no result computation** — FTP estimation is passive (`analysis/ftp.js`:
95 % of the best observed 20-min across history).

## 4. Recommendation quality — TMW

Cyclotron's `reco/` is a thoughtful daily picker: readiness from TSB
bands plus hard-day streaks, failed-ride detection (`targetHit` < 0.8,
completion < 0.8), per-type levels 1-10 replayed from history with decay,
goal-weighted type scores, 80/20 checks, alternatives
(easier/shorter/variants), and on-demand workout generation when the
library misses by > 0.5 (`generate.ts`). TMW's Coach is a full
periodization engine: phases, weekly envelopes with 5 %/2.5 % ramp caps,
Bosquet-style progressive taper (`taperFactor ** ((i+1)/n)`),
intensity-distribution targets, capability-gap-driven family rotation,
adaptation triggers, read-only microcycle review proposals, "Train Now",
and running support. Critically, every TMW metric carries value +
confidence + reason + inputs (`domain.js metric()`), and `doc/coaching.md`
contains a cited scientific review with explicit limitations. Cyclotron
is a very good "what today?" engine; TMW is a coaching system.

## 5. Training-load math — both correct; TMW richer

Both compute TSS as hours × IF² × 100 (Cyclotron `metrics/power.ts
trainingStress`; TMW `normalizer.js`). Both do 30 s rolling/4th-power NP.
Cyclotron uses Coggan's 42/7-day daily convolution with TSB =
prior-day CTL-ATL (documented, tested). TMW uses the EWMA form, adds
Banister TRIMP HR load, session-RPE, duration fallback, Foster
monotony/strain, ACWR, and PMC projection — and refuses to substitute
average power for NP (a scientifically honest choice Cyclotron also
avoids only implicitly). TMW's `powerAccumulator` fast-paths steady blocks
in O(1) and is proven equal to the per-second path in
`planning.test.js:213`.

## 6. Test coverage of the math — Cyclotron (unit precision), TMW (breadth + properties)

Cyclotron: ~95 focused tests, exact numbers (best-minute 250 W → FTP 188;
1 h @ FTP = 100 TSS; CTL = 100/42 on day 1). TMW: ~250 coaching tests; the
math tests assert formulas and properties (TRIMP closed form, EWMA
convergence, taper factors, monotony edge case) but the NP accumulator
itself is only covered indirectly. Both good; neither tests the
ramp-failure or player paths as deeply as the other's strengths.

## (a) 3 ideas TMW should copy

1. **Guided FTP tests with automated analysis and ramp auto-stop**
   (`ftp-tests.ts`) — wire `analyzeFtpTest` + `RampFailureDetector` into
   TMW's existing test workouts; it already has best-efforts
   infrastructure to build on.
2. **Per-type progression levels replayed from history, including
   unplanned rides** (`reco/levels.ts` + `meta.ts rideWork`) — TMW's
   progression is plan/family-based; Cyclotron's level-per-workout-type
   calibration (with decay and first-rides fast calibration) is a finer
   feedback loop.
3. **A pure, injectable workout player as data** (`player.ts`) — TMW's
   `TrainerControl`-equivalent is scattered across `xf` event handlers in
   `watch.js`; a deterministic state machine would make execution logic
   testable without a worker/bus and would centralize bias/skip/back
   semantics.

## (b) 3 things TMW already does better

1. **ZWO fidelity and safety**: text events, sim slopes, distance,
   attribute bounds, XXE rejection, full round-trip write.
2. **The coaching engine itself**: periodization, taper science, ramp
   caps, monotony/strain, multi-source load with per-metric provenance and
   confidence, plus the cited scientific-review document.
3. **Execution robustness and breadth**: wall-clock catch-up replay per
   second (throttled tabs), auto-pause/auto-start, and running as a
   first-class sport.

## (c) Correctness findings

1. **TMW — ramp quantization loses time** (`zwo.js:574-610`, verified:
   line 601): `stepsCount = parseInt(duration / timeDx)` truncates; a
   45 s Warmup/Cooldown yields 40 s of steps while `interval.duration`
   stays 45, so the lap countdown disagrees with what actually plays. The
   adjacent comment calls the whole-slice conversion "legacy".
2. **TMW — two EWMA conventions coexist**: `state.js:202-207` zero-fills
   every calendar day, but `analysis/load-chart.js pmcSeries` skips missing
   days (no CTL/ATL decay through gaps); with gappy input the chart
   diverges from the coach's own load model.
3. **Cyclotron — ramp test can false-fail without a cadence sensor**
   (`ftp-tests.ts RampFailureDetector`): `(sample.cadenceRpm ?? 0) < 40`
   counts *missing* cadence as low; 5 s of absent data would end the test.
4. **Cyclotron — `nudgeTarget` bypasses `setIntensity`'s 2-decimal
   rounding** (`player.ts`), so intensity can carry float noise the UI
   otherwise normalizes.
5. **Cyclotron — ZWO import silently defaults missing attributes**
   (`OnDuration ?? 60` etc. in `zwo.ts`), masking malformed files that
   TMW would flag or bound.
