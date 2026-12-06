/*
 * Direct tests for the GATT service wrapper: spec-driven characteristic
 * discovery, the parser composed onto the notify callback, and graceful
 * handling of duplicate or missing discovered entries. A fake service stands
 * in for the browser API; no hardware is involved.
 */

import { Service, serviceToString, gattListToObject } from '../../src/ble/service.js';
import { uuids } from '../../src/ble/web-ble.js';
import { FakeGattService, FakeCharacteristic } from './fake-bluetooth.js';

global.console = {
    log: jest.fn(),
    error: jest.fn(),
    warn: jest.fn(),
};

// One measurement characteristic plus its spec entry, the common shape of the
// services under test.
function measurementSetup({parser, callback} = {}) {
    const measurement = FakeCharacteristic({uuid: uuids.indoorBikeData});
    const service = FakeGattService({
        uuid: uuids.fitnessMachine,
        characteristics: [measurement],
    });

    const spec = {
        measurement: {
            uuid: uuids.indoorBikeData,
            notify: {callback, parser},
        },
    };

    return {measurement, service, spec};
}

describe('Service', () => {

    test('setup discovers the characteristics named in the spec', async () => {
        const {measurement, service, spec} = measurementSetup({callback: jest.fn()});
        const wrapped = Service({service, spec});

        const res = await wrapped.setup();

        expect(res).toBe(true);
        expect(wrapped.isStarted()).toBe(true);
        expect(measurement.notifying).toBe(true);
        expect(wrapped.characteristics.measurement).toBeDefined();
    });

    test('the notify parser decodes before the callback sees the message', async () => {
        const callback = jest.fn();
        const parser = {
            decode: (dataview) => ({power: dataview.getUint8(1) * 10}),
        };
        const {measurement, service, spec} = measurementSetup({callback, parser});
        const wrapped = Service({service, spec});

        await wrapped.setup();
        measurement.notify([0x00, 20]);

        expect(callback).toHaveBeenCalledWith({power: 200});
    });

    test('a spec entry without a callback still receives decoded values', async () => {
        // No application callback is supplied: the composed handler must still
        // decode without breaking the notification stream.
        const parser = {decode: () => ({power: 100})};
        const {measurement, service, spec} = measurementSetup({parser});
        const wrapped = Service({service, spec});

        const res = await wrapped.setup();
        measurement.notify([0x00]);

        expect(res).toBe(true);
        expect(global.console.error).not.toHaveBeenCalled();
    });

    test('a spec entry without notify starts no notifications', async () => {
        const control = FakeCharacteristic({uuid: uuids.fitnessMachineControlPoint});
        const service = FakeGattService({
            uuid: uuids.fitnessMachine,
            characteristics: [control],
        });
        const spec = {
            control: {uuid: uuids.fitnessMachineControlPoint},
        };
        const wrapped = Service({service, spec});

        const res = await wrapped.setup();

        expect(res).toBe(true);
        expect(control.notifying).toBe(false);
        expect(wrapped.characteristics.control).toBeDefined();
    });

    test('a spec characteristic the device does not have fails setup gracefully', async () => {
        const service = FakeGattService({
            uuid: uuids.fitnessMachine,
            characteristics: [FakeCharacteristic({uuid: uuids.indoorBikeData})],
        });
        const spec = {
            control: {uuid: uuids.fitnessMachineControlPoint},
        };
        const wrapped = Service({service, spec});

        const res = await wrapped.setup();

        expect(res).toBe(false);
        expect(wrapped.isStarted()).toBe(false);
    });

    test('stop ends notifications on every configured characteristic', async () => {
        const measurement = FakeCharacteristic({uuid: uuids.indoorBikeData});
        const control = FakeCharacteristic({uuid: uuids.fitnessMachineControlPoint});
        const service = FakeGattService({
            uuid: uuids.fitnessMachine,
            characteristics: [measurement, control],
        });
        const spec = {
            measurement: {uuid: uuids.indoorBikeData, notify: {callback: jest.fn()}},
            control: {uuid: uuids.fitnessMachineControlPoint, notify: {callback: jest.fn()}},
        };
        const wrapped = Service({service, spec});

        await wrapped.setup();
        expect(measurement.notifying).toBe(true);
        expect(control.notifying).toBe(true);

        await wrapped.stop();

        expect(measurement.notifying).toBe(false);
        expect(control.notifying).toBe(false);
        expect(wrapped.isStarted()).toBe(false);
    });

    test('duplicate discovered characteristics keep only the last one', async () => {
        // A duplicated UUID in the discovery list must not break startup; the
        // index keeps the later entry, like the service-level reducer.
        const first = FakeCharacteristic({uuid: uuids.indoorBikeData});
        const last = FakeCharacteristic({uuid: uuids.indoorBikeData});
        const service = FakeGattService({
            uuid: uuids.fitnessMachine,
            characteristics: [first, last],
        });
        const callback = jest.fn();
        const spec = {
            measurement: {uuid: uuids.indoorBikeData, notify: {callback, parser: {decode: (x) => x}}},
        };
        const wrapped = Service({service, spec});

        const res = await wrapped.setup();

        expect(res).toBe(true);
        expect(first.notifying).toBe(false);
        expect(last.notifying).toBe(true);

        last.notify([0x07]);
        expect(callback).toHaveBeenCalledTimes(1);
    });
});

describe('gattListToObject', () => {
    test('indexes a discovery list by UUID', () => {
        const a = {uuid: 'a'};
        const b = {uuid: 'b'};

        expect(gattListToObject([a, b])).toEqual({a, b});
    });

    test('a duplicate service UUID replaces the earlier entry', () => {
        const stale = {uuid: 'a', stale: true};
        const fresh = {uuid: 'a', stale: false};

        expect(gattListToObject([stale, fresh])).toEqual({a: fresh});
    });
});

describe('serviceToString', () => {
    test('names a known service UUID', () => {
        const service = {uuid: uuids.heartRate};

        expect(serviceToString(service)).toContain('heartRate');
    });

    test('labels an unknown service UUID', () => {
        const service = {uuid: '0000ffff-0000-1000-8000-00805f9b34fb'};

        expect(serviceToString(service)).toContain('unknown');
    });
});
