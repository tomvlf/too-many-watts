import { test, expect } from '@playwright/test';

async function startRun(page) {
    await page.goto('/#/library');
    await page.locator('#workout-search').fill('Run 400m Repeats');
    await page.locator('.workout-card-link').first().click();
    await page.getByRole('button', {name: 'Start run', exact: true}).click();
    await expect(page.getByRole('region', {name: 'Run cockpit', exact: true})).toBeVisible();
    await page.waitForTimeout(1100);
}

async function answerStopDialog(page, answer, text) {
    const dialog = page.locator('#stop-dialog');
    await expect(dialog).toBeVisible();
    if(text) await expect(dialog.locator('#stop-dialog-message')).toContainText(text);
    await dialog.getByRole('button', {name: answer, exact: true}).click();
}

test('a browser save failure preserves a downloadable FIT and retries without losing the ride', async ({page}) => {
    await page.addInitScript(() => {
        window.__failAtomicRideSave = true;
        const original = IDBDatabase.prototype.transaction;
        IDBDatabase.prototype.transaction = function transaction(storeNames, mode, options) {
            const stores = typeof storeNames === 'string' ? [storeNames] : [...storeNames];
            if(window.__failAtomicRideSave && mode === 'readwrite' &&
                stores.includes('activity') && stores.includes('session')) {
                throw new DOMException('Injected quota failure', 'QuotaExceededError');
            }
            return original.call(this, storeNames, mode, options);
        };
    });
    await startRun(page);
    await page.locator('[data-action="ride-pause"]').click();
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('watch:elapsed', {
        detail: {data: 61},
    })));
    await page.locator('[data-action="ride-finish"]').click();
    await answerStopDialog(page, 'Confirm', 'Confirm Stop?');

    const alert = page.locator('#platform-message[role="alert"]');
    await expect(alert).toContainText('Ride could not be saved');
    await expect(page.locator('#ride-unsaved')).toBeVisible();
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', {name: 'Download unsaved FIT', exact: true}).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^workout-.*\.fit$/);

    await page.evaluate(() => { window.__failAtomicRideSave = false; });
    await page.getByRole('button', {name: 'Retry saving', exact: true}).click();
    await expect(page).toHaveURL(/#\/calendar$/);
    await page.reload();
    const saved = await page.evaluate(() => new Promise((resolve, reject) => {
        const request = indexedDB.open('store');
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
            const database = request.result;
            const read = database.transaction('activity', 'readonly').objectStore('activity').getAll();
            read.onsuccess = () => {
                database.close();
                resolve(read.result.length);
            };
            read.onerror = () => reject(read.error);
        };
    }));
    expect(saved).toBe(1);
});

test('discarding a short ride clears recovery without creating an activity', async ({page}) => {
    await startRun(page);
    await page.locator('[data-action="ride-finish"]').click();
    await answerStopDialog(page, 'Confirm', 'Confirm Stop?');
    await answerStopDialog(page, 'Cancel', 'less than one minute');
    await expect(page.locator('#platform-message')).toContainText('Ride discarded.');
    const result = await page.evaluate(() => new Promise((resolve, reject) => {
        const request = indexedDB.open('store');
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
            const database = request.result;
            const transaction = database.transaction(['activity', 'session'], 'readonly');
            const activities = transaction.objectStore('activity').getAll();
            const checkpoint = transaction.objectStore('session').get(0);
            transaction.oncomplete = () => {
                database.close();
                resolve({activities: activities.result.length, elapsed: checkpoint.result?.elapsed});
            };
            transaction.onabort = () => reject(transaction.error);
        };
    }));
    expect(result).toEqual({activities: 0, elapsed: 0});
});

test('a downloaded backup restores after local data is erased and reloaded', async ({page}) => {
    await page.goto('/#/settings');
    await page.locator('#settings-ftp').fill('270');
    await page.locator('#profile-form .settings-save').click();
    await expect(page.locator('#platform-message')).toContainText('Device profile saved');

    const downloadPromise = page.waitForEvent('download');
    await page.locator('#settings-backup [data-action="backup"]').click();
    const backup = await downloadPromise;

    page.once('dialog', dialog => dialog.accept('DELETE'));
    await page.locator('[data-action="delete-all"]').click();
    await expect(page).toHaveURL(/\/$/);
    await page.goto('/#/settings');
    page.once('dialog', dialog => dialog.accept());
    await page.locator('#restore-backup').setInputFiles(await backup.path());
    await expect(page.locator('#settings-ftp')).toHaveValue('270');
});

test('Coach setup generates a durable plan that survives reload', async ({page}) => {
    await page.addInitScript(() => {
        window.localStorage.setItem('weight', '75');
        window.localStorage.setItem('ftp', '250');
    });
    await page.goto('/#/coach');
    const next = page.locator('[data-coach="wizard-next"]');
    for(let step = 0; step < 8; step++) {
        await expect(next).toBeVisible();
        await next.click();
    }
    await page.locator('[name="adultAthleteConfirmed"]').check();
    await page.getByRole('button', {name: 'Create my plan', exact: true}).click();
    await expect(page.locator('coaching-panel')).toContainText('This week');
    await expect(page.locator('coaching-panel')).toContainText('Adjust your plan');
    await page.reload();
    await expect(page.locator('coaching-panel')).toContainText('This week');
    await expect(page.locator('coaching-panel')).toContainText('Adjust your plan');
});

test('provider authentication failure is visible without exposing the API key', async ({page}) => {
    const apiKey = 'playwright-dummy-key';
    await page.addInitScript(key => {
        window.localStorage.setItem('too-many-watts-intervals-v1', JSON.stringify({
            apiKey: key, athleteId: '123', oldest: '2026-01-01',
        }));
    }, apiKey);
    await page.route('https://intervals.icu/api/v1/**', route => route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({error: 'invalid credentials'}),
    }));
    await page.goto('/#/settings');
    await expect(page.locator('#platform-message[role="alert"]'))
        .toContainText('Intervals.icu rejected the API key');
    await expect(page).toHaveURL(/#\/settings$/);
    expect(await page.locator('body').innerText()).not.toContain(apiKey);
    expect(page.url()).not.toContain(apiKey);
});

