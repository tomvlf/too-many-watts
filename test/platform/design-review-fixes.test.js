/**
 * Contract tests for the design-review fixes (proposals/design-review): focus-ring
 * contrast and the programmatic-focus ring on the route title, the settings-head focus
 * indicator, the mobile hero flex gap, scheme-aware browser chrome, and the remaining
 * web-interface-guideline items (transition: all, img dimensions, touch-action,
 * text-wrap). Source-level assertions, same style as branding.test.js.
 */

/** @jest-environment node */

import { readFileSync } from 'node:fs';

import { resolve } from 'node:path';


const source = resolve('src');

const read = path => readFileSync(resolve(source, path), 'utf8');

const cyberpunk = read('css/cyberpunk.css');
const platform = read('css/platform.css');
const schemes = read('css/schemes.css');
const base = read('css/base.css');
const indexHtml = read('index.html');
const ui = read('platform/ui.js');

test('focus ring uses a token that holds >=3:1 on light surfaces and switches to cyan on dark schemes', () => {

    expect(cyberpunk).toMatch(/--tmw-focus-ring:\s*var\(--tmw-blue\)/);
    expect(cyberpunk).toMatch(/#platform :focus-visible[^{]*{[^}]*outline:\s*3px solid var\(--tmw-focus-ring\)/);
    expect(platform).not.toMatch(/:focus[^{]*{[^}]*#87cfff/);
    const darkBlock = schemes.match(/body\.platform-app\[data-color-scheme="slate"\]:not\(\[data-route="player"\]\),[\s\S]*?--tmw-focus-ring:\s*var\(--tmw-cyan\)/);
    expect(darkBlock).toBeTruthy();
    for(const scheme of ['slate', 'charcoal', 'dusk', 'volt', 'graphite', 'plum']) {

        expect(darkBlock[0]).toContain(`data-color-scheme="${scheme}"`);
    }
});

test('programmatic route-announcement targets do not paint a focus ring', () => {

    expect(cyberpunk).toMatch(/#platform #route-title:focus,\s*#platform #main-content:focus\s*{[^}]*outline:\s*none/);
});

test('settings section heads keep a keyboard focus indicator', () => {

    expect(cyberpunk).not.toMatch(/settings-group--head:focus\s*{\s*outline:\s*none/);
});

test('mobile today-hero sizes its text block to content instead of a 380px vertical basis', () => {

    const mobile = cyberpunk.match(/@media \(max-width: 700px\) {[\s\S]*$/);
    expect(mobile).toBeTruthy();
    expect(mobile[0]).toMatch(/\.overview-today-main\s*{\s*flex:\s*0 0 auto/);
});

test('dark schemes make the today-hero opaque so the backdrop mask edge cannot seam through', () => {

    expect(schemes).toMatch(/--tmw-hero-today:\s*linear-gradient\(112deg, var\(--tmw-card\) 0%, var\(--tmw-card-soft\) 100%\)/);
});

test('no transition: all remains in the base stylesheet', () => {

    expect(base).not.toMatch(/transition:\s*all\b/);
    expect(base).not.toMatch(/-webkit-transition:\s*all\b/);
});

test('base stylesheet restores a keyboard focus fallback and removes double-tap delay', () => {

    expect(base).toMatch(/a:focus-visible,\s*button:focus-visible[^{]*{[^}]*outline:\s*2px solid/);
    expect(base).toMatch(/a, button, input, select, textarea, summary\s*{\s*touch-action:\s*manipulation/);
});

test('headings and hero titles wrap with balance', () => {

    expect(platform).toMatch(/#platform h1\s*{[^}]*text-wrap:\s*balance/);
    expect(platform).toMatch(/#platform h2\s*{[^}]*text-wrap:\s*balance/);
    expect(cyberpunk).toMatch(/#platform \.hero-title\s*{[^}]*text-wrap:\s*balance/);
});

test('route eyebrow and sidebar chrome are sentence case; card stat labels stay uppercase', () => {

    expect(platform).toMatch(/#platform #route-subtitle\s*{[^}]*text-transform:\s*none/);
    expect(platform).toMatch(/#platform \.brand-tagline\s*{[^}]*text-transform:\s*none/);
    expect(cyberpunk).toMatch(/\.sidebar-bottom\s*{[^}]*text-transform:\s*none/);
    expect(platform).toMatch(/#platform \.eyebrow\s*{[^}]*text-transform:\s*uppercase/);
});

test('connection icon declares intrinsic dimensions', () => {

    expect(indexHtml).toMatch(/<img class="app-connection--icon"[^>]*width="124" height="124"/);
});

test('color scheme application also drives root color-scheme and the theme-color meta', () => {

    expect(ui).toMatch(/export function applyColorScheme\(scheme\)/);
    expect(ui).toMatch(/document\.documentElement\.style\.colorScheme = dark \? 'dark' : 'light'/);
    expect(ui).toMatch(/meta\[name="theme-color"\][^;]*setAttribute\('content', dark \? '#071827' : '#f4f7fa'\)/);
    expect(ui).toMatch(/xf\.sub\('db:colorScheme', applyColorScheme\)/);
    expect(ui).toMatch(/if\(db\.colorScheme\) applyColorScheme\(db\.colorScheme\)/);
});

test('mobile calendar is flat: no card around the view, no table lines around the month grid', () => {

    expect(platform).toMatch(/\.mobile-app #legacy-slot \.training-calendar \{[^}]*border:\s*0[^}]*background:\s*transparent/);
    expect(platform).toMatch(/\.mobile-app #platform \.training-calendar--grid-wrap \{[^}]*border:\s*0[^}]*background:\s*transparent/);
    expect(platform).toMatch(/\.mobile-app #platform \.training-calendar--grid th,\s*\.mobile-app #platform \.training-calendar--grid td \{\s*border:\s*0/);
    expect(platform).toMatch(/\.mobile-app #platform \.training-calendar--grid thead th \{[^}]*background:\s*transparent/);
    expect(platform).toMatch(/\.calendar-week \{[^}]*border-top:\s*0[^}]*background:\s*transparent/);
    expect(platform).toMatch(/\.calendar-day\.outside-month \{\s*background:\s*transparent/);
    // The month-overview details row is not a card either (cyberpunk.css loads after platform.css).
    expect(cyberpunk).toMatch(/\.mobile-app #legacy-slot \.training-calendar \.mobile-details \{\s*border:\s*0[^}]*background:\s*transparent/);
});

test('mobile calendar text keeps breathing room from borders', () => {

    expect(platform).toMatch(/\.training-calendar--day \{[^}]*padding:\s*16px[^}]*border-radius:\s*16px/);
    expect(platform).toMatch(/\.training-calendar--day \.training-calendar--empty \{\s*padding:\s*12px 14px/);
    expect(platform).toMatch(/\.training-calendar \.mobile-details > summary \{\s*padding:\s*12px 2px/);
    expect(platform).toMatch(/calendar-day--select:focus-visible::after \{\s*outline:\s*2px solid var\(--tmw-focus-ring/);
});
