/*
 * Reconnector behavior with manual timers: escalating delays with the last one
 * repeating, race guards for double drops and post-close links, and a deliberate
 * close stopping the ladder.
 */

import { Reconnector, RECONNECT_DELAYS_MS } from '../../src/ble/reconnector.js';

global.console = {
    log: jest.fn(),
    error: console.error,
    warn: console.warn,
};

// Manual timers: each scheduled callback is captured, then fired one at a time.
function manualTimers() {
    const scheduled = [];
    return {
        setTimeout: (fn, ms) => { scheduled.push({fn, ms}); return scheduled.length - 1; },
        clearTimeout: () => {},
        scheduled,
        fireNext() { const t = scheduled.shift(); if(t) t.fn(); },
        pending: () => scheduled.length,
    };
}

describe('Reconnector', () => {
    test('the first attempt runs at once, then escalating delays repeat the last one', async () => {
        const timers = manualTimers();
        let attempts = 0;
        const r = Reconnector({
            open: () => { attempts += 1; if(attempts < 4) return Promise.reject(new Error('no link')); return Promise.resolve(); },
            delays: [10, 20, 50],
            setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout,
        });

        const flush = () => new Promise(resolve => globalThis.setTimeout(resolve, 0));

        r.lost();
        await flush();                          // attempt 1 runs immediately and fails
        expect(attempts).toBe(1);
        expect(timers.scheduled[0].ms).toBe(10);
        timers.fireNext();   // attempt 2 fails
        await flush();
        expect(timers.scheduled[0].ms).toBe(20);
        timers.fireNext();   // attempt 3 fails
        await flush();
        // The last delay repeats.
        expect(timers.scheduled[0].ms).toBe(50);
        timers.fireNext();   // attempt 4 succeeds
        await flush();

        expect(attempts).toBe(4);
        expect(timers.pending()).toBe(0);
    });

    test('the ladder stops after a successful open and resets for the next drop', async () => {
        const timers = manualTimers();
        let attempts = 0;
        const r = Reconnector({
            open: () => { attempts += 1; return Promise.resolve(); },
            delays: [10, 20],
            setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout,
        });

        r.lost();
        await new Promise(resolve => globalThis.setTimeout(resolve, 0));
        expect(attempts).toBe(1);
        expect(timers.pending()).toBe(0);

        // The next drop also gets its first attempt immediately.
        r.lost();
        await new Promise(resolve => globalThis.setTimeout(resolve, 0));
        expect(attempts).toBe(2);
        expect(timers.pending()).toBe(0);
    });

    test('a drop during an in-flight attempt does not schedule a second retry', async () => {
        const timers = manualTimers();
        const r = Reconnector({
            open: () => new Promise(() => {}),   // hangs: stays in flight
            delays: [10],
            setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout,
        });

        r.lost();                 // attempt 1 starts immediately, hangs
        await new Promise(resolve => globalThis.setTimeout(resolve, 0));
        r.lost();                 // the link drops again mid-attempt

        expect(timers.pending()).toBe(0);
    });

    test('close stops the ladder; a late successful open does not resurrect it', async () => {
        const timers = manualTimers();
        const backs = [];
        const r = Reconnector({
            open: () => new Promise(resolve => setTimeout(resolve, 0)), // resolves late
            onBack: () => backs.push('back'),
            delays: [10],
            setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout,
        });

        r.lost();
        timers.fireNext();   // attempt starts
        r.close();
        await new Promise(resolve => globalThis.setTimeout(resolve, 0));

        expect(r.isClosed()).toBe(true);
        expect(backs).toEqual([]);
    });

    test('close cancels a waiting retry', async () => {
        const timers = manualTimers();
        let attempts = 0;
        const r = Reconnector({
            open: () => { attempts += 1; return Promise.reject(new Error('no link')); },
            delays: [10],
            setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout,
        });

        r.lost();
        await new Promise(resolve => globalThis.setTimeout(resolve, 0)); // attempt 1 fails, retry scheduled
        r.close();
        timers.fireNext();  // the cancelled retry fires into a closed reconnector

        expect(attempts).toBe(1);
    });

    test('the default delay ladder escalates from one to thirty seconds', () => {
        expect([...RECONNECT_DELAYS_MS]).toEqual([1000, 2000, 5000, 10000, 30000]);
    });
});
