/*
 * GATT connect behavior with injected timers: a hang times out and disconnects the
 * device, retryable errors get another attempt, and anything else fails at once.
 */

import { connectGatt, isRetryable, CONNECT_TIMEOUT_MS, FIRST_CONNECT_ATTEMPTS } from '../../src/ble/gatt-connect.js';

global.console = {
    log: jest.fn(),
    error: console.error,
    warn: console.warn,
};

function fakeDevice({result, hang = false} = {}) {
    const calls = {connects: 0, disconnects: 0};
    const device = {
        gatt: {
            connect: () => {
                calls.connects += 1;
                if(hang) return new Promise(() => {});
                if(result instanceof Error) return Promise.reject(result);
                return Promise.resolve(result ?? {server: true});
            },
            disconnect: () => { calls.disconnects += 1; },
        },
    };
    return {device, calls};
}

// Manual timers: the first scheduled callback is the connect timeout.
function manualTimers() {
    const scheduled = [];
    return {
        setTimeout: (fn, ms) => { scheduled.push({fn, ms}); return scheduled.length - 1; },
        clearTimeout: () => {},
        fireTimeouts() { for(const t of scheduled.splice(0)) t.fn(); },
        firstDelay: () => scheduled[0]?.ms,
    };
}

describe('connectGatt', () => {
    test('a successful connect passes the server through', async () => {
        const timers = manualTimers();
        const {device, calls} = fakeDevice();

        const server = await connectGatt(device, {attempts: 1, setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout});

        expect(server).toEqual({server: true});
        expect(calls.connects).toBe(1);
        expect(calls.disconnects).toBe(0);
    });

    test('a hanging connect times out, disconnects the device and throws', async () => {
        const timers = manualTimers();
        const {device, calls} = fakeDevice({hang: true});

        const attempt = connectGatt(device, {attempts: 2, timeoutMs: 500, setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout});
        const expectation = expect(attempt).rejects.toThrow('No answer within 1 s');

        expect(timers.firstDelay()).toBe(500);
        timers.fireTimeouts();
        await expectation;

        expect(calls.disconnects).toBe(1);
    });

    test('a retryable error is retried and then succeeds', async () => {
        const timers = manualTimers();
        const networkError = Object.assign(new Error('GATT operation already in progress'), {name: 'NetworkError'});
        const {device, calls} = fakeDevice({result: networkError});

        // The first connect fails retryably; the second succeeds.
        let connects = 0;
        device.gatt.connect = () => {
            connects += 1;
            if(connects === 1) return Promise.reject(networkError);
            return Promise.resolve({server: true});
        };

        const connectPromise = connectGatt(device, {attempts: 3, setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout});
        // Let attempt 1's rejection run, then fire the 600 ms retry delay for attempt 2.
        await new Promise(resolve => globalThis.setTimeout(resolve, 0));
        timers.fireTimeouts();
        const server = await connectPromise;

        expect(server).toEqual({server: true});
        expect(connects).toBe(2);
    });

    test('a non-retryable error fails without another attempt', async () => {
        const timers = manualTimers();
        const {device, calls} = fakeDevice({result: new Error('device not found')});

        await expect(connectGatt(device, {attempts: 3, setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout}))
            .rejects.toThrow('device not found');
        expect(calls.connects).toBe(1);
    });

    test('retryable errors give up after the attempt budget', async () => {
        const timers = manualTimers();
        const networkError = Object.assign(new Error('NetworkError: GATT connection attempt failed'), {name: 'NetworkError'});
        const {device, calls} = fakeDevice({result: networkError});

        const expectation = expect(connectGatt(device, {attempts: 2, setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout}))
            .rejects.toThrow('GATT connection');
        // Let attempt 1's rejection run, then fire the retry delay for attempt 2.
        await new Promise(resolve => globalThis.setTimeout(resolve, 0));
        timers.fireTimeouts();
        await expectation;
        expect(calls.connects).toBe(2);
    });
});

describe('isRetryable', () => {
    test('link-level errors are retryable, device errors are not', () => {
        expect(isRetryable(Object.assign(new Error('x'), {name: 'NetworkError'}))).toBe(true);
        expect(isRetryable(new Error('GATT operation already in progress'))).toBe(true);
        expect(isRetryable(new Error('User cancelled the requestDevice dialog'))).toBe(false);
        expect(isRetryable(null)).toBe(false);
    });

    test('defaults: 15-second timeout and three first-connect attempts', () => {
        expect(CONNECT_TIMEOUT_MS).toBe(15000);
        expect(FIRST_CONNECT_ATTEMPTS).toBe(3);
    });
});
