/*
 * Pure step-target rules: power fractions become watts through the injected
 * FTP conversion, a session bias scales them, slope drives simulation mode,
 * power without slope drives ERG mode, and absent targets clear the previous
 * step's leftovers instead of leaking them.
 */

import { stepTargets } from '../../src/workouts/target.js';
import { models } from '../../src/models/models.js';

global.console = {
    log: jest.fn(),
    error: console.error,
    warn: console.warn,
};

// The app's own conversion: fractions below nine multiply by FTP, larger values are watts.
const toAbsolute = (fraction, ftp) => models.ftp.toAbsolute(fraction, ftp);

describe('stepTargets', () => {
    test.each([
        {name: 'steady ERG fraction', step: {power: 0.85}, expected: {powerTarget: 170, mode: 'erg'}},
        {name: 'zero bias keeps the prescribed watts', step: {power: 0.85}, bias: 0,  expected: {powerTarget: 170, mode: 'erg'}},
        {name: 'positive bias scales up', step: {power: 0.85}, bias: 10, expected: {powerTarget: 187, mode: 'erg'}},
        {name: 'negative bias scales down', step: {power: 0.85}, bias: -5, expected: {powerTarget: 162, mode: 'erg'}},
        {name: 'an absolute-watt power value passes through', step: {power: 240}, expected: {powerTarget: 240, mode: 'erg'}},
        {name: 'slope alone drives simulation with no watts', step: {slope: 4.2}, expected: {powerTarget: 0, mode: 'sim'}},
        {name: 'slope wins over power for the mode', step: {power: 0.85, slope: -2.5}, expected: {powerTarget: 170, mode: 'sim'}},
        {name: 'cadence and distance pass through', step: {power: 0.85, cadence: 95, distance: 1000},
            expected: {powerTarget: 170, mode: 'erg'}},
    ])('$name', ({step, bias, expected}) => {
        const targets = stepTargets(step, {ftp: 200, bias, toAbsolute});

        expect(targets.powerTarget).toBe(expected.powerTarget);
        expect(targets.mode).toBe(expected.mode);
    });

    test('a step without cadence clears the previous target to zero', () => {
        expect(stepTargets({power: 0.85}, {ftp: 200, toAbsolute}).cadenceTarget).toBe(0);
        expect(stepTargets({power: 0.85, cadence: 90}, {ftp: 200, toAbsolute}).cadenceTarget).toBe(90);
    });

    test('a step without power clears the previous watts and asks for no mode change', () => {
        const targets = stepTargets({slope: 2}, {ftp: 200, toAbsolute});

        expect(targets.powerTarget).toBe(0);
        expect(targets.mode).toBe('sim');
    });

    test('a step with only cadence keeps the current trainer mode', () => {
        const targets = stepTargets({cadence: 95}, {ftp: 200, toAbsolute});

        expect(targets).toEqual({
            powerTarget: 0,
            slopeTarget: undefined,
            cadenceTarget: 95,
            distanceTarget: undefined,
            mode: null,
        });
    });

    test('slope and distance stay undefined when the step sets none', () => {
        const targets = stepTargets({power: 0.85}, {ftp: 200, toAbsolute});

        expect(targets.slopeTarget).toBeUndefined();
        expect(targets.distanceTarget).toBeUndefined();
    });

    test('an untrimmed bias input falls back to no scaling', () => {
        expect(stepTargets({power: 0.85}, {ftp: 200, bias: undefined, toAbsolute}).powerTarget).toBe(170);
        expect(stepTargets({power: 0.85}, {ftp: 200, bias: Number.NaN, toAbsolute}).powerTarget).toBe(170);
    });

    test('the fallback conversion multiplies the fraction by FTP', () => {
        expect(stepTargets({power: 0.5}, {ftp: 200}).powerTarget).toBe(100);
    });
});
