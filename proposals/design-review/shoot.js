// Re-runnable screenshot probe for the design review.
// Run from the repo root with the Parcel dev server up:
//   npx parcel --port 4173
//   node proposals/design-review/shoot.js
// Writes PNGs into proposals/design-review/screenshots/.
const path = require('path');
const { chromium } = require('@playwright/test');

const BASE = process.env.TMW_BASE || 'http://localhost:4173/';
const OUT = path.join(__dirname, 'screenshots');

const routes = [
  ['desktop-dashboard', '#/', { width: 1440, height: 900 }],
  ['desktop-library', '#/library', { width: 1440, height: 900 }],
  ['desktop-coach', '#/coach', { width: 1440, height: 900 }],
  ['desktop-calendar', '#/calendar', { width: 1440, height: 900 }],
  ['desktop-progress', '#/progress', { width: 1440, height: 900 }],
  ['desktop-settings', '#/settings', { width: 1440, height: 900 }],
  ['desktop-player', '#/player', { width: 1440, height: 900 }],
  ['mobile-dashboard', '#/', { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }],
  ['mobile-player', '#/player', { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }],
];

(async () => {
  const browser = await chromium.launch();
  for (const [name, hash, viewport] of routes) {
    const ctx = await browser.newContext({ viewport });
    const page = await ctx.newPage();
    await page.goto(BASE + hash, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: path.join(OUT, `${name}.png`) });
    console.log('shot', name);
    await ctx.close();
  }

  // color-scheme variants (selectors target body.platform-app[data-color-scheme])
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  for (const scheme of ['volt', 'paper']) {
    await page.goto(BASE + '#/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);
    await page.evaluate(s => document.body.setAttribute('data-color-scheme', s), scheme);
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(OUT, `scheme-${scheme}.png`) });
    console.log('shot scheme-' + scheme);
  }

  // mobile "More" sheet
  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const mp = await mctx.newPage();
  await mp.goto(BASE + '#/', { waitUntil: 'domcontentloaded' });
  await mp.waitForTimeout(1200);
  await mp.evaluate(() => document.querySelector('[data-tab="more"]')?.click());
  await mp.waitForTimeout(600);
  await mp.screenshot({ path: path.join(OUT, 'mobile-more.png') });
  console.log('shot mobile-more');

  await browser.close();
  console.log('DONE');
})();
