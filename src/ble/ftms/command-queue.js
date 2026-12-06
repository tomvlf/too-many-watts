/*
 * FTMS control-point command queue: one write in flight, coalesced bursts, bounded
 * retries and result-code checks — modeled on Cyclotron's ftms-queue.ts. A burst of
 * ERG target changes only sends the latest command, waiters still resolve, a
 * "control not permitted" reply re-requests control once, and clear() rejects
 * everything waiting. Pure coordination: the transport that writes bytes and
 * resolves with the trainer's response, and the timers, are injected.
 */

import { existance, print, } from '../../functions.js';

/** FTMS result codes (Fitness Machine Control Point responses). */
export const RESULT_SUCCESS       = 0x01;
export const RESULT_NOT_PERMITTED = 0x05;

/**
 * @param {object} args
 *   send: (bytes: ArrayBuffer) => Promise<{requestCode: number, resultCode: number}> —
 *     writes the command and resolves with the trainer's matching reply;
 *   retries: failed writes are retried this many times before the command gives up;
 *   timeoutMs: a reply must arrive within this window or the attempt counts as failed;
 *   requestControl: () => ArrayBuffer — bytes asking the trainer for control again;
 *   setTimeout/clearTimeout: injected timers (defaults to the platform ones).
 */
export function FtmsCommandQueue(args = {}) {
    const send          = args.send;
    const retries       = existance(args.retries, 2);
    const timeoutMs     = existance(args.timeoutMs, 3000);
    const requestControl = args.requestControl;
    const schedule = args.setTimeout ?? ((fn, ms) => globalThis.setTimeout(fn, ms));
    const cancel   = args.clearTimeout ?? ((id) => globalThis.clearTimeout(id));

    const waiting = [];
    let busy = false;

    /** Number of commands waiting, not counting the one in flight. */
    function size() {
        return waiting.length;
    }

    /**
     * Queue one command. `slot` groups replaceable commands: while a command waits, a newer
     * command with the same slot replaces it and both callers receive its reply.
     * Resolves with the trainer's response, including non-success result codes.
     */
    function enqueue(command) {
        return new Promise((resolve, reject) => {
            const same = command.slot && waiting.find(entry => entry.command.slot === command.slot);
            if(same) {
                same.command = command;
                same.waiters.push({resolve, reject});
            } else {
                waiting.push({command, waiters: [{resolve, reject}]});
            }
            pump();
        });
    }

    /** Reject everything waiting, e.g. when the connection drops. */
    function clear(reason) {
        const dropped = waiting.splice(0, waiting.length);
        for(const entry of dropped) {
            for(const waiter of entry.waiters) waiter.reject(reason);
        }
    }

    async function pump() {
        if(busy) return;
        busy = true;
        for(let entry = waiting.shift(); entry; entry = waiting.shift()) {
            try {
                const response = await run(entry.command);
                for(const waiter of entry.waiters) waiter.resolve(response);
            } catch(error) {
                for(const waiter of entry.waiters) waiter.reject(error);
            }
        }
        busy = false;
    }

    async function run(command) {
        let lastError = null;
        for(let attempt = 0; attempt <= retries; attempt++) {
            try {
                let response = await sendWithTimeout(command.bytes, command.requestCode);

                // The trainer forgot who has control: ask again, then retry the command once here.
                if(response?.resultCode === RESULT_NOT_PERMITTED && requestControl &&
                   command.bytes[0] !== 0x00) {
                    print.log(`:ftms :control-point :not-permitted re-requesting control`);
                    await sendWithTimeout(requestControl(), 0x00);
                    response = await sendWithTimeout(command.bytes, command.requestCode);
                }
                return response;
            } catch(error) {
                lastError = error;
            }
        }
        throw lastError;
    }

    // Write, then wait for the reply matching this command's request code; anything else
    // arrives too late or belongs to another command and is ignored. Two transports can
    // deliver the reply: the notification bridge through reply(), or the write promise
    // itself resolving with the response object.
    function sendWithTimeout(bytes, requestCode) {
        return new Promise((resolve, reject) => {
            let settled = false;
            const settle = (msg) => {
                if(settled) return;
                settled = true;
                cancel(timer);
                onReply = null;
                resolve(msg);
            };
            const timer = schedule(() => {
                if(settled) return;
                settled = true;
                onReply = null;
                reject(new Error(`FTMS control point: no reply within ${timeoutMs} ms`));
            }, timeoutMs);
            onReply = (msg) => {
                if(msg?.requestCode !== requestCode) return;
                settle(msg);
            };
            send(bytes).then(response => {
                if(response && typeof response === 'object' && Number.isFinite(response.requestCode)) {
                    if(response.requestCode === requestCode) settle(response);
                }
            }).catch(error => {
                if(settled) return;
                settled = true;
                cancel(timer);
                onReply = null;
                reject(error);
            });
        });
    }

    // The bridge sets this while one command awaits its reply; see ftms.js.
    let onReply = null;
    /** Route a control-point notification to the command awaiting that reply. */
    function reply(msg) {
        if(onReply) onReply(msg);
    }

    return Object.freeze({enqueue, clear, reply, size});
}
