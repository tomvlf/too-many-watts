/** @jest-environment node */
/**
 * Runs the real source-map stripper on a disposable directory. Checks that every `.map` file is
 * removed and that the trailing `//# sourceMappingURL=` comment is stripped from each JavaScript
 * bundle, so the production build never publishes the original source.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let directory;
beforeEach(() => { directory = mkdtempSync(join(tmpdir(), 'too-many-watts-sourcemaps-')); });
afterEach(() => { rmSync(directory, {recursive: true, force: true}); });

test('removes source map files and strips sourceMappingURL comments from the build', () => {
    const dist = join(directory, 'dist');
    mkdirSync(dist, {recursive: true});
    writeFileSync(join(dist, 'app.js'), 'console.log(1);\n//# sourceMappingURL=app.js.map\n');
    writeFileSync(join(dist, 'app.js.map'), '{"version":3,"sources":["src/app.js"]}');
    writeFileSync(join(dist, 'ui.js'), 'console.log(2);\n//# sourceMappingURL=ui.js.map');
    writeFileSync(join(dist, 'ui.js.map'), '{"version":3,"sources":["src/ui.js"]}');
    writeFileSync(join(dist, 'style.css'), 'body{color:red}');

    execFileSync(process.execPath, [join(process.cwd(), 'scripts/strip-source-maps.mjs')], {cwd: directory});

    // No .map files remain.
    const remaining = require('node:fs').readdirSync(dist);
    expect(remaining.filter(name => name.endsWith('.map'))).toEqual([]);

    // sourceMappingURL comments are gone from the JS bundles.
    expect(readFileSync(join(dist, 'app.js'), 'utf8')).toBe('console.log(1);\n');
    expect(readFileSync(join(dist, 'ui.js'), 'utf8')).toBe('console.log(2);\n');

    // Non-JS assets are left untouched.
    expect(readFileSync(join(dist, 'style.css'), 'utf8')).toBe('body{color:red}');
});