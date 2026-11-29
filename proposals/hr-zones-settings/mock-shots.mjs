// Renders screenshots of mockups.html into screenshots/. Run from the repo root:
//   node proposals/hr-zones-settings/mock-shots.mjs
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
await mkdir(join(here, 'screenshots'), {recursive: true});

const browser = await chromium.launch();
try {
    const page = await browser.newPage({viewport: {width: 960, height: 1000}});
    await page.goto(new URL('./mockups.html', import.meta.url).href);
    for(const el of await page.$$('[data-shot]')) {
        const name = await el.getAttribute('data-shot');
        await el.screenshot({path: join(here, 'screenshots', `${name}.png`)});
        console.log(`screenshots/${name}.png`);
    }
} finally {
    await browser.close();
}
