import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile, mkdir} from 'node:fs/promises';
import {dirname, extname, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from '@playwright/test';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const files = [
    'prototype-1-month-heatmap.html', 'prototype-2-journal-feed.html',
    'prototype-3-week-planner.html', 'prototype-4-year-heatmap.html',
    'prototype-5-plan-timeline.html', 'prototype-6-split-rail.html',
    'prototype-7-carbon-copy.html', 'prototype-8-training-line.html',
    'prototype-9-effort-mirror.html', 'prototype-10-training-score.html', 'prototype-11-week-orbit.html',
    'prototype-12-match-board.html', 'prototype-13-minute-tiles.html', 'prototype-14-week-climb.html',
    'prototype-15-outcome-shelves.html', 'prototype-16-focus-strip.html',
    'prototype-17-view-modes.html',
];
const types = {'.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png'};
async function checkYearSampleVisible(page) {
    await page.waitForFunction(() => {
        const region = document.querySelector('.year-scroll').getBoundingClientRect();
        const sample = document.querySelector('.year-cell[data-day="2026-12-03"]').getBoundingClientRect();
        return sample.left >= region.left && sample.right <= region.right;
    });
}

const server = createServer(async (request, response) => {
    const path = resolve(root, `.${decodeURIComponent(new URL(request.url, 'http://localhost').pathname)}`);
    if(!path.startsWith(root + sep)) {
        response.writeHead(403).end();
        return;
    }
    try {
        const content = await readFile(path);
        response.writeHead(200, {'Content-Type': types[extname(path)] || 'application/octet-stream'})
            .end(content);
    } catch(error) {
        response.writeHead(error.code === 'ENOENT' ? 404 : 500).end('File unavailable');
    }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
    browser = await chromium.launch();
    const base = `http://127.0.0.1:${server.address().port}/proposals/calendar-revamp/`;
    await mkdir(resolve(here, 'screenshots'), {recursive: true});
    for(const file of files) {
        const id = Number(file.match(/^prototype-(\d+)-/)[1]);
        const page = await browser.newPage({viewport: {width: 1440, height: 1000}, reducedMotion: 'reduce'});
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        page.on('console', message => { if(message.type() === 'error') errors.push(message.text()); });
        await page.goto(base + file);
        await page.locator('#detail').waitFor();
        assert.deepEqual(await page.locator('#summary b').allTextContents(), ['6h 25m', '2h 29m', '2']);
        for(const [name, width, height] of [['desktop', 1440, 1000], ['mobile', 390, 844],
            ['small', 320, 780], ['boundary', 700, 900], ['above-boundary', 701, 900]]) {
            await page.setViewportSize({width, height});
            assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
                `${file}: document overflows at ${width}px`);
            assert(await page.locator('h1').isVisible(), `${file}: missing heading at ${width}px`);
            if(id === 4) await checkYearSampleVisible(page);
            if(id <= 6 || id >= 12) {
                assert.deepEqual(await page.locator('#visualization button').evaluateAll(buttons =>
                    buttons.filter(button => button.scrollWidth > button.clientWidth + 1)
                        .map(button => button.getAttribute('aria-label'))), [], `${file}: clipped date controls at ${width}px`);
            }
            if(name === 'desktop' || name === 'mobile') {
                await page.screenshot({path: resolve(here, `screenshots/${id}-${name}.png`), fullPage: true});
            }
        }
        await page.setViewportSize({width: 1440, height: 1000});
        const monday = page.locator('button[data-day="2026-11-30"]').first();
        if(await monday.count()) {
            await monday.focus();
            await page.keyboard.press('Enter');
            assert(await monday.evaluate(element => element === document.activeElement), `${file}: focus lost on selection`);
        } else {
            await page.locator('[data-day="2026-11-30"]').first().click();
        }
        assert.match(await page.locator('#detail').innerText(), /\+4 min versus its linked plan/);
        if(id === 17) {
            // Concept 17 replaces the both/plans/recordings filter with a four-way view switcher.
            assert.equal(await page.locator('[data-filter]').count(), 0,
                'Concept 17 must not offer a both/plans/recordings filter');
            await page.getByRole('button', {name: 'Year', exact: true}).click();
            assert.equal(await page.locator('.year-cell').count(), 365);
            assert.equal(await page.locator('button.year-cell').count(), 21);
            assert.equal(await page.locator('.year-cell[data-day="2026-12-02"] .calendar-marker').count(), 3);
            assert.equal(await page.locator('.year-cell[data-day="2026-12-02"] .calendar-marker[data-sport="running"]').count(), 1);
            assert.equal(await page.locator('.year-cell[data-day="2026-12-03"] .calendar-marker.intervals').count(), 1);
            assert(await page.locator('button.year-cell .calendar-marker').evaluateAll(markers =>
                markers.length > 0 && markers.every(marker => marker.querySelector('svg'))),
                'Every covered year cell renders sport-icon markers');
            await checkYearSampleVisible(page);
            assert.match(await page.locator('#detail').innerText(), /Sunset endurance/);
            assert.match(await page.locator('#detail').innerText(), /Aerobic foundation/);
            await page.getByRole('button', {name: 'Week', exact: true}).click();
            assert.equal(await page.locator('.ledger-row').count(), 7);
            assert(await page.locator('.ledger .status.record').count() > 0);
            assert(await page.locator('.ledger .status.plan, .ledger .status.missed').count() > 0);
            await page.getByRole('button', {name: 'Month', exact: true}).click();
            assert.equal(await page.locator('.calendar-grid > button').count(), 42);
            assert.equal(await page.locator('button[data-view="calendar"]').getAttribute('aria-pressed'), 'true');
            assert.match(await page.locator('.panel-heading h2').innerText(), /Month overview/);
            await page.getByRole('button', {name: 'Activities', exact: true}).click();
            assert.equal(await page.locator('.activities-list .activity-row').count(), 8,
                'Activities view lists all eight sample recordings');
            assert.equal(await page.locator('.activities-list .activity-row').first().getAttribute('data-entry'), 'a5',
                'Newest recording first');
            assert.match(await page.locator('.panel-heading h2').innerText(), /All activities/);
            await page.locator('.activity-row[data-entry="a01"]').click();
            assert.match(await page.locator('#range').innerText(), /23 Nov - 29 Nov/);
            assert.match(await page.locator('#detail').innerText(), /After-work endurance/);
            assert(await page.locator('.activity-row[data-entry="a01"]').evaluate(el => el === document.activeElement),
                'Selecting an activity retains keyboard focus');
            await page.getByRole('button', {name: 'Month', exact: true}).click();
        } else {
            await page.getByRole('button', {name: 'Plans', exact: true}).click();
            assert(!await page.locator('#detail').innerText().then(text => text.includes('What happened')));
            assert.equal(await page.locator('#visualization .status.record, #visualization .duration-bar.record, #visualization .score-note.record, #visualization .orbit-record, #visualization [data-kind="record"]').count(), 0);
            await page.getByRole('button', {name: 'Recordings', exact: true}).click();
            assert.match(await page.locator('#detail').innerText(), /Sunset endurance/);
            assert.equal(await page.locator('#visualization .status.plan, #visualization .status.missed, #visualization .duration-bar.plan, #visualization .score-note.plan, #visualization .orbit-plan, #visualization [data-kind="plan"]').count(), 0);
            await page.getByRole('button', {name: 'Both', exact: true}).click();
        }
        await page.locator('button[data-day="2026-12-02"]').first().click();
        assert.match(await page.locator('#detail').innerText(), /Lunch run/);
        assert.match(await page.locator('#detail').innerText(), /Load unavailable/);
        await page.getByRole('button', {name: 'Next sample week'}).click();
        assert.match(await page.locator('#range').innerText(), /7 Dec - 13 Dec/);
        assert(await page.getByRole('button', {name: 'Next sample week'}).isDisabled());
        await page.getByRole('button', {name: 'Sample today'}).click();
        assert.match(await page.locator('#detail').innerText(), /Over-under intervals/);
        assert.match(await page.locator('#detail').innerText(), /Morning commute/);
        if([1, 4, 6, 17].includes(id)) {
            const month = page.locator('.calendar-grid');
            assert.equal(await month.locator('button').count(), 42, 'Month must retain a real seven-column date grid');
            assert.equal(await month.locator('button[data-day]').count(), 14, 'Only covered dates within the displayed month grid are selectable');
            assert.equal(await month.locator('[data-day="2026-11-30"]').getAttribute('data-load'), '2');
            assert.equal(await month.locator('[data-day="2026-12-02"]').getAttribute('data-load'), 'unknown',
                'Partial load must remain unavailable, not a sum of only known recordings');
            await month.locator('[data-day="2026-12-07"]').click();
            assert.match(await page.locator('#range').innerText(), /7 Dec - 13 Dec/);
            assert.match(await page.locator('#detail').innerText(), /Aerobic foundation/);
            assert(await page.locator('button[data-day="2026-12-07"]').first()
                .evaluate(element => element === document.activeElement), 'Cross-week date navigation must retain focus');
            await page.getByRole('button', {name: 'Sample today'}).click();
            assert.equal(await month.locator('[data-day="2026-12-02"] .calendar-marker').count(), 3,
                'Wednesday keeps its plan and both recordings as markers');
            assert.equal(await month.locator('[data-day="2026-12-02"] .calendar-marker[data-sport="running"]').count(), 1,
                'The lunch run marker carries the running sport');
            assert.equal(await month.locator('[data-day="2026-12-03"] .calendar-marker.intervals').count(), 1,
                'The Intervals.icu plan keeps a distinct intervals marker');
            assert(await month.locator('.calendar-marker').evaluateAll(markers =>
                markers.every(marker => marker.querySelector('svg'))), 'Every calendar marker renders a sport icon');
        }
        if(id === 2) {
            assert.deepEqual(await page.locator('.journal-day').evaluateAll(days => days.map(day => day.dataset.day)),
                ['2026-12-06', '2026-12-05', '2026-12-04', '2026-12-03', '2026-12-02', '2026-12-01', '2026-11-30']);
            const wednesday = page.locator('.journal-day[data-day="2026-12-02"]');
            assert.equal(await wednesday.getAttribute('aria-expanded'), 'false');
            await wednesday.click();
            assert(await wednesday.locator('.journal-entries').isVisible(), 'Selected journal date expands inline');
            assert.equal(await wednesday.getAttribute('aria-expanded'), 'true');
            assert.match(await wednesday.locator('.journal-entries').innerText(), /Lunch run/);
            assert(!await page.locator('.journal-day[data-day="2026-12-03"] .journal-entries').isVisible());
            assert.equal(await page.locator('.journal-day[data-day="2026-12-03"]').getAttribute('aria-expanded'), 'false');
            assert(await page.locator('.journal-day[data-day="2026-12-01"] .journal-overview .status.missed').isVisible(),
                'Collapsed journal dates must retain explicit missed status');
        }
        if(id === 3) {
            const heights = await page.locator('.planner-day[data-day="2026-11-30"] .planner-block')
                .evaluateAll(blocks => blocks.map(block => block.getBoundingClientRect().height));
            assert(Math.abs(heights[0] / heights[1] - 60 / 64) < .01, 'Planner must use one duration scale');
            assert.equal(await page.locator('.planner-day[data-day="2026-12-02"] .planner-block').count(), 3);
            await page.setViewportSize({width: 390, height: 844});
            await page.locator('.planner-scroll').focus();
            await page.keyboard.press('ArrowRight');
            await page.waitForFunction(() => document.querySelector('.planner-scroll').scrollLeft > 0);
            await page.locator('.planner-day[data-day="2026-12-05"]').click();
            assert.match(await page.locator('#detail').innerText(), /Long endurance/);
        }
        if(id === 4) {
            assert.equal(await page.locator('.year-cell').count(), 365);
            assert.equal(await page.locator('button.year-cell').count(), 21);
            assert.equal(await page.locator('.year-cell.unavailable').count(), 344);
            assert.equal(await page.locator('.year-cell[data-day="2026-12-03"]').innerText(), '?');
            assert.equal(await page.locator('.year-cell[data-day="2026-12-02"] .calendar-marker').count(), 3,
                'Year cell keeps one sport-icon marker per entry');
            assert.equal(await page.locator('.year-cell[data-day="2026-12-02"] .calendar-marker[data-sport="running"]').count(), 1);
            assert.equal(await page.locator('.year-cell[data-day="2026-12-03"] .calendar-marker.intervals').count(), 1,
                'Intervals.icu plan keeps a distinct marker in the year heatmap');
            await page.setViewportSize({width: 390, height: 844});
            await checkYearSampleVisible(page);
        }
        if(id === 5) {
            assert.equal(await page.locator('.horizon-week').count(), 3);
            assert.equal(await page.locator('.horizon-day').count(), 21);
            const lengths = await page.locator('.horizon-day[data-day="2026-11-30"] .horizon-bar')
                .evaluateAll(bars => bars.map(bar => bar.getBoundingClientRect().width));
            assert(Math.abs(lengths[0] / lengths[1] - 60 / 64) < .01, 'Timeline event bars must share a minutes scale');
            await page.locator('.horizon-day[data-day="2026-12-10"]').click();
            assert.match(await page.locator('#range').innerText(), /7 Dec - 13 Dec/);
            assert.match(await page.locator('#detail').innerText(), /Tempo progression/);
            assert.equal(await page.locator('.horizon-day[data-day="2026-12-10"]').getAttribute('aria-pressed'), 'true');
        }
        if(id === 6) {
            const wednesday = page.locator('.rail-day[data-day="2026-12-02"]');
            await wednesday.click();
            assert.equal(await page.locator('.calendar-cell[data-day="2026-12-02"]').getAttribute('aria-pressed'), 'true');
            assert.match(await page.locator('#detail').innerText(), /Lunch run/);
            assert.equal(await page.locator('.rail-day').count(), 7);
        }
        if(id === 9) {
            const lengths = await page.locator('.mirror-row').first().locator('.duration-bar')
                .evaluateAll(bars => bars.map(bar => bar.getBoundingClientRect().width));
            assert(Math.abs(lengths[0] / lengths[1] - 60 / 64) < .01, 'Mirror must use equal duration scales');
        }
        if(id === 10) {
            const lengths = await page.locator('.score-cell[data-day="2026-11-30"] .score-note i')
                .evaluateAll(notes => notes.map(note => note.getBoundingClientRect().width));
            assert(Math.abs(lengths[0] / lengths[1] - 60 / 64) < .01, 'Score must use equal duration scales');
            await page.setViewportSize({width: 390, height: 844});
            const region = page.getByRole('region', {name: 'Training score. Scroll horizontally on small screens.'});
            await region.focus();
            await page.keyboard.press('ArrowRight');
            await page.waitForFunction(() => document.querySelector('.score-scroll').scrollLeft > 0);
            assert(await region.evaluate(element => element.scrollLeft > 0), 'Score must scroll by keyboard');
            await page.locator('.score-header button[data-day="2026-12-05"]').click();
            assert.match(await page.locator('#detail').innerText(), /Long endurance/);
        }
        if(id === 11) {
            const lengths = await page.locator('a[data-day="2026-11-30"] path[data-minutes]')
                .evaluateAll(paths => paths.map(path => path.getTotalLength()));
            assert(Math.abs(lengths[0] / lengths[1] - 60 / 64) < .01, 'Orbit must use equal arc length per minute');
            const link = page.locator('a[data-day="2026-12-01"]');
            await link.focus();
            await page.keyboard.press('Enter');
            assert.match(await page.locator('#detail').innerText(), /Missed plan/);
        }
        if(id === 12) {
            assert.deepEqual(await page.locator('.match-pair[data-link]').evaluateAll(rows => rows.map(row => row.dataset.link)), ['p1', 'p3']);
            assert.match(await page.locator('.match-pair[data-link="p1"]').innerText(), /Aerobic foundation.*Linked.*Sunset endurance/s);
            assert.equal(await page.locator('.match-pair[data-day="2026-12-03"]').count(), 2,
                'Thursday plan and unlinked commute must remain separate');
            assert.equal(await page.locator('.match-pair[data-day="2026-12-03"] .linked').count(), 0,
                'Same-date events must not receive an inferred connector');
        }
        if(id === 13) {
            const represented = await page.locator('.tile-event').evaluateAll(groups => groups.map(group => ({
                id: group.dataset.event,
                minutes: [...group.querySelectorAll('[data-minutes]')].reduce((sum, tile) => sum + Number(tile.dataset.minutes), 0),
            })));
            assert.deepEqual(represented, [
                {id: 'p1', minutes: 60}, {id: 'a1', minutes: 64}, {id: 'p2', minutes: 50},
                {id: 'p3', minutes: 40}, {id: 'a3', minutes: 38}, {id: 'a4', minutes: 25},
                {id: 'a5', minutes: 22}, {id: 'p4', minutes: 55}, {id: 'p5', minutes: 30}, {id: 'p6', minutes: 150},
            ]);
            const widths = await page.locator('[data-event="a4"] .minute-tile i')
                .evaluateAll(tiles => tiles.map(tile => tile.getBoundingClientRect().width));
            assert(Math.abs(widths[2] / widths[0] - .5) < .01, '25 minutes must render two full tiles and one half tile');
        }
        if(id === 14) {
            assert.equal(await page.locator('.climb-line.plan').getAttribute('data-values'), '60,110,150,205,235,385,385');
            assert.equal(await page.locator('.climb-line.record').getAttribute('data-values'), '64,64,127,149');
            const heights = await page.locator('.climb-chart').evaluate(chart => {
                const planned = chart.querySelector('a[data-day="2026-12-05"] .climb-dot.plan');
                const recorded = chart.querySelector('a[data-day="2026-12-03"] .climb-dot.record');
                return [340 - planned.cy.baseVal.value, 340 - recorded.cy.baseVal.value];
            });
            assert(Math.abs(heights[0] / heights[1] - 385 / 149) < .01, 'Both staircases must use the same cumulative minutes scale');
            await page.getByRole('button', {name: 'Next sample week'}).click();
            assert.equal(await page.locator('.climb-line.record').count(), 0, 'No recording line may be projected into a future week');
            await page.getByRole('button', {name: 'Sample today'}).click();
            await page.setViewportSize({width: 390, height: 844});
            assert(await page.locator('.climb-hint').isVisible(), 'The chart needs a visible mobile scrolling hint');
            await page.locator('.climb-scroll').focus();
            await page.keyboard.press('ArrowRight');
            await page.waitForFunction(() => document.querySelector('.climb-scroll').scrollLeft > 0);
        }
        if(id === 15) {
            assert.deepEqual(await page.locator('.shelf-count').allTextContents(), ['2 pairs', '3 entries', '1 entry', '2 entries']);
            assert.match(await page.locator('[data-shelf="missed"]').innerText(), /Threshold steps/);
            assert.match(await page.locator('[data-shelf="additional"]').innerText(), /Lunch run.*Morning commute/s);
            assert(!await page.locator('[data-shelf="linked"]').innerText().then(text => text.includes('Morning commute')));
        }
        if(id === 16) {
            assert.match(await page.locator('.lens-day[data-day="2026-12-01"] .lens-summary').innerText(), /Missed plan/,
                'An explicit missed plan must remain recognisable even in a collapsed date');
            const thursday = page.locator('.lens-day[data-day="2026-12-03"]');
            assert((await thursday.boundingBox()).width > (await monday.boundingBox()).width * 2,
                'Selected date must receive materially more reading space');
            const saturday = page.locator('.lens-day[data-day="2026-12-05"]');
            await saturday.focus();
            await page.keyboard.press('Enter');
            assert(await saturday.evaluate(element => element === document.activeElement), 'Opening a lens must preserve focus');
            assert(await saturday.locator('.lens-events').isVisible());
            assert(!await thursday.locator('.lens-events').isVisible());
            assert.match(await saturday.locator('.lens-events').innerText(), /Long endurance/);
            assert((await saturday.boundingBox()).width > (await thursday.boundingBox()).width * 2);
        }
        assert.deepEqual(errors, [], `${file}: browser errors`);
        console.log(`PASS ${file}: five widths, keyboard, ${id === 17 ? 'view switching' : 'filters'}, date navigation and details`);
        await page.close();
    }
    const gallery = await browser.newPage();
    await gallery.goto(base + 'index.html');
    assert.equal(await gallery.locator('.gallery-link').count(), 17);
    for(const href of await gallery.locator('.gallery-link').evaluateAll(links => links.map(link => link.href))) {
        assert((await gallery.request.get(href)).ok(), `Gallery destination failed: ${href}`);
    }
    for(const image of await gallery.locator('.gallery-link img').all()) {
        await image.scrollIntoViewIfNeeded();
        await image.evaluate(image => image.decode());
        assert(await image.evaluate(image => image.complete && image.naturalWidth > 0));
    }
    await gallery.locator('.gallery-link').first().click();
    assert.match(await gallery.title(), /Month heatmap/);
    await gallery.selectOption('#concept-select', 'prototype-16-focus-strip.html');
    await gallery.waitForURL('**/prototype-16-focus-strip.html');
    assert.equal(await gallery.locator('#concept-select option').count(), 17);
    console.log(`PASS gallery: 17 working destinations, 17 screenshot previews and concept switching. ${browser.version()}`);
} finally {
    if(browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
}
