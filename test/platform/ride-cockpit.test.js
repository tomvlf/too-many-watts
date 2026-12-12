/**
 * Checks the full-screen ride cockpit and background session continuity: leaving the ride screen
 * never stops or pauses the session, other pages show a live return banner without re-rendering
 * forms on each tick, and the athlete can return directly to the active cockpit.
 */

/** @jest-environment jsdom */
import { launchPlatform } from '../../src/platform/ui.js';
import { confirmStopDialog } from '../../src/activity/stop-dialog.js';
import { xf } from '../../src/functions.js';
import { db } from '../../src/db.js';

jest.mock('../../src/index.js', () => {
    queueMicrotask(() => globalThis.window.dispatchEvent(new CustomEvent('app:ready')));
    return {};
});
jest.mock('../../src/db.js', () => ({db: {
    ftp: 250, weight: 75, elapsed: 0, lapTime: 60, power1s: 180, powerTarget: 200,
    cadence: 90, heartRate: 140, mode: 'erg', watchStatus: 'stopped', workoutStatus: 'stopped',
    intervalIndex: 0, stepIndex: 0, activity: [], workouts: [], gpsRoute: [],
    workout: {id: 'ride', meta: {name: 'Tempo Block', duration: 1200},
        intervals: [{duration: 1200, steps: [{duration: 1200, power: .85}]}]},
}}));
jest.mock('../../src/models/intervals.js', () => ({__esModule: true, default: {
    status: jest.fn(() => ({configured: true, connected: false, status: 'disconnected'})),
    connect: jest.fn(), sync: jest.fn(), syncProfile: jest.fn(),
}}));
jest.mock('../../src/coaching/service.js', () => ({
    coachingData: () => ({activities: [], plan: null, profile: null}),
    coachingService: () => ({data: {}, revision: 1}),
}));
jest.mock('../../src/models/models.js', () => ({models: {
    ftp: {toAbsolute: (value, ftp) => value < 9 ? Math.round(value * ftp) : value},
    activity: {},
}}));
jest.mock('../../src/functions.js', () => {
    const actual = jest.requireActual('../../src/functions.js');
    return {...actual, xf: {...actual.xf, dispatch: jest.fn(actual.xf.dispatch)}};
});

const settle = async () => { for(let i = 0; i < 10; i++) await Promise.resolve(); };
const go = async route => {
    window.history.replaceState({}, '', `/#/${route}`);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await settle();
};

test('leaving the cockpit keeps the session running and updates the return banner in place', async () => {
    window.innerWidth = 390;
    window.history.replaceState({}, '', '/#/player');
    document.body.innerHTML = '<div id="platform"></div><div class="wrapper" hidden><training-calendar></training-calendar></div>';
    const calendar = document.querySelector('training-calendar');
    calendar.entriesForDate = () => [];
    calendar.loadPlannedMonth = jest.fn();
    const root = document.querySelector('#platform');
    await launchPlatform(root);
    await settle();

    expect(document.body.classList.contains('mobile-app')).toBe(true);
    expect(document.body.dataset.route).toBe('player');
    expect(root.querySelector('.ride-exit').getAttribute('href')).toBe('#/dashboard');
    expect(root.querySelector('.ride-banner')).toBeNull();
    expect(root.querySelector('.ride-library-link')).toBeNull();

    // Devices drawer opens and closes inside the cockpit.
    expect(root.querySelector('#ride-devices').hidden).toBe(true);
    root.querySelector('[data-ride-devices]').click();
    expect(root.querySelector('#ride-devices').hidden).toBe(false);
    expect(root.querySelector('[data-ride-devices]').getAttribute('aria-expanded')).toBe('true');
    root.querySelector('#ride-devices [data-ride-devices]').click();
    expect(root.querySelector('#ride-devices').hidden).toBe(true);

    // Start a session and leave for Settings: no stop/pause is dispatched and the banner appears.
    db.watchStatus = 'started';
    db.elapsed = 754;
    xf.dispatch.mockClear();
    await go('settings');
    expect(xf.dispatch.mock.calls.map(([event]) => event)).not.toContain('ui:watchStop');
    expect(xf.dispatch.mock.calls.map(([event]) => event)).not.toContain('ui:watchPause');
    const banner = root.querySelector('.ride-banner');
    expect(banner).not.toBeNull();
    expect(banner.getAttribute('href')).toBe('#/player');
    expect(banner.textContent).toContain('Ride in progress');
    expect(banner.textContent).toContain('Tempo Block · 12:34');

    // A background tick updates the banner text in place without rebuilding the page form.
    const formBeforeTick = root.querySelector('#profile-form');
    db.elapsed = 755;
    xf.dispatch('db:elapsed', db);
    await settle();
    expect(root.querySelector('#profile-form')).toBe(formBeforeTick);
    expect(root.querySelector('.ride-banner').textContent).toContain('12:35');

    // Pausing updates the banner label; returning to the cockpit hides the banner.
    db.watchStatus = 'paused';
    xf.dispatch('db:watchStatus', db);
    await settle();
    expect(root.querySelector('.ride-banner').textContent).toContain('Ride paused');

    await go('player');
    expect(root.querySelector('.ride-banner')).toBeNull();

    // Stopping clears the banner on other pages.
    await go('dashboard');
    expect(root.querySelector('.ride-banner')).not.toBeNull();
    db.watchStatus = 'stopped';
    db.elapsed = 0;
    xf.dispatch('db:watchStatus', db);
    await settle();
    expect(root.querySelector('.ride-banner')).toBeNull();
});

test('Train Now selection opens dedicated outdoor sport and GPS tracking', async () => {
    window.innerWidth = 1024;
    window.history.replaceState({}, '', '/#/player');
    db.watchStatus = 'stopped';
    db.elapsed = 0;
    db.workoutStatus = 'stopped';
    document.body.innerHTML = '<div id="platform"></div><div class="wrapper" hidden><training-calendar></training-calendar></div>';
    const calendar = document.querySelector('training-calendar');
    calendar.entriesForDate = () => [];
    calendar.loadPlannedMonth = jest.fn();
    const root = document.querySelector('#platform');

    const launched = launchPlatform(root);
    await settle();
    window.dispatchEvent(new CustomEvent('app:ready'));
    await launched;
    await settle();

    expect(document.body.dataset.route).toBe('player');
    root.querySelector('[data-action="train-now-tab"]').click();
    await settle();
    expect(root.textContent).toContain('Where are you training');
    root.querySelector('[data-action="train-environment"][data-environment="outdoor"]').click();
    await settle();
    expect(root.textContent).toContain('Choose a sport');
    const start = root.querySelector('[data-action="outdoor-start"]');
    expect(start.disabled).toBe(true);

    root.querySelector('[data-action="outdoor-sport"][data-sport="running"]').click();
    await settle();
    expect(start.disabled).toBe(false);

    xf.dispatch.mockClear();
    start.click();
    await settle();
    expect(xf.dispatch).toHaveBeenCalledWith('workout', expect.objectContaining({
        id: 'outdoor-running',
        meta: expect.objectContaining({sportType: 'run', outdoor: true}),
    }));
    expect(xf.dispatch).toHaveBeenCalledWith('ui:watchStart');
    expect(window.location.hash).toBe('#/player');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await settle();
    expect(root.querySelector('#ride-route')).not.toBeNull();
});

test('finish is usable for an accidentally started workout with zero elapsed time', async () => {
    db.workout = null;
    window.history.replaceState({}, '', '/#/player');
    document.body.innerHTML = '<div id="platform"></div><div class="wrapper" hidden><training-calendar></training-calendar></div>';
    const calendar = document.querySelector('training-calendar');
    calendar.entriesForDate = () => [];
    calendar.loadPlannedMonth = jest.fn();
    const root = document.querySelector('#platform');

    // The index.js mock fired app:ready once for the first test in this file; fire it again.
    const launched = launchPlatform(root);
    await settle();
    window.dispatchEvent(new CustomEvent('app:ready'));
    await launched;
    await settle();
    expect(root.querySelector('.ride-library-link').textContent).toBe('Choose a workout');

    const finish = () => root.querySelector('[data-action="ride-finish"]');

    // No session at all: a free-ride screen keeps Finish disabled.
    db.watchStatus = 'stopped';
    db.workoutStatus = 'stopped';
    db.elapsed = 0;
    xf.dispatch('db:watchStatus', db);
    await settle();
    expect(finish().disabled).toBe(true);

    // Workout playing but never pedaled (paused at zero elapsed): Finish must be usable
    // so the ride can be finished and discarded instead of stored.
    db.workoutStatus = 'started';
    db.watchStatus = 'paused';
    db.elapsed = 0;
    xf.dispatch('db:watchStatus', db);
    await settle();
    expect(finish().disabled).toBe(false);

    xf.dispatch.mockClear();
    finish().click();
    await settle();
    const events = xf.dispatch.mock.calls.map(([event]) => event);
    expect(events).toContain('ui:watchStop');
    expect(events).not.toContain('ui:watchPause');
});

test('cockpit shows session totals and offers manual pause, resume and back', async () => {
    window.innerWidth = 1024;
    window.history.replaceState({}, '', '/#/player');
    document.body.innerHTML = '<div id="platform"></div><div class="wrapper" hidden><training-calendar></training-calendar></div>';
    const calendar = document.querySelector('training-calendar');
    calendar.entriesForDate = () => [];
    calendar.loadPlannedMonth = jest.fn();
    const root = document.querySelector('#platform');

    const launched = launchPlatform(root);
    await settle();
    window.dispatchEvent(new CustomEvent('app:ready'));
    await launched;
    await settle();

    // A running session with movement and energy totals already accumulated.
    db.workout = {id: 'ride', meta: {name: 'Tempo Block', duration: 1200},
        intervals: [{duration: 600, steps: [{duration: 600, power: .85}]},
            {duration: 600, steps: [{duration: 600, power: .75}]}]};
    db.intervalIndex = 1;
    db.stepIndex = 0;
    db.workoutStatus = 'started';
    db.watchStatus = 'started';
    db.elapsed = 754;
    db.distance = 41000;
    db.speedVirtual = 2.5;
    db.kcal = 231;
    db.mode = 'sim';
    db.slopeTarget = 2;
    xf.dispatch('db:watchStatus', db);
    await settle();

    // number() formats with the runtime locale, so the values here are whole numbers.
    expect(root.querySelector('#ride-elapsed').textContent).toBe('12:34');
    expect(root.querySelector('#ride-distance').textContent).toBe('41');
    expect(root.querySelector('#ride-distance-unit').textContent).toBe('km');
    expect(root.querySelector('#ride-speed').textContent).toBe('9');
    expect(root.querySelector('#ride-speed-unit').textContent).toBe('km/h');
    expect(root.querySelector('#ride-kcal').textContent).toBe('231');
    expect(root.querySelector('#ride-grade-cell').hidden).toBe(false);
    expect(root.querySelector('#ride-grade').textContent).toBe('2');
    // Split pace is a run concept; a ride never shows the split cell.
    expect(root.querySelector('#ride-split-cell').hidden).toBe(true);

    // Manual pause from the cockpit; the same button becomes resume while paused.
    const pause = () => root.querySelector('[data-action="ride-pause"]');
    expect(pause().disabled).toBe(false);
    expect(pause().textContent).toBe('Pause');
    xf.dispatch.mockClear();
    pause().click();
    await settle();
    expect(xf.dispatch.mock.calls.map(([event]) => event)).toContain('ui:watchPause');

    db.watchStatus = 'paused';
    xf.dispatch('db:watchStatus', db);
    await settle();
    expect(pause().textContent).toBe('Resume');
    xf.dispatch.mockClear();
    pause().click();
    await settle();
    expect(xf.dispatch.mock.calls.map(([event]) => event)).toContain('ui:watchResume');

    // Back replays the previous interval and is disabled before the first one.
    const back = () => root.querySelector('[data-action="ride-back"]');
    expect(back().disabled).toBe(false);
    xf.dispatch.mockClear();
    back().click();
    await settle();
    expect(xf.dispatch.mock.calls.map(([event]) => event)).toContain('ui:watchBack');
    db.intervalIndex = 0;
    xf.dispatch('db:watchStatus', db);
    await settle();
    expect(back().disabled).toBe(true);

    // Without a slope session the grade cell stays out of the way.
    db.mode = 'erg';
    xf.dispatch('db:watchStatus', db);
    await settle();
    expect(root.querySelector('#ride-grade-cell').hidden).toBe(true);
});

test('workout bias scales targets for the session and clamps at twenty percent', async () => {
    window.innerWidth = 1024;
    window.history.replaceState({}, '', '/#/player');
    document.body.innerHTML = '<div id="platform"></div><div class="wrapper" hidden><training-calendar></training-calendar></div>';
    const calendar = document.querySelector('training-calendar');
    calendar.entriesForDate = () => [];
    calendar.loadPlannedMonth = jest.fn();
    const root = document.querySelector('#platform');

    const launched = launchPlatform(root);
    await settle();
    window.dispatchEvent(new CustomEvent('app:ready'));
    await launched;
    await settle();

    db.workout = {id: 'ride', meta: {name: 'Tempo Block', duration: 1200},
        intervals: [{duration: 600, steps: [{duration: 600, power: .85}]}]};
    db.workoutStatus = 'started';
    db.watchStatus = 'started';
    delete db.workoutBias;
    xf.dispatch('db:watchStatus', db);
    await settle();
    expect(root.querySelector('#ride-bias').textContent).toBe('100%');

    // Raising the bias stores it, re-announces the current step and shows the new intensity.
    const biasUp = () => root.querySelector('[data-action="bias-up"]');
    xf.dispatch.mockClear();
    biasUp().click();
    await settle();
    expect(db.workoutBias).toBe(5);
    expect(xf.dispatch.mock.calls.map(([event]) => event)).toContain('watch:stepIndex');
    xf.dispatch('db:workoutBias', db);
    await settle();
    expect(root.querySelector('#ride-bias').textContent).toBe('105%');

    // The bias never leaves plus or minus twenty percent. The click handler serializes actions,
    // so each click settles before the next one.
    for(let i = 0; i < 5; i++) {
        biasUp().click();
        await settle();
    }
    expect(db.workoutBias).toBe(20);
    xf.dispatch('db:workoutBias', db);
    await settle();
    expect(root.querySelector('#ride-bias').textContent).toBe('120%');
});

test('stop questions use the cockpit dialog and resolve with the button choice', async () => {
    window.innerWidth = 1024;
    window.history.replaceState({}, '', '/#/player');
    document.body.innerHTML = '<div id="platform"></div><div class="wrapper" hidden><training-calendar></training-calendar></div>';
    const calendar = document.querySelector('training-calendar');
    calendar.entriesForDate = () => [];
    calendar.loadPlannedMonth = jest.fn();
    const root = document.querySelector('#platform');

    const launched = launchPlatform(root);
    await settle();
    window.dispatchEvent(new CustomEvent('app:ready'));
    await launched;
    await settle();

    const dialog = () => root.querySelector('#stop-dialog');

    const question = confirmStopDialog('Confirm Stop?');
    await settle();
    expect(dialog().hasAttribute('open')).toBe(true);
    expect(root.querySelector('#stop-dialog-message').textContent).toBe('Confirm Stop?');
    root.querySelector('[data-action="stop-confirm"]').click();
    await settle();
    expect(await question).toBe(true);

    const second = confirmStopDialog('This ride is less than one minute. Save it? Select Cancel to discard it.');
    await settle();
    expect(dialog().hasAttribute('open')).toBe(true);
    expect(root.querySelector('#stop-dialog-message').textContent)
        .toBe('This ride is less than one minute. Save it? Select Cancel to discard it.');
    root.querySelector('[data-action="stop-cancel"]').click();
    await settle();
    expect(await second).toBe(false);
});

test('manual start control follows the sport and the auto-start preference', async () => {
    window.innerWidth = 1024;
    window.history.replaceState({}, '', '/#/player');
    document.body.innerHTML = '<div id="platform"></div><div class="wrapper" hidden><training-calendar></training-calendar></div>';
    const calendar = document.querySelector('training-calendar');
    calendar.entriesForDate = () => [];
    calendar.loadPlannedMonth = jest.fn();
    const root = document.querySelector('#platform');

    const launched = launchPlatform(root);
    await settle();
    window.dispatchEvent(new CustomEvent('app:ready'));
    await launched;
    await settle();

    const start = () => root.querySelector('[data-action="ride-start"]');

    // A stopped bike session with pedal auto-start on waits for the first pedal stroke: the
    // status line is the affordance and the manual start stays out of the actions row.
    db.workout = {id: 'ride', meta: {name: 'Tempo Block', duration: 1200},
        intervals: [{duration: 1200, steps: [{duration: 1200, power: .85}]}]};
    db.watchStatus = 'stopped';
    db.workoutStatus = 'stopped';
    db.elapsed = 0;
    delete db.sources;
    xf.dispatch('db:watchStatus', db);
    await settle();
    expect(start().hidden).toBe(true);
    expect(root.querySelector('#ride-status').textContent).toBe('Pedal to start');

    // Turning auto-start off leaves pedaling inert, so the manual start becomes the way in.
    db.sources = {autoStart: false};
    xf.dispatch('db:sources', db);
    await settle();
    expect(start().hidden).toBe(false);
    xf.dispatch.mockClear();
    start().click();
    await settle();
    expect(xf.dispatch.mock.calls.map(([event]) => event)).toEqual(['ui:watchStart', 'ui:workoutStart']);

    // Once the watch runs the manual start leaves the row again.
    db.watchStatus = 'started';
    xf.dispatch('db:watchStatus', db);
    await settle();
    expect(start().hidden).toBe(true);

    // Runs always keep a manual start: GPS movement is slow or absent on a treadmill.
    db.workout = {id: 'run', meta: {name: 'Threshold run', duration: 1800, sportType: 'run'},
        intervals: [{duration: 1800, steps: [{duration: 1800, power: .98}]}]};
    db.watchStatus = 'stopped';
    db.sources = {};
    await go('player');
    expect(start().hidden).toBe(false);
    expect(root.querySelector('#ride-status').textContent).toBe('Run to start');
    xf.dispatch.mockClear();
    start().click();
    await settle();
    expect(xf.dispatch.mock.calls.map(([event]) => event)).toEqual(['ui:watchStart', 'ui:workoutStart']);
});

test('the cadence tile colors the actual reading by adherence to the prescription', async () => {
    window.innerWidth = 1280;
    window.history.replaceState({}, '', '/#/player');
    document.body.innerHTML = '<div id="platform"></div><div class="wrapper" hidden><training-calendar></training-calendar></div>';
    const calendar = document.querySelector('training-calendar');
    calendar.entriesForDate = () => [];
    calendar.loadPlannedMonth = jest.fn();
    const root = document.querySelector('#platform');
    // The index.js mock fired app:ready once for the first test in this file; fire it again.
    const launched = launchPlatform(root);
    await settle();
    window.dispatchEvent(new CustomEvent('app:ready'));
    await launched;
    await settle();

    const metric = root.querySelector('#ride-cadence-metric');
    expect(metric).not.toBeNull();
    // Without a prescription the reading stays neutral, never colored as failing.
    db.workout = {id: 'ride', meta: {name: 'Tempo Block', duration: 1200},
        intervals: [{duration: 1200, steps: [{duration: 1200, power: .85}]}]};
    db.workoutStatus = 'stopped';
    delete db.cadenceTarget;
    xf.dispatch('db:workoutStatus', 'stopped');
    await settle();
    expect(metric.dataset.cadenceState).toBe('waiting');

    db.workoutStatus = 'started';
    db.cadenceTarget = 90;

    db.cadence = 95;
    xf.dispatch('db:cadence', 95);
    await settle();
    expect(metric.dataset.cadenceState).toBe('on-target');

    // Eleven rpm high is beyond the amber band.
    db.cadence = 101;
    xf.dispatch('db:cadence', 101);
    await settle();
    expect(metric.dataset.cadenceState).toBe('off');

    // Eight rpm low stays inside the amber band.
    db.cadence = 82;
    xf.dispatch('db:cadence', 82);
    await settle();
    expect(metric.dataset.cadenceState).toBe('near');

    // A dropped cadence source never reports as failing; the tile goes neutral.
    db.connectedDevices = {trainer: true};
    db.sources = {cadence: 'disconnected-strap'};
    xf.dispatch('db:sources', db);
    await settle();
    expect(metric.dataset.cadenceState).toBe('waiting');

    db.sources = {};
    db.connectedDevices = undefined;
    db.workoutStatus = 'stopped';
    delete db.cadenceTarget;
    db.cadence = 90;
});

test('a finished guided test offers its FTP result with a plausibility warning', async () => {
    window.innerWidth = 1280;
    window.history.replaceState({}, '', '/#/player');
    document.body.innerHTML = '<div id="platform"></div><div class="wrapper" hidden><training-calendar></training-calendar></div>';
    const calendar = document.querySelector('training-calendar');
    calendar.entriesForDate = () => [];
    calendar.loadPlannedMonth = jest.fn();
    const root = document.querySelector('#platform');
    const launched = launchPlatform(root);
    await settle();
    window.dispatchEvent(new CustomEvent('app:ready'));
    await launched;
    await settle();

    const card = root.querySelector('#ride-ftp-result');
    expect(card).not.toBeNull();
    expect(card.hidden).toBe(true);

    // 288 W against a 250 W profile is a plausible 15% change: no warning.
    xf.dispatch('watch:ftpTestResult', {ftp: 262, share: 0.75, window: 60, kind: 'ramp'});
    await settle();
    expect(card.hidden).toBe(false);
    expect(card.querySelector('#ride-ftp-result-text').textContent).toBe('262 W — 75% of your best 60 seconds.');
    expect(card.querySelector('#ride-ftp-result-warning').hidden).toBe(true);
    expect(card.querySelector('[data-action="ftp-apply-test"]').dataset.watts).toBe('262');

    // 380 W is more than 15% away: the warning names the distance.
    xf.dispatch('watch:ftpTestResult', {ftp: 380, share: 0.75, window: 60, kind: 'ramp'});
    await settle();
    expect(card.querySelector('#ride-ftp-result-warning').hidden).toBe(false);
    expect(card.querySelector('#ride-ftp-result-warning').textContent).toContain('away from your current 250 W');

    // Applying is the athlete's decision; it dispatches the same ftp-set event as the settings form.
    xf.dispatch.mockClear();
    card.querySelector('[data-action="ftp-apply-test"]').click();
    await settle();
    expect(xf.dispatch.mock.calls.map(([event]) => event)).toContain('ui:ftp-set');
    expect(card.hidden).toBe(true);

    // Dismissing keeps the current FTP untouched.
    xf.dispatch('watch:ftpTestResult', {ftp: 380, share: 0.75, window: 60, kind: 'ramp'});
    await settle();
    xf.dispatch.mockClear();
    card.querySelector('[data-action="ftp-dismiss-test"]').click();
    await settle();
    expect(card.hidden).toBe(true);
    expect(xf.dispatch.mock.calls.map(([event]) => event)).not.toContain('ui:ftp-set');
});
