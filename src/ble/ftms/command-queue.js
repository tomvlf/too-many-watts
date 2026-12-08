/*
 * FTMS control-point command queue: one write in flight, coalesced bursts, bounded
 * retries and result-code checks — modeled on Cyclotron's ftms-queue.ts. A burst of
 * ERG target changes only sends the latest command, waiters still resolve, a
 * "control not permitted" reply re-requests control once, and clear() rejects
 * everything waiting. When the trainer keeps refusing control (another app holds
 * it, the trainer rebooted), a throttled background loop keeps asking for control,
 * holds the latest refused command and re-sends it once control is regained; the
 * loop stops on grant, on clear (disconnect) or when the transport stops answering.
 * Pure coordination: the transport that writes bytes and resolves with the
 * trainer's response, and the timers, are injected.
 */

import { equals, existance, print, } from '../../functions.js';

/** FTMS result codes (Fitness Machine Control Point responses). */
export const RESULT_SUCCESS       = 0x01;
export const RESULT_NOT_PERMITTED = 0x05;

/**
 * @param {object} args
 *   send: (bytes: ArrayBuffer) => Promise<{requestCode: number, resultCode: number}> —
 *     writes the command and resolves with the trainer's matching reply;
 *   retries: failed writes are retried this many times before the command gives up;
 *   timeoutMs: a reply must arrive within this window or the attempt counts as failed;
 *   controlRetryMs: when control keeps being refused, ask for it again at most this
 *     often until the trainer grants it;
 *   requestControl: () => ArrayBuffer — bytes asking the trainer for control again;
 *   setTimeout/clearTimeout: injected timers (defaults to the platform ones).
 */
export function FtmsCommandQueue(args = {}) {
    const send           = args.send;
    const retries        = existance(args.retries, 2);
    const timeoutMs      = existance(args.timeoutMs, 3000);
    const controlRetryMs = existance(args.controlRetryMs, 3000);
    const requestControl = args.requestControl;
    const schedule = args.setTimeout ?? ((fn, ms) => globalThis.setTimeout(fn, ms));
    const cancel   = args.clearTimeout ?? ((id) => globalThis.clearTimeout(id));

    const waiting = [];
    let busy = false;

    // Control loss: the latest refused command is held (with the waiters of commands
    // that arrived meanwhile) while a throttled background loop asks for control.
    let held = null;         // {command, waiters}
    let controlRetryTimer = null;

    // Bumped by clear(): a command already running when the queue is cleared (the
    // device disconnected) must not resurrect held state or the background loop.
    let epoch = 0;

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
            // While control is being re-requested in the background, the trainer would
            // only refuse the same command again: keep the latest and hand it over once
            // control is regained, so a burst still sends only the newest target.
            if(held && equals(command.slot, held.command.slot)) {
                held.command = command;
                held.waiters.push({resolve, reject});
                return;
            }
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
        epoch += 1;
        stopControlRetry();
        if(held) {
            waiting.push(held);
            held = null;
        }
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
        const runEpoch = epoch;
        let lastError = null;
        for(let attempt = 0; attempt <= retries; attempt++) {
            try {
                let response = await sendWithTimeout(command.bytes, command.requestCode);

                // A granted control request stops the background asking and releases
                // anything held while control was lost. A refused one keeps the loop
                // asking (a rebooting trainer must not leave the ride uncontrollable);
                // the loop itself never holds or drops a target.
                if(isRequestControl(command)) {
                    if(equals(response?.resultCode, RESULT_SUCCESS)) {
                        regainControl();
                    } else if(equals(response?.resultCode, RESULT_NOT_PERMITTED) && runEpoch === epoch) {
                        startControlRetry();
                    }
                    return response;
                }

                // The trainer forgot who has control: ask again, then retry the command once here.
                if(equals(response?.resultCode, RESULT_NOT_PERMITTED) && requestControl) {
                    print.log(`:ftms :control-point :not-permitted re-requesting control`);
                    const control = await sendWithTimeout(requestControl(), 0x00);
                    if(equals(control?.resultCode, RESULT_NOT_PERMITTED)) {
                        // Another app keeps holding control: do not retry into a refusal.
                        // Hold the command and let the throttled background loop win it back.
                        loseControl(command, runEpoch);
                        return response;
                    }
                    regainControl();
                    response = await sendWithTimeout(command.bytes, command.requestCode);
                    if(equals(response?.resultCode, RESULT_NOT_PERMITTED)) {
                        loseControl(command, runEpoch);
                    }
                }
                return response;
            } catch(error) {
                lastError = error;
            }
        }
        throw lastError;
    }

    // FTMS reserves request code 0x00 for asking a trainer for control.
    function isRequestControl(command) {
        return new Uint8Array(command.bytes)[0] === 0x00;
    }

    // The trainer refuses control even after a fresh request: hold the refused command
    // (the latest target) and keep asking in the background, throttled so a refusing
    // trainer is not flooded with requests. A queue cleared while the refused command
    // was in flight (disconnect) does not resurrect the loop on a dead link.
    function loseControl(command, runEpoch) {
        if(runEpoch !== epoch) return;
        if(held) {
            for(const waiter of held.waiters) {
                waiter.reject(new Error('FTMS control point: superseded while control was lost'));
            }
        }
        held = {command, waiters: []};
        startControlRetry();
        print.log(`:ftms :control-point :control-lost re-requesting every ${controlRetryMs} ms`);
    }

    function startControlRetry() {
        if(controlRetryTimer != null) return;
        controlRetryTimer = schedule(requestControlInBackground, controlRetryMs);
    }

    function stopControlRetry() {
        if(controlRetryTimer == null) return;
        cancel(controlRetryTimer);
        controlRetryTimer = null;
    }

    // One throttled background attempt, enqueued like any other command so it never
    // runs beside a write in flight. On grant, the run of the request itself releases
    // the held command; on transport failure the loop gives up rather than writing to
    // a dead device forever.
    async function requestControlInBackground() {
        controlRetryTimer = null;
        const loopEpoch = epoch;
        try {
            const response = await enqueue({
                label: 'request control',
                bytes: requestControl(),
                requestCode: 0x00,
            });
            // A grant releases any held command in the request's own run; a queue
            // cleared while this request was in flight ends the loop for good.
            if(loopEpoch !== epoch) return;
            if(!equals(response?.resultCode, RESULT_SUCCESS)) startControlRetry();
        } catch(error) {
            releaseHeld(error);
        }
    }

    // Control is ours again: stop the background asking and queue the held command so
    // the latest target reaches the trainer right away.
    function regainControl() {
        stopControlRetry();
        if(held == null) return;
        print.log(`:ftms :control-point :control-regained`);
        waiting.push(held);
        held = null;
        pump();
    }

    // Abandon the held command and reject its waiters, e.g. when the link stops answering.
    function releaseHeld(reason) {
        stopControlRetry();
        const entry = held;
        held = null;
        if(entry == null) return;
        for(const waiter of entry.waiters) waiter.reject(reason);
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
