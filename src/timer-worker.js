/**
 * Construct the ride tick worker. Kept in its own module because `import.meta.url` is ESM-only
 * and the Jest Babel config compiles to CommonJS; tests mock this module with a fake worker
 * (see test/watch/fake-worker.js) instead of loading the real one.
 */

import { trustedScriptURL } from './html.js';

// The URL is hoisted out of the Worker call so Parcel rewrites the import.meta.url
// reference to the emitted worker bundle; trustedScriptURL then wraps the resolved URL
// for the enforcing Trusted Types policy. Wrapping the new URL inline inside the Worker
// call hides it from Parcel's asset rewriting, which leaves a literal ./timer.js URL in
// the production bundle that no server ever provides (dist-only container image).
const timerUrl = new URL('./timer.js', import.meta.url);
export const timer = new Worker(trustedScriptURL(timerUrl), {type: 'module'});
