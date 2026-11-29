/**
 * Renders the navigation mockups in mockups.html to screenshots/ next to this script.
 * Run from anywhere:  node proposals/mobile-menu/mock-shots.mjs
 * Requires the repo's devDependency @playwright/test (playwright) and a local Chromium.
 */
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const here = fileURLToPath(new URL('.', import.meta.url));
const outDir = here + 'screenshots/';
mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch();
const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
});
const page = await context.newPage();
const mock = path => new URL('./mockups.html' + path, import.meta.url).href;
for (const [name, query] of [
    ['mock-a-closed', '?v=a'],
    ['mock-b-closed', '?v=b'],
    ['mock-b-open', '?v=b&open=1'],
    ['mock-c-open', '?v=c&open=1'],
]) {
    await page.goto(mock(query));
    await page.waitForTimeout(250);
    await page.screenshot({ path: outDir + name + '.png' });
    console.log('saved', name);
}
// Small screen check (iPhone SE class, 320x568) for the 5-tab variant.
await page.setViewportSize({ width: 320, height: 568 });
await page.goto(mock('?v=a'));
await page.waitForTimeout(250);
await page.screenshot({ path: outDir + 'mock-a-small.png' });
console.log('saved mock-a-small');
await browser.close();
