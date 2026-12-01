/**
 * Validation harness for the calendar-revamp prototypes. Re-runnable from the repo root:
 *
 *     node proposals/calendar-revamp/check-prototypes.mjs
 *
 * Loads every prototype-*.html in this folder in jsdom (with scripts enabled), then asserts:
 *  - no script errors on load, html lang="en", viewport meta present
 *  - the mock dataset mounted (window.TMW_MOCK)
 *  - at least one interactive day/workout control exists and clicking it updates a detail
 *    region (aria-live) or selection state
 *  - every button has an accessible name (text or aria-label)
 *  - a prefers-reduced-motion rule and a 700px breakpoint exist in the stylesheet
 * Exits non-zero when any check fails.
 */
import { readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { JSDOM, VirtualConsole } from 'jsdom';

const here = dirname(fileURLToPath(import.meta.url));
const files = readdirSync(here).filter(f => /^prototype-\d+-.*\.html$/.test(f)).sort();

if(!files.length) {
    console.error('No prototype-*.html files found in', here);
    process.exit(1);
}

let failures = 0;

for(const file of files) {
    const path = join(here, file);
    const errors = [];
    const virtualConsole = new VirtualConsole();
    virtualConsole.on('jsdomError', e => errors.push(`jsdomError: ${e.message}`));
    virtualConsole.on('error', (...args) => errors.push(`console.error: ${args.join(' ')}`));

    const dom = await JSDOM.fromFile(path, {
        runScripts: 'dangerously',
        resources: 'usable',
        pretendToBeVisual: true,
        virtualConsole,
    });
    await new Promise(res => {
        if(dom.window.document.readyState === 'complete') res();
        else dom.window.addEventListener('load', res);
        setTimeout(res, 5000);
    });
    const {document} = dom.window;
    const checks = [];
    const check = (name, ok) => checks.push([name, Boolean(ok)]);

    check('no script errors', errors.length === 0);
    check('lang="en"', document.documentElement.lang === 'en');
    check('viewport meta', Boolean(document.querySelector('meta[name="viewport"]')));
    check('mock data mounted', Boolean(dom.window.TMW_MOCK?.days?.length));
    check('reduced-motion rule', /prefers-reduced-motion/.test(document.querySelector('style')?.textContent || ''));
    check('700px breakpoint', /@media \(max-width: 700px\)/.test(document.querySelector('style')?.textContent || ''));

    // Every button needs an accessible name.
    const unnamed = [...document.querySelectorAll('button')]
        .filter(b => !(b.textContent || '').trim() && !b.getAttribute('aria-label'));
    check(`all ${document.querySelectorAll('button').length} buttons named`, unnamed.length === 0);

    // Interactivity: click the first day/workout control and expect a visible state change.
    const control = document.querySelector('[data-day], .block, .bar, .cell[data-day], .agenda-item, .day-card .head');
    let interactionOk = false;
    if(control) {
        const live = document.querySelector('[aria-live]');
        const before = live ? live.textContent : document.body.textContent;
        control.dispatchEvent(new dom.window.MouseEvent('click', {bubbles: true}));
        await new Promise(r => setTimeout(r, 50));
        const after = live ? live.textContent : document.body.textContent;
        interactionOk = before !== after || document.querySelector('.selected, .open, [aria-expanded="true"]');
    }
    check('day/workout click updates UI', interactionOk);

    const failed = checks.filter(([, ok]) => !ok);
    if(failed.length || errors.length) failures++;
    console.log(`${failed.length || errors.length ? 'FAIL' : 'PASS'}  ${file}`);
    for(const [name, ok] of checks) if(!ok) console.log(`      - ${name}`);
    for(const e of errors.slice(0, 3)) console.log(`      - ${e}`);
    dom.window.close();
}

console.log(failures ? `\n${failures} prototype(s) failed checks` : `\nAll ${files.length} prototypes passed`);
process.exit(failures ? 1 : 0);
