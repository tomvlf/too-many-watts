/**
 * Worker client for the repeated-route matcher. Constructing the Worker needs
 * `import.meta.url`, which is ESM-only while the Jest Babel setup compiles to CommonJS, so
 * this module is loaded lazily only when a real Worker exists
 * (see src/storage/segment-discovery.js). If the Worker is unavailable or fails, the caller
 * falls back to the inline cooperative scan so discovery still completes. Cancellation
 * terminates the worker; an interrupted scan restarts deterministically on the next run.
 */

import { discoverSegmentsAsync } from '../analysis/segment-discovery.js';
import { trustedScriptURL } from '../html.js';

let worker = null;
let requestCounter = 0;

function resetWorker() {
    try {
        worker?.terminate();
    } catch {
        // The worker already stopped; nothing to terminate.
    }
    worker = null;
}

function matchWithWorker(activities, {signal, onProgress}) {
    if(!worker) {
        // The URL is hoisted out of the Worker call so bundlers can rewrite the
        // import.meta.url reference to the emitted worker bundle; trustedScriptURL then
        // wraps the resolved URL for the enforcing Trusted Types policy.
        const workerUrl = new URL('../analysis/segment-matching-worker.js', import.meta.url);
        worker = new Worker(trustedScriptURL(workerUrl), {type: 'module'});
    }
    return new Promise((resolve, reject) => {
        const id = ++requestCounter;
        const cleanup = () => {
            signal?.removeEventListener('abort', onAbort);
            worker?.removeEventListener('message', onMessage);
            worker?.removeEventListener('error', onError);
        };
        const onAbort = () => {
            cleanup();
            // Terminating stops the matching immediately instead of letting it burn CPU
            // in the background while its result is discarded.
            resetWorker();
            reject(new DOMException('Automatic segment discovery was cancelled.', 'AbortError'));
        };
        const onMessage = event => {
            if(event.data?.id !== id) return;
            if(event.data.progress) {
                onProgress?.(event.data.progress);
                return;
            }
            cleanup();
            if(event.data.error) {
                resetWorker();
                reject(new Error(event.data.error));
                return;
            }
            resolve(event.data.candidates);
        };
        const onError = () => {
            cleanup();
            resetWorker();
            reject(new Error('The segment matching worker failed.'));
        };
        signal?.addEventListener('abort', onAbort, {once: true});
        worker.addEventListener('message', onMessage);
        worker.addEventListener('error', onError);
        worker.postMessage({id, activities});
    });
}

/**
 * Match the whole activity history into repeated-route clusters, off the main thread when
 * possible. Worker unavailability or failure degrades to the inline cooperative scan; there
 * is no work budget either way (proposals/segment-discovery-no-limits/).
 */
export async function matchRepeatedRoutes(activities, {signal = null, onProgress = () => {}} = {}) {
    if(typeof Worker !== 'function') {
        return discoverSegmentsAsync(activities, {signal, onProgress});
    }
    try {
        return await matchWithWorker(activities, {signal, onProgress});
    } catch(error) {
        if(error?.name === 'AbortError') throw error;
        return discoverSegmentsAsync(activities, {signal, onProgress});
    }
}
