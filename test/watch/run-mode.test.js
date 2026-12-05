/**
 * Run-trainer movement tests: run workouts have no trainer power, so auto start/pause/resume must
 * follow movement speed (outdoors from GPS) instead of pedal power. The movement choice is a
 * pure function because watch.js itself constructs a Web Worker at module load and cannot be
 * imported by the test runner on this base.
 */
import { evaluatePedalState, movementReading, AUTO_PAUSE_SECONDS } from '../../src/activity/pedal.js';
import { isRunWorkout, runEffortZone } from '../../src/coaching/running.js';

test('isRunWorkout reads the ZWO sportType and defaults to bike', () => {
    expect(isRunWorkout({meta: {sportType: 'run'}})).toBe(true);
    expect(isRunWorkout({meta: {sportType: 'bike'}})).toBe(false);
    expect(isRunWorkout({meta: {}})).toBe(false);
    expect(isRunWorkout(null)).toBe(false);
});

test('runEffortZone names the highest pace guide the prescription reaches', () => {
    expect(runEffortZone(1.0, 300)?.name).toBe('Threshold');
    expect(runEffortZone(0.8, 300)?.name).toBe('Easy');
    expect(runEffortZone(1.15, 300)?.name).toBe('Repetitions');
    expect(runEffortZone(1.2, 300)?.name).toBe('Repetitions');
    expect(runEffortZone(0.72, 300)?.name).toBe('Recovery');
    // Walking sits below the easiest guide; without a threshold pace nothing is named.
    expect(runEffortZone(0.5, 300)).toBe(null);
    expect(runEffortZone(0.9, 0)).toBe(null);
    expect(runEffortZone(undefined, 300)).toBe(null);
});

test('movementReading uses speed for run workouts and power for bike workouts', () => {
    expect(movementReading({runMode: true, power: 0, speed: 3.2})).toBe(1);
    expect(movementReading({runMode: true, power: 200, speed: 0})).toBe(0);
    expect(movementReading({runMode: true, power: 0, speed: 0})).toBe(0);
    expect(movementReading({runMode: false, power: 200, speed: 0})).toBe(200);
    expect(movementReading({runMode: false, power: 0, speed: 8})).toBe(0);
});

test('a run pauses after five idle seconds without speed and resumes on the first positive speed', () => {
    let idle = 0;
    let action = null;
    for(let i = 0; i < AUTO_PAUSE_SECONDS; i++) {
        const next = evaluatePedalState({
            power: movementReading({runMode: true, power: 0, speed: 0}),
            watchStatus: 'started', idleSeconds: idle,
        });
        idle = next.idleSeconds;
        action = next.action;
    }
    expect(action).toBe('pause');

    const resume = evaluatePedalState({
        power: movementReading({runMode: true, power: 0, speed: 3.2}),
        watchStatus: 'paused', idleSeconds: 0,
    });
    expect(resume.action).toBe('resume');
});

test('a bike workout keeps power-based pausing even when speed is present', () => {
    let idle = 0;
    let action = null;
    for(let i = 0; i < AUTO_PAUSE_SECONDS; i++) {
        const next = evaluatePedalState({
            power: movementReading({runMode: false, power: 0, speed: 8}),
            watchStatus: 'started', idleSeconds: idle,
        });
        idle = next.idleSeconds;
        action = next.action;
    }
    expect(action).toBe('pause');
});
