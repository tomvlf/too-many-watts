/**
 * Worker client for the climb scan. Constructing the Worker needs `import.meta.url`, which
 * is ESM-only while the Jest Babel setup compiles to CommonJS, so this module is only
 * loaded through a dynamic import when a real Worker exists
 * (see src/storage/segment-discovery.js). If the Worker is unavailable or fails mid-scan,
 * the caller falls back to the inline scanClimbsBatch so discovery still completes.
 */

import { scanClimbsBatch } from '../analysis/climb-scan.js';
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

function scanWithWorker(activities, signal) {
    if(!worker) {
        // The URL is hoisted out of the Worker call so bundlers can rewrite the
        // import.meta.url reference to the emitted worker bundle; trustedScriptURL then
        // wraps the resolved URL for the enforcing Trusted Types policy.
        const workerUrl = new URL('../analysis/climb-worker.js', import.meta.url);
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
            // Terminating stops the scan immediately instead of letting it burn CPU
            // in the background while its result is discarded.
            resetWorker();
            reject(new DOMException('Automatic segment discovery was cancelled.', 'AbortError'));
        };
        const onMessage = event => {
            if(event.data?.id !== id) return;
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
            reject(new Error('The climb scan worker failed.'));
        };
        signal?.addEventListener('abort', onAbort, {once: true});
        worker.addEventListener('message', onMessage);
        worker.addEventListener('error', onError);
        worker.postMessage({id, activities});
    });
}

/**
 * Scan one batch of route activities for climbs, off the main thread when possible.
 * Worker unavailability or failure degrades to the inline scan so a missing or broken
 * worker never blocks discovery; cancellation propagates as an AbortError.
 */
export async function scanClimbs(activities, {signal} = {}) {
    if(typeof Worker !== 'function') return scanClimbsBatch(activities);
    try {
        return await scanWithWorker(activities, signal);
    } catch(error) {
        if(error?.name === 'AbortError') throw error;
        return scanClimbsBatch(activities);
    }
}
