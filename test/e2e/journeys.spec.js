/**
 * Headless smoke journeys for the platform shell. No Bluetooth/ANT hardware is paired in these
 * tests, so they cover the routes and interactions that must work on a fresh browser profile:
 * library filtering and workout details, settings (profile form, backup, color scheme), the
 * Coach panel, the workout editor, and a reload without uncaught page errors. Selectors prefer
 * ids and data attributes over positional ones; pages are addressed by their hash routes.
 */
import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test.describe('Too Many Watts headless smoke journeys (no paired devices)', () => {
    test('library filters change the visible workout cards and a card opens its detail view', async ({page}) => {
        await page.goto('/#/library');
        await expect(page.locator('#route-title')).toContainText('Workout library');
        const cards = page.locator('#library-results .workout-card');
        await expect(cards.first()).toBeVisible();
        const countBefore = (await page.locator('.library-count').innerText()).trim();
        const namesBefore = await page.locator('.workout-card-link').allTextContents();
        expect(namesBefore.length).toBeGreaterThan(1);

        // Duration filter: short sessions (30 min or less) are a strict subset of the library.
        await page.selectOption('#workout-duration', 'short');
        const countShort = (await page.locator('.library-count').innerText()).trim();
        const namesShort = await page.locator('.workout-card-link').allTextContents();
        expect(countShort).not.toBe(countBefore);
        expect(namesShort.length).toBeLessThan(namesBefore.length);
        expect(namesShort.length).toBeGreaterThan(0);

        // Category filter: every visible card belongs to the chosen category.
        await page.locator('[data-library-reset]').click();
        const category = await page.locator('#workout-category option')
            .evaluateAll(options => options.map(option => option.value).filter(Boolean)[0]);
        await page.selectOption('#workout-category', category);
        const namesByCategory = await page.locator('.workout-card-link').allTextContents();
        const cardCategories = await page.locator('.workout-card-category').allTextContents();
        expect(namesByCategory).not.toEqual(namesBefore);
        expect(cardCategories.length).toBe(namesByCategory.length);
        expect(cardCategories.every(text => text.trim() === category)).toBe(true);

        // Open the first library card and check the detail structure: power profile plus blocks.
        await page.locator('[data-library-reset]').click();
        await expect(cards.first()).toBeVisible();
        await page.locator('.workout-card-link').first().click();
        await expect(page).toHaveURL(/#\/workout\//);
        await expect(page.locator('#route-title')).toContainText('Workout details');
        const detail = page.locator('.workout-detail');
        await expect(detail).toBeVisible();
        await expect(page.locator('#workout-detail-profile-title')).toHaveText('Power profile');
        await expect(detail.locator('.workout-detail--profile .metric-chart, .workout-detail--profile .profile-graph, .workout-detail--profile .course-profile').first())
            .toBeVisible();
        await expect(detail.locator('.workout-detail--blocks ol li').first()).toBeVisible();
        await expect(detail.locator('.workout-detail--metrics')).toBeVisible();
    });

    test('settings renders the profile form, local backup and a working color-scheme selector', async ({page}) => {
        await page.goto('/#/settings');
        await expect(page.locator('#route-title')).toContainText('Settings');

        // Athlete group: profile form with FTP and body-mass inputs.
        await expect(page.locator('#profile-form')).toBeVisible();
        await expect(page.locator('#settings-ftp')).toBeVisible();
        await expect(page.locator('#settings-weight')).toBeVisible();
        await expect(page.locator('#profile-form .settings-save')).toBeVisible();

        // Backup group: download control and restore input.
        await expect(page.locator('#settings-backup')).toBeVisible();
        await expect(page.locator('#settings-backup [data-action="backup"]')).toBeVisible();
        await expect(page.locator('#restore-backup')).toBeVisible();

        // Appearance group: switching the color scheme updates body[data-color-scheme].
        const schemes = ['brand', 'slate', 'charcoal', 'dusk', 'paper', 'sage', 'volt', 'graphite', 'plum'];
        const current = await page.locator('body').getAttribute('data-color-scheme');
        const next = schemes.find(scheme => scheme !== current);
        await page.selectOption('#color-scheme', next);
        await expect(page.locator('body')).toHaveAttribute('data-color-scheme', next);
    });

    test('the coach route renders its own page with the panel hosted', async ({page}) => {
        await page.goto('/#/coach');
        await expect(page.locator('#route-title')).toContainText('Coach');
        // The plan dashboard is hosted on the Coach page now, and without
        // a goal or plan the panel shows the setup form (goal card) instead of crashing.
        const panel = page.locator('.coach-page [data-coach-host] coaching-panel');
        await expect(panel).toBeVisible();
        await expect(panel.locator('[data-coach-form="setup"]')).toBeVisible();
        await expect(panel.locator('.coach-intro h2')).toContainText('plan');
        await expect(panel.locator('.coach-disclaimer')).toBeVisible();
        // The retired plan deep link lands on the same page.
        await page.goto('/#/plan');
        await expect(page.locator('#route-title')).toContainText('Coach');
        await expect(page.locator('.coach-page [data-coach-host] coaching-panel')).toBeVisible();
    });

    test('editor route renders the workout editor', async ({page}) => {
        await page.goto('/#/editor');
        await expect(page.locator('#route-title')).toContainText('Workout editor');
        const editor = page.locator('workout-editor#view--workouts-editor');
        await expect(editor).toBeVisible();
        await expect(editor.locator('.editor--name')).toBeVisible();
        await expect(editor.locator('.editor--table')).toBeVisible();
        await expect(editor.locator('.editor--body .editor--row').first()).toBeVisible();
    });

    test('running pace guide and run editor provide a complete local handoff', async ({page}) => {
        await page.goto('/#/library');
        await page.getByRole('link', {name: 'Running pace guide'}).click();
        await expect(page).toHaveURL(/#\/pace-guide$/);
        await expect(page.locator('#route-title')).toContainText('Running pace guide');
        await expect(page.locator('.running-pace-guide')).toContainText('No absolute running paces yet');
        await page.getByLabel('Threshold pace (min:sec per km)', {exact: true}).fill('5:00');
        await page.getByRole('button', {name: 'Save pace'}).click();
        await expect(page.locator('.running-pace-guide--source')).toContainText('5:00/km');
        await page.reload();
        await expect(page.locator('.running-pace-guide--source')).toContainText('5:00/km');
        await page.setViewportSize({width: 390, height: 844});
        await expect(page.getByRole('button', {name: 'Detect pace from runs'})).toBeVisible();
        await expect(page.getByLabel('Threshold pace (min:sec per km)', {exact: true})).toHaveValue('5:00');

        await page.goto('/#/editor');
        const editor = page.locator('workout-editor#view--workouts-editor');
        await editor.locator('.editor--sport').selectOption('run');
        await expect(editor).toHaveAttribute('data-sport', 'run');
        await expect(editor.locator('.editor--target-label')).toHaveText('Pace / effort');
        await expect(editor.locator('.editor--ramp').first()).toBeHidden();
        await expect(editor.locator('.editor--threshold-pace')).toHaveValue('5:00');
        await editor.locator('.editor--body .power').fill('4:30');

        const downloadPromise = page.waitForEvent('download');
        await editor.locator('.editor--download').click();
        const download = await downloadPromise;
        const content = await readFile(await download.path(), 'utf8');
        expect(download.suggestedFilename()).toMatch(/\.zwo$/);
        expect(content).toContain('<sportType>run</sportType>');
        expect(content).toContain('Power="1.111');
        expect(content).not.toMatch(/Slope=|Cadence=/);
    });

    test('visits every smoke route and reloads without uncaught page errors', async ({page}) => {
        const pageErrors = [];
        page.on('pageerror', error => pageErrors.push(error.message));
        for(const route of ['/', '/#/library', '/#/settings', '/#/coach', '/#/editor', '/#/pace-guide', '/#/calendar', '/#/progress', '/#/climbs']) {
            await page.goto(route);
            await expect(page.locator('#platform')).toBeVisible();
            await expect(page.locator('#route-title')).toBeVisible();
        }
        await page.reload();
        await expect(page.locator('#platform')).toBeVisible();
        await expect(page.locator('#main-content')).toBeVisible();
        await expect(page.locator('#route-title')).toBeVisible();
        expect(pageErrors).toEqual([]);
    });
});
