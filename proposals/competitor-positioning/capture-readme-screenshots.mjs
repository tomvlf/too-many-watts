// Re-runnable probe: capture fresh README screenshots from the running dev server.
// Run from the repo root with the dev server on http://localhost:1234:
//   node proposals/competitor-positioning/capture-readme-screenshots.mjs
// Writes png screenshots to doc/images/screenshots/ (convert to webp afterwards).

import {chromium} from 'playwright';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import {mkdirSync} from 'node:fs';

const root = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const outDir = join(root, 'doc', 'images', 'screenshots');
mkdirSync(outDir, {recursive: true});

const base = 'http://127.0.0.1:8080';
const timeZone = 'Europe/Brussels';

/** Deterministic-ish pseudo random so screenshots are reproducible. */
function rng(seed) {
    let s = seed;
    return () => {
        s = (s * 48271) % 2147483647;
        return s / 2147483647;
    };
}

/** One believable ride record for the Coach activity import. */
function ride({id, daysAgo, weekday, hour, name, duration, avg, np, hr, max, distance, elevation, rpe, rand}) {
    const date = new Date();
    date.setHours(hour, 10, 0, 0);
    date.setDate(date.getDate() - daysAgo);
    const drift = Math.round((rand() - 0.4) * 8);
    return {
        id,
        name,
        start: date.toISOString(),
        timeZone,
        sport: 'cycling',
        indoor: daysAgo < 14 ? true : false,
        duration,
        averagePower: avg + drift,
        normalizedPower: np + drift,
        maximumPower: max,
        averageHeartRate: hr,
        distance,
        elevation,
        rpe,
        feedback: {
            legFreshness: 3 + Math.round(rand()),
            sleepQuality: 3 + Math.round(rand()),
            muscleSoreness: 2 + Math.round(rand()),
            stress: 2 + Math.round(rand()),
        },
        bestEfforts: [
            {seconds: 5, watts: max + Math.round(rand() * 60)},
            {seconds: 15, watts: Math.round(max * 0.9)},
            {seconds: 60, watts: Math.round(max * 0.72)},
            {seconds: 300, watts: Math.round(np * 1.35)},
            {seconds: 720, watts: Math.round(np * 1.18)},
            {seconds: 1800, watts: Math.round(np * 1.05)},
            {seconds: 3600, watts: Math.round(np * 0.95)},
        ],
    };
}

/** Nine weeks of realistic riding: two quality days, one long ride, one easy spin. */
function historyRides() {
    const rand = rng(20261206);
    const rides = [];
    const templates = [
        {name: 'Threshold intervals', duration: 4200, avg: 205, np: 232, hr: 146, max: 780, distance: 44000, elevation: 240, rpe: 7},
        {name: 'Sweet spot repeats', duration: 3600, avg: 192, np: 214, hr: 139, max: 640, distance: 37500, elevation: 180, rpe: 6},
        {name: 'Endurance ride', duration: 9000, avg: 168, np: 178, hr: 128, max: 520, distance: 96000, elevation: 620, rpe: 5},
        {name: 'Recovery spin', duration: 2700, avg: 128, np: 134, hr: 112, max: 310, distance: 26000, elevation: 90, rpe: 3},
        {name: 'VO2 max surges', duration: 3300, avg: 198, np: 226, hr: 149, max: 890, distance: 33000, elevation: 210, rpe: 8},
        {name: 'Hill repeats', duration: 4800, avg: 187, np: 214, hr: 143, max: 720, distance: 47000, elevation: 540, rpe: 7},
    ];
    for(let week = 8; week >= 0; week -= 1) {
        const picks = week % 3 === 0
            ? [templates[0], templates[3], templates[4], templates[2]]
            : week % 3 === 1
                ? [templates[1], templates[3], templates[5], templates[2]]
                : [templates[4], templates[3], templates[0], templates[2]];
        picks.forEach((template, index) => {
            const daysAgo = week * 7 + [1, 3, 5, 6][index] + (week === 0 && index > 1 ? 0 : 0);
            if(daysAgo < 1) return;
            rides.push(ride({id: `history-${week}-${index}`, daysAgo, weekday: index,
                hour: index === 3 ? 9 : 18, rand, ...template}));
        });
    }
    return rides;
}

async function newTab(browser, {mobile = false} = {}) {
    const context = await browser.newContext({
        viewport: mobile ? {width: 390, height: 844} : {width: 1440, height: 900},
        deviceScaleFactor: 2,
        locale: 'en-GB',
        timezoneId: timeZone,
    });
    await context.addInitScript(() => {
        localStorage.setItem('ftp', '250');
        localStorage.setItem('weight', '75');
        localStorage.setItem('colorScheme', 'sage');
        localStorage.setItem('measurement', 'metric');
    });
    return context;
}

async function shoot(page, name) {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(600);
    await page.screenshot({path: join(outDir, `${name}.png`), type: 'png'});
    console.log(`captured ${name}.png`);
}

async function setupCoach(page) {
    await page.goto(`${base}/#/dashboard`, {waitUntil: 'load'});
    const form = page.locator('[data-coach-form=setup]');
    await form.waitFor({state: 'visible', timeout: 30000});
    await page.evaluate(() => {
        const form = document.querySelector('[data-coach-form=setup]');
        const set = (name, value) => {
            const el = form.querySelector(`[name="${name}"]`);
            if(!el) return;
            el.value = value;
            el.dispatchEvent(new Event('change', {bubbles: true}));
            el.dispatchEvent(new Event('input', {bubbles: true}));
        };
        const today = new Date().toISOString().slice(0, 10);
        set('type', 'gran_fondo');
        set('name', 'Ride the Ardenne Rouge');
        set('horizon', '91');
        set('date', '');
        set('priority', 'B');
        set('terrain', 'hills');
        set('experience', 'intermediate');
        set('start', today);
        set('timeZone', 'Europe/Brussels');
        set('hours', '7');
        set('maxHours', '10');
        set('longDay', '6');
        set('maxHeartRate', '186');
        set('restingHeartRate', '54');
        set('ftpTestDate', '');
        for(const day of [0, 1, 2, 3, 4, 5, 6]) set(`day${day}`, [0, 60, 0, 75, 0, 90, 150][day]);
        const confirm = form.querySelector('[name="adultAthleteConfirmed"]');
        if(confirm) {
            confirm.checked = true;
            confirm.dispatchEvent(new Event('change', {bubbles: true}));
        }
    });
    // Walk the wizard steps; per-step validation reads the whole form, so pre-filled values pass.
    for(let step = 0; step < 10; step += 1) {
        const next = page.locator('[data-coach-form=setup] button[data-coach="wizard-next"]');
        if(!(await next.count()) || !(await next.isVisible())) break;
        await next.click();
        await page.waitForTimeout(250);
    }
    await page.evaluate(() => {
        const generate = document.querySelector('[data-coach-form=setup] button[value="generate"]');
        if(generate) generate.disabled = false;
    });
    await page.locator('[data-coach-form=setup] button[value="generate"]').click();
    // The wizard closes and the plan panel replaces the setup form when generation succeeds.
    await page.waitForFunction(() =>
        !document.querySelector('[data-coach-form=setup]'), null, {timeout: 30000});
    console.log('coach plan generated');
}

async function importHistory(page) {
    const rides = historyRides();
    const textarea = page.locator('[data-coach-form=import] textarea[name="rides"]');
    if(!(await textarea.count())) throw new Error('Coach import form not found.');
    await page.evaluate(() => {
        const details = document.querySelectorAll('details');
        for(const node of details) node.open = true;
    });
    await textarea.fill(JSON.stringify(rides));
    await page.locator('[data-coach-form=import] button[type="submit"]').click();
    // The notice text is not rendered reliably; wait for the rides to appear in the page instead.
    await page.waitForFunction(() =>
        document.body.innerText.includes('Endurance ride'), null, {timeout: 30000});
    console.log(`imported ${rides.length} rides`);
}

async function main() {
    const browser = await chromium.launch();

    // Desktop pass with coach plan and history.
    const context = await newTab(browser);
    const page = await context.newPage();
    await page.emulateMedia({reducedMotion: 'reduce'});
    await setupCoach(page);
    await importHistory(page);
    await page.goto(`${base}/#/dashboard`, {waitUntil: 'load'});
    await shoot(page, 'dashboard');

    await page.goto(`${base}/#/calendar`, {waitUntil: 'load'});
    await shoot(page, 'calendar');

    await page.goto(`${base}/#/library`, {waitUntil: 'load'});
    await shoot(page, 'library');

    await page.goto(`${base}/#/workout/builtin-0`, {waitUntil: 'load'});
    await shoot(page, 'workout-details');

    await page.goto(`${base}/#/progress`, {waitUntil: 'load'});
    await shoot(page, 'progress');

    await page.goto(`${base}/#/segments`, {waitUntil: 'load'});
    await shoot(page, 'segments');

    await page.goto(`${base}/#/heatmap`, {waitUntil: 'load'});
    await shoot(page, 'heatmap');

    await page.goto(`${base}/#/settings`, {waitUntil: 'load'});
    await shoot(page, 'settings');

    // Ride cockpit from a chosen workout, no sensors connected.
    await page.goto(`${base}/#/workout/builtin-0`, {waitUntil: 'load'});
    await page.getByRole('button', {name: 'Open ride', exact: true}).click();
    await page.getByRole('region', {name: 'Ride cockpit', exact: true}).waitFor();
    await shoot(page, 'ride');

    // Mobile pass: separate profile with the same seeded setup steps.
    const mobileContext = await newTab(browser, {mobile: true});
    const mpage = await mobileContext.newPage();
    await mpage.emulateMedia({reducedMotion: 'reduce'});
    await setupCoach(mpage);
    await importHistory(mpage);
    await mpage.goto(`${base}/#/dashboard`, {waitUntil: 'load'});
    await shoot(mpage, 'm-dashboard');
    await mpage.goto(`${base}/#/library`, {waitUntil: 'load'});
    await shoot(mpage, 'm-library');
    await mpage.goto(`${base}/#/workout/builtin-0`, {waitUntil: 'load'});
    await mpage.getByRole('button', {name: 'Open ride', exact: true}).click();
    await mpage.getByRole('region', {name: 'Ride cockpit', exact: true}).waitFor();
    await shoot(mpage, 'm-ride');

    await browser.close();
    console.log('done');
}

main().catch(error => { console.error(error); process.exit(1); });
