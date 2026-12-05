/**
 * Countdown cue decisions for the ride watch: the last three seconds of a step get a count
 * beep, the actual step change gets the end tone, and everything else stays silent. These are
 * pure decisions; sound.js turns them into tones and no watch instance is needed here.
 */

/** @jest-environment node */
import { countdownBeep } from '../../src/countdown.js';

test('counts the last three seconds before a step change', () => {
    expect(countdownBeep({workoutStarted: true, stepTime: 6})).toBe(null);
    expect(countdownBeep({workoutStarted: true, stepTime: 5})).toBe(null);
    expect(countdownBeep({workoutStarted: true, stepTime: 3})).toBe('count');
    expect(countdownBeep({workoutStarted: true, stepTime: 2})).toBe('count');
    expect(countdownBeep({workoutStarted: true, stepTime: 1})).toBe('count');
});

test('the step change itself sounds the end tone', () => {
    expect(countdownBeep({workoutStarted: true, stepTime: 0, stepChange: true})).toBe('end');
    expect(countdownBeep({workoutStarted: true, stepTime: -1, stepChange: true})).toBe('end');
});

test('a step boundary without an actual change stays silent', () => {
    expect(countdownBeep({workoutStarted: true, stepTime: 0})).toBe(null);
    expect(countdownBeep({workoutStarted: true, stepTime: -3})).toBe(null);
});

test('free riding and missing step times never cue', () => {
    expect(countdownBeep({workoutStarted: false, stepTime: 3})).toBe(null);
    expect(countdownBeep({workoutStarted: true, stepTime: undefined})).toBe(null);
    expect(countdownBeep({workoutStarted: true, stepTime: NaN})).toBe(null);
    expect(countdownBeep({workoutStarted: false})).toBe(null);
});
