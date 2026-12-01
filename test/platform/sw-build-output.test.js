/** @jest-environment node */
/**
 * Build-level check that the real `npm run build` chain publishes the service worker at the URL
 * the bundled app registers. It copies the editable source into a disposable workspace, reuses
 * installed dependencies, runs the actual build script from package.json, then verifies that the
 * worker file exists in dist, is byte-identical to src/sw.js, and sits at the path the built
 * bundle resolves for `new URL('../sw.js', import.meta.url)`. It neither publishes a release nor
 * changes this checkout's dist output.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

test('production build serves a service worker at the registered URL', () => {
    const root = process.cwd();
    const workspace = mkdtempSync(path.join(tmpdir(), 'too-many-watts-sw-build-'));
    try {
        cpSync(path.join(root, 'src'), path.join(workspace, 'src'), {recursive: true});
        cpSync(path.join(root, 'scripts'), path.join(workspace, 'scripts'), {recursive: true});
        for(const name of ['package.json', '.babelrc', '.htmlnanorc']) {
            copyFileSync(path.join(root, name), path.join(workspace, name));
        }
        symlinkSync(path.join(root, 'node_modules'), path.join(workspace, 'node_modules'),
            process.platform === 'win32' ? 'junction' : 'dir');

        // Run the real build chain exactly as package.json defines it, so removing or
        // reordering a build step fails here instead of shipping a missing worker file.
        // Prefer the running npm's cli through the node binary; fall back to the platform shim
        // (shell:true on Windows, where npm.cmd cannot be spawned directly without a shell).
        if(process.env.npm_execpath) {
            execFileSync(process.execPath, [process.env.npm_execpath, 'run', 'build'],
                {cwd: workspace, timeout: 180000});
        } else {
            const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
            execFileSync(npm, ['run', 'build'],
                {cwd: workspace, timeout: 180000, shell: process.platform === 'win32'});
        }

        const dist = path.join(workspace, 'dist');
        const worker = readFileSync(path.join(root, 'src', 'sw.js'), 'utf8');
        expect(readFileSync(path.join(dist, 'sw.js'), 'utf8')).toBe(worker);

        // The registration URL in the built bundle resolves to a file that exists in dist.
        const bundle = readdirSync(dist).find(name => name.endsWith('.js') &&
            readFileSync(path.join(dist, name), 'utf8').includes('serviceWorker.register'));
        expect(bundle).toBeDefined();
        const match = readFileSync(path.join(dist, bundle), 'utf8')
            .match(/new URL\("([^"]+)",\s*import\.meta\.url\)/u);
        expect(match).not.toBeNull();
        const registered = new URL(match[1], `https://toomanywatts.eu/${bundle}`);
        expect(registered.pathname).toBe('/sw.js');
        expect(existsSync(path.join(dist, registered.pathname))).toBe(true);

        // The offline precache manifest lists the published worker.
        const manifest = JSON.parse(readFileSync(path.join(dist, 'offline-assets.json'), 'utf8'));
        expect(manifest.assets).toContain(registered.pathname);
    } finally {
        rmSync(workspace, {recursive: true, force: true});
    }
}, 300000);
