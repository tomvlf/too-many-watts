import { test, expect } from '@playwright/test';

/**
 * Visual regression baseline for the CSS cascade cleanup
 * (proposals/css-cascade-cleanup). Every screenshot here is a baseline: the CSS
 * refactor must keep all of them visually stable at the end state. Run
 * `npm run test:e2e -- --update-snapshots` only to (re)capture baselines.
 *
 * Baselines are captured on one Linux distribution but CI renders on another,
 * so font fallback and antialiasing differ by a few hundred pixels per page.
 * maxDiffPixelRatio absorbs that noise (observed worst case: 0.6% of pixels)
 * while layout shifts or color changes still exceed it by an order of
 * magnitude and fail the suite.
 */

const routes = [
    ['dashboard', '/'],
    ['calendar', '/#/calendar'],
    ['coach', '/#/coach'],
    ['library', '/#/library'],
    ['pace-guide', '/#/pace-guide'],
    ['workout', '/#/workout'],
    ['activity', '/#/activity'],
    ['player', '/#/player'],
    ['progress', '/#/progress'],
    ['heatmap', '/#/heatmap'],
    ['segments', '/#/segments'],
    ['climbs', '/#/climbs'],
    ['settings', '/#/settings'],
    ['editor', '/#/editor'],
];

const schemes = ['brand', 'slate', 'charcoal', 'dusk', 'paper', 'sage', 'volt', 'graphite', 'plum'];

const viewports = {
    mobile: {width: 390, height: 844},
    desktop: {width: 1024, height: 768},
};

async function shoot(page, name) {
    // Live timers/counters change between runs; mask them so the matrix only
    // compares stable layout and colors.
    const mask = [page.locator('interval-time, elapsed-time, .ride-metric, [class*="ride-time"]')];
    await expect(page).toHaveScreenshot(`${name}.png`, {
        animations: 'disabled',
        caret: 'hide',
        mask,
        maxDiffPixelRatio: 0.02,
        timeout: 30_000,
    });
}

async function gotoRoute(page, url, scheme) {
    if (scheme) {
        await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), ['colorScheme', scheme]);
    }
    await page.goto(url);
    await expect(page.locator('#platform')).toBeVisible();
}

async function expectMobileDashboardChips(page) {
    const chips = page.locator('.overview-chips .overview-chip');
    await expect(chips).toHaveText(['Today--', 'Load--', 'Streak--', 'Goal--']);
    for (const chip of await chips.all()) await expect(chip).toBeVisible();
    expect(await chips.evaluateAll(elements => elements.every(element => {
        const chip = element.getBoundingClientRect();
        const container = element.parentElement.getBoundingClientRect();
        return chip.left >= container.left && chip.right <= container.right
            && chip.top >= container.top && chip.bottom <= container.bottom;
    }))).toBe(true);
}

for (const [name, url] of routes) {
    for (const [viewportName, viewport] of Object.entries(viewports)) {
        test(`route ${name} at ${viewportName}`, async ({page}) => {
            await page.setViewportSize(viewport);
            await gotoRoute(page, url);
            if (name === 'dashboard' && viewportName === 'mobile') await expectMobileDashboardChips(page);
            await shoot(page, `${name}-${viewportName}`);
        });
    }
}

for (const [name, url] of [['dashboard', '/'], ['player', '/#/player'], ['settings', '/#/settings']]) {
    for (const scheme of schemes) {
        test(`scheme ${scheme} on ${name}`, async ({page}) => {
            await page.setViewportSize(viewports.desktop);
            await gotoRoute(page, url, scheme);
            await shoot(page, `${name}-desktop-${scheme}`);
        });
    }
}

for (const width of [320, 700, 701, 1440]) {
    test(`calendar at ${width}px`, async ({page}) => {
        await page.setViewportSize({width, height: 900});
        await gotoRoute(page, '/#/calendar');
        await shoot(page, `calendar-${width}px`);
    });
}

test('reduced motion on dashboard and player', async ({browser}) => {
    const context = await browser.newContext({viewport: viewports.desktop, reducedMotion: 'reduce'});
    const page = await context.newPage();
    await gotoRoute(page, '/');
    await shoot(page, 'dashboard-desktop-reduced-motion');
    await gotoRoute(page, '/#/player');
    await shoot(page, 'player-desktop-reduced-motion');
    await context.close();
});

test('print media on the Coach page', async ({page}) => {
    await page.setViewportSize(viewports.desktop);
    await gotoRoute(page, '/#/coach');
    await page.emulateMedia({media: 'print'});
    await shoot(page, 'coach-desktop-print');
});

test('resize across the 700px breakpoint in both directions', async ({page}) => {
    await page.setViewportSize(viewports.desktop);
    await gotoRoute(page, '/');
    await shoot(page, 'resize-start-desktop');
    await page.setViewportSize(viewports.mobile);
    await expect(page.locator('body')).toHaveClass(/mobile-app/);
    await expectMobileDashboardChips(page);
    await shoot(page, 'resize-to-mobile');
    await page.setViewportSize(viewports.desktop);
    await expect(page.locator('body')).not.toHaveClass(/mobile-app/);
    await shoot(page, 'resize-back-to-desktop');
});
