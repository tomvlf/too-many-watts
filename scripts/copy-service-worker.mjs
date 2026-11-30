/**
 * Publish the offline service worker at the stable URL the app registers. Parcel leaves the
 * `new URL('../sw.js', import.meta.url)` reference in the bundled pwa module untouched, so at
 * runtime the browser asks the origin for `/sw.js`. Without this step the worker file is missing
 * from the build output and registration fails with a 404. The worker is copied verbatim because
 * it must run exactly as written, not wrapped as a Parcel bundle.
 */
import { copyFileSync } from 'node:fs';
import { join } from 'node:path';

const root = 'dist';

copyFileSync(join('src', 'sw.js'), join(root, 'sw.js'));

console.log(`Copied src/sw.js to ${root}/sw.js.`);
