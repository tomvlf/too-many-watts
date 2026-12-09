import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const BASE = 'http://localhost:4173';
const OUT = process.argv[2] || 'before';
const CONNECTION = JSON.stringify({
    apiKey: 'probe-key-not-real',
    athleteId: 'i130814',
    oldest: '2024-12-06',
    lastSuccess: new Date('2026-12-06T20:44:48+01:00').toISOString(),
});

mkdirSync('shots', { recursive: true });

const browser = await chromium.launch();
for (const { name, width, height, mobile } of [
    { name: 'desktop', width: 1280, height: 900, mobile: false },
    { name: 'mobile', width: 390, height: 844, mobile: true },
]) {
    const context = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile });
    await context.addInitScript(([key, value]) => window.localStorage.setItem(key, value), ['too-many-watts-intervals-v1', CONNECTION]);
    await context.route('**://intervals.icu/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
    const page = await context.newPage();
    page.on('pageerror', error => console.log(`[${name}] pageerror:`, error.message));
    await page.goto(`${BASE}/#/settings`);
    await page.waitForSelector('#settings-intervals', { timeout: 20000 });
    await page.waitForTimeout(2500);
    const panel = page.locator('#settings-intervals');
    await panel.scrollIntoViewIfNeeded();
    // Open the resync details if collapsed (desktop default open, mobile collapsed)
    const details = panel.locator('details.settings-advanced');
    if (await details.count() && !(await details.getAttribute('open'))) await details.evaluate(el => { el.open = true; });
    await page.waitForTimeout(400);
    await panel.screenshot({ path: `shots/${OUT}-${name}.png` });
    await context.close();
}
await browser.close();
console.log('saved shots/' + OUT + '-{desktop,mobile}.png');
