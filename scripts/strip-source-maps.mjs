/**
 * Remove source maps from the production build. Source maps reconstruct the original source from
 * the bundled output, so publishing them lets anyone read the application's full source. This step
 * deletes every `.map` file and strips the trailing `//# sourceMappingURL=` comment from each
 * JavaScript bundle so browsers do not attempt to fetch a map that is no longer served.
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

console.log(`Stripped ${removed} source map file${removed === 1 ? '' : 's'} from ${root}.`);