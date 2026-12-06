/*
 * FTMS control-point queue behavior with an injected transport: serialized
 * writes, slot coalescing (a burst sends only the latest), bounded retries,
 * re-request-control on "not permitted", strict reply correlation and
 * clear-on-drop rejecting every waiter.
 */

import { FtmsCommandQueue, RESULT_SUCCESS, RESULT_NOT_PERMITTED } from '../../src/ble/ftms/command-queue.js';

global.console = {
    log: jest.fn(),
    error: console.error,
    warn: console.warn,
};

// A scripted transport: each write records its bytes and replies from a queue of replies.
function fakeTransport({replies = [], failWrites = 0, timeoutMs} = {}) {
    const written = [];
    let fails = failWrites;
    let queue = [...replies];
    let resolveTimeout = null;

    const send = (bytes) => {
        written.push([...new Uint8Array(bytes)]);
        if(fails > 0) {
            fails -= 1;
            return Promise.reject(new Error('NetworkError'));
        }
        if(timeoutMs != null) return new Promise(() => {}); // never replies
        const reply = queue.shift();
        if(reply == null) return new Promise(() => {}); // no reply: hangs until the timeout
        return Promise.resolve(reply);
    };

    const timers = [];
    const setTimeout = (fn, ms) => { timers.push({fn, ms}); return timers.length - 1; };
    const clearTimeout = () => {};

    return {
        send,
        written,
        timers,
        setTimeout,
        clearTimeout,
        fireTimers() { for(const t of timers.splice(0)) t.fn(); },
        pushReply: (reply) => queue.push(reply),
    };
}

const encode = (opCode, param = 1) => (new Uint8Array([opCode, param])).buffer;
const replyFor = (requestCode, resultCode) => ({requestCode, resultCode});

describe('FtmsCommandQueue', () => {
    test('serializes commands in order', async () => {
        const t = fakeTransport({replies: [
            replyFor(0x05, RESULT_SUCCESS),
            replyFor(0x05, RESULT_SUCCESS),
        ]});
        const q = FtmsCommandQueue({send: t.send, requestControl: () => encode(0x00), setTimeout: t.setTimeout, clearTimeout: t.clearTimeout, timeoutMs: 100});

        const first  = q.enqueue({bytes: encode(0x05, 100), requestCode: 0x05, slot: 'target'});
        const second = q.enqueue({bytes: encode(0x05, 200), requestCode: 0x05});

        expect(await first).toEqual(replyFor(0x05, RESULT_SUCCESS));
        expect(await second).toEqual(replyFor(0x05, RESULT_SUCCESS));
        expect(t.written).toEqual([[0x05, 100], [0x05, 200]]);
    });

    test('a burst of same-slot commands sends only the latest', async () => {
        const t = fakeTransport({replies: [
            replyFor(0x05, RESULT_SUCCESS),
            replyFor(0x05, RESULT_SUCCESS),
        ]});
        const q = FtmsCommandQueue({send: t.send, requestControl: () => encode(0x00), setTimeout: t.setTimeout, clearTimeout: t.clearTimeout, timeoutMs: 100});

        // The first command is in flight; the second waits and is replaced by the third.
        const first  = q.enqueue({bytes: encode(0x05, 100), requestCode: 0x05, slot: 'target'});
        const second = q.enqueue({bytes: encode(0x05, 110), requestCode: 0x05, slot: 'target'});
        const third  = q.enqueue({bytes: encode(0x05, 120), requestCode: 0x05, slot: 'target'});

        await first;
        // The replaced command's waiter resolves with the reply of the command that replaced it.
        expect(await second).toEqual(replyFor(0x05, RESULT_SUCCESS));
        expect(await third).toEqual(replyFor(0x05, RESULT_SUCCESS));
        expect(t.written).toEqual([[0x05, 100], [0x05, 120]]);
    });

    test('different slots never coalesce', async () => {
        const t = fakeTransport({replies: [
            replyFor(0x05, RESULT_SUCCESS),
            replyFor(0x11, RESULT_SUCCESS),
        ]});
        const q = FtmsCommandQueue({send: t.send, requestControl: () => encode(0x00), setTimeout: t.setTimeout, clearTimeout: t.clearTimeout, timeoutMs: 100});

        await q.enqueue({bytes: encode(0x05, 100), requestCode: 0x05, slot: 'target'});
        await q.enqueue({bytes: encode(0x11, 1), requestCode: 0x11, slot: 'simulation'});

        expect(t.written).toHaveLength(2);
    });

    test('a rejected write retries up to the limit, then rejects', async () => {
        const t = fakeTransport({failWrites: 2, replies: [replyFor(0x05, RESULT_SUCCESS)]});
        const q = FtmsCommandQueue({send: t.send, retries: 1, requestControl: () => encode(0x00), setTimeout: t.setTimeout, clearTimeout: t.clearTimeout, timeoutMs: 100});

        const first  = q.enqueue({bytes: encode(0x05, 100), requestCode: 0x05});
        const second = q.enqueue({bytes: encode(0x05, 200), requestCode: 0x05});

        await expect(first).rejects.toThrow('NetworkError');
        // The second command still gets its turn after the first gives up.
        await expect(second).resolves.toEqual(replyFor(0x05, RESULT_SUCCESS));
        expect(t.written).toEqual([[0x05, 100], [0x05, 100], [0x05, 200]]);
    });

    test('not permitted re-requests control and retries the command', async () => {
        const t = fakeTransport({replies: [
            replyFor(0x05, RESULT_NOT_PERMITTED),
            replyFor(0x00, RESULT_SUCCESS),   // request control accepted
            replyFor(0x05, RESULT_SUCCESS),   // retried target accepted
        ]});
        const q = FtmsCommandQueue({send: t.send, requestControl: () => encode(0x00), setTimeout: t.setTimeout, clearTimeout: t.clearTimeout, timeoutMs: 100});

        const response = await q.enqueue({bytes: encode(0x05, 100), requestCode: 0x05});

        expect(response).toEqual(replyFor(0x05, RESULT_SUCCESS));
        expect(t.written).toEqual([[0x05, 100], [0x00, 1], [0x05, 100]]);
    });

    test('a reply for another command is ignored until the matching one arrives', async () => {
        const t = fakeTransport({replies: []});
        const q = FtmsCommandQueue({send: t.send, requestControl: () => encode(0x00), setTimeout: t.setTimeout, clearTimeout: t.clearTimeout, timeoutMs: 100});

        const write = q.enqueue({bytes: encode(0x05, 100), requestCode: 0x05});

        // A stale reply for a different request arrives first: ignored, not mis-correlated.
        q.reply(replyFor(0x11, RESULT_SUCCESS));
        t.pushReply(null);
        q.reply(replyFor(0x05, RESULT_SUCCESS));

        await expect(write).resolves.toEqual(replyFor(0x05, RESULT_SUCCESS));
    });

    test('a missing reply times out and counts as a failed attempt', async () => {
        const t = fakeTransport({timeoutMs: 100});
        const q = FtmsCommandQueue({send: t.send, retries: 0, requestControl: () => encode(0x00), setTimeout: t.setTimeout, clearTimeout: t.clearTimeout, timeoutMs: 50});

        const write = q.enqueue({bytes: encode(0x05, 100), requestCode: 0x05});
        const expectation = expect(write).rejects.toThrow('no reply within 50 ms');

        t.fireTimers();
        await expectation;
    });

    test('clear rejects every waiting command with the given reason', async () => {
        const t = fakeTransport({timeoutMs: 1000});
        const q = FtmsCommandQueue({send: t.send, retries: 0, requestControl: () => encode(0x00), setTimeout: t.setTimeout, clearTimeout: t.clearTimeout, timeoutMs: 1000});

        const first  = q.enqueue({bytes: encode(0x05, 100), requestCode: 0x05, slot: 'target'});
        const second = q.enqueue({bytes: encode(0x11, 1), requestCode: 0x11});

        q.clear(new Error('disconnected'));

        // The waiting command rejects at once; the in-flight one fails through its own timeout.
        await expect(second).rejects.toThrow('disconnected');
        t.fireTimers();
        await expect(first).rejects.toThrow('no reply');
    });
});
