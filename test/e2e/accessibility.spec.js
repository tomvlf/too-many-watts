import { test, expect } from '@playwright/test';

test('keyboard users can reach the main content and core settings controls', async ({page}) => {
    await page.goto('/');
    await expect(page.locator('#route-title')).toBeVisible();
    await page.waitForTimeout(250);
    await page.locator('.skip-link').focus();
    await expect(page.locator('.skip-link')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#main-content')).toBeFocused();

    await page.goto('/#/settings');
    const ftp = page.locator('#settings-ftp');
    const weight = page.locator('#settings-weight');
    await expect(ftp).toBeVisible();
    await ftp.focus();
    await page.keyboard.press('ArrowUp');
    await expect(ftp).toBeFocused();
    await weight.focus();
    await expect(weight).toBeFocused();
});

test('core routes remain reflow-safe at the logical 200 percent desktop viewport', async ({page}) => {
    await page.setViewportSize({width: 640, height: 450});
    for(const route of ['/', '/#/calendar', '/#/coach', '/#/library', '/#/settings']) {
        await page.goto(route);
        await expect(page.locator('#main-content')).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(641);
    }
});

test('the Coach wizard moves focus to each revealed question', async ({page}) => {
    await page.addInitScript(() => window.localStorage.setItem('weight', '75'));
    await page.goto('/#/coach');
    await page.locator('[data-coach="wizard-next"]').click();
    await expect(page.locator('[data-wizard-step="1"] h3')).toBeFocused();
});

