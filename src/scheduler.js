/**
 * Cooperative main-thread scheduling for long-running browser work such as automatic
 * segment discovery. Scan loops hand control back to the browser between chunks so
 * input, painting and media stay responsive while the scan keeps making progress.
 */

const IDLE_TIMEOUT_MS = 50;

/**
 * Yield main-thread control, preferring genuine browser idle time over an immediate
 * macrotask handoff. The timeout keeps a busy page from starving the caller: even when
 * no idle period arrives, the yield resolves within IDLE_TIMEOUT_MS. Falls back to a
 * plain macrotask yield where neither scheduler.yield nor requestIdleCallback exists.
 */
export function yieldToBrowser() {
    if(typeof globalThis.scheduler?.yield === 'function') return globalThis.scheduler.yield();
    if(typeof globalThis.requestIdleCallback === 'function') {
        return new Promise(resolve => globalThis.requestIdleCallback(
            () => resolve(), {timeout: IDLE_TIMEOUT_MS}));
    }
    return new Promise(resolve => setTimeout(resolve, 0));
}
