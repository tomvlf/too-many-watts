/*
 * Pure countdown-beep decisions for the ride watch, kept separate from src/watch.js so they
 * can be tested without instantiating the ride engine. The watch announces 'count' beeps for
 * the last three seconds of a step and an 'end' tone when the step change actually happens;
 * sound.js turns those decisions into tones.
 */

/**
 * Decide the countdown cue for one advanced second of workout playback. A step change that
 * will not happen (unsupported interval shapes) gets no end tone, seconds outside the final
 * countdown stay silent, and missing step times decide nothing rather than beeping.
 */
export function countdownBeep({workoutStarted, stepTime, stepChange = false}) {
    if(!workoutStarted || !Number.isFinite(stepTime)) return null;
    if(stepChange) return 'end';
    if(stepTime > 0 && stepTime <= 3) return 'count';
    return null;
}
