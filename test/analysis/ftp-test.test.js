/*
 * Guided FTP-test rules: which workouts count as guided tests, when a ramp test
 * ends itself, the result each test kind produces from a recorded ride, and the
 * escalation a ramp follows once its scripted steps have run out.
 */

import {
    ftpTestKind,
    RampFailureDetector,
    analyzeFtpTest,
    nextRampStep,
    RAMP_WINDOW,
    TWENTY_MIN_WINDOW,
    RAMP_FALLBACK_POWER,
    RAMP_FALLBACK_STEP_SECONDS,
    RAMP_MAX_POWER,
    EIGHT_MIN_WINDOW,
} from '../../src/analysis/ftp-test.js';

global.console = {
    log: jest.fn(),
    error: console.error,
    warn: console.warn,
};

describe('ftpTestKind', () => {
    test.each([
        ['Ramp Test', 'ramp'],
        ['Ramp Test Lite', 'ramp-lite'],
        ['Ramp Lite', 'ramp-lite'],
        ['20 Minute FTP Test', 'twenty'],
        ['20-Minute FTP Test', 'twenty'],
        ['20 minute ftp test', 'twenty'],
        ['8 Minute FTP Test', 'eight'],
        ['8-Minute FTP Test', 'eight'],
        ['8 minute ftp test', 'eight'],
    ])('%s is a guided %s test', (name, kind) => {
        expect(ftpTestKind({name})).toBe(kind);
    });

    test('any other workout rides without a detector', () => {
        expect(ftpTestKind({name: 'Sweet Spot 2x20'})).toBeNull();
        expect(ftpTestKind({name: ''})).toBeNull();
        expect(ftpTestKind(undefined)).toBeNull();
    });
});

describe('RampFailureDetector', () => {
    test('power below 80% of the target for ten seconds fails the test', () => {
        const detector = RampFailureDetector();

        for(let i = 0; i < 9; i++) {
            expect(detector.sample({power: 100, powerTarget: 200, cadence: 90})).toBe(false);
        }
        expect(detector.sample({power: 100, powerTarget: 200, cadence: 90})).toBe(true);
    });

    test('holding the target never fails, and a single good second resets the count', () => {
        const detector = RampFailureDetector();

        for(let i = 0; i < 9; i++) detector.sample({power: 100, powerTarget: 200, cadence: 90});
        expect(detector.sample({power: 200, powerTarget: 200, cadence: 90})).toBe(false);
        expect(detector.sample({power: 100, powerTarget: 200, cadence: 90})).toBe(false);
    });

    test('cadence below 40 rpm for five seconds fails the test', () => {
        const detector = RampFailureDetector();

        for(let i = 0; i < 4; i++) {
            expect(detector.sample({power: 200, powerTarget: 200, cadence: 30})).toBe(false);
        }
        expect(detector.sample({power: 200, powerTarget: 200, cadence: 30})).toBe(true);
    });

    test('missing cadence neither fails nor resets the count', () => {
        const detector = RampFailureDetector();

        for(let i = 0; i < 4; i++) detector.sample({power: 200, powerTarget: 200, cadence: 30});
        // A strap dropout must not end the test, and must not prove pedalling either.
        expect(detector.sample({power: 200, powerTarget: 200, cadence: null})).toBe(false);
        expect(detector.sample({power: 200, powerTarget: 200, cadence: 30})).toBe(true);
    });

    test('missing power never fails the test on its own', () => {
        const detector = RampFailureDetector();

        for(let i = 0; i < 30; i++) {
            expect(detector.sample({power: null, powerTarget: 200, cadence: 90})).toBe(false);
        }
    });

    test('a zero target never counts as a power failure', () => {
        const detector = RampFailureDetector();

        for(let i = 0; i < 30; i++) {
            expect(detector.sample({power: 0, powerTarget: 0, cadence: 90})).toBe(false);
        }
    });
});

describe('analyzeFtpTest', () => {
    const records = (powers) => powers.map(power => ({power}));

    test('a ramp result is 75% of the best rolling minute', () => {
        // 40 warmup seconds at 100 W, then a minute at 300 W: the best minute averages 300 W.
        const powers = Array(RAMP_WINDOW + 40).fill(0).map((_, i) => i < 40 ? 100 : 300);
        const result = analyzeFtpTest('ramp', records(powers));

        expect(result).toEqual({ftp: Math.round(300 * 0.75), share: 0.75, window: RAMP_WINDOW});
    });

    test('a twenty-minute result is 95% of the best rolling 20 minutes', () => {
        const powers = Array(TWENTY_MIN_WINDOW + 60).fill(0).map((_, i) => i < 60 ? 100 : 250);
        const result = analyzeFtpTest('twenty', records(powers));

        expect(result.ftp).toBe(Math.round(250 * 0.95));
        expect(result.window).toBe(TWENTY_MIN_WINDOW);
    });

    test('a ramp-lite result matches the ramp rule: 75% of the best rolling minute', () => {
        const powers = Array(RAMP_WINDOW + 40).fill(0).map((_, i) => i < 40 ? 60 : 240);
        const result = analyzeFtpTest('ramp-lite', records(powers));

        expect(result).toEqual({ftp: Math.round(240 * 0.75), share: 0.75, window: RAMP_WINDOW});
    });

    test('an eight-minute result is 90% of the best rolling 8 minutes', () => {
        // Two all-out efforts at 300 W and 280 W: the better effort sets the result.
        const powers = Array(3 * EIGHT_MIN_WINDOW).fill(0).map((_, i) =>
            i < EIGHT_MIN_WINDOW ? 300 : i < 2 * EIGHT_MIN_WINDOW ? 150 : 280);
        const result = analyzeFtpTest('eight', records(powers));

        expect(result).toEqual({ftp: Math.round(300 * 0.90), share: 0.90, window: EIGHT_MIN_WINDOW});
    });

    test('an unknown test kind produces no result rather than a wrong share', () => {
        expect(analyzeFtpTest('sprint', records(Array(600).fill(300)))).toBeNull();
    });

    test('samples without power are skipped rather than counted as zero watts', () => {
        // Dropping the null leaves 59 valid samples: no full valid window, no fabricated zero average.
        expect(analyzeFtpTest('ramp', records(Array(RAMP_WINDOW).fill(300).map((p, i) => i === 10 ? null : p))))
            .toBeNull();
        // Enough valid samples around the dropout still find the true best minute.
        const powers = Array(RAMP_WINDOW + 20).fill(300);
        powers[10] = null;
        expect(analyzeFtpTest('ramp', records(powers)).ftp).toBe(Math.round(300 * 0.75));
    });

    test('too few samples produce no result', () => {
        expect(analyzeFtpTest('ramp', records(Array(RAMP_WINDOW - 1).fill(300)))).toBeNull();
        expect(analyzeFtpTest('twenty', records(Array(60).fill(300)))).toBeNull();
        expect(analyzeFtpTest('ramp', null)).toBeNull();
    });
});

describe('nextRampStep', () => {
    // One interval per scripted step, matching the built-in ramp test's ZWO shape.
    const ramp = (powers, duration = 60) =>
        powers.map(power => ({duration, steps: [{duration, power}]}));

    test('escalates by the scripted progression and keeps the scripted step length', () => {
        // The built-in ramp test climbs +0.06 FTP per 60 s step; its tail is 1.90, 1.96, 2.02.
        expect(nextRampStep(ramp([0.46, 1.9, 1.96, 2.02]), {ftp: 250}))
            .toEqual({duration: 60, power: 2.08});
    });

    test('reads the progression across steps inside the final interval', () => {
        const intervals = [{duration: 120, steps: [{duration: 60, power: 1.0}, {duration: 60, power: 1.06}]}];
        expect(nextRampStep(intervals, {ftp: 250})).toEqual({duration: 60, power: 1.12});
    });

    test('falls back to +7% FTP when the plan has no rising progression', () => {
        // A single powered step carries no delta to follow: 1.2 + RAMP_FALLBACK_POWER.
        expect(nextRampStep(ramp([1.2]), {ftp: 250}))
            .toEqual({duration: 60, power: 1.27});
        // A falling tail does not escalate downwards: 1.1 + RAMP_FALLBACK_POWER.
        expect(nextRampStep(ramp([1.2, 1.1]), {ftp: 250}))
            .toEqual({duration: 60, power: 1.17});
    });

    test('falls back to a 60 s step when the final step carries no duration', () => {
        const intervals = [{duration: 60, steps: [{duration: 60, power: 1.0}, {power: 1.06}]}];
        expect(nextRampStep(intervals, {ftp: 250}))
            .toEqual({duration: RAMP_FALLBACK_STEP_SECONDS, power: 1.12});
    });

    test('rounds the escalated target to the plan two-decimal precision', () => {
        expect(nextRampStep(ramp([1.111, 1.222]), {ftp: 250})).toEqual({duration: 60, power: 1.33});
    });

    test('the trainer power cap ends the ramp instead of clamping it', () => {
        const ftp = 250;
        // At the cap exactly, the step still plays: 250 W * 8.0 = RAMP_MAX_POWER.
        expect(ftp * 8.0).toBe(RAMP_MAX_POWER);
        expect(nextRampStep(ramp([7.88, 7.94]), {ftp})).toEqual({duration: 60, power: 8.0});
        // One progression further crosses the cap, so the ramp is over.
        expect(nextRampStep(ramp([7.94, 8.0]), {ftp})).toBeNull();
    });

    test('the cap follows the biased ERG target the trainer would actually hold', () => {
        // 250 W * 6.0 = 1500 W is below the cap, but a +50% session bias commands 2250 W.
        expect(nextRampStep(ramp([5.88, 5.94]), {ftp: 250})).toEqual({duration: 60, power: 6.0});
        expect(nextRampStep(ramp([5.88, 5.94]), {ftp: 250, bias: 50})).toBeNull();
    });

    test('a ramp without an FTP or a final power target cannot escalate', () => {
        expect(nextRampStep(ramp([1.2]), {ftp: null})).toBeNull();
        expect(nextRampStep(ramp([1.2]), {})).toBeNull();
        // The final step must be the power target the ramp escalates from.
        expect(nextRampStep([{duration: 60, steps: [{duration: 60, power: 1.2}, {duration: 60}]}], {ftp: 250})).toBeNull();
        expect(nextRampStep([], {ftp: 250})).toBeNull();
        expect(nextRampStep(null, {ftp: 250})).toBeNull();
    });
});
