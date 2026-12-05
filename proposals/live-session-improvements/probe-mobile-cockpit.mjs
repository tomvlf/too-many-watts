/*
 * Measures the mobile ride cockpit layout per viewport (document fit and ride-center
 * containment) against the dev server. Re-runnable from the repo root with the dev server
 * on http://localhost:4174: node proposals/live-session-improvements/probe-mobile-cockpit.mjs
 */
import { chromium } from '@playwright/test';

const viewports = [
    {width: 390, height: 844},
    {width: 375, height: 667},
    {width: 320, height: 568},
    {width: 700, height: 390},
];

const browser = await chromium.launch();
const page = await browser.newPage({viewport: {width: 390, height: 844}});
await page.emulateMedia({reducedMotion: 'reduce'});
await page.goto('http://localhost:4174/#/workout/builtin-0');
await page.getByRole('button', {name: 'Start workout', exact: true}).click();
await page.waitForSelector('.ride-panel');
await page.waitForTimeout(500);

for(const viewport of viewports) {
    await page.setViewportSize(viewport);
    await page.waitForTimeout(300);
    const data = await page.evaluate(() => {
        const doc = document.documentElement;
        const rows = [];
        const measure = (label, selector) => {
            const el = document.querySelector(selector);
            if(el) {
                const r = el.getBoundingClientRect();
                rows.push(`${label}: top=${Math.round(r.top)} bottom=${Math.round(r.bottom)} h=${Math.round(r.height)}`);
            }
        };
        measure('topbar', '.ride-topbar');
        measure('interval-bar', '.ride-interval-bar');
        measure('targets', '.ride-targets');
        measure('session', '.ride-session');
        measure('center', '.ride-center');
        measure('metrics', '.ride-metrics');
        measure('profile', '.ride-profile-wrap');
        measure('actions', '.ride-actions');
        const center = document.querySelector('.ride-center');
        const bounds = center.getBoundingClientRect();
        const overflow = [...center.children].filter(child => !child.hidden)
            .filter(child => {
                const rect = child.getBoundingClientRect();
                return rect.top < bounds.top - 1 || rect.bottom > bounds.bottom + 1;
            }).map(child => child.className);
        return {scrollWidth: doc.scrollWidth, scrollHeight: doc.scrollHeight, rows,
            centerOverflow: overflow};
    });
    const status = data.scrollHeight <= viewport.height ? 'FITS' : 'OVERFLOWS';
    console.log(`\n== ${viewport.width}x${viewport.height}: doc ${data.scrollWidth}x${data.scrollHeight} ${status}`);
    console.log(data.rows.join('\n'));
    if(data.centerOverflow.length) console.log('center children overflowing:', data.centerOverflow.join(', '));
}
await browser.close();
