/**
 * Run-trainer movement tests: run workouts have no trainer power, so auto start/pause/resume must
 * follow the speed sensor (footpod or treadmill) instead of pedal power. The movement choice is a
 * pure function because watch.js itself constructs a Web Worker at module load and cannot be
 * imported by the test runner on this base.
 */
import { evaluatePedalState, movementReading, AUTO_PAUSE_SECONDS } from '../../src/activity/pedal.js';
import { isRunWorkout } from '../../src/coaching/running.js';

test('isRunWorkout reads the ZWO sportType and defaults to bike', () => {
    expect(isRunWorkout({meta: {sportType: 'run'}})).toBe(true);
    expect(isRunWorkout({meta: {sportType: 'bike'}})).toBe(false);
    expect(isRunWorkout({meta: {}})).toBe(false);
    expect(isRunWorkout(null)).toBe(false);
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
