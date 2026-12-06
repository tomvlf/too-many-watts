// Re-runnable probe: dump the full smarttrainerapps.com app table to JSON.
// Run from the repo root: node proposals/competitor-positioning/scrape-smarttrainerapps.mjs
// Writes proposals/competitor-positioning/smarttrainerapps.json next to this script.

import {chromium} from 'playwright';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import {writeFileSync} from 'node:fs';

const root = dirname(fileURLToPath(import.meta.url));
const outPath = join(root, 'smarttrainerapps.json');

const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto('https://smarttrainerapps.com/', {waitUntil: 'networkidle', timeout: 60000});

const apps = await page.evaluate(() => {
    const rows = Array.from(document.querySelectorAll('table tbody tr'));
    return rows.map(row => {
        const cells = Array.from(row.querySelectorAll('td')).map(td => td.innerText.trim());
        return {
            launch: cells[1] || '',
            name: cells[2] ? cells[2].split('\n')[0].trim() : '',
            description: cells[2] ? cells[2].split('\n').slice(1).join(' ').trim() : '',
            price: cells[4] || '',
            tags: cells[5] || '',
            href: (row.querySelector('a') || {}).href || '',
        };
    }).filter(app => app.name);
});

const stats = await page.evaluate(() => {
    const text = document.body.innerText;
    const header = text.slice(0, text.indexOf('Kilometre table'));
    return header;
});

writeFileSync(outPath, JSON.stringify({scrapedAt: new Date().toISOString(), count: apps.length, stats, apps}, null, 2));
console.log(`Wrote ${apps.length} apps to ${outPath}`);
await browser.close();
