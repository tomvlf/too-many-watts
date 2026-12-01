/**
 * Construct the ride tick worker. Kept in its own module because `import.meta.url` is ESM-only
 * and the Jest Babel config compiles to CommonJS; tests mock this module with a fake worker
 * (see test/watch/fake-worker.js) instead of loading the real one.
 */

import { trustedScriptURL } from './html.js';

// const timer = new Worker('./timer.js');
export const timer = new Worker(trustedScriptURL(new URL('./timer.js', import.meta.url)), {type: 'module'});
