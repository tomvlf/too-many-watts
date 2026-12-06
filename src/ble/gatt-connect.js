/*
 * Opening a device's GATT server is the step that most often goes wrong: Chrome's
 * first connect after the chooser regularly fails once (Windows, Android), and an
 * asleep or held device may never answer at all — modeled on OpenRadlr's
 * gattConnect.js. So the first connect is retried a few times, every attempt
 * gives up after a timeout instead of "Connecting..." forever, and only link-level
 * errors are worth another try. The timers are injected for testing.
 */

export const CONNECT_TIMEOUT_MS = 15000;
/** Attempts for a first connect; reconnections have their own retry ladder. */
export const FIRST_CONNECT_ATTEMPTS = 3;
const RETRY_DELAY_MS = 600;

/** Errors worth another try right away: the link, not the device, failed. */
export function isRetryable(error) {
    return error?.name === 'NetworkError' ||
           /GATT|connection attempt failed|in progress/i.test(error?.message ?? '');
}

/**
 * @param {BluetoothDevice} device
 * @param {object} [options] attempts, timeoutMs, log, setTimeout, clearTimeout
 * @returns {Promise<BluetoothRemoteGATTServer>}
 */
export async function connectGatt(device, {attempts = 1, timeoutMs = CONNECT_TIMEOUT_MS,
    log = null, setTimeout: schedule = (fn, ms) => globalThis.setTimeout(fn, ms),
    clearTimeout: cancel = (id) => globalThis.clearTimeout(id)} = {}) {
    for(let attempt = 1; ; attempt += 1) {
        let timer = null;
        const timeout = new Promise((_, reject) => {
            timer = schedule(() => reject(Object.assign(
                new Error(`No answer within ${Math.round(timeoutMs / 1000)} s`),
                {name: 'TimeoutError'},
            )), timeoutMs);
        });
        try {
            return await Promise.race([device.gatt.connect(), timeout]);
        } catch(error) {
            if(error.name === 'TimeoutError') {
                // Cancels the pending connect; long enough to not try again on our own.
                device.gatt.disconnect?.();
                throw error;
            }
            if(attempt >= attempts || !isRetryable(error)) throw error;
            log?.(`ble: connect: attempt ${attempt} failed (${error.message}); trying again`);
            await new Promise(resolve => schedule(resolve, RETRY_DELAY_MS));
        } finally {
            cancel(timer);
        }
    }
}
