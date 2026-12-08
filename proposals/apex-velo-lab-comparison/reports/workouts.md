# Workout engine / player review

Reviewer: workouts (Apex Velo Lab clone at /tmp/apex-velo, 2026-12-08).
Counterpart files: Apex `js/velo-workouts.js` vs TMW `src/workouts/workouts.js`,
`src/workouts/zwo.js`, `src/timer.js`, `src/watch.js`, `src/views/editor.js`.

## Status of the recorded defect (zwo.js:601)

**Fixed in the importer, but alive in the editor.** `src/workouts/zwo.js:298-307`
now has `rampStepDurations(duration, timeDx)`: whole steps plus the remainder
padded onto the final step, with an 8640-step cap — a 45s ramp plays 10+10+10+15.
It's regression-tested (`test/workouts/zwo.test.js:324-360`), `Warmup.toInterval`
uses it (zwo.js:601 today), and `FreeRide` pads sim remainders too
(zwo.js:553-555).

**However, `src/views/editor.js:268-286` (`toRamp`) still has the exact old bug**:
`stepsCount = parseInt(duration / timeStep)` with uniform 10s steps, no remainder
— a saved 45s editor ramp plays 40s while `interval.duration` says 45, so the
rider sees the lap countdown (`watch.js:244-255`, decrement at 378-384) disagree
with the step change (driven only by `stepTime`, watch.js:389-398). Worse:
`powerStep = (row.ramp - row.power) / (stepsCount - 1)` (line 272) has no
`Math.max(1, ...)` guard — `zwo.js:620` does — so a 10s ramp row yields NaN
power, and a sub-10s ramp yields an empty `steps` array, which crashes
`watch.js:245` (`steps[0].duration` unguarded). `Editor.save()` →
`models.workouts.save` ships these steps straight to the player
(editor.js:783-789); only the ZWO download round-trips through
`zwo.fromInterval`.

**Fix:** make `editor.js toRamp` call `rampStepDurations` and add the
`Math.max(1, ...)` divisor, round step power as zwo does, and add a bike-mode
ramp editor test (the current test only covers run mode).

## Apex better

1. **Ramp test runs until failure, not until the script ends.** Apex:
   `app.js:954-968 extendRampTest()` appends a new `+7% FTP` step when the last
   scripted one ends (`rampExtension`, plan pre-seeded at velo-workouts.js:678-706),
   ending explicitly at the 2000W controller limit (app.js:961). TMW: failure
   *detection* exists (watch.js:613-636 feeding `RampFailureDetector`,
   ftp-test.js:30-58), but ramp workouts are fixed ZWO step lists — a strong rider
   simply runs out of steps. **Adoption: on `MODEL_EVENTS.done` for a
   `kind === 'ramp'` test, append the next step (repeat·stepSeconds, power
   escalated) instead of finishing, with a trainer-max cap.**

2. **Editor input clamping.** Apex clamps every edit: pctFtp 20-300, duration ≥5
   (app.js:2492-2495, HTML `min`/`max` at 2693-2695). TMW's editor fields decode
   unbounded (editor.js:58-130), and `Power.decode` truncates decimals
   ("80.5%" → 0.8, editor.js:90). **Adoption: port zwo's `boundedNumber`
   (zwo.js:67-72) into the editor's `Duration/Power/Slope/Cadence` codecs.**

## TMW equal or better — do not copy Apex

3. **Clock correctness.** Apex counts ticks (`app.js:982-983
   totalElapsedSeconds++`) and *drops* missed seconds on machine sleep
   (velo-clock.js:22 "resync instead of replaying"). TMW derives elapsed from
   wall-clock per tick and replays every missed second through the full
   pipeline — records, beeps and step transitions stay exact
   (watch.js:351-398, timer.js). TMW wins.

4. **Model richness.** TMW has real repeats (`IntervalsT`, zwo.js:453-496),
   ramps with cadence interpolation, FreeRide Sim/Track and distance steps, text
   events, slope targets, and FIT courses. Apex is a flat
   `{name, duration, pctFtp, cadence, effort}` list with everything hand-expanded
   (e.g. the Bossi 2×8 microbursts as 32 literal entries). Over-unders are
   alternating flat steps in both. Note TMW averages `SteadyState`
   PowerLow/High to the midpoint (zwo.js:780-787) — lossy, but per convention.

5. **Import validation and FTP result.** TMW clamps every attribute on read
   (zwo.js:1096-1101) and computes a real FTP estimate (75% of best rolling
   minute, ftp-test.js:66-93, announced at watch.js:646-658). Apex imports no
   workouts/courses at all (velo-importer.js handles only ride files) and
   computes no post-test FTP estimate.

**Bottom line:** keep TMW's model, clock and import layer; port Apex's
ramp-test auto-extension and editor clamping, and fix `editor.js toRamp`.
