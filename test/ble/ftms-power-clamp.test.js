/*
 * ERG targets stay inside the watt range the trainer advertises: the pure
 * clamp rule, and the FTMS service reading its supported-power-range
 * characteristic during setup and clamping every later power target. A fake
 * trainer stands in for hardware; acceptance still comes from the control-point
 * reply, so these tests are protocol logic, not device proof.
 */

import FTMS from '../../src/ble/ftms/ftms.js';
import { uuids } from '../../src/ble/web-ble.js';
import { supported, clampPower } from '../../src/ble/ftms/supported-ranges.js';
import { FakeGattService, FakeCharacteristic } from './fake-bluetooth.js';

global.console = {
    log: jest.fn(),
    error: console.error,
    warn: console.warn,
};

// A trainer advertising 0-800 W in 1 W steps, like the decode example in
// supported-ranges.js.
const SUITO_RANGE = [0x00, 0x00, 0x20, 0x03, 0x01, 0x00];

function trainerService({range = SUITO_RANGE, failRead = false, withRange = true} = {}) {
    const measurement = FakeCharacteristic({uuid: uuids.indoorBikeData});
    const control = FakeCharacteristic({uuid: uuids.fitnessMachineControlPoint, replyToCommands: true});
    const characteristics = [measurement, control];
    if(withRange) {
        characteristics.push(FakeCharacteristic({
            uuid: uuids.supportedPowerRange,
            value: range,
            failRead,
        }));
    }
    return {
        control,
        gatt: FakeGattService({uuid: uuids.fitnessMachine, characteristics}),
    };
}

async function connectedTrainer(options) {
    const {control, gatt} = trainerService(options);
    const service = FTMS({service: gatt, onData: jest.fn()});
    const ok = await service.setup();
    return {service, control, ok};
}

// The watt target from the last accepted control-point write.
function lastWrittenPower(control) {
    const write = control.writes[control.writes.length - 1];
    expect(write.value[0]).toBe(0x05);
    return write.value[1] + (write.value[2] << 8);
}

describe('clampPower', () => {
    test('a target inside the advertised range is sent unchanged', () => {
        expect(clampPower(250, {min: 0, max: 800, inc: 1})).toBe(250);
    });

    test('a target above the maximum is clamped to it', () => {
        expect(clampPower(2000, {min: 0, max: 800, inc: 1})).toBe(800);
    });

    test('a target below the minimum is clamped to it', () => {
        expect(clampPower(10, {min: 20, max: 800, inc: 5})).toBe(20);
    });

    test('a missing or implausible range leaves the target unchanged', () => {
        expect(clampPower(2000, null)).toBe(2000);
        expect(clampPower(2000, {})).toBe(2000);
        expect(clampPower(2000, {min: 900, max: 800, inc: 1})).toBe(2000);
    });

    test('a non-finite target passes through untouched', () => {
        expect(clampPower(undefined, {min: 0, max: 800, inc: 1})).toBeUndefined();
    });
});

describe('FTMS supported power range', () => {
    test('setup reads the advertised range and clamps later ERG targets', async () => {
        const {service, control, ok} = await connectedTrainer({});

        expect(ok).toBe(true);
        await service.setPowerTarget({power: 2000});
        expect(lastWrittenPower(control)).toBe(800);
        await service.setPowerTarget({power: 250});
        expect(lastWrittenPower(control)).toBe(250);
    });

    test('a trainer without the characteristic sends unclamped targets', async () => {
        const {service, control} = await connectedTrainer({withRange: false});

        await service.setPowerTarget({power: 2000});
        expect(lastWrittenPower(control)).toBe(2000);
    });

    test('a failed read leaves targets unclamped rather than blocking control', async () => {
        const error = jest.spyOn(console, 'error').mockImplementation(() => {});
        try {
            const {service, control, ok} = await connectedTrainer({failRead: true});

            expect(ok).toBe(true);
            await service.setPowerTarget({power: 2000});
            expect(lastWrittenPower(control)).toBe(2000);
            expect(error).toHaveBeenCalledWith(
                expect.stringContaining('supportedPowerRange'),
                expect.any(Error),
            );
        } finally {
            error.mockRestore();
        }
    });
});
