#!/usr/bin/env node
/*
 * Renders every mockup page in headless Chromium and writes PNG screenshots
 * (next to this script in png/) for review without a browser. Pages load over
 * a throwaway local HTTP server (the app CSS references background images,
 * which file:// blocks via CORS). The run fails on page errors, failed requests
 * or zero-size charts, so a broken stylesheet link or invalid SVG cannot slip
 * through silently; the tabbed mockup additionally verifies its tab switching.
 *
 *   node proposals/activity-detail-redesign/mockups/screenshot.mjs
 */

import { createServer } from 'node:http';
import { mkdirSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const pngDir = join(repoRoot, 'proposals', 'activity-detail-redesign', 'mockups', 'png');
mkdirSync(pngDir, {recursive: true});

const TYPES = {'.css': 'text/css', '.html': 'text/html', '.png': 'image/png', '.svg': 'image/svg+xml'};
const server = createServer((request, response) => {
    try {
        const file = join(repoRoot, decodeURIComponent(request.url.split('?')[0]).replace(/^\/+/, ''));
        const body = readFileSync(file);
        response.writeHead(200, {'content-type': TYPES[extname(file)] || 'application/octet-stream'});
        response.end(body);
    } catch {
        response.writeHead(404);
        response.end('not found');
    }
}).listen(0, '127.0.0.1');
await new Promise(resolve => server.on('listening', resolve));
const base = `http://127.0.0.1:${server.address().port}/`;

const pages = ['index', 'recommended', 'option-01-hero-map', 'option-02-splits', 'option-03-segments',
    'option-04-analysis-chart', 'option-05-ride-report', 'option-06-ride-report-tabs', 'option-07-achievements',
    'option-08-training-impact', 'option-09-zone-histograms', 'option-10-verdict'];

const browser = await chromium.launch();
const problems = [];

async function capture(name, {scheme = 'sage', mobile = false} = {}) {
    const context = await browser.newContext({viewport: mobile ? {width: 390, height: 844} : {width: 1440, height: 1000}});
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(`pageerror: ${error.message}`));
    page.on('console', message => { if(message.type() === 'error') errors.push(`console: ${message.text()}`); });
    page.on('requestfailed', request => errors.push(`requestfailed: ${request.url()}`));
    page.on('response', response => { if(response.status() >= 400) errors.push(`http ${response.status()}: ${response.url()}`); });
    await page.goto(`${base}proposals/activity-detail-redesign/mockups/${name}.html`, {waitUntil: 'load'});
    if(scheme !== 'sage') await page.evaluate(id => { document.body.dataset.colorScheme = id; }, scheme);
    if(mobile) await page.evaluate(() => document.body.classList.add('mobile-app'));
    await page.waitForTimeout(150);

    if(name === 'option-06-ride-report-tabs') {
        const tabs = page.locator('.mock-tabs [role="tab"]');
        const count = await tabs.count();
        for(let index = 0; index < count; index++) {
            await tabs.nth(index).click();
            const open = await page.locator(`[data-tab-panel]:not([hidden])`).count();
            if(open !== 1) problems.push(`${name}: tab ${index} left ${open} visible panels (expected 1)`);
        }
        await tabs.nth(0).click();
    }

    // Every chart, route and histogram SVG must occupy real space when visible.
    const sizes = await page.evaluate(() => [...document.querySelectorAll('svg')].flatMap(svg => {
        if(svg.closest('[hidden]')) return [];
        const box = svg.getBoundingClientRect();
        const view = svg.getAttribute('viewBox') || '';
        return Number.parseFloat(view) >= 200 ? [{label: svg.getAttribute('aria-label') || 'svg',
            width: box.width, height: box.height}] : [];
    }));
    for(const size of sizes) {
        if(size.width < 100 || size.height < 30) problems.push(`${name}: chart svg too small (${Math.round(size.width)}x${Math.round(size.height)}): ${size.label}`);
    }

    const suffix = mobile ? '-mobile' : scheme !== 'sage' ? `-${scheme}` : '';
    await page.screenshot({path: join(pngDir, `${name}${suffix}.png`), fullPage: !mobile});
    if(errors.length) problems.push(`${name}${suffix}: ${errors.join(' | ')}`);
    await context.close();
}

for(const name of pages) await capture(name);
await capture('recommended', {scheme: 'slate'});
await capture('recommended', {scheme: 'brand'});
await capture('recommended', {mobile: true});

await browser.close();
server.close();

if(problems.length) {
    console.error('Mockup verification failed:');
    for(const problem of problems) console.error(` - ${problem}`);
    process.exit(1);
}
console.log(`Verified ${pages.length} pages (tabs, layouts, schemes, chart geometry); screenshots written to ${pngDir}`);
