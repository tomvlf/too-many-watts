/**
 * Dedicated-worker entry for the repeated-route matcher. The request handler is exported so
 * Jest can exercise the protocol without a real Worker; the self-registration below only runs
 * in an actual worker context, where no `window` global exists.
 *
 * The matcher has no work budget (proposals/segment-discovery-no-limits/): the whole history
 * is matched, so this worker may run for a while on large histories. Cancellation is handled
 * by the client terminating the worker; an interrupted scan restarts deterministically.
 */

import { discoverSegmentsAsync } from './segment-discovery.js';

// True only in a real worker context, never in a window (see the climb-worker precedent).
const inWorkerContext = typeof window === 'undefined' &&
    typeof self?.postMessage === 'function';

export async function handleMatchingRequest(request) {
    const candidates = await discoverSegmentsAsync(request?.activities ?? [], {
        onProgress: progress => {
            if(inWorkerContext) self.postMessage({id: request?.id, progress});
        },
    });
    return {
        id: request?.id,
        candidates,
        matchingPairEvaluations: candidates.matchingPairEvaluations ?? 0,
    };
}

if(inWorkerContext) {
    self.onmessage = event => {
        handleMatchingRequest(event.data).then(
            result => self.postMessage(result),
            error => self.postMessage({id: event.data?.id,
                error: error?.message ?? 'The segment matching failed.'}));
    };
}
