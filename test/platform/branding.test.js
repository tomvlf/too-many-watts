/** @jest-environment node */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const source = resolve('src');
const css = path => readFileSync(resolve(source, path), 'utf8');
const pngDimensions = path => {
    const bytes = readFileSync(resolve(source, path));
    expect(bytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
};

test('install manifest supplies correctly sized ordinary and distinct maskable icons', () => {
    const manifest = JSON.parse(readFileSync(resolve(source, 'manifest.webmanifest'), 'utf8'));
    const standard = manifest.icons.filter(icon => !icon.purpose || icon.purpose === 'any');
    expect(standard.map(icon => icon.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']));
    const maskable = manifest.icons.find(icon => icon.purpose === 'maskable');
    expect(maskable).toBeDefined();
    expect(standard.some(icon => icon.src === maskable.src)).toBe(false);
    for(const icon of manifest.icons) {
        expect(icon.type).toBe('image/png');
        expect(pngDimensions(icon.src)).toEqual(icon.sizes.split('x').map(Number));
    }
});

test.each(['index.html', 'privacy.html'])('%s points to correctly sized browser and touch icons', page => {
    const html = readFileSync(resolve(source, page), 'utf8');
    const icons = [...html.matchAll(/<link rel="(?:apple-touch-icon|icon)"[^>]*sizes="(\d+)x\d+" href="([^"]+)"/g)];
    expect(icons).toHaveLength(4);
    for(const [, size, path] of icons) expect(pngDimensions(path)).toEqual([Number(size), Number(size)]);
});

test('page backdrop is a proposal motif from images/backgrounds, never the logo mark', () => {
    const cyberpunk = css('css/cyberpunk.css');
    const backdrop = cyberpunk.match(/body\.platform-app::before\s*{[^}]*}/);
    expect(backdrop).toBeTruthy();
    expect(backdrop[0]).toMatch(/images\/backgrounds\/bg-[a-z-]+\.png/);
    expect(backdrop[0]).not.toMatch(/images\/logo/);
    // The logo watermark must not be used as a page or hero background anywhere.
    for(const sheet of ['css/base.css', 'css/platform.css', 'css/cyberpunk.css', 'css/schemes.css']) {
        const body = css(sheet);
        for(const rule of body.matchAll(/(body\.platform-app::before|\.overview-today::before)\s*{[^}]*}/g)) {
            expect(rule[0]).not.toMatch(/images\/logo/);
        }
    }
});

test.each(['brand', 'slate', 'charcoal', 'dusk', 'paper', 'sage', 'volt', 'graphite', 'plum'])(
    'color scheme "%s" links an existing backdrop SVG and an art opacity', scheme => {
    const cyberpunk = css('css/cyberpunk.css');
    const schemes = css('css/schemes.css');
    let block;
    if(scheme === 'brand') {
        // brand is the default carried by the ::before rule in cyberpunk.css
        block = cyberpunk.match(/body\.platform-app::before\s*{[^}]*}/)[0];
    } else {
        // pick the scheme's own blocks (token block + ::before backdrop rule),
        // not the shared dark-scheme selector group
        const blocks = [...schemes.matchAll(new RegExp(`data-color-scheme="${scheme}"\\][^{]*{[^}]*}`, 'g'))]
            .map(match => match[0]);
        block = blocks.find(candidate => candidate.includes('images/backgrounds/'));
        expect(block).toBeTruthy();
        expect(blocks.some(candidate => candidate.includes('--tmw-bg-art-opacity'))).toBe(true);
    }
    const image = block.match(/images\/backgrounds\/(bg-[a-z-]+\.png)/);
    expect(image).toBeTruthy();
    expect(existsSync(resolve(source, 'images/backgrounds', image[1]))).toBe(true);
    // the editable SVG master sits beside each PNG export (logo-folder pattern)
    expect(existsSync(resolve(source, 'images/backgrounds', image[1].replace(/\.png$/, '.svg')))).toBe(true);
});

test.each(['slate', 'charcoal', 'dusk', 'paper', 'sage', 'volt', 'graphite', 'plum'])(
    'color scheme "%s" tints the menu chrome (sidebar and nav tokens)', scheme => {
    const schemes = css('css/schemes.css');
    // pick the scheme's own token block, not the shared dark-scheme selector group
    const blocks = [...schemes.matchAll(new RegExp(`data-color-scheme="${scheme}"\\][^{]*{[^}]*}`, 'g'))]
        .map(match => match[0]);
    const block = blocks.find(candidate => candidate.includes('--tmw-sidebar'));
    expect(block).toBeTruthy();
    for(const token of ['--tmw-sidebar', '--tmw-nav-link', '--tmw-nav-active-bg', '--tmw-nav-active-text',
        '--tmw-nav-bottom', '--tmw-nav-line', '--tmw-nav-strong']) {
        expect(block).toContain(token);
    }
});

test('light schemes carry a light menu with the dark logo mark, dark schemes keep the white mark', () => {
    const schemes = css('css/schemes.css');
    for(const scheme of ['paper', 'sage']) {
        const rule = schemes.match(new RegExp(`data-color-scheme="${scheme}"\\][^{]*#platform \\.brand-mark\\s*{[^}]*}`));
        expect(rule).toBeTruthy();
        const mark = rule[0].match(/url\("([^"]+)"\)/);
        expect(mark[1]).toContain('too-many-watts-mark.png');
        expect(mark[1]).not.toContain('mark-white');
        expect(existsSync(resolve(source, mark[1].replace('../', '')))).toBe(true);
    }
    // the default (brand) menu keeps the white mark on the navy sidebar
    const platform = css('css/platform.css');
    expect(platform).toMatch(/#platform \.brand-mark\s*{[^}]*too-many-watts-mark-white\.png/);
});

test('ride cockpit and forced-colors mode hide the backdrop layer', () => {
    const cyberpunk = css('css/cyberpunk.css');
    expect(cyberpunk).toMatch(/body\.platform-app\[data-route="player"\]::before[^{]*{\s*display:\s*none/);
    const forcedColors = cyberpunk.match(/@media \(forced-colors: active\) {[^@]*}/g);
    expect(forcedColors.some(block => block.includes('body.platform-app::before'))).toBe(true);
});

test('page panels carry a subtle per-scheme backdrop motif, never the logo mark', () => {
    const cyberpunk = css('css/cyberpunk.css');
    const schemes = css('css/schemes.css');
    const panel = cyberpunk.match(/\.platform-app \.panel:not\(\.hero\)::before\s*{[^}]*}/);
    expect(panel).toBeTruthy();
    expect(panel[0]).toMatch(/images\/backgrounds\/bg-[a-z-]+\.png/);
    expect(panel[0]).not.toMatch(/images\/logo/);
    expect(panel[0]).toMatch(/--tmw-panel-art-opacity/);
    // cockpit and forced-colors hide the panel motif as well
    expect(cyberpunk).toMatch(/data-route="player"\][^{]*\.panel::before\s*{\s*display:\s*none/);
    const forcedColors = cyberpunk.match(/@media \(forced-colors: active\) {[^@]*}/g);
    expect(forcedColors.some(block => block.includes('.panel::before'))).toBe(true);
    // scheme groups swap the panel motif, same mapping as the page backdrop
    for(const [scheme, file] of [['slate', 'bg-profile'], ['volt', 'bg-streaks'], ['sage', 'bg-topo']]) {
        const rule = schemes.match(new RegExp(`data-color-scheme="${scheme}"\\][^{]*\\.panel:not\\(\\.hero\\)::before[^{]*{[^}]*}`));
        expect(rule).toBeTruthy();
        expect(rule[0]).toContain(`images/backgrounds/${file}.png`);
    }
});

test('ride cockpit follows the selected color scheme instead of a pinned light palette', () => {
    const schemes = css('css/schemes.css');
    const cyberpunk = css('css/cyberpunk.css');
    // No scheme selector may exclude the player route any more.
    expect(schemes).not.toContain(':not([data-route="player"])');
    // The cockpit must not pin its own light surface tokens.
    expect(cyberpunk).not.toMatch(/data-route="player"\]\s*{[^}]*--platform-panel:\s*#fff/i);
    // Cockpit tokens derive from the shared platform tokens, so schemes re-tint them.
    const panel = cyberpunk.match(/data-route="player"\] \.ride-panel\s*{[^}]*}/);
    expect(panel).toBeTruthy();
    expect(panel[0]).toContain('--ride-surface: var(--platform-panel)');
    expect(panel[0]).toContain('--ride-border: var(--platform-border)');
    expect(panel[0]).toContain('--ride-text: var(--platform-text)');
    expect(panel[0]).toContain('--ride-zone: var(--platform-accent)');
    // Dark schemes flip the ride target-state chips for contrast on dark surfaces.
    const dark = schemes.match(/color-scheme:\s*dark;[^}]*}/);
    expect(dark).toBeTruthy();
    expect(dark[0]).toContain('--ride-ok-text');
    expect(dark[0]).toContain('--ride-danger-text');
    // The backdrop motif stays hidden on the cockpit in every scheme.
    expect(cyberpunk).toMatch(/body\.platform-app\[data-route="player"\]::before[^{]*{\s*display:\s*none/);
});
