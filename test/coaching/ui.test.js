/**
 * Connects real Coach forms, service logic, workout conversion and calendar elements inside a
 * simulated browser. Fake IndexedDB keeps the scenario off the athlete's real storage. Checks plan
 * creation/adaptation, playable exports, start restrictions and running setup; it does not contact
 * a trainer.
 */

/** @jest-environment jsdom */

import { IDBFactory } from 'fake-indexeddb';
import { serialize, deserialize } from 'node:v8';
import { CoachingPanel } from '../../src/views/coaching-panel.js';
import { TrainingCalendar } from '../../src/views/training-calendar.js';
import { initializeCoaching } from '../../src/coaching/service.js';
import { addDays, localDay } from '../../src/coaching/domain.js';
import { progressWorkout, exportZwo, toAppWorkout } from '../../src/coaching/workouts.js';
import { zwo } from '../../src/workouts/zwo.js';
import { profile, goal, history } from './fixtures.js';
import { xf } from '../../src/functions.js';
import { db } from '../../src/db.js';
import { fileHandler } from '../../src/file.js';

beforeAll(() => {
    if(!globalThis.structuredClone) globalThis.structuredClone = value => deserialize(serialize(value));
});

// Flush the microtask/macrotask queue so fire-and-forget coaching updates (device FTP follow) settle.
const settle = async () => { for(let i = 0; i < 30; i++) await new Promise(resolve => setTimeout(resolve, 0)); };

// Wait until the shared Coach has no queued or in-flight save left. The service is a module
// singleton shared by every test in this file, and ui:ftp-set follows fire-and-forget, so a
// commit from a previous test can still be saving when the next test starts.
const flushCoaching = async service => {
    if(service.ftpQueue) await service.ftpQueue.catch(() => {});
    await service.whenIdle();
};

beforeEach(async () => {
    await flushCoaching(await initializeCoaching(new IDBFactory()));
});

test('generated ZWO and app workouts expose the durations required by the existing player', () => {
    const workout = progressWorkout({id: 'structured', date: '2026-01-01', minutes: 45, family: 'threshold',
        phaseId: 'p', weekId: 'w', phaseType: 'build', level: 2, profile});
    const parsed = zwo.readToInterval(exportZwo(workout));
    const app = toAppWorkout(workout);
    expect(parsed.meta.duration).toBe(workout.duration);
    expect(app.meta.duration).toBe(parsed.meta.duration);
    expect(app.intervals).toEqual(parsed.intervals);
});

/**
 * Follow a complete form workflow instead of checking HTML alone: enter settings, import fictional
 * history, generate a plan, select a session and request easier training.
 */
test('coaching forms create a persistent plan that appears and adapts in the existing calendar', async () => {
    const service = await initializeCoaching(new IDBFactory());
    const panel = new CoachingPanel(), calendar = new TrainingCalendar();
    document.body.append(panel, calendar);
    try {
        const form = panel.querySelector('[data-coach-form=setup]');
        form.elements.adultAthleteConfirmed.checked = true;
        const start = localDay(new Date().toISOString(), form.elements.timeZone.value);
        form.elements.start.value = start;
        form.elements.date.value = addDays(start, 60);
        for(let day = 0; day < 7; day++) form.elements[`day${day}`].value = '60';
        await panel.submit({target: form, preventDefault() {}, submitter: {value: 'configure'}});
        expect(panel.querySelector('[role=alert]')).toBeNull();
        const imports = panel.querySelector('[data-coach-form=import]');
        imports.elements.rides.value = JSON.stringify(Array.from({length: 14}, (_, i) => ({
            id: `ui-history-${i}`, start: `${addDays(start, -i * 2 - 1)}T10:00:00Z`,
            duration: 3600, normalizedPower: 130, averageHeartRate: 130, rpe: 4,
        })));
        await panel.submit({target: imports, preventDefault() {}});
        const generate = panel.querySelector('[data-coach-form=setup]');
        await panel.submit({target: generate, preventDefault() {}, submitter: {value: 'generate'}});
        expect(panel.querySelector('[role=alert]')).toBeNull();
        expect(service.data.plan.revision).toBe(1);
        expect(panel.textContent).not.toContain('Plan at a glance');
        expect(panel.textContent).not.toContain('Week by week');
        expect(panel.textContent).toContain('This week');
        expect(panel.textContent).toContain('Adjust your plan');
        const sessions = service.data.plan.workouts;
        service.data.plan.workouts = [];
        panel.render();
        expect(panel.textContent).toContain('No sessions fit the current training-load and availability limits');
        service.data.plan.workouts = sessions;
        panel.render();
        expect(calendar.coachingEntries()).toHaveLength(service.data.plan.workouts.length);
        const workout = service.data.plan.workouts[0];
        expect(calendar.entriesForDate(workout.date).some(e => e.id === workout.id)).toBe(true);
        expect(calendar.canStartCoaching(workout)).toBe(true);
        expect(calendar.canStartCoaching(service.data.plan.workouts.at(-1))).toBe(false);
        // Runs start on the run trainer with pace guidance like any other scheduled session.
        expect(calendar.canStartCoaching({...workout, sport: 'running'})).toBe(true);
        xf.dispatch('ui:coaching:select', toAppWorkout(workout));
        expect(db.workout.coachingWorkoutId).toBe(workout.id);
        expect(db.workout.meta.duration).toBe(workout.duration);
        const ftp = db.ftp;
        // A device FTP change now flows into the Coach profile and recalculates the plan,
        // so starting the session is no longer blocked by an FTP mismatch.
        xf.dispatch('ui:ftp-set', ftp + 20);
        await flushCoaching(service);
        await settle();
        expect(service.data.profile.ftp).toBe(ftp + 20);
        expect(service.data.plan.replanTrigger).toBe('ftp-change');
        xf.dispatch('ui:coaching:select', toAppWorkout(workout));
        expect(db.workout.coachingWorkoutId).toBe(workout.id);
        xf.dispatch('ui:ftp-set', ftp);
        await flushCoaching(service);
        await settle();
        expect(service.data.profile.ftp).toBe(ftp);
        await panel.click({target: panel.querySelector('[data-coach=recovery]')});
        expect(service.data.plan.revision).toBeGreaterThan(1);
        expect(panel.textContent).toContain(`Revision ${service.data.plan.revision}`);
        expect(panel.querySelector('[role=alert]')).toBeNull();
    } finally {
        panel.remove();
        calendar.remove();
    }
// Heavy form-to-plan journey; the default 5 s is too tight under full-suite parallel coverage runs.
}, 20000);

/**
 * The plan dashboard leads with the goal item, including today's session under the progress
 * line. The week-by-week schedule moved out of the panel: the Training calendar overlays coached
 * sessions (proposal page-consolidation), so the next section is the plan export card.
 */
test('coach page leads with the goal and today, then the plan at a glance', async () => {
    const service = await initializeCoaching(new IDBFactory());
    const panel = new CoachingPanel();
    document.body.append(panel);
    const ftp = db.ftp;
    db.ftp = profile.ftp;
    try {
        service.data.plan = null;
        service.data.profile = null;
        service.data.activities = [];
        const start = localDay(new Date().toISOString(), profile.timeZone);
        await service.configure({...profile}, {...goal, date: addDays(start, 60)});
        await service.importActivities(history(profile, 28).map(a => ({
            id: a.id, duration: a.duration, source: 'test', start: a.start,
            normalizedPower: a.normalizedPower, averageHeartRate: a.averageHeartRate, rpe: a.rpe,
        })));
        await service.generate(start);
        panel.render();
        const children = [...panel.children];
        expect(children[0].classList.contains('coach-hero')).toBe(true);
        expect(children[0].textContent).toContain(goal.name);
        const todayBlock = children[0].querySelector('.coach-hero-today');
        expect(todayBlock).not.toBeNull();
        expect(todayBlock.textContent).toContain('Today');
        const todayWorkout = service.data.plan.workouts.find(w => w.date === start);
        if(todayWorkout) expect(todayBlock.textContent).toContain(todayWorkout.title);
        expect(panel.querySelector('.coach-card--next')).toBeNull();
        expect(panel.textContent).not.toContain('Next session');
        expect(panel.textContent).not.toContain('Plan at a glance');
        expect(panel.textContent).not.toContain('Week by week');
        expect(children[1].textContent).toContain('Export the whole plan');
    } finally {
        db.ftp = ftp;
        panel.remove();
    }
});

test('an archived plan returns the Coach page to the setup form and keeps its history note', async () => {
    const service = await initializeCoaching(new IDBFactory());
    const panel = new CoachingPanel();
    document.body.append(panel);
    try {
        service.data.plan = {status: 'archived'};
        panel.render();
        expect(panel.textContent).toContain('Set up your next plan');
        expect(panel.textContent).toContain('Its history is kept');
        expect(panel.textContent).not.toContain('Week by week');
    } finally {
        panel.remove();
    }
});

test('goal date follows the chosen time frame unless an event date is entered', () => {
    const values = entries => ({get: key => entries[key] ?? ''});
    const panel = new CoachingPanel();
    const base = {start: '2026-01-01', name: 'Goal', type: 'general_fitness', priority: 'A', horizon: '182'};
    expect(panel.goalFrom(values(base)).date).toBe('2026-07-02');
    expect(panel.goalFrom(values({...base, date: '2026-03-01'})).date).toBe('2026-03-01');
    expect(() => panel.goalFrom(values({...base, date: '2025-12-01'}))).toThrow('after the plan start');
});

test('running setup derives threshold pace from a typed pace or a race and drops cycling-only targets', () => {
    const values = entries => ({get: key => entries[key] ?? ''});
    const panel = new CoachingPanel();
    const service = {data: {profile: null}};
    const base = {type: 'run_10k', timeZone: 'UTC', experience: 'intermediate', hours: '4', maxHours: '5',
        day1: '45', day6: '90', longDay: '6', adultAthleteConfirmed: 'on'};
    expect(panel.profileFrom(values({...base, thresholdPace: '4:45', thresholdPaceDate: '2025-12-01'}), service))
        .toMatchObject({sport: 'running', ftp: null, thresholdPace: 285, thresholdPaceDate: '2025-12-01'});
    expect(panel.profileFrom(values({...base, raceDistanceKm: '5', raceTime: '25:00'}), service).thresholdPace).toBe(315);
    expect(panel.profileFrom(values({...base, raceDistanceKm: '5', raceTime: '25:00'}), service).thresholdPaceSource)
        .toBe('race-estimate');
    expect(() => panel.profileFrom(values({...base, raceDistanceKm: '5'}), service)).toThrow('race distance and its finish time');
    expect(() => panel.profileFrom(values({...base, thresholdPace: '1:00'}), service)).toThrow('Threshold pace must be between');
    const goal = panel.goalFrom(values({start: '2026-01-01', name: '10 km', type: 'run_10k', priority: 'A',
        horizon: '91', distanceKm: '10', targetPower: '250'}));
    expect(goal).toMatchObject({id: 'running-goal', distanceKm: 10});
    expect(goal.targetPower).toBeUndefined();
});

/**
 * The setup wizard shows one question at a time: sport and goal are choice buttons that write
 * through to the hidden selects, each Continue validates its step, and the last step reviews
 * the answers with edit links back to earlier questions.
 */
test('setup wizard walks one question at a time with validation and a review step', async () => {
    const service = await initializeCoaching(new IDBFactory());
    const panel = new CoachingPanel();
    document.body.append(panel);
    const visibleStep = () => Number(panel.querySelector('[data-wizard-step]:not([hidden])').dataset.wizardStep);
    const next = () => panel.querySelector('[data-coach="wizard-next"]');
    const click = target => panel.click({target});
    try {
        // Only the first question is visible; the rail lists the four phases.
        expect(panel.querySelector('[data-coach-form=setup]')).not.toBeNull();
        expect(visibleStep()).toBe(0);
        expect(panel.querySelectorAll('[data-wizard-step][hidden]').length).toBe(8);
        expect(panel.querySelector('[data-wizard-count]').textContent).toBe('Question 1 of 9');
        expect([...panel.querySelectorAll('[data-wizard-phase]')].map(li => li.textContent))
            .toEqual(['Your goal', 'Your profile', 'Your week', 'Review']);
        expect(panel.querySelector('[data-coach="wizard-prev"]').hidden).toBe(true);

        // Sport and goal choices write through to the goal-type select and toggle sport fields.
        await click(panel.querySelector('[data-wizard-sport="running"]'));
        expect(panel.querySelector('[name=type]').value).toBe('general_running');
        expect(panel.querySelector('[data-wizard-sport="running"]').getAttribute('aria-pressed')).toBe('true');
        await click(next());
        expect(visibleStep()).toBe(1);
        expect(panel.querySelector('[data-wizard-goal="run_10k"]:not([hidden])')).not.toBeNull();
        expect(panel.querySelector('[data-wizard-goal="gran_fondo"]').hidden).toBe(true);
        await click(panel.querySelector('[data-wizard-goal="run_10k"]'));
        expect(panel.querySelector('[name=type]').value).toBe('run_10k');
        await click(next());

        // The goal name is required before continuing.
        expect(visibleStep()).toBe(2);
        panel.querySelector('[name=name]').value = '';
        await click(next());
        expect(visibleStep()).toBe(2);
        expect(panel.querySelector('[data-wizard-error]').getAttribute('role')).toBe('alert');
        expect(panel.querySelector('[data-wizard-error]').textContent).toContain('name');
        panel.querySelector('[name=name]').value = 'City 10 km';
        await click(next());
        expect(panel.querySelector('[data-wizard-error]').hidden).toBe(true);

        // An event date outside the planning window is rejected; a blank date is fine.
        expect(visibleStep()).toBe(3);
        const start = panel.querySelector('[name=start]').value;
        panel.querySelector('[name=date]').value = addDays(start, 400);
        await click(next());
        expect(visibleStep()).toBe(3);
        expect(panel.querySelector('[data-wizard-error]').textContent).toContain('within a year');
        panel.querySelector('[name=date]').value = '';
        await click(next());
        expect(visibleStep()).toBe(4);

        // Priority choice buttons mirror the hidden select.
        await click(panel.querySelector('[data-wizard-priority="B"]'));
        expect(panel.querySelector('[name=priority]').value).toBe('B');
        await click(next());
        expect(visibleStep()).toBe(5);
        // Running profile: an invalid threshold pace blocks continuing.
        panel.querySelector('[name=thresholdPace]').value = '1:00';
        await click(next());
        expect(visibleStep()).toBe(5);
        expect(panel.querySelector('[data-wizard-error]').textContent).toContain('Threshold pace');
        panel.querySelector('[name=thresholdPace]').value = '';
        await click(next());
        expect(visibleStep()).toBe(6);

        // Zeroing every day is rejected; defaults pass.
        for(let day = 0; day < 7; day++) panel.querySelector(`[name=day${day}]`).value = '0';
        await click(next());
        expect(visibleStep()).toBe(6);
        expect(panel.querySelector('[data-wizard-error]').textContent).toContain('at least one day');
        panel.querySelector('[name=day6]').value = '120';
        await click(next());
        expect(visibleStep()).toBe(7);

        // Usual hours above the maximum are rejected.
        panel.querySelector('[name=hours]').value = '9';
        await click(next());
        expect(visibleStep()).toBe(7);
        expect(panel.querySelector('[data-wizard-error]').textContent).toContain('cannot be more');
        panel.querySelector('[name=hours]').value = '4';
        await click(next());

        // The review step summarises the answers and offers edit links and the submit button.
        expect(visibleStep()).toBe(8);
        expect(next().hidden).toBe(true);
        const review = panel.querySelector('[data-wizard-review]').textContent;
        expect(review).toContain('City 10 km');
        expect(review).toContain('Running');
        expect(review).toContain('10 km race');
        expect(review).toContain('Within 3 months');
        expect(review).toContain('B - important');
        expect(review).toContain('Saturday: 120 min');
        expect(panel.querySelector('[name=operation][value=generate]:not([hidden])')).not.toBeNull();
        expect(panel.querySelector('[data-wizard-bar]').getAttribute('aria-valuenow')).toBe('9');

        // Edit links jump back; Back returns one step.
        await click(panel.querySelector('[data-coach="wizard-goto"][data-step="0"]'));
        expect(visibleStep()).toBe(0);
        await click(next());
        await click(panel.querySelector('[data-coach="wizard-prev"]'));
        expect(visibleStep()).toBe(0);
    } finally {
        panel.remove();
    }
});

test('coach view offers an inline FTP editor in setup and plan views that saves through the profile lock', async () => {
    const service = await initializeCoaching(new IDBFactory());
    const panel = new CoachingPanel();
    document.body.append(panel);
    try {
        // Setup view: the editor is present and prefilled from the current device FTP.
        const setupEditor = panel.querySelector('[data-coach-ftp]');
        expect(setupEditor).not.toBeNull();
        expect(setupEditor.querySelector('input[name="ftp"]')).not.toBeNull();
        expect(setupEditor.querySelector('[data-coach="ftp"]')).not.toBeNull();

        // Updating FTP through the editor dispatches the same profile event as Settings.
        const original = db.ftp;
        setupEditor.querySelector('input[name="ftp"]').value = '260';
        await panel.click({target: setupEditor.querySelector('[data-coach="ftp"]')});
        expect(db.ftp).toBe(260);
        expect(panel.querySelector('.coach-notice').textContent).toContain('FTP updated to 260 W');

        // Plan view: the editor also appears inside the adjust section with a plan-specific hint.
        const planEditor = panel.ftpEditor({plan: true});
        expect(planEditor).toContain('data-coach-ftp');
        expect(planEditor).toContain('Changing FTP recalculates your active plan automatically');

        // Invalid input is rejected without changing the stored value.
        db.ftp = original;
        panel.render();
        const editor = panel.querySelector('[data-coach-ftp]');
        editor.querySelector('input[name="ftp"]').value = '0';
        await panel.click({target: editor.querySelector('[data-coach="ftp"]')});
        expect(db.ftp).toBe(original);
        expect(panel.querySelector('[role=alert]').textContent).toContain('valid FTP');
    } finally {
        panel.remove();
    }
});

test('active plan offers local CSV, calendar and print exports', async () => {
    const service = await initializeCoaching(new IDBFactory());
    const panel = new CoachingPanel();
    document.body.append(panel);
    const workout = {
        id: 'export-run', weekId: 'week-1', date: '2026-12-01', status: 'scheduled',
        sport: 'running', family: 'threshold', title: 'Threshold run', duration: 1800,
        expectedRpe: 7, steps: [{duration: 1800, power: .98}],
    };
    service.data.profile = {...profile, sport: 'running', thresholdPace: 300,
        thresholdPaceDate: '2026-11-01'};
    service.data.goal = {name: 'December 10K', type: 'run_10k', date: '2026-12-21'};
    service.data.snapshots = [];
    service.data.plan = {
        id: 'export-plan', status: 'active', revision: 1, startDate: '2026-12-01',
        endDate: '2026-12-21', rationale: 'Local test plan.', workouts: [workout],
        goalDefinition: service.data.goal, validationWarnings: [], adaptations: [],
        phases: [{type: 'build', startDate: '2026-12-01', endDate: '2026-12-21', rationale: 'Build.'}],
        weeks: [{id: 'week-1', startDate: '2026-12-01', endDate: '2026-12-07', scheduledMinutes: 30,
            phaseType: 'build', rationale: 'Build.'}],
    };
    const download = jest.fn();
    const downloadSpy = jest.spyOn(fileHandler, 'download').mockReturnValue(download);
    const printSpy = jest.spyOn(window, 'print').mockImplementation(() => {});
    try {
        panel.render();
        expect(panel.querySelector('[data-coach="plan-csv"]')).not.toBeNull();
        expect(panel.querySelector('[data-coach="plan-calendar"]')).not.toBeNull();
        expect(panel.querySelector('[data-coach="plan-print"]')).not.toBeNull();
        expect(panel.querySelector('.plan-print-document')).not.toBeNull();

        await panel.click({target: panel.querySelector('[data-coach="plan-csv"]')});
        expect(download.mock.calls[0][1]).toBe('December 10K.csv');
        expect(download.mock.calls[0][2]).toContain('text/csv');

        await panel.click({target: panel.querySelector('[data-coach="plan-calendar"]')});
        expect(download.mock.calls[1][1]).toBe('December 10K.ics');
        expect(download.mock.calls[1][2]).toContain('text/calendar');

        await panel.click({target: panel.querySelector('[data-coach="plan-print"]')});
        expect(printSpy).toHaveBeenCalled();
        expect(document.body.classList.contains('printing-coach-plan')).toBe(true);
        window.dispatchEvent(new Event('afterprint'));
        expect(document.body.classList.contains('printing-coach-plan')).toBe(false);
    } finally {
        downloadSpy.mockRestore();
        printSpy.mockRestore();
        document.body.classList.remove('printing-coach-plan');
        panel.remove();
    }
});

test('active running plan offers an inline threshold-pace editor with a history estimate', async () => {
    const service = await initializeCoaching(new IDBFactory());
    const panel = new CoachingPanel();
    document.body.append(panel);
    const workout = {
        id: 'pace-run', weekId: 'week-1', date: '2026-12-01', status: 'scheduled',
        sport: 'running', family: 'threshold', title: 'Threshold run', duration: 1800,
        expectedRpe: 7, steps: [{duration: 1800, power: .98}],
    };
    service.data.profile = {...profile, sport: 'running', thresholdPace: 300, thresholdPaceSource: 'declared'};
    service.data.goal = {id: 'december-10k', name: 'December 10K', type: 'run_10k',
        date: '2026-12-21', priority: 'A', active: true};
    service.data.snapshots = [];
    service.data.plan = {
        id: 'pace-plan', status: 'active', revision: 1, startDate: '2026-12-01',
        endDate: '2026-12-21', rationale: 'Local test plan.', workouts: [workout],
        goalDefinition: service.data.goal, validationWarnings: [], adaptations: [],
        phases: [{type: 'build', startDate: '2026-12-01', endDate: '2026-12-21', rationale: 'Build.'}],
        weeks: [{id: 'week-1', startDate: '2026-12-01', endDate: '2026-12-07', scheduledMinutes: 30,
            phaseType: 'build', rationale: 'Build.'}],
    };
    const originalActivity = db.activity;
    const originalClock = service.clock;
    service.clock = () => '2026-12-10T12:00:00Z';
    const now = Date.now();
    db.activity = [1, 2, 3].map(i => ({id: `run-${i}`, sport: 'running',
        timestamp: now - i * 86400000, duration: 3000, distance: 10000}));
    try {
        panel.render();
        // The pace editor is visible on the plan view, prefilled from the saved profile.
        const editor = panel.querySelector('[data-coach-pace]');
        expect(editor).not.toBeNull();
        expect(editor.querySelector('input[name="thresholdPace"]').value).toBe('5:00');
        expect(editor.querySelector('[data-coach="pace-history"]')).not.toBeNull();

        // Set a declared pace directly.
        editor.querySelector('input[name="thresholdPace"]').value = '4:40';
        await panel.click({target: editor.querySelector('[data-coach="pace"]')});
        expect(service.data.profile.thresholdPace).toBe(280);
        expect(service.data.profile.thresholdPaceSource).toBe('declared');
        expect(panel.querySelector('.coach-notice').textContent).toContain('4:40/km');

        // Estimate from recorded runs: 10 km in 3000 s each -> 303 s/km (5:03/km).
        await panel.click({target: panel.querySelector('[data-coach="pace-history"]')});
        expect(service.data.profile.thresholdPace).toBe(303);
        expect(service.data.profile.thresholdPaceSource).toBe('history-estimate');
        expect(panel.querySelector('.coach-notice').textContent).toContain('5:03/km');

        // Invalid input is rejected without changing the stored pace.
        const rerendered = panel.querySelector('[data-coach-pace]');
        rerendered.querySelector('input[name="thresholdPace"]').value = 'fast';
        await panel.click({target: rerendered.querySelector('[data-coach="pace"]')});
        expect(service.data.profile.thresholdPace).toBe(303);
        expect(panel.querySelector('[role=alert]').textContent).toContain('minutes:seconds');
    } finally {
        db.activity = originalActivity;
        service.clock = originalClock;
        panel.remove();
    }
});

test('the FTP editor estimates FTP from recorded power and follows into the profile', async () => {
    const service = await initializeCoaching(new IDBFactory());
    service.data.profile = {...profile, sport: 'cycling', ftp: 250};
    const panel = new CoachingPanel();
    document.body.append(panel);
    const originalActivity = db.activity;
    db.activity = [{id: 'ride-1', day: '2026-12-01', sport: 'cycling', duration: 3600,
        streams: {power: new Array(1200).fill(400)}}];
    try {
        panel.render();
        const editor = panel.querySelector('[data-coach-ftp]');
        expect(editor.querySelector('[data-coach="ftp-history"]')).not.toBeNull();

        // The estimate reads the recorded rides and saves through the same path as Settings,
        // so the Coach profile follows and the active plan recalculates automatically.
        await panel.click({target: editor.querySelector('[data-coach="ftp-history"]')});
        await settle();
        expect(db.ftp).toBe(380);
        expect(service.data.profile.ftp).toBe(380);
        expect(panel.querySelector('.coach-notice').textContent).toContain('380 W');

        // Fewer recorded rides than the estimate needs keep the current FTP untouched.
        panel.querySelector('[data-coach-ftp]')?.remove();
        db.activity = [];
        panel.render();
        await panel.click({target: panel.querySelector('[data-coach-ftp] [data-coach="ftp-history"]')});
        expect(db.ftp).toBe(380);
        expect(panel.querySelector('[role=alert]').textContent).toContain('power');
    } finally {
        db.activity = originalActivity;
        panel.remove();
    }
});

test('Coach chat appears only while Mistral is linked', async () => {
    const service = await initializeCoaching(new IDBFactory());
    const panel = new CoachingPanel();
    document.body.append(panel);
    service.data.profile = {...profile};
    service.data.goal = {id: 'ai-goal', name: 'AI goal', type: 'ftp_improvement',
        date: '2026-12-21', priority: 'A', active: true};
    service.data.plan = {
        id: 'ai-plan', status: 'active', revision: 1, startDate: '2026-12-01',
        endDate: '2026-12-21', rationale: 'Local test plan.', workouts: [],
        goalDefinition: service.data.goal, validationWarnings: [], adaptations: [],
        phases: [], weeks: [],
    };
    try {
        panel.render();
        expect(panel.querySelector('#coach-ai-chat')).toBeNull();
        localStorage.setItem('too-many-watts-mistral-v1', JSON.stringify({
            provider: 'mistral',
            apiKey: 'test-key',
            model: 'mistral-small-latest',
        }));
        panel.render();
        expect(panel.querySelector('#coach-ai-chat')).not.toBeNull();
        expect(panel.textContent).toContain('Ask Mistral about your training');
        localStorage.removeItem('too-many-watts-mistral-v1');
        panel.render();
        expect(panel.querySelector('#coach-ai-chat')).toBeNull();
    } finally {
        localStorage.removeItem('too-many-watts-mistral-v1');
        panel.remove();
    }
});
