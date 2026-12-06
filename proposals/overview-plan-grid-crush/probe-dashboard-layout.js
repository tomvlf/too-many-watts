// Reproduces the crushed Overview plan section (proposal overview-plan-grid-crush).
//
// Prerequisite: the dev server (`npm start`, http://localhost:1234).
// Run from the repo root:
//   node proposals/overview-plan-grid-crush/probe-dashboard-layout.js
//
// Prints the measured geometry of the coaching panel and the coach intro card on
// #/dashboard and saves a viewport screenshot next to this script. With the bug
// present, the coaching panel measures ~70px wide and the .coach-intro card
// ~88px (one bento column); after the fix both span the overview grid row.

import { chromium } from '@playwright/test';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

(async () => {
    const browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const logs = [];
    page.on('pageerror', e => logs.push(`[pageerror] ${e.message}`));
    await page.goto('http://localhost:1234/#/dashboard', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForSelector('.overview-page', { timeout: 30000 });
    await page.waitForTimeout(500);

    const info = await page.evaluate(() => {
        const rect = el => {
            const r = el.getBoundingClientRect();
            return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
        };
        const intro = document.querySelector('.coach-intro');
        const panel = document.querySelector('coaching-panel');
        const plan = document.querySelector('.overview-plan');
        return {
            scheme: document.documentElement.dataset.colorScheme,
            overviewPage: document.querySelector('.overview-page') ? rect(document.querySelector('.overview-page')) : null,
            planSection: plan ? rect(plan) : null,
            coachPanel: panel ? rect(panel) : null,
            introCard: intro ? rect(intro) : null,
        };
    });
    console.log(JSON.stringify(info, null, 2));
    if (logs.length) console.log('Page errors:', logs.join('\n'));
    await page.screenshot({ path: `${here}/today-crushed-1440.png` });
    await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
