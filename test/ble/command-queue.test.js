/*
 * FTMS control-point queue behavior with an injected transport: serialized
 * writes, slot coalescing (a burst sends only the latest), bounded retries,
 * re-request-control on "not permitted", strict reply correlation,
 * clear-on-drop rejecting every waiter, and the throttled background
 * re-request loop that keeps asking while the trainer keeps refusing
 * control, then re-sends the held target once control is regained.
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
    const setTimeout = (fn, ms) => { timers.push({fn, ms, canceled: false}); return timers.length - 1; };
    const clearTimeout = (id) => { if(timers[id]) timers[id].canceled = true; };

    return {
        send,
        written,
        timers,
        setTimeout,
        clearTimeout,
        fireTimers() { for(const t of timers.splice(0)) if(!t.canceled) t.fn(); },
        pushReply: (reply) => queue.push(reply),
    };
}

// Let the queue's promise chains settle between timer rounds, like a browser event-loop turn.
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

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

    test('a refused re-request keeps asking for control in the background and re-sends the held target once granted', async () => {
        const t = fakeTransport({replies: [
            replyFor(0x05, RESULT_NOT_PERMITTED), // target refused
            replyFor(0x00, RESULT_NOT_PERMITTED), // inline re-request refused
        ]});
        const q = FtmsCommandQueue({send: t.send, requestControl: () => encode(0x00), setTimeout: t.setTimeout, clearTimeout: t.clearTimeout, timeoutMs: 100, controlRetryMs: 3000});

        // Another app holds control: the command resolves with the refusal.
        const first = await q.enqueue({bytes: encode(0x05, 100), requestCode: 0x05, slot: 'target'});
        expect(first).toEqual(replyFor(0x05, RESULT_NOT_PERMITTED));
        expect(t.written).toEqual([[0x05, 100], [0x00, 1]]);

        // A newer target arrives while control is lost: it is held, not written.
        const second = q.enqueue({bytes: encode(0x05, 200), requestCode: 0x05, slot: 'target'});

        // One throttled background round is refused; the newer target stays held.
        t.pushReply(replyFor(0x00, RESULT_NOT_PERMITTED));
        t.fireTimers();
        await flush();
        expect(t.written).toEqual([[0x05, 100], [0x00, 1], [0x00, 1]]);

        // The next round wins control back, and the held target is re-sent.
        t.pushReply(replyFor(0x00, RESULT_SUCCESS));
        t.pushReply(replyFor(0x05, RESULT_SUCCESS));
        t.fireTimers();
        await expect(second).resolves.toEqual(replyFor(0x05, RESULT_SUCCESS));
        expect(t.written).toEqual([
            [0x05, 100],                      // refused target
            [0x00, 1],                        // refused inline re-request
            [0x00, 1],                        // background re-request, refused
            [0x00, 1],                        // background re-request, granted
            [0x05, 200],                      // held target re-sent
        ]);

        // Control regained stops the loop: no further requests.
        t.fireTimers();
        await flush();
        expect(t.written).toHaveLength(5);
    });

    test('the background loop asks at most once per throttle window', async () => {
        const t = fakeTransport({replies: [
            replyFor(0x05, RESULT_NOT_PERMITTED),
            replyFor(0x00, RESULT_NOT_PERMITTED),
        ]});
        const q = FtmsCommandQueue({send: t.send, requestControl: () => encode(0x00), setTimeout: t.setTimeout, clearTimeout: t.clearTimeout, timeoutMs: 100, controlRetryMs: 3000});

        await q.enqueue({bytes: encode(0x05, 100), requestCode: 0x05, slot: 'target'});

        // Each timer round sends exactly one request; the refusal reschedules the next.
        for(let round = 0; round < 3; round++) {
            t.pushReply(replyFor(0x00, RESULT_NOT_PERMITTED));
            t.fireTimers();
            await flush();
        }
        expect(t.written).toEqual([
            [0x05, 100], [0x00, 1],
            [0x00, 1], [0x00, 1], [0x00, 1],
        ]);
    });

    test('clear stops the background loop and rejects the held command', async () => {
        const t = fakeTransport({replies: [
            replyFor(0x05, RESULT_NOT_PERMITTED),
            replyFor(0x00, RESULT_NOT_PERMITTED),
        ]});
        const q = FtmsCommandQueue({send: t.send, requestControl: () => encode(0x00), setTimeout: t.setTimeout, clearTimeout: t.clearTimeout, timeoutMs: 100, controlRetryMs: 3000});

        await q.enqueue({bytes: encode(0x05, 100), requestCode: 0x05, slot: 'target'});
        const held = q.enqueue({bytes: encode(0x05, 200), requestCode: 0x05, slot: 'target'});

        // The link drops while control is lost: the held waiter rejects, the loop stops.
        q.clear(new Error('disconnected'));
        await expect(held).rejects.toThrow('disconnected');

        t.fireTimers();
        await flush();
        expect(t.written).toEqual([[0x05, 100], [0x00, 1]]);
    });

    test('a refused control request keeps asking in the background until granted', async () => {
        const t = fakeTransport({replies: [
            replyFor(0x00, RESULT_NOT_PERMITTED), // handshake request refused
        ]});
        const q = FtmsCommandQueue({send: t.send, requestControl: () => encode(0x00), setTimeout: t.setTimeout, clearTimeout: t.clearTimeout, timeoutMs: 100, controlRetryMs: 3000});

        // The handshake resolves with its refusal; no target is held, only the loop runs.
        const handshake = await q.enqueue({bytes: encode(0x00), requestCode: 0x00});
        expect(handshake).toEqual(replyFor(0x00, RESULT_NOT_PERMITTED));
        expect(t.written).toEqual([[0x00, 1]]);

        // The throttled loop keeps asking until the trainer grants control.
        t.pushReply(replyFor(0x00, RESULT_NOT_PERMITTED));
        t.fireTimers();
        await flush();
        expect(t.written).toEqual([[0x00, 1], [0x00, 1]]);

        t.pushReply(replyFor(0x00, RESULT_SUCCESS));
        t.fireTimers();
        await flush();
        expect(t.written).toEqual([[0x00, 1], [0x00, 1], [0x00, 1]]);

        // Granted: the loop stops, and later commands are sent normally.
        t.pushReply(replyFor(0x05, RESULT_SUCCESS));
        const target = await q.enqueue({bytes: encode(0x05, 100), requestCode: 0x05, slot: 'target'});
        expect(target).toEqual(replyFor(0x05, RESULT_SUCCESS));

        t.fireTimers();
        await flush();
        expect(t.written).toEqual([[0x00, 1], [0x00, 1], [0x00, 1], [0x05, 100]]);
    });

    test('a later successful re-request releases the held target', async () => {
        const t = fakeTransport({replies: [
            replyFor(0x05, RESULT_NOT_PERMITTED), // target refused
            replyFor(0x00, RESULT_NOT_PERMITTED), // inline re-request refused: target held
            replyFor(0x11, RESULT_NOT_PERMITTED), // simulation refused
            replyFor(0x00, RESULT_SUCCESS),       // its re-request wins control back
            replyFor(0x11, RESULT_SUCCESS),       // retried simulation accepted
            replyFor(0x05, RESULT_SUCCESS),       // held target re-sent and accepted
        ]});
        const q = FtmsCommandQueue({send: t.send, requestControl: () => encode(0x00), setTimeout: t.setTimeout, clearTimeout: t.clearTimeout, timeoutMs: 100, controlRetryMs: 3000});

        const target = q.enqueue({bytes: encode(0x05, 100), requestCode: 0x05, slot: 'target'});
        await expect(target).resolves.toEqual(replyFor(0x05, RESULT_NOT_PERMITTED));

        // A different-slot command loses control too, but its re-request succeeds and
        // releases the earlier held target.
        const simulation = await q.enqueue({bytes: encode(0x11, 1), requestCode: 0x11, slot: 'simulation'});
        expect(simulation).toEqual(replyFor(0x11, RESULT_SUCCESS));
        expect(t.written).toEqual([
            [0x05, 100], [0x00, 1],   // refused target, refused inline re-request
            [0x11, 1],  [0x00, 1],   // refused simulation, granted re-request
            [0x11, 1],               // retried simulation
            [0x05, 100],             // held target re-sent
        ]);

        // The background loop is stopped by the grant: nothing further is written.
        await flush();
        t.fireTimers();
        await flush();
        expect(t.written).toHaveLength(6);
    });
});
