/**
 * Renders the background-art mockups in mockup.html across all nine color schemes
 * and writes contact sheets to screenshots/ next to this script. Run from anywhere:
 *   node proposals/backgrounds/shots.mjs
 * Requires the repo devDependency playwright and a local Chromium.
 * Raw per-scheme captures land in shots/ (gitignored); only the sheets in
 * screenshots/ are kept as the proposal record.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const here = fileURLToPath(new URL('.', import.meta.url));
const shotsDir = here + 'shots/';
const outDir = here + 'screenshots/';
mkdirSync(shotsDir, { recursive: true });
mkdirSync(outDir, { recursive: true });

const SCHEMES = ['brand', 'slate', 'charcoal', 'dusk', 'paper', 'sage', 'volt', 'graphite', 'plum'];
const LABELS = {
    brand: 'brand (default light)', slate: 'slate night', charcoal: 'soft charcoal',
    dusk: 'dusk blue', paper: 'warm paper', sage: 'sage light',
    volt: 'volt', graphite: 'graphite mono', plum: 'deep plum',
};
const PROPOSALS = ['baseline', 'ridge', 'topo', 'profile', 'streaks'];
const mock = q => new URL('./mockup.html' + q, import.meta.url).href;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });

for (const p of PROPOSALS) {
    for (const s of SCHEMES) {
        await page.goto(mock(`?proposal=${p}&scheme=${s}`));
        await page.waitForTimeout(200);
        await page.screenshot({ path: `${shotsDir}${p}-${s}.png` });
    }
    console.log('captured', p);
}
// Sparse-page variants (art shows best on empty routes) for the four art proposals.
for (const p of PROPOSALS.slice(1)) {
    for (const s of ['brand', 'volt']) {
        await page.goto(mock(`?proposal=${p}&scheme=${s}&sparse=1`));
        await page.waitForTimeout(200);
        await page.screenshot({ path: `${shotsDir}sparse-${p}-${s}.png` });
    }
}

async function sheet(name, cells, cols, cellW, cellH) {
    const figures = cells.map(c =>
        `<figure><img src="${c.img}"><figcaption>${c.label}</figcaption></figure>`).join('');
    const html = `<!doctype html><meta charset="utf-8"><style>` +
        `body{margin:0;background:#1e1e22;font:bold 16px/1.2 system-ui,sans-serif}` +
        `.grid{display:grid;grid-template-columns:repeat(${cols},${cellW}px);gap:8px;padding:8px}` +
        `figure{margin:0}img{width:${cellW}px;height:${cellH}px;object-fit:cover;display:block}` +
        `figcaption{color:#ffdc5a;padding:5px 2px 0}</style><div class="grid">${figures}</div>`;
    writeFileSync(`${shotsDir}sheet-${name}.html`, html);
    await page.setViewportSize({ width: cols * (cellW + 8) + 8, height: 800 });
    await page.goto(new URL(`./shots/sheet-${name}.html`, import.meta.url).href);
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${outDir}sheet-${name}.png`, fullPage: true });
    console.log('sheet', name);
}

for (const p of PROPOSALS) {
    await sheet(p, SCHEMES.map(s => ({ img: `${p}-${s}.png`, label: `${LABELS[s]} [${s}]` })), 3, 560, 350);
}
await sheet('sparse', PROPOSALS.slice(1).flatMap(p => ['brand', 'volt'].map(s =>
    ({ img: `sparse-${p}-${s}.png`, label: `${p} on ${s} (sparse page)` }))), 2, 700, 437);

// Standalone preview of the raw SVGs (they are white-on-transparent, so they look
// blank when opened directly; preview.html shows them on dark and light backdrops).
await page.setViewportSize({ width: 940, height: 800 });
await page.goto(new URL('./preview.html', import.meta.url).href);
await page.waitForTimeout(150);
await page.screenshot({ path: outDir + 'preview-svgs.png', fullPage: true });
console.log('sheet preview-svgs');

await browser.close();
