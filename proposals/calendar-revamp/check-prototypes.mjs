/**
 * Validation harness for the calendar-revamp prototypes. Re-runnable from the repo root:
 *
 *     node proposals/calendar-revamp/check-prototypes.mjs
 *
 * Loads every prototype-*.html in this folder in jsdom (with scripts enabled), then asserts:
 *  - no script errors on load, html lang="en", viewport meta present
 *  - the same three-week comparison dataset mounted for every concept
 *  - at least one interactive day/workout control exists and clicking it updates a detail
 *    region (aria-live) or selection state
 *  - every button has an accessible name (text or aria-label)
 *  - a prefers-reduced-motion rule and a 700px breakpoint exist in the stylesheet
 * Exits non-zero when any check fails.
 */
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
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
    check('shared three-week comparison data mounted', dom.window.TMW_COMPARISON?.weeks?.length === 3);
    const styles = [...document.styleSheets].flatMap(sheet => [...sheet.cssRules].map(rule => rule.cssText)).join('\n');
    check('reduced-motion rule', /prefers-reduced-motion/.test(styles));
    check('700px breakpoint', /@media \(max-width: 700px\)/.test(styles));

    // Every button needs an accessible name.
    const unnamed = [...document.querySelectorAll('button')]
        .filter(b => !(b.textContent || '').trim() && !b.getAttribute('aria-label'));
    check(`all ${document.querySelectorAll('button').length} buttons named`, unnamed.length === 0);

    // Interactivity: click the first day/workout control and expect a visible state change.
    const control = document.querySelector('[data-day], .block, .bar, .cell[data-day], .agenda-item, .day-card .head');
    let interactionOk = false;
    if(control) {
        const live = document.querySelector('#detail') || document.querySelector('[aria-live]');
        const before = live ? live.textContent : document.body.textContent;
        control.dispatchEvent(new dom.window.MouseEvent('click', {bubbles: true}));
        await new Promise(r => setTimeout(r, 50));
        const after = live ? live.textContent : document.body.textContent;
        interactionOk = before !== after || document.querySelector('.selected, .open, [aria-expanded="true"]');
    }
    check('day/workout click updates UI', interactionOk);

    if(dom.window.TMW_COMPARISON) {
        const detail = document.getElementById('detail');
        const clickDay = date => document.querySelector(`[data-day="${date}"]`).dispatchEvent(
            new dom.window.MouseEvent('click', {bubbles: true, cancelable: true}));
        clickDay('2026-11-30');
        check('linked plan and recording retain different durations',
            detail.textContent.includes('1h') && detail.textContent.includes('1h 4m')
            && detail.textContent.includes('+4 min versus its linked plan'));
        clickDay('2026-12-01');
        check('explicit missed plan remains a plan', detail.textContent.includes('Missed plan')
            && detail.textContent.includes('No recording in this sample'));
        clickDay('2026-12-02');
        check('multiple recordings and unavailable load', detail.textContent.includes('Lunch run')
            && detail.textContent.includes('Load unavailable') && detail.textContent.includes('Not linked to a plan'));
        const firstControl = document.querySelector('button[data-day="2026-12-02"]');
        firstControl.focus();
        firstControl.click();
        check('day selection preserves keyboard focus', document.activeElement === firstControl);
        if(document.querySelector('[data-filter]')) {
            document.querySelector('[data-filter="plan"]').click();
            check('plan filter changes visible detail', detail.textContent.includes('The intention')
                && !detail.textContent.includes('What happened') && !detail.textContent.includes('Lunch run'));
            document.querySelector('[data-filter="record"]').click();
            check('recording filter changes visible detail', !detail.textContent.includes('The intention')
                && detail.textContent.includes('Lunch run') && !detail.textContent.includes('Plan with linked recording'));
            document.querySelector('[data-filter="both"]').click();
        } else {
            // Concept 17 removes the both/plans/recordings filter; a view switcher replaces it.
            check('no both/plans/recordings filter present', !document.querySelector('[data-filter]'));
            check('view switcher orders activities, week, month, year and uses those labels',
                [...document.querySelectorAll('[data-view]')].map(button => button.textContent.trim()).join(',') === 'Activities,Week,Month,Year'
                && JSON.stringify([...document.querySelectorAll('[data-view]')].map(button => button.dataset.view))
                    === JSON.stringify(['activities', 'copy', 'calendar', 'year']));
            clickDay('2026-12-02');
            check('mixed day always shows plans and recordings', detail.textContent.includes('The intention')
                && detail.textContent.includes('What happened') && detail.textContent.includes('Lunch run')
                && detail.textContent.includes('Load unavailable'));
            document.querySelector('[data-view="year"]').click();
            check('year heatmap view renders 365 cells, 21 covered', document.querySelectorAll('.year-cell').length === 365
                && document.querySelectorAll('button.year-cell').length === 21);
            check('year cells carry sport icons and intervals markers',
                document.querySelectorAll('.year-cell .calendar-marker').length === 23
                && document.querySelectorAll('.year-cell .calendar-marker[data-sport="running"]').length === 2
                && document.querySelectorAll('.year-cell .calendar-marker.intervals').length === 2
                && [...document.querySelectorAll('.year-cell .calendar-marker')].every(marker => marker.querySelector('svg')));
            check('year view still shows plans and recordings', detail.textContent.includes('The intention')
                && detail.textContent.includes('What happened') && detail.textContent.includes('Lunch run'));
            document.querySelector('[data-view="copy"]').click();
            check('carbon copy view pairs intentions with recordings', document.querySelectorAll('.ledger-row').length === 7
                && document.querySelectorAll('.ledger .status.plan, .ledger .status.missed').length > 0
                && document.querySelectorAll('.ledger .status.record').length > 0);
            document.querySelector('[data-view="calendar"]').click();
            check('calendar view restores the month grid', document.querySelectorAll('.calendar-grid > button').length === 42
                && detail.textContent.includes('Lunch run'));
            check('calendar markers carry sport icons', document.querySelectorAll('.calendar-grid .calendar-marker svg').length > 0
                && document.querySelectorAll('.calendar-grid .calendar-marker').length === 15
                && document.querySelector('.calendar-marker[data-sport="running"]') !== null
                && [...document.querySelectorAll('.calendar-marker')].every(marker => marker.querySelector('svg')));
            check('intervals.icu entries keep a distinct marker', document.querySelectorAll('.calendar-marker.intervals').length === 2
                && [...document.querySelectorAll('.calendar-marker.intervals')].every(marker => marker.dataset.sport === 'cycling'));
            document.querySelector('[data-view="activities"]').click();
            check('activities view lists every recording newest first', document.querySelectorAll('.activities-list .activity-row').length === 8
                && document.querySelector('.activities-list .activity-row').dataset.entry === 'a5'
                && document.querySelector('.activities-list .activity-row[data-entry="a4"] .activity-sport svg') !== null);
            document.querySelector('.activity-row[data-entry="a4"]').click();
            check('activity row opens the same day detail', detail.textContent.includes('Lunch run')
                && detail.textContent.includes('Load unavailable') && detail.textContent.includes('Not linked to a plan'));
            document.querySelector('.activity-row[data-entry="a01"]').click();
            check('activity row can switch sample week', document.getElementById('range').textContent.includes('23 Nov')
                && detail.textContent.includes('After-work endurance'));
            document.querySelector('[data-view="calendar"]').click();
        }
        clickDay('2026-12-06');
        check('empty day does not infer rest or missed training', detail.textContent.includes('Nothing scheduled.')
            && detail.textContent.includes('This does not prove rest or a missed workout'));
        document.getElementById('next').click();
        check('next week preserves weekday selection', detail.textContent.includes('Sun 13 Dec')
            && document.getElementById('next').disabled);
        document.getElementById('previous').click();
        document.getElementById('previous').click();
        check('previous week reaches fixture boundary', detail.textContent.includes('Sun 29 Nov')
            && document.getElementById('previous').disabled);
        const records = dom.window.TMW_COMPARISON.weeks.flat().flatMap(day => day.entries);
        check('every explicit recording link resolves to one plan',
            records.filter(entry => entry.planId).every(record =>
                records.filter(entry => entry.kind === 'plan' && entry.id === record.planId).length === 1));
    }

    const failed = checks.filter(([, ok]) => !ok);
    if(failed.length || errors.length) failures++;
    console.log(`${failed.length || errors.length ? 'FAIL' : 'PASS'}  ${file}`);
    for(const [name, ok] of checks) if(!ok) console.log(`      - ${name}`);
    for(const e of errors.slice(0, 3)) console.log(`      - ${e}`);
    dom.window.close();
}

console.log(failures ? `\n${failures} prototype(s) failed checks` : `\nAll ${files.length} prototypes passed`);
process.exit(failures ? 1 : 0);
