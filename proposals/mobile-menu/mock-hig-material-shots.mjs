/**
 * Renders mockup-hig-material.html (Apple HIG vs Material 3 variants) to screenshots/.
 * Run from anywhere:  node proposals/mobile-menu/mock-hig-material-shots.mjs
 */
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const outDir = fileURLToPath(new URL('./screenshots/', import.meta.url));
mkdirSync(outDir, { recursive: true });
const mock = q => new URL('./mockup-hig-material.html' + q, import.meta.url).href;

const browser = await chromium.launch();

// iPhone-style viewport for the HIG variant
let ctx = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
});
let page = await ctx.newPage();
for (const [name, q] of [['hig-tabbar', '?v=hig'], ['hig-more-open', '?v=hig&open=1']]) {
    await page.goto(mock(q));
    await page.waitForTimeout(250);
    await page.screenshot({ path: outDir + name + '.png' });
    console.log('saved', name);
}
await ctx.close();

// Android-style viewport for the Material 3 variant
ctx = await browser.newContext({
    viewport: { width: 360, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/126 Mobile Safari/537.36',
});
page = await ctx.newPage();
for (const [name, q] of [['m3-navbar', '?v=m3'], ['m3-drawer-open', '?v=m3&open=1']]) {
    await page.goto(mock(q));
    await page.waitForTimeout(250);
    await page.screenshot({ path: outDir + name + '.png' });
    console.log('saved', name);
}
await ctx.close();

// Overview: both phones + spec table side by side
ctx = await browser.newContext({ viewport: { width: 1060, height: 1250 }, deviceScaleFactor: 2 });
page = await ctx.newPage();
await page.goto(mock('?v=overview'));
await page.waitForTimeout(250);
await page.screenshot({ path: outDir + 'hig-vs-m3-overview.png', fullPage: true });
console.log('saved hig-vs-m3-overview');
await ctx.close();

await browser.close();
