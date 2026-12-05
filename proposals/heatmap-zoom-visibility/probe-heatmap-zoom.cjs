/*
 * Probe: verify the route heatmap stays visible when the Leaflet map is zoomed out.
 *
 * Run from the repo root against a dev server (`npm start`):
 *   node proposals/heatmap-zoom-visibility/probe-heatmap-zoom.cjs [output-dir]
 *
 * Seeds a synthetic route-heatmap cache in localStorage (no tiles, no network), opens #/heatmap,
 * then measures "warm" (amber/orange/red) pixels on the map canvas at each zoom level.
 * Exits non-zero if any tested zoom level shows fewer than 200 warm pixels.
 */
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright-core');

const outDir = process.argv[2] || '/tmp/heatmap-probe-shots';
fs.mkdirSync(outDir, { recursive: true });

async function seedJSON() {
    const signatureURL = 'file://' +
        path.join(__dirname, '..', '..', 'src', 'activity', 'route-signature.js');
    const { cellsFor } = await import(signatureURL);
    const loop = (cx, cy, r, n) => Array.from({ length: n + 1 }, (_, i) => {
        const a = 2 * Math.PI * i / n;
        return [cx + r * Math.cos(a) * 0.8, cy + r * Math.sin(a)];
    });
    const routes = [loop(52.09, 5.12, 0.02, 40), loop(52.09, 5.12, 0.013, 40), loop(52.09, 5.12, 0.006, 24),
        [[52.09, 5.12], [52.11, 5.18], [52.13, 5.21]], [[52.09, 5.12], [52.06, 5.05], [52.045, 4.98]],
        loop(51.95, 5.4, 0.01, 20)];
    const records = {};
    routes.forEach((route, index) => { records[`route${index}`] = cellsFor(route); });
    return JSON.stringify({ version: 1, records });
}

async function main() {
    const seed = await seedJSON();
    const browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const logs = [];
    page.on('pageerror', err => logs.push(`pageerror: ${err.message}`));
    await page.addInitScript(([seedText]) => {
        localStorage.setItem('route-heatmap-cache', seedText);
        localStorage.setItem('maps', JSON.stringify({ interactive: true, tileLayerUrl: '' }));
    }, [seed]);
    await page.goto('http://localhost:1234/#/heatmap');
    await page.waitForSelector('[data-heatmap-map] canvas', { timeout: 20000 });
    await page.waitForTimeout(800);

    const measure = async label => {
        const stats = await page.evaluate(() => {
            const canvas = document.querySelector('[data-heatmap-map] canvas');
            const sample = document.createElement('canvas');
            sample.width = canvas.width; sample.height = canvas.height;
            const ctx = sample.getContext('2d');
            ctx.drawImage(canvas, 0, 0);
            const { data } = ctx.getImageData(0, 0, sample.width, sample.height);
            let warm = 0, opaque = 0;
            for(let i = 0; i < data.length; i += 4) {
                const r = data[i], b = data[i + 2], a = data[i + 3];
                if(a > 0 && r > b + 40 && r > 100) warm += 1;
                if(a > 200) opaque += 1;
            }
            return { warm, opaque, width: sample.width, height: sample.height };
        });
        console.log(`${label}: warm px = ${stats.warm}, opaque px = ${stats.opaque}, canvas ${stats.width}x${stats.height}`);
        await page.screenshot({ path: path.join(outDir, `${label}.png`) });
        return stats;
    };

    const results = [];
    results.push(await measure('fit'));
    for(const label of ['out1', 'out2', 'out3', 'out4', 'out5', 'out6']) {
        await page.click('[data-map-zoom="out"]');
        await page.waitForTimeout(700);
        results.push(await measure(label));
    }
    for(const label of ['in1', 'in2', 'in3', 'in4', 'in5', 'in6', 'in7', 'in8']) {
        await page.click('[data-map-zoom="in"]');
        await page.waitForTimeout(400);
    }
    results.push(await measure('street'));
    if(logs.length) console.log('page errors:', logs.join('\n'));
    await browser.close();
    const failures = results.filter(r => r.warm < 200);
    if(failures.length) { console.error('HEATMAP INVISIBLE AT', failures.length, 'ZOOM LEVEL(S)'); process.exit(1); }
    console.log('OK: heatmap visible at every tested zoom level');
}

main().catch(error => { console.error(error); process.exit(1); });
