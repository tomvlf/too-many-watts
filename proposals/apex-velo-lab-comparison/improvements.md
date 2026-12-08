# Apex Velo Lab comparison — adoption list

Synthesis of the four reviewer reports in `reports/`. Every item was verified
against TMW's source at master (2026-12-08). Ordered by expected rider value
divided by implementation risk.

## Priority 1 — live TMW defects the comparison surfaced

1. **Editor ramp bug** (`reports/workouts.md`): `src/views/editor.js:268-286`
   `toRamp` still has the ramp-step truncation that `zwo.js` already fixed
   (`rampStepDurations`), plus an unguarded `stepsCount - 1` divisor (NaN power
   at ≤10 s ramps, empty `steps` crash in `watch.js:245`). Fix: reuse
   `rampStepDurations`, add the `Math.max(1, ...)` guard, add a bike-mode
   editor ramp test.
2. **FIT compressed-timestamp records** (`reports/storage-analysis.md`):
   `src/fit/record-header.js:19-20` does not support compressed headers, so
   `fitjs.decode` misparses Garmin FIT files that use them (common in Strava
   archives). Port Apex's ~10-line branch (`js/velo-importer.js:388`).
3. **Power-curve null poisoning** (`reports/storage-analysis.md`):
   `src/analysis/best-efforts.js:30-38` returns null for an entire activity if
   any sample is non-finite, and `strava-file.js` null-fills gaps by design, so
   gapped imports vanish from the power curve. Hold across ≤10 s gaps like Apex
   (`velo-metrics.js:99`), reset windows at pauses.

## Priority 2 — high-value, self-contained features

4. **Automatic verified backups in IndexedDB**
   (`reports/storage-analysis.md` #1): debounced post-save + daily snapshots,
   gzip + SHA-256 checksum, verify-on-read, day/week/month retention,
   preview-before-restore and a before-restore snapshot. Fully in-browser
   (CompressionStream + crypto.subtle). The single biggest UX gap this
   comparison exposed.
5. **ERG control-loss recovery and keep-alive** (`reports/ble-erg.md` A3/A4):
   throttled re-request loop on repeated 0x05 refusals, and re-send of current
   mode/target on reconnect from `onConnected` (TMW currently relies on trainer
   firmware retaining targets across a mid-ride reconnect).
6. **Ramp test auto-extension** (`reports/workouts.md` #1): append the next
   escalated step when a ramp-test script runs out instead of ending the test;
   TMW already has `RampFailureDetector` for the other end.
7. **CTL-based weekly ramp cap** (`reports/coach-planning.md` #1): project the
   chronic EWMA forward and cap weekly load growth in absolute CTL units
   (Apex caps at 8 CTL/week) instead of a flat 5% of the previous week.
8. **Form-gated planning** (`reports/coach-planning.md` #2): use the already
   computed `formBalance` to gate the week-1 ramp and to ease key sessions at
   high negative form, instead of subjective readiness only.

## Priority 3 — worthwhile, medium effort

9. **Bounded reconnect with a failed state** (`reports/ble-erg.md` A5): attempt
   cap and rider-visible failure on `Reconnector` (currently retries forever,
   logging only).
10. **Editor input clamping** (`reports/workouts.md` #2): port zwo's
    `boundedNumber` into the editor codecs; reject or clamp out-of-range
    durations/powers instead of shipping them.
11. **MMP curve caching** (`reports/storage-analysis.md` #4): compute
    per-activity best efforts once at save/import, merge envelopes in
    `progress-analysis.js` instead of re-scanning every stream per render.
12. **FTP estimate quality gating** (`reports/storage-analysis.md` #5): gate
    `estimateFtp` on effort coverage/plausibility before showing 0.95 × 20-min;
    optionally add the 2-parameter CP fit.
13. **Recovery weeks keep one short hard session**
    (`reports/coach-planning.md` #3), **no hard session the day after the long
    ride** (#4), **strength-activity caution** (#5), **missed key session
    relocation** (#6).
14. **Ride checkpoint cadence** (`reports/storage-analysis.md` #6): 5-10 s
    cadence with `putChecked` and a visible warning instead of a swallowed
    60 s-interval `idb.put`.
15. **Interval diagnosis module** (`reports/coach-planning.md` #7): pure
    per-step execution/cadence-fade/HR-drift breakdown over TMW's 1 Hz streams
    to feed the coach's interval evidence.

## Deferred / watch

- **Closed-loop ERG governor and PowerMatch** (`reports/ble-erg.md` A1/A2):
  valuable but a behavioral redesign of the ERG path; revisit when TMW supports
  dual power sources. Adopt the anti-stall "never deepen a stall" rule from
  the start.
- **LLM coach layer**: architecturally excluded (browser-only constraint,
  keys must never reach the client); the deterministic engine stays.

## Explicitly not copying

- Apex's write serialization (TMW's `FtmsCommandQueue` with reply correlation
  is strictly stronger).
- Apex's parser containment (TMW's try/catch boundaries and fuzzed decoders
  are stronger).
- Apex's tick-counting clock (TMW's wall-clock replay is correct across sleep).
- Apex's flat workout list (TMW's repeats/ramps/Sim model is richer).
- Apex's operationId replay machinery (solves a server problem TMW does not have).
