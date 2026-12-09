import { chromium } from '@playwright/test';
const CONNECTION = JSON.stringify({ apiKey: 'probe-key-not-real', athleteId: 'i130814', oldest: '2024-12-06', lastSuccess: '2026-12-06T19:44:48.000Z' });
const browser = await chromium.launch();
for (const { name, width, height } of [{ name: 'desktop', width: 1280, height: 900 }, { name: 'mobile', width: 390, height: 844 }]) {
    const context = await browser.newContext({ viewport: { width, height } });
    await context.addInitScript(([k, v]) => window.localStorage.setItem(k, v), ['too-many-watts-intervals-v1', CONNECTION]);
    await context.route('**://intervals.icu/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
    const page = await context.newPage();
    await page.goto('http://localhost:4173/#/settings');
    await page.waitForSelector('#settings-intervals', { timeout: 30000 });
    await page.waitForTimeout(1500);
    const panel = page.locator('#settings-intervals');
    const facts = panel.locator('.settings-facts > div');
    const details = panel.locator('details.settings-advanced');
    await details.evaluate(el => { el.open = true; });
    await page.waitForTimeout(200);
    const box = async sel => { const el = panel.locator(sel).first(); const b = await el.boundingBox(); return b ? { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) } : null; };
    const report = {
        name,
        panel: await box('.settings-group--head'),
        lede: await box('.settings-lede'),
        facts: await panel.locator(".settings-facts").evaluate(el => Array.from(el.children).map(e => { const b = e.getBoundingClientRect(); return { x: Math.round(b.x), w: Math.round(b.width) }; })),
        segmentsRow: await box('.settings-row'),
        checkControl: await box('.settings-row .settings-row--control'),
        advancedSummary: await box('.settings-advanced > summary'),
        advancedP: await box('.settings-advanced > p'),
        dateGrid: await box('.settings-field-grid'),
        forceCheck: await box('#intervals-resync-force'),
        resyncBtn: await box('[data-action="intervals-resync"]'),
        foot: await box('.settings-foot--actions'),
    };
    const styles = await page.evaluate(() => {
        const d = document.querySelector('#settings-intervals details.settings-advanced');
        const cs = getComputedStyle(d);
        return { margin: cs.margin, padding: cs.padding, borderTop: cs.borderTopWidth, borderBottom: cs.borderBottomWidth };
    });
    console.log(JSON.stringify({ report, styles }, null, 1));
    await context.close();
}
await browser.close();
