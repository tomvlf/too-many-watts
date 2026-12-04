/**
 * Remove source maps from the production build. Source maps reconstruct the original source from
 * the bundled output, so publishing them lets anyone read the application's full source. This step
 * deletes every `.map` file and strips the trailing `//# sourceMappingURL=` comment from each
 * JavaScript bundle so browsers do not attempt to fetch a map that is no longer served.
 *
 * Parcel may still be flushing writes when this runs on Windows, so the pass polls until no new
 * `.map` files appear for several consecutive checks, capped at a maximum elapsed time so the
 * build can never hang indefinitely.
 */
import { readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';

import { join } from 'node:path';

const root = 'dist';

function files(directory) {

    return readdirSync(directory).flatMap(name => {

        const path = join(directory, name);
        return statSync(path).isDirectory() ? files(path) : [path];

    });
}

function stripMaps() {

    let removed = 0;
    for(const path of files(root)) {

        if(path.endsWith('.map')) {

            rmSync(path);
            removed += 1;
            continue;

        }
        if(path.endsWith('.js')) {

            const text = readFileSync(path, 'utf8');
            // Remove the sourceMappingURL comment and the newline before it, then
            // restore a single trailing newline so the bundle stays well-formed.
            const stripped = text.replace(/\n?\/\/# sourceMappingURL=[^\n]*\s*$/u, '').replace(/\s*$/u, '\n');
            if(stripped !== text) writeFileSync(path, stripped);

        }

    }
    return removed;

}

let total = 0;
let stableChecks = 0;
const maxWaitMs = 10_000;
const checkIntervalMs = 200;
const requiredStableChecks = 5;
const deadline = Date.now() + maxWaitMs;
while(stableChecks < requiredStableChecks && Date.now() < deadline) {

    const removed = stripMaps();
    total += removed;
    stableChecks = removed > 0 ? 0 : stableChecks + 1;
    if(stableChecks < requiredStableChecks && Date.now() < deadline) {

        // Parcel's async writes settle within a few hundred ms on Windows.
        const until = Date.now() + checkIntervalMs;
        while(Date.now() < until) { /* wait */ }

    }

}

console.log(`Stripped ${total} source map file${total === 1 ? '' : 's'} from ${root}.`);
