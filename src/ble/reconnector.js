/*
 * Keeps a device connection alive after the link drops: reopens with an escalating
 * delay between attempts, the last delay repeating, until it works or close() is
 * called — modeled on OpenRadlr's reconnector.js, but shared by every TMW
 * connectable. Pure coordination: open() and the timers are injected.
 */

/** Waits between reconnect attempts; the last one repeats. */
export const RECONNECT_DELAYS_MS = Object.freeze([1000, 2000, 5000, 10000, 30000]);

/**
 * @param {object} args
 *   open: () => Promise<void> — must resolve only when the link is truly back;
 *   onLost / onBack / onFailed: optional state callbacks;
 *   delays: waiting milliseconds between attempts (the last repeats);
 *   setTimeout / clearTimeout: injected timers, defaulting to the platform ones.
 */
export function Reconnector(args = {}) {
    const open     = args.open;
    const onLost   = args.onLost   ?? (() => {});
    const onBack   = args.onBack   ?? (() => {});
    const onFailed = args.onFailed ?? (() => {});
    const delays   = args.delays  ?? RECONNECT_DELAYS_MS;
    const schedule = args.setTimeout ?? ((fn, ms) => globalThis.setTimeout(fn, ms));
    const cancel   = args.clearTimeout ?? ((id) => globalThis.clearTimeout(id));

    let timer = null;
    let attempt = 0;
    let closed = false;
    let reconnecting = false;

    function isClosed() {
        return closed;
    }

    /** The link dropped (gattserverdisconnected): the first attempt runs at once, like the
     *  immediate recovery a dropout deserves; later attempts wait for their delay. */
    function lost() {
        // A failed attempt can drop the link again; its own retry is already planned.
        if(closed || reconnecting || timer !== null) return;
        onLost();
        attempt = 0;
        retry();
    }

    /** Stop trying, e.g. when the athlete disconnects the device on purpose. */
    function close() {
        closed = true;
        if(timer !== null) cancel(timer);
        timer = null;
    }

    function scheduleRetry() {
        // Delays wait between attempts: the first after delays[0], the last one repeating.
        const delay = delays[Math.min(attempt - 1, delays.length - 1)];
        timer = schedule(() => retry(), delay);
    }

    async function retry() {
        timer = null;
        if(closed) return;
        reconnecting = true;
        try {
            await open();
            reconnecting = false;
            // A link that comes back after close() is dropped right away.
            if(closed) return;
            attempt = 0;
            onBack();
        } catch(error) {
            reconnecting = false;
            attempt += 1;
            onFailed(error, attempt);
            if(!closed) scheduleRetry();
        }
    }

    return Object.freeze({lost, close, isClosed});
}
