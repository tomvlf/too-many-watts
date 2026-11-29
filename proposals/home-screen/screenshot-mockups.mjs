// Renders the home-screen proposal mockups to PNGs in ./shots/.
// Re-runnable from the repo root:  node proposals/home-screen/screenshot-mockups.mjs
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const shots = join(here, 'shots');
const targets = [
  ['mockup-a-dreeve-stats.html', 'a-desktop', 1440, 1000],
  ['mockup-a-dreeve-stats.html', 'a-mobile', 390, 844],
  ['mockup-b-plan-hero.html', 'b-desktop', 1440, 1050],
  ['mockup-b-plan-hero.html', 'b-mobile', 390, 844],
  ['mockup-c-hybrid-bento.html', 'c-desktop', 1440, 1000],
  ['mockup-c-hybrid-bento.html', 'c-mobile', 390, 844],
];

const browser = await chromium.launch();
for (const [file, name, width, height] of targets) {
  const page = await browser.newPage({ viewport: { width, height } });
  const errors = [];
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  page.on('pageerror', err => errors.push(String(err)));
  await page.goto(`file://${join(here, file)}`);
  await page.waitForTimeout(150);
  await page.screenshot({ path: join(shots, `${name}.png`), fullPage: true });
  console.log(`${name}.png  <-  ${file} @ ${width}x${height}${errors.length ? '  CONSOLE ERRORS: ' + errors.join(' | ') : ''}`);
  await page.close();
}
await browser.close();
