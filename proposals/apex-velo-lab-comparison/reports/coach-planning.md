# Training planning / sport-science review

Reviewer: coach (Apex Velo Lab clone at /tmp/apex-velo, 2026-12-08).
Counterpart files: Apex `js/velo-block-planner.js`, `js/velo-sport-science.js`,
`js/app-coach.js`, `js/velo-insight.js`, `js/velo-ai-coach.js` vs TMW
`src/coaching/` and `src/analysis/`.

## Apex better — concrete rules TMW lacks

**1. Weekly load ramp capped in CTL units, not week-over-week percent.**
Apex plans each week's TSS so projected CTL rises a goal-dependent 3-4
points/week (`velo-ai-coach.js:21-24`), computed by `dailyTssForRamp`
(`velo-block-planner.js:118`, applied at `:375-377`), and hard-caps even
AI-proposed loads at 8 CTL/week (`:383`). TMW ramps by percentage of the
previous week (`maxRamp: 0.05`, `planner.js:248,285-288`; `domain.js:12`) — 5%
of a big week is a much larger absolute jump than 5% of a small one. TMW already
computes `chronicLoad`/`formBalance`/`rampRate` (`state.js:313-314`) but no
planner code uses them (only `microcycle-triggers.js:28-29`). **Suggestion:** in
`weeklyTargets`, project the chronic EWMA forward over planned weekly loads and
cap any week at chronic × (1 + N/42), converting Apex's CTL-ramp ceiling into
TMW's own load scale.

**2. Form-gated start and fatigue escalation thresholds.**
Apex suppresses week-1 ramp when TSB < −15 (`velo-block-planner.js:354,375`) and
its post-ride review eases the next key session at TSB < −25, swaps it for
recovery below −32 (`:663-676`). TMW's `readiness` is built entirely from
subjective feedback (`state.js:179-186`); the computed form balance never gates
anything. **Suggestion:** use `formBalance` to zero the week-1 ramp (a smaller
`lowDataRamp`-style factor) and add a `formBalance < −25` branch to
`adaptPlan`'s `dose()`.

**3. Recovery weeks keep a short touch of intensity.**
Apex recovery/test weeks run ~45-55% of the last build week (`:378`) but keep one
short hard session capped at 50 min (`:273,299`), matching the "cut volume, keep
intensity" evidence TMW itself cites for tapers (`domain.js:15`). TMW's recovery
phase forces *every* session to family `recovery` (`planner.js:452`, factor 0.7
at `domain.js:13`) — intensity drops to zero. **Suggestion:** in recovery weeks
allow one hard session at a capped duration (e.g. ≤40 min), mirroring the
existing `baseQualityHardSessionsPerWeek` mechanism.

**4. No hard session the day after the long ride.**
Apex forbids it (`velo-block-planner.js:227`). TMW prevents long-after-hard
(`planner.js:447`) but not the reverse; since `durability` is `hard: false`
(`workouts.js:19`), a threshold session can follow a long ride. **Suggestion:**
add `!afterLong` to the `canHard` condition plus a `validatePlan` error,
symmetric to the existing Frandsen rule.

**5. Heavy leg-strength interaction.**
Apex detects heavy squat/deadlift days and turns the next key ride into
endurance (`velo-block-planner.js:100,616-651`). TMW already stores other-sport
activities and lets their feedback inform caution (`state.js:160`) but strength
is advice-only (`planner.js:557,738`). **Suggestion:** in `adaptPlan`, treat a
recorded strength activity with high load within 24-48h before a hard workout
like a `caution` day for that one session.

**6. Missed key session → relocate-or-explain.**
Apex moves a missed key session to a free easy day honoring 48h spacing, or
explicitly says "no safe day left — do not squeeze it in" (`:692-718`). TMW's
`missed` trigger just applies a flat 0.85 reduction over 7 days
(`adaptation.js:255`) and regenerates; nothing relocates or warns against
cramming. **Suggestion:** add a relocation candidate to the microcycle review
(find an easy future slot ≥ `minimumHardSeparationDays` from other hard work).

**7. Deterministic interval diagnosis from raw samples.**
Apex computes per-step execution %, cadence fade (first-vs-last third), HR drift
(`velo-insight.js:215-249`), a plain-language breakdown (`:252-264`) and
per-effort HR recovery with repeat-slowing detection (`:117-156`). TMW shows
compliance/decoupling only when imported from Intervals.icu
(`models/intervals-data.js:20,39`); its own analysis stops at whole-ride
fade/decoupling (`state.js:146-152`) and the binary `intervalsVerified`
(`adaptation.js:89`). **Suggestion:** a pure `analysis/interval-breakdown.js`
over TMW's 1 Hz streams would make the coach's interval evidence rider-visible.

## TMW equal or better — do not copy

- **Safety validation:** TMW's `validatePlan` *throws* on hard-session spacing,
  weekly caps, session spike limits (1.1×/1.25×, `domain.js:100`), hard-time
  share (`planner.js:603` etc.); Apex has no equivalent validator.
- **PMC constants:** equivalent — Apex `K=exp(−1/6)` weekly = 42-day CTL
  (`velo-block-planner.js:69`) vs TMW daily 42/7 EWMA (`domain.js:12`); TMW
  additionally bridges calendar gaps (`load-chart.js:26-31`) and keeps one load
  scale per snapshot (`state.js:190`), which Apex's TSS-only model lacks.
- **Progression gating:** TMW requires verified interval execution before
  progression (`adaptation.js:89-109`) — strictly better than Apex's TSB-based
  "push".
- **Taper:** TMW's priority-based, progressively deepening exponential taper
  (`planner.js:22-27,285-287`, Bosquet-cited) is more nuanced than Apex's fixed
  0.6 test week.
