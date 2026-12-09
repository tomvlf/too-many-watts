import { test, expect } from '@playwright/test';

test('production worker activates, caches the shell and reloads the dashboard offline', async ({page, context}) => {
    await page.goto('/');
    await expect(page.locator('#platform')).toBeVisible();
    await page.evaluate(() => navigator.serviceWorker.ready);
    await expect.poll(() => page.evaluate(async () => {
        const registration = await navigator.serviceWorker.getRegistration();
        return Boolean(registration?.active);
    })).toBe(true);
    await expect.poll(() => page.evaluate(async () => {
        const names = await caches.keys();
        const cache = names.find(name => name.startsWith('too-many-watts-shell-'));
        return cache ? Boolean(await (await caches.open(cache)).match('/')) : false;
    })).toBe(true);

    try {
        await context.setOffline(true);
        await page.reload();
        await expect(page).toHaveTitle(/Too Many Watts/);
        await expect(page.locator('#main-content')).toBeVisible();
        await expect(page.locator('#route-title')).toContainText('Overview');
    } finally {
        await context.setOffline(false);
    }
});

