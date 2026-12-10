/*
 * Per-family progression calibration from history: starts for a new athlete and for
 * fitness, full steps for the first sessions of a family, moves toward the
 * difficulty actually ridden, failures lower the level, and untrained families
 * decay toward their starting level.
 */

import {
    progressionLevels,
    startLevel,
    STEP,
    CALIBRATION_SESSIONS,
} from '../../src/coaching/type-levels.js';

global.console = {
    log: jest.fn(),
    error: console.error,
    warn: console.warn,
};

const day = (n) => `2026-03-${String(n).padStart(2, '0')}`;
const session = (family, difficulty, n, extra = {}) =>
    ({day: day(n), family, difficulty, seconds: 3600, ...extra});

describe('startLevel', () => {
    test('a new athlete starts by family intensity', () => {
        expect(startLevel('recovery', 0)).toBe(5);
        expect(startLevel('endurance', 0)).toBe(5);
        expect(startLevel('durability', 0)).toBe(4);
        expect(startLevel('threshold', 0)).toBe(3);
        expect(startLevel('sprint', 0)).toBe(3);
    });

    test('fitness lifts every start by up to three levels', () => {
        expect(startLevel('threshold', 45)).toBeCloseTo(4);
        expect(startLevel('threshold', 75)).toBeCloseTo(6);
        expect(startLevel('threshold', 100)).toBeCloseTo(6); // capped
    });
});

describe('progressionLevels', () => {
    test('every family gets a level, untrained ones at their start', () => {
        const levels = progressionLevels([], {asOf: day(1)});

        expect(Object.keys(levels)).toEqual(
            ['endurance', 'recovery', 'threshold', 'aerobic', 'sprint', 'durability']);
        expect(levels.recovery).toBe(5);
        expect(levels.threshold).toBe(3);
    });

    test('the first sessions of a family calibrate all the way to the difficulty ridden', () => {
        // A session without feedback carries the +0.1 drift toward the difficulty ridden.
        const levels = progressionLevels([
            session('threshold', 7, 1),
        ], {asOf: day(2)});

        expect(levels.threshold).toBeCloseTo(7.1, 1);
    });

    test('after calibration the level moves a fraction toward the difficulty', () => {
        const sessions = Array.from({length: CALIBRATION_SESSIONS + 1}, (_, i) =>
            session('threshold', 7, i + 1));
        const afterCalibration = progressionLevels(sessions, {asOf: day(10)});
        expect(afterCalibration.threshold).toBeCloseTo(7.1, 1);

        // One more session at difficulty 10 moves the level only STEP of the way from 7.1.
        const after = progressionLevels([...sessions, session('threshold', 10, 10)], {asOf: day(11)});
        expect(after.threshold).toBeCloseTo(7.1 + (10.1 - 7.1) * STEP, 1);
    });

    test('a failed session lowers the level, more when it was within reach', () => {
        const near = progressionLevels([
            session('threshold', 7, 1),
            session('threshold', 7, 2, {failed: true}),  // difficulty 7 <= level 7
        ], {asOf: day(3)});
        expect(near.threshold).toBeCloseTo(6.6, 1);

        const far = progressionLevels([
            session('threshold', 7, 1),
            session('threshold', 9, 2, {failed: true}),  // difficulty 9 > level 7
        ], {asOf: day(3)});
        expect(far.threshold).toBeCloseTo(6.8, 1);
    });

    test('sessions without difficulty or duration are skipped', () => {
        const levels = progressionLevels([
            {day: day(1), family: 'threshold', difficulty: 8, seconds: 0},
            {day: day(2), family: 'threshold', seconds: 3600},
            {day: day(3), family: 'made-up', difficulty: 9, seconds: 3600},
        ], {asOf: day(4)});

        expect(levels.threshold).toBe(3);
        expect(levels.madeUp).toBeUndefined();
    });

    test('feedback adjusts the target: easy moves up, hard moves the level down only on failure', () => {
        const easy = progressionLevels([session('threshold', 7, 1, {feedback: 'easy'})], {asOf: day(2)});
        expect(easy.threshold).toBeCloseTo(8, 1);   // 7 + easy bonus 1

        const right = progressionLevels([session('threshold', 7, 1, {feedback: 'right'})], {asOf: day(2)});
        expect(right.threshold).toBeCloseTo(7.2, 1);

        const hard = progressionLevels([session('threshold', 7, 1, {feedback: 'hard'})], {asOf: day(2)});
        // The first session of a family starts from level 3: a hard 7 lands at 7 minus the penalty.
        expect(hard.threshold).toBeCloseTo(6.8, 1);
    });

    test('an easy session near the level counts from the level, not the pick', () => {
        // Level 7 after calibration; an easy session at difficulty 7 moves toward 8, not sideways.
        const sessions = Array.from({length: CALIBRATION_SESSIONS + 1}, (_, i) =>
            session('threshold', 7, i + 1));
        const after = progressionLevels(
            [...sessions, session('threshold', 7, 10, {feedback: 'easy'})], {asOf: day(11)});

        expect(after.threshold).toBeCloseTo(7.1 + 1 * STEP, 1);
    });

    test('a family untrained for long decays toward its start, never below it', () => {
        const levels = progressionLevels([
            session('threshold', 8, 1),           // calibrated to 8 on 03-01
        ], {asOf: '2026-04-20'});                  // 50 days later: 36 idle days after grace

        // 36 idle days x 0.02 = 0.72 decay from 8.1, still above the start of 3.
        expect(levels.threshold).toBeCloseTo(7.4, 1);

        const longBreak = progressionLevels([session('threshold', 8, 1)], {asOf: '2026-09-01'});
        // The decay caps at 2 levels, and never below the starting level.
        expect(longBreak.threshold).toBeCloseTo(6.1, 1);
    });

    test('the level never exceeds ten', () => {
        const levels = progressionLevels([
            session('sprint', 10, 1, {feedback: 'easy'}),
        ], {asOf: day(2)});

        expect(levels.sprint).toBe(10);
    });

    test('running families calibrate separately from cycling', () => {
        const levels = progressionLevels([
            {day: day(1), family: 'threshold', difficulty: 8, seconds: 3600},
        ], {asOf: day(2), sport: 'running'});

        expect(levels.threshold).toBeCloseTo(8.1, 1);
    });
});
