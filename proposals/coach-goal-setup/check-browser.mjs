import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile, mkdir} from 'node:fs/promises';
import {dirname, extname, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from '@playwright/test';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const mime = {'.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png'};
const server = createServer(async (request, response) => {
    const path = resolve(root, `.${decodeURIComponent(new URL(request.url, 'http://localhost').pathname)}`);
    if(!path.startsWith(root + sep)) return response.writeHead(403).end();
    try {
        const content = await readFile(path);
        response.writeHead(200, {'Content-Type': mime[extname(path)] || 'application/octet-stream'}).end(content);
    } catch(error) {
        response.writeHead(error.code === 'ENOENT' ? 404 : 500).end('File unavailable');
    }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
let browser;
try {
    browser = await chromium.launch();
    const base = `http://127.0.0.1:${server.address().port}/proposals/coach-goal-setup/`;
    await mkdir(resolve(here, 'screenshots'), {recursive: true});
    for(let id = 1; id <= 13; id++) {
        const page = await browser.newPage({viewport: {width: 1440, height: 1000}, reducedMotion: 'reduce'});
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        page.on('console', message => {if(message.type() === 'error') errors.push(message.text());});
        await page.goto(`${base}concept.html?id=${id}`);
        for(const [name, width, height] of [['desktop', 1440, 1000], ['mobile', 390, 844], ['small', 320, 800], ['boundary', 700, 900], ['above', 701, 900]]) {
            await page.setViewportSize({width, height});
            assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Concept ${id} overflows at ${width}px`);
            assert(await page.locator('h1').isVisible(), `Concept ${id} heading missing at ${width}px`);
            if(name === 'desktop' || name === 'mobile') {
                await page.screenshot({path: resolve(here, `screenshots/${id}-${name}.png`), fullPage: false});
            }
        }
        await page.locator('[data-field="sport"]').selectOption('running');
        assert.match(await page.locator('#summary').innerText(), /General running fitness.*Running/s);
        await page.locator('[data-field="goal"]').selectOption('run_10k');
        await page.locator('[data-field="horizon"]').selectOption('182');
        await page.locator('[data-field="priority"]').selectOption('B');
        assert.match(await page.locator('#summary').innerText(), /10 km.*About 6 months.*Important/s);
        await page.locator('input[type="date"]').fill('2027-03-01');
        await page.locator('input[type="date"]').dispatchEvent('change');
        assert.match(await page.locator('#summary').innerText(), /2027-03-01/);
        await page.locator('[data-field="horizon"]').selectOption('42');
        assert.match(await page.locator('#summary').innerText(), /2027-03-01/, 'Exact date must continue to override the preset');
        await page.getByRole('button', {name: 'Review example'}).click();
        assert.match(await page.locator('#status').innerText(), /No data was saved and no plan was created/);
        await page.locator('input[type="date"]').fill('2028-01-01');
        await page.locator('input[type="date"]').dispatchEvent('change');
        await page.getByRole('button', {name: 'Review example'}).click();
        assert.match(await page.locator('#status').innerText(), /Choose a date/);
        if(id === 3) {
            for(let step = 0; step < 3; step++) await page.getByRole('button', {name: 'Next question'}).click();
            await page.getByRole('button', {name: 'Review your goal'}).click();
            assert.equal(await page.evaluate(() => document.activeElement.id), 'summary');
            await page.getByRole('button', {name: 'Back', exact: true}).click();
            assert.match(await page.locator('.canvas').innerText(), /When do you want to be ready/);
        }
        if(id === 1) {
            const target = page.locator('.canvas').getByRole('button', {name: /First 5 km/});
            await target.focus();
            await page.keyboard.press('Enter');
            assert.match(await page.locator('#summary').innerText(), /First 5 km/);
            assert.equal(await page.locator('.canvas').getByRole('button', {name: /First 5 km/}).getAttribute('aria-pressed'), 'true');
        }
        if([5, 6, 13].includes(id)) {
            await page.locator('.canvas').getByRole('button', {name: 'Build consistency'}).click();
            assert(await page.locator('.canvas').getByRole('button', {name: /General running fitness/}).isVisible());
            await page.locator('.canvas').getByRole('button', {name: 'Improve a capability'}).click();
            assert.match(await page.locator('.canvas').innerText(), /No running goals in this category/);
        }
        if(id === 10) {
            const before = await page.locator('.compare section').nth(1).locator('strong').innerText();
            await page.getByRole('button', {name: 'Show another goal'}).click();
            const after = await page.locator('.compare section').nth(1).locator('strong').innerText();
            assert.notEqual(before, after);
            await page.getByRole('button', {name: 'Choose this goal'}).click();
            assert.match(await page.locator('#summary').innerText(), new RegExp(after));
        }
        assert.deepEqual(errors, [], `Concept ${id} console errors`);
        await page.close();
    }
    const gallery = await browser.newPage({viewport: {width: 390, height: 844}});
    await gallery.goto(`${base}index.html`);
    assert.equal(await gallery.locator('.gallery-card').count(), 13);
    for(const image of await gallery.locator('.gallery-card img').all()) {
        await image.scrollIntoViewIfNeeded();
        await image.evaluate(element => element.decode());
        assert(await image.evaluate(element => element.naturalWidth > 0));
    }
    assert(await gallery.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await gallery.close();
    const wizard = await browser.newPage({viewport: {width: 1440, height: 1000}, reducedMotion: 'reduce'});
    const wizardErrors = [];
    wizard.on('pageerror', error => wizardErrors.push(error.message));
    wizard.on('console', message => {if(message.type() === 'error') wizardErrors.push(message.text());});
    await wizard.goto(`${base}one-question.html`);
    const next = () => wizard.getByRole('button', {name: 'Continue', exact: true}).click();
    for(const width of [320, 390, 700, 701, 1440]) {
        await wizard.setViewportSize({width, height: 900});
        assert(await wizard.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Wizard overflows at ${width}px`);
    }
    await wizard.screenshot({path: resolve(here, 'screenshots/one-question-desktop.png')});
    await wizard.getByRole('button', {name: /Running/}).focus();
    await wizard.keyboard.press('Enter');
    await next();
    await wizard.getByRole('button', {name: /^10 km/}).click();
    await next();
    await wizard.getByLabel('Goal name').fill('');
    await next();
    assert.match(await wizard.locator('#wizard-error').innerText(), /Enter a name/);
    await wizard.getByLabel('Goal name').fill('Autumn 10k');
    await next();
    await wizard.getByLabel('Exact date (optional)').fill('2028-01-01');
    await next();
    assert.match(await wizard.locator('#wizard-error').innerText(), /Choose an exact date/);
    await wizard.getByLabel('Exact date (optional)').fill('2027-03-01');
    await wizard.getByRole('button', {name: 'About 6 weeks'}).click();
    await next();
    await wizard.getByRole('button', {name: /Important/}).click();
    await wizard.locator('summary').click();
    await wizard.getByLabel('Distance (km)').fill('10');
    await next();
    await next();
    assert.match(await wizard.locator('#wizard-error').innerText(), /body weight/);
    await wizard.getByLabel('Body weight (kg)').fill('70');
    await wizard.getByLabel('Threshold pace (min:sec per km, optional)').fill('1:59');
    await next();
    assert.match(await wizard.locator('#wizard-error').innerText(), /between 2:00 and 15:00/);
    await wizard.getByLabel('Threshold pace (min:sec per km, optional)').fill('');
    await next();
    await wizard.setViewportSize({width: 390, height: 844});
    assert(await wizard.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await wizard.screenshot({path: resolve(here, 'screenshots/one-question-mobile.png')});
    for(const day of ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']) {
        await wizard.getByLabel(`${day} minutes`).fill('0');
    }
    await next();
    assert.match(await wizard.locator('#wizard-error').innerText(), /at least one day/);
    await wizard.getByLabel('Tuesday minutes').fill('75');
    await wizard.getByLabel('Tuesday environment').selectOption('outdoor');
    await next();
    await wizard.getByLabel('Usual weekly hours').fill('9');
    await wizard.getByRole('button', {name: 'Review answers'}).click();
    assert.match(await wizard.locator('#wizard-error').innerText(), /cannot exceed/);
    await wizard.getByLabel('Usual weekly hours').fill('5');
    await wizard.getByRole('button', {name: 'Review answers'}).click();
    assert.match(await wizard.locator('#wizard-error').innerText(), /available long-session day/);
    await wizard.getByLabel('Long-session day').selectOption('1');
    await wizard.getByRole('button', {name: 'Review answers'}).click();
    assert.match(await wizard.locator('main').innerText(), /Autumn 10k.*2027-03-01.*10 km/s);
    assert.match(await wizard.locator('main').innerText(), /Not provided.*Tuesday: 75 min, outdoor/s);
    await wizard.getByRole('button', {name: 'Complete example review'}).click();
    assert.match(await wizard.locator('#wizard-error').innerText(), /18 or older/);
    await wizard.getByLabel('I confirm I am 18 or older. No date of birth is collected.').check();
    await wizard.getByRole('button', {name: 'Complete example review'}).click();
    assert.match(await wizard.getByRole('status').innerText(), /No data was saved.*no plan was created/);
    await wizard.getByRole('button', {name: 'Edit profile'}).click();
    assert.equal(await wizard.getByLabel('Body weight (kg)').inputValue(), '70');
    await next();
    assert.equal(await wizard.getByLabel('Tuesday minutes').inputValue(), '75');
    await next();
    await wizard.getByRole('button', {name: 'Review answers'}).click();
    assert.match(await wizard.locator('main').innerText(), /Autumn 10k/);
    await wizard.getByRole('button', {name: 'Edit goal'}).click();
    await wizard.getByRole('button', {name: /Running/}).click();
    await next();
    await wizard.getByRole('button', {name: /^10 km/}).click();
    await next();
    assert.equal(await wizard.getByLabel('Goal name').inputValue(), 'Autumn 10k');
    await wizard.getByRole('button', {name: 'Back'}).click();
    await wizard.getByRole('button', {name: 'Back'}).click();
    await wizard.getByRole('button', {name: /Cycling/}).click();
    await next();
    await next();
    await next();
    await next();
    await next();
    assert(await wizard.getByLabel('FTP (watts, optional)').isVisible());
    await wizard.getByLabel('FTP (watts, optional)').fill('0');
    await next();
    assert.match(await wizard.locator('#wizard-error').innerText(), /FTP greater than zero/);
    await wizard.getByLabel('FTP (watts, optional)').fill('');
    await next();
    assert.equal(await wizard.getByLabel('Tuesday minutes').inputValue(), '75');
    assert.deepEqual(wizardErrors, [], 'Detailed wizard console errors');
    await wizard.close();
    console.log('13 concepts: Chromium desktop, mobile, 320, 700 and 701 px; interactions and gallery passed.');
    console.log('Detailed wizard: running and cycling journeys, validation, review editing, keyboard and responsive checks passed.');
} finally {
    if(browser) await browser.close();
    server.close();
}
