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

    for (const width of [320, 375, 390, 700, 701, 1024, 1440]) {
        test(`keeps calendar details readable and usable at ${width}px`, async ({page}) => {
            await page.setViewportSize({width, height: 900});
            await page.goto('/#/calendar');
            const calendar = page.locator('training-calendar');
            await expect(calendar.getByRole('button', {name: 'Month', exact: true})).toBeVisible();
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
            await expect(calendar.getByRole('button', {name: 'Month', exact: true})).toBeVisible();
            const name = 'Progressive endurance with sustained sweet spot intervals';
            await calendar.evaluate((element, workoutName) => {
                element.workouts = [...element.workouts, {
                    id: 'layout-test',
                    meta: {name: workoutName, duration: 3600},
                    intervals: [{steps: [{duration: 3600, power: 0.75}]}],
                }];
                element.entries = [{id: 'layout-plan', date: element.selectedDate,
                    name: workoutName, workoutId: 'layout-test'}];
                element.render();
            }, name);
            await expect(calendar.getByRole('region', {name: /^Workouts for/})).toHaveCount(0);
            await expect(calendar.locator('.activity-icon')).toHaveCount(0);

            const day = calendar.getByRole('button', {name: new RegExp(`^Inspect .*${name}`)}).filter({
                has: page.locator('.calendar-day--number'),
            });
            await expect(day).toHaveAttribute('aria-pressed', 'true');
            const dayBox = await day.boundingBox();
            expect(dayBox.height).toBeGreaterThanOrEqual(44);
            await day.focus();
            await expect(day).toBeFocused();

            const bounds = locator => locator.evaluateAll(elements => elements.map(element => {
                const {x, y, width, height} = element.getBoundingClientRect();
                return {x, y, width, height};
            }));
            const expectSamePositions = (actual, expected, view) => {
                expect(actual).toHaveLength(expected.length);
                for (let index = 0; index < expected.length; index++) {
                    for (const dimension of ['x', 'y', 'width', 'height']) {
                        expect(Math.abs(actual[index][dimension] - expected[index][dimension]),
                            `${view}: control ${index} ${dimension}`).toBeLessThan(1);
                    }
                }
            };
            const viewButtons = calendar.getByRole('group', {name: 'Calendar view'}).getByRole('button');
            await page.evaluate(() => window.scrollTo(0, 0));
            const viewPositions = await bounds(viewButtons);
            const periodButtons = calendar.locator('.training-calendar--week-nav button');
            const periodPositions = await bounds(periodButtons);
            const periodHeading = calendar.locator('.training-calendar--range');
            const headingPosition = await bounds(periodHeading);
            for (const view of ['Week', 'Year', 'Activities', 'Month']) {
                await calendar.getByRole('button', {name: view, exact: true}).click();
                await page.evaluate(() => window.scrollTo(0, 0));
                expectSamePositions(await bounds(viewButtons), viewPositions, view);
                expectSamePositions(await bounds(periodHeading), headingPosition, view);
                if (view !== 'Activities') {
                    expectSamePositions(await bounds(periodButtons), periodPositions, view);
                }
                await expect(calendar.getByRole('region', {name: /^Workouts for/})).toHaveCount(0);
                await expect(calendar.locator('.training-calendar--day-strip')).toHaveCount(0);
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
                    await expect(calendar.getByRole('link', {
                        name: /^Morning endurance ride with a long descriptive activity name,/,
                    })).toBeVisible();
                }
                if (view === 'Month') {
                    await expect(calendar.locator('.training-calendar--ledger')).toHaveCount(0);
                    await expect(calendar.locator('.training-calendar--week-summary')).toHaveCount(0);
                    await expect(calendar.locator('.training-calendar--grid thead th')).toHaveCount(7);
                    const header = await calendar.locator('.training-calendar--grid thead th').first().boundingBox();
                    const cell = await calendar.locator('.training-calendar--grid tbody tr').first()
                        .locator('td').first().boundingBox();
                    expect(Math.abs((header.x + header.width / 2) - (cell.x + cell.width / 2))).toBeLessThan(1);
                    if (width > 700) {
                        expect((await day.boundingBox()).width).toBeGreaterThanOrEqual(44);
                    }
                }
                if (view === 'Year') {
                    await expect(calendar.locator('.training-calendar--grid')).toHaveCount(0);
                    await expect(calendar.locator('.training-calendar--ledger-summary')).toHaveCount(0);
                    const selected = calendar.locator('.year-cell[aria-pressed="true"]');
                    await expect(selected).toHaveCount(1);
                    await expect(selected).toHaveAttribute('data-level', 'unknown');
                    const date = await selected.getAttribute('data-date');
                    const heatmap = calendar.locator('.training-calendar--year-scroll');
                    await expect(calendar.locator('.training-calendar--year-weekdays span')).toHaveCount(7);
                    await expect(calendar.locator('.training-calendar--year-months span')).toHaveCount(12);
                    const selectedBox = await selected.boundingBox();
                    expect(selectedBox.height).toBe(width <= 700 ? 24 : 18);
                    if (width <= 700) expect(selectedBox.width).toBeGreaterThanOrEqual(24);
                    expect(await heatmap.evaluate(element => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(1);
                    for (const metric of ['Moving time', 'Calories', 'Load']) {
                        const button = calendar.getByRole('button', {name: metric, exact: true});
                        await button.click();
                        await expect(button).toHaveAttribute('aria-pressed', 'true');
                        await expect(button).toBeFocused();
                        await expect(calendar.locator(`.year-cell[data-date="${date}"]`))
                            .toHaveAttribute('aria-pressed', 'true');
                        await expect(heatmap).toHaveAttribute('aria-label', new RegExp(metric));
                    }
                    const levelColor = await calendar.locator('.year-cell[data-level="0"]').first()
                        .evaluate(element => getComputedStyle(element).backgroundColor);
                    expect(levelColor).toBe('rgb(156, 163, 175)');
                    if (width <= 700) {
                        expect(await heatmap.evaluate(element => element.scrollWidth > element.clientWidth)).toBe(true);
                        await heatmap.evaluate(element => { element.scrollLeft = element.scrollWidth; });
                        const scrollLeft = await heatmap.evaluate(element => element.scrollLeft);
                        expect(scrollLeft).toBeGreaterThan(0);
                        const axis = calendar.locator('.training-calendar--year-weekdays');
                        expect((await axis.boundingBox()).x).toBeGreaterThanOrEqual((await heatmap.boundingBox()).x);
                        await calendar.getByRole('button', {name: 'Calories', exact: true}).click();
                        expect(await heatmap.evaluate(element => element.scrollLeft)).toBe(scrollLeft);
                    }
                }
                expect(await page.evaluate(() => document.documentElement.scrollWidth))
                    .toBeLessThanOrEqual(width + 1);
                expect(await calendar.evaluate(element => element.scrollWidth - element.clientWidth))
                    .toBeLessThanOrEqual(1);
            }
            await calendar.getByRole('button', {name: 'Activities', exact: true}).click();
            await calendar.getByRole('link', {
                name: /^Morning endurance ride with a long descriptive activity name,/,
            }).click();
            await expect(page).toHaveURL(/#\/activity\/layout-recording$/);
            await expect(page.getByRole('heading', {name: 'Morning endurance ride with a long descriptive activity name'})).toBeVisible();
            await expect(page.locator('.sidebar nav a[href="#/calendar"]')).toHaveAttribute('aria-current', 'page');
            await expect(page.getByRole('button', {name: 'Download FIT', exact: true})).toBeVisible();
            await page.reload();
            await expect(page.getByRole('heading', {name: 'Morning endurance ride with a long descriptive activity name'})).toBeVisible();
            await page.getByRole('link', {name: 'Back to calendar'}).click();
            await expect(page).toHaveURL(/#\/calendar$/);
        });
    }

    test('opens the selected recording from a same-day chooser on mobile', async ({page}) => {
        await page.setViewportSize({width: 320, height: 800});
        await page.goto('/#/calendar');
        const calendar = page.locator('training-calendar');
        await expect(calendar.getByRole('button', {name: 'Month', exact: true})).toBeVisible();
        await page.evaluate(() => new Promise((resolve, reject) => {
            const request = indexedDB.open('store');
            request.onerror = () => reject(request.error);
            request.onsuccess = () => {
                const database = request.result;
                const transaction = database.transaction('activity', 'readwrite');
                for (const [id, name] of [['ride/one', 'Morning ride'], ['ride-two', 'Evening ride']]) {
                    transaction.objectStore('activity').put({
                        id,
                        summary: {id, name, start: new Date().toISOString(), timestamp: Date.now(),
                            duration: 1800, sport: 'cycling', source: 'too-many-watts',
                            status: {intervals: 'none'}},
                    });
                }
                transaction.oncomplete = () => { database.close(); resolve(); };
                transaction.onabort = () => { database.close(); reject(transaction.error); };
            };
        }));
        await page.reload();
        for (const view of ['Month', 'Week', 'Year']) {
            await calendar.getByRole('button', {name: view, exact: true}).click();
            await calendar.locator('[data-date][aria-pressed="true"]').click();
            const chooser = calendar.getByRole('region', {name: /^Activities on/});
            await expect(chooser.getByRole('link', {name: 'Morning ride'})).toBeVisible();
            await expect(chooser.getByRole('link', {name: 'Evening ride'})).toBeVisible();
            expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(321);
            await chooser.getByRole('link', {name: 'Morning ride'}).click();
            await expect(page).toHaveURL(/#\/activity\/ride%2Fone$/);
            await expect(page.getByRole('heading', {name: 'Morning ride'})).toBeVisible();
            await page.reload();
            await expect(page.locator('.sidebar nav a[href="#/calendar"]')).toHaveClass(/active/);
            await page.getByRole('link', {name: 'Back to calendar'}).click();
        }
    });

    test('fits the mobile ride cockpit in the viewport without scrolling', async ({page}) => {
        await page.emulateMedia({reducedMotion: 'reduce'});
        await page.setViewportSize({width: 390, height: 844});
        const cockpit = page.getByRole('region', {name: 'Ride cockpit', exact: true});
        await page.goto('/#/workout/builtin-0');
        await page.getByRole('button', {name: 'Open ride', exact: true}).click();
        await expect(cockpit).toBeVisible();
        // The bike session arms without starting the clock: the status line carries the
        // pedal-to-start affordance and the manual start stays out of the actions row.
        await expect(cockpit.locator('#ride-status')).toHaveText('Pedal to start');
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
