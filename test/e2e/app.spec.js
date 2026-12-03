import { test, expect } from '@playwright/test';

test.describe('Too Many Watts critical browser journeys', () => {
    test('loads the dashboard and switches routes', async ({page}) => {
        await page.goto('/');
        await expect(page).toHaveTitle(/Too Many Watts/);
        await expect(page.locator('#platform')).toBeVisible();
        await expect(page.locator('#main-content')).toBeVisible();

        await page.goto('/#/library');
        await expect(page).toHaveURL(/#\/library$/);
        await expect(page.locator('#route-title')).toContainText('Workout library');

        await page.goto('/#/calendar');
        await expect(page).toHaveURL(/#\/calendar$/);
        await expect(page.locator('#route-title')).toContainText('Calendar');
    });

    test('uses the mobile navigation below the 701-pixel breakpoint', async ({page}) => {
        await page.setViewportSize({width: 390, height: 844});
        await page.goto('/');
        await expect(page.locator('body')).toHaveClass(/mobile-app/);
        await expect(page.locator('.sidebar nav')).toBeVisible();
        await expect(page.locator('.sidebar nav [data-tab="ride"], .sidebar nav [data-tab="player"]')).toBeVisible();
    });

    test('keeps the desktop shell above the mobile breakpoint', async ({page}) => {
        await page.setViewportSize({width: 1024, height: 768});
        await page.goto('/');
        await expect(page.locator('body')).not.toHaveClass(/mobile-app/);
        await expect(page.locator('.sidebar')).toBeVisible();
    });

    for (const width of [320, 700, 701, 1024, 1440]) {
        test(`keeps calendar details readable and usable at ${width}px`, async ({page}) => {
            await page.setViewportSize({width, height: 900});
            await page.goto('/#/calendar');
            const calendar = page.locator('training-calendar');
            await expect(calendar.getByRole('button', {name: 'Month', exact: true})).toBeVisible();
            await expect(calendar.getByLabel('Add a workout')).toBeVisible();
            await page.evaluate(() => new Promise((resolve, reject) => {
                const request = indexedDB.open('store');
                request.onerror = () => reject(request.error);
                request.onsuccess = () => {
                    const database = request.result;
                    const transaction = database.transaction('activity', 'readwrite');
                    transaction.objectStore('activity').put({
                        id: 'layout-recording',
                        summary: {
                            id: 'layout-recording',
                            name: 'Morning endurance ride with a long descriptive activity name',
                            start: new Date().toISOString(),
                            timestamp: Date.now(),
                            duration: 5400,
                            distance: 42000,
                            averagePower: 175,
                            sport: 'cycling',
                            source: 'too-many-watts',
                            status: {intervals: 'none'},
                        },
                    });
                    transaction.oncomplete = () => { database.close(); resolve(); };
                    transaction.onabort = () => { database.close(); reject(transaction.error); };
                };
            }));
            await page.reload();
            await expect(calendar.getByLabel('Add a workout')).toBeVisible();
            const name = 'Progressive endurance with sustained sweet spot intervals';
            await calendar.evaluate((element, workoutName) => {
                element.workouts = [...element.workouts, {
                    id: 'layout-test',
                    meta: {name: workoutName, duration: 3600},
                    intervals: [{steps: [{duration: 3600, power: 0.75}]}],
                }];
                element.render();
            }, name);
            await calendar.getByLabel('Add a workout').selectOption('layout-test');
            await calendar.getByRole('button', {name: 'Schedule', exact: true}).click();

            const details = calendar.getByRole('region', {name: /^Workouts for/});
            await expect(details).toContainText(name);
            await expect(details.getByRole('button', {name: 'Start', exact: true})).toBeVisible();
            const overview = calendar.getByRole('region', {name: 'Calendar', exact: true});
            const overviewBox = await overview.boundingBox();
            const detailsBox = await details.boundingBox();
            expect(detailsBox.y).toBeGreaterThan(overviewBox.y + overviewBox.height);
            expect(detailsBox.width).toBeGreaterThanOrEqual(overviewBox.width - 1);
            await expect(calendar.locator('.activity-icon')).toHaveCount(0);

            const day = calendar.getByRole('button', {name: new RegExp(`^Inspect .*${name}`)}).filter({
                has: page.locator('.calendar-day--number'),
            });
            await expect(day).toHaveAttribute('aria-pressed', 'true');
            const dayBox = await day.boundingBox();
            expect(dayBox.height).toBeGreaterThanOrEqual(44);
            await day.focus();
            await page.keyboard.press('Enter');
            await expect(day).toBeFocused();

            for (const view of ['Week', 'Year', 'Activities', 'Month']) {
                await calendar.getByRole('button', {name: view, exact: true}).click();
                await expect(details).toBeVisible();
                if (view === 'Week') {
                    const selected = calendar.locator('.training-calendar--ledger-row[aria-pressed="true"]');
                    expect(await selected.evaluate(element => getComputedStyle(element).display)).toBe('grid');
                    const columns = await selected.locator('.entry-list').all();
                    const planned = await columns[0].boundingBox();
                    const recorded = await columns[1].boundingBox();
                    if (width <= 700) {
                        expect(recorded.y).toBeGreaterThanOrEqual(planned.y + planned.height);
                    } else {
                        expect(recorded.x).toBeGreaterThan(planned.x);
                    }
                }
                if (view === 'Activities') {
                    await expect(calendar.getByRole('button', {
                        name: /^Morning endurance ride with a long descriptive activity name,/,
                    })).toBeVisible();
                }
                expect(await page.evaluate(() => document.documentElement.scrollWidth))
                    .toBeLessThanOrEqual(width + 1);
                expect(await calendar.evaluate(element => element.scrollWidth - element.clientWidth))
                    .toBeLessThanOrEqual(1);
            }
        });
    }

    test('fits the mobile ride cockpit in the viewport without scrolling', async ({page}) => {
        await page.emulateMedia({reducedMotion: 'reduce'});
        await page.setViewportSize({width: 390, height: 844});
        const cockpit = page.getByRole('region', {name: 'Ride cockpit', exact: true});
        await page.goto('/#/workout/builtin-0');
        await page.getByRole('button', {name: 'Start workout', exact: true}).click();
        await expect(cockpit).toBeVisible();
        await expect(cockpit.getByRole('link', {name: 'Choose a workout', exact: true})).toHaveCount(0);

        for(const viewport of [
            {width: 390, height: 844},
            {width: 375, height: 667},
            {width: 320, height: 568},
            {width: 700, height: 390},
        ]) {
            await page.setViewportSize(viewport);
            await expect.poll(() => page.evaluate(() => ({
                width: document.documentElement.scrollWidth,
                height: document.documentElement.scrollHeight,
            }))).toEqual(viewport);
            await expect.poll(() => page.locator('.ride-center').evaluate(center => {
                const bounds = center.getBoundingClientRect();
                return [...center.children].filter(child => !child.hidden).every(child => {
                    const rect = child.getBoundingClientRect();
                    return rect.top >= bounds.top && rect.bottom <= bounds.bottom;
                });
            })).toBe(true);
            for(const selector of [
                '#ride-countdown', '#ride-target', '#ride-remaining', '#ride-power',
                '#ride-cadence', '#ride-hr', '#ride-profile',
            ]) {
                await expect(page.locator(selector)).toBeInViewport({ratio: 1});
            }
            await expect(page.getByRole('group', {name: 'Ride controls'})).toBeInViewport({ratio: 1});
        }

        await page.getByRole('button', {name: 'Devices', exact: true}).click();
        await expect(page.getByRole('button', {name: 'Close', exact: true})).toBeInViewport({ratio: 1});
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight)).toBe(390);
        await page.getByRole('button', {name: 'Close', exact: true}).click();
        await page.setViewportSize({width: 701, height: 768});
        await expect(page.locator('.sidebar')).toBeVisible();
        await page.setViewportSize({width: 390, height: 844});
        await page.getByRole('link', {name: 'Leave the ride screen. The session keeps running.'}).click();
        await expect(page.locator('.sidebar')).toBeVisible();
        await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).overflowY)).not.toBe('hidden');
    });
});
