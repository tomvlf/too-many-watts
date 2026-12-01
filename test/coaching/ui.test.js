/**
 * Connects real Coach forms, service logic, workout conversion and calendar elements inside a
 * simulated browser. Fake IndexedDB keeps the scenario off the rider's real storage. Checks plan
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
        expect(panel.textContent).toContain('Plan at a glance');
        expect(panel.textContent).toContain('Week by week');
        expect(panel.textContent).toContain('This week');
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
 * The plan dashboard leads with the goal item (including today's session under the progress line),
 * drops the standalone next-session card and puts "Plan at a glance" directly underneath the goal.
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
        expect(children[1].textContent).toContain('Plan at a glance');
        expect(panel.textContent.indexOf('Plan at a glance')).toBeLessThan(panel.textContent.indexOf('Week by week'));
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
    expect(() => panel.profileFrom(values({...base, raceDistanceKm: '5'}), service)).toThrow('race distance and its finish time');
    expect(() => panel.profileFrom(values({...base, thresholdPace: '1:00'}), service)).toThrow('Threshold pace must be between');
    const goal = panel.goalFrom(values({start: '2026-01-01', name: '10 km', type: 'run_10k', priority: 'A',
        horizon: '91', distanceKm: '10', targetPower: '250'}));
    expect(goal).toMatchObject({id: 'running-goal', distanceKm: 10});
    expect(goal.targetPower).toBeUndefined();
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
