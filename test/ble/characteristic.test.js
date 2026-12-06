/*
 * Direct tests for the Bluetooth characteristic wrapper: notification
 * start/stop with the retry ladder, the block/release command gate with its
 * one-second timeout, the write-method fallback and error containment. A
 * Jest-native fake stands in for the browser API, and fake timers drive the
 * retry waits without real time passing. Hardware behaviour is simulated; no
 * radio is involved.
 */

import { Characteristic } from '../../src/ble/characteristic.js';
import {
    FakeCharacteristic,
    dataView,
} from './fake-bluetooth.js';

global.console = {
    log: jest.fn(),
    error: jest.fn(),
    warn: jest.fn(),
};

// The browser API shape the wrapper relies on, checked once so the module
// tests below can trust the fake's fidelity.
describe('FakeCharacteristic', () => {
    const uuid = '00002ad9-0000-1000-8000-00805f9b34fb';

    test('ignores a duplicate listener registration like the real EventTarget', () => {
        const fake = FakeCharacteristic({uuid});
        const handler = jest.fn();

        fake.addEventListener('characteristicvaluechanged', handler);
        fake.addEventListener('characteristicvaluechanged', handler);

        fake.notify([1, 2]);

        expect(handler).toHaveBeenCalledTimes(1);
    });

    test('removes a listener when its AbortSignal fires', () => {
        const fake = FakeCharacteristic({uuid});
        const handler = jest.fn();
        const controller = new AbortController();

        fake.addEventListener('characteristicvaluechanged', handler, {signal: controller.signal});
        controller.abort();

        expect(fake.listenerCount('characteristicvaluechanged')).toBe(0);
        fake.notify([1]);
        expect(handler).not.toHaveBeenCalled();
    });

    test('rejects overlapped GATT operations with the browser NetworkError', async () => {
        const fake = FakeCharacteristic({uuid});
        fake.setBusy(true);

        await expect(fake.startNotifications()).rejects.toMatchObject({
            name: 'NetworkError',
            message: 'GATT operation already in progress',
        });
        await expect(fake.writeValueWithResponse([1])).rejects.toMatchObject({
            name: 'NetworkError',
        });
    });
});

describe('Characteristic', () => {
    const uuid = '00002ad9-0000-1000-8000-00805f9b34fb';

    function makeCharacteristic(args = {}) {
        const fake = FakeCharacteristic({...args, uuid});
        return {fake, characteristic: Characteristic({characteristic: fake})};
    }

    describe('notifications', () => {
        test('startNotifications subscribes and delivers values to the handler', async () => {
            const {fake, characteristic} = makeCharacteristic();
            const handler = jest.fn();

            const res = await characteristic.startNotifications(handler);

            expect(res).toBe(true);
            expect(fake.notifying).toBe(true);

            fake.notify([0x01, 0x02]);
            expect(handler).toHaveBeenCalledTimes(1);
            expect(handler).toHaveBeenCalledWith(dataView([0x01, 0x02]));
        });

        test('startNotifications returns false on a browser error', async () => {
            const {characteristic} = makeCharacteristic({failStartNotifications: true});

            const res = await characteristic.startNotifications(jest.fn());

            expect(res).toBe(false);
        });

        test('the retry ladder waits and tries again until notifications start', async () => {
            jest.useFakeTimers();
            try {
                // The first two attempts fail, the third succeeds.
                const {fake, characteristic} = makeCharacteristic({failStartNotifications: 2});
                const handler = jest.fn();

                const pending = characteristic.startNotificationsWithRetry(handler, 10, 250);
                await jest.advanceTimersByTimeAsync(2 * 250);
                const res = await pending;

                expect(res).toBe(true);
                expect(fake.notifying).toBe(true);

                fake.notify([0x55]);
                expect(handler).toHaveBeenCalledWith(dataView([0x55]));
            } finally {
                jest.useRealTimers();
            }
        });

        test('the retry ladder gives up after the configured attempts', async () => {
            jest.useFakeTimers();
            try {
                const {characteristic} = makeCharacteristic({failStartNotifications: true});

                const pending = characteristic.startNotificationsWithRetry(jest.fn(), 2, 250);
                await jest.advanceTimersByTimeAsync(2 * 250);
                const res = await pending;

                expect(res).toBe(false);
            } finally {
                jest.useRealTimers();
            }
        });

        test('stopNotifications stops updates and detaches the handler', async () => {
            const {fake, characteristic} = makeCharacteristic();
            const handler = jest.fn();

            await characteristic.startNotifications(handler);
            const res = await characteristic.stopNotifications(handler);

            expect(res).toBe(true);
            expect(fake.notifying).toBe(false);

            fake.notify([0x01]);
            expect(handler).not.toHaveBeenCalled();
        });

        test('a handler error does not kill the notification stream', async () => {
            const {fake, characteristic} = makeCharacteristic();
            const handler = jest.fn(function decode(dataview) {
                if(dataview.getUint8(0) === 0xff) throw new Error('malformed packet');
            });

            await characteristic.startNotifications(handler);

            fake.notify([0xff]);
            fake.notify([0x02]);

            // The malformed packet is contained: the stream keeps listening.
            expect(handler).toHaveBeenCalledTimes(2);
            expect(global.console.error).toHaveBeenCalledWith(
                expect.stringContaining('decode failed'),
                expect.any(Error),
            );
        });
    });

    describe('block/release gate', () => {
        test('block marks the characteristic busy and release frees it', () => {
            const {characteristic} = makeCharacteristic();

            expect(characteristic.isReady()).toBe(true);

            characteristic.block();
            expect(characteristic.isReady()).toBe(false);

            characteristic.release();
            expect(characteristic.isReady()).toBe(true);
        });

        test('a missing reply releases the gate after the one-second timeout', async () => {
            jest.useFakeTimers();
            try {
                const {characteristic} = makeCharacteristic();

                characteristic.block();
                expect(characteristic.isReady()).toBe(false);

                await jest.advanceTimersByTimeAsync(999);
                expect(characteristic.isReady()).toBe(false);

                await jest.advanceTimersByTimeAsync(1);
                expect(characteristic.isReady()).toBe(true);
            } finally {
                jest.useRealTimers();
            }
        });

        test('the timeout honours a configured responseTimeout', async () => {
            jest.useFakeTimers();
            try {
                const fakeCharacteristic = FakeCharacteristic({uuid});
                const characteristic = Characteristic({
                    characteristic: fakeCharacteristic,
                    responseTimeout: 100,
                });

                characteristic.block();
                expect(characteristic.isReady()).toBe(false);

                await jest.advanceTimersByTimeAsync(100);
                expect(characteristic.isReady()).toBe(true);
            } finally {
                jest.useRealTimers();
            }
        });

        test('release clears a pending timeout so the gate stays released', async () => {
            jest.useFakeTimers();
            try {
                const {characteristic} = makeCharacteristic();

                characteristic.block();
                characteristic.release();
                await jest.advanceTimersByTimeAsync(2000);

                expect(characteristic.isReady()).toBe(true);
            } finally {
                jest.useRealTimers();
            }
        });
    });

    describe('writes', () => {
        test('write uses writeValueWithResponse when the browser has it', async () => {
            const {fake, characteristic} = makeCharacteristic();

            const res = await characteristic.write(dataView([0x00]));

            expect(res).toBe(true);
            expect(fake.writes).toEqual([
                {method: 'writeValueWithResponse', value: [0x00]},
            ]);
        });

        test('write falls back to writeValue on browsers without the newer method', async () => {
            const fake = FakeCharacteristic({uuid, legacyWritesOnly: true});
            const characteristic = Characteristic({characteristic: fake});

            const res = await characteristic.write(dataView([0x01]));

            expect(res).toBe(true);
            expect(fake.writes).toEqual([
                {method: 'writeValue', value: [0x01]},
            ]);
        });

        test('write returns false on a browser error', async () => {
            const {characteristic} = makeCharacteristic({failWrite: true});

            const res = await characteristic.write(dataView([0x00]));

            expect(res).toBe(false);
        });

        test('writeWithRetry retries a failed write until it succeeds', async () => {
            jest.useFakeTimers();
            try {
                const {fake, characteristic} = makeCharacteristic({failWrite: 2});

                const pending = characteristic.writeWithRetry(dataView([0x05]), 10, 250);
                await jest.advanceTimersByTimeAsync(2 * 250);
                const res = await pending;

                expect(res).toBe(true);
                expect(fake.writes).toHaveLength(1);
            } finally {
                jest.useRealTimers();
            }
        });

        test('writeWithRetry reports failure after the configured attempts', async () => {
            jest.useFakeTimers();
            try {
                const {characteristic} = makeCharacteristic({failWrite: true});

                const pending = characteristic.writeWithRetry(dataView([0x05]), 2, 250);
                await jest.advanceTimersByTimeAsync(2 * 250);
                const res = await pending;

                expect(res).toBe(false);
            } finally {
                jest.useRealTimers();
            }
        });
    });

    describe('read', () => {
        test('read returns the current value from the device', async () => {
            const fake = FakeCharacteristic({uuid, value: [0x5a]});
            const characteristic = Characteristic({characteristic: fake});

            const res = await characteristic.read();

            expect(res).toEqual(dataView([0x5a]));
        });

        test('read returns the caller fallback when the device read fails', async () => {
            const {characteristic} = makeCharacteristic({failRead: true});

            const res = await characteristic.read({fallback: 'fallback'});

            expect(res).toBe('fallback');
        });
    });
});
