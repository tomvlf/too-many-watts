/*
 * Guided FTP-test rules: which workouts count as guided tests, when a ramp test
 * ends itself, and the result each test kind produces from a recorded ride.
 */

import {
    ftpTestKind,
    RampFailureDetector,
    analyzeFtpTest,
    RAMP_WINDOW,
    TWENTY_MIN_WINDOW,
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
