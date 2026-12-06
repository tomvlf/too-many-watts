/**
 * Dedicated-worker entry for the climb scan. The request handler is exported so Jest can
 * exercise the protocol without a real Worker; the self-registration below only runs in
 * an actual worker context, where no `window` global exists.
 */

import { scanClimbsBatch } from './climb-scan.js';

export function handleScanRequest(request) {
    return {
        id: request?.id,
        candidates: scanClimbsBatch(request?.activities),
    };
}

if(typeof window === 'undefined' && typeof self?.postMessage === 'function') {
    self.onmessage = event => {
        try {
            self.postMessage(handleScanRequest(event.data));
        } catch(error) {
            self.postMessage({id: event.data?.id,
                error: error?.message ?? 'The climb scan failed.'});
        }
    };
}
