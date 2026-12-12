/**
 * Run-trainer UI tests: a run workout from the library keeps its place in the library, offers a
 * Start run action, and the cockpit switches from power/ERG to pace guidance with live pace from
 * the speed sensor. Coach run sessions can be started like cycling sessions. Test doubles keep
 * storage, provider and engine state predictable.
 *
 * @jest-environment jsdom
 */
import { launchPlatform } from '../../src/platform/ui.js';
import { xf } from '../../src/functions.js';
import { db } from '../../src/db.js';
import { profile as mockAthleteProfile } from '../coaching/fixtures.js';
import { today } from '../../src/platform/format.js';

jest.mock('../../src/index.js', () => {
    queueMicrotask(() => globalThis.window.dispatchEvent(new CustomEvent('app:ready')));
    return {};
});

const runWorkout = {id: 'run-1', meta: {name: 'Run Continuous Tempo', category: 'Tempo', duration: 1800, sportType: 'run'},
    intervals: [{duration: 600, steps: [{duration: 600, power: .75}]},
        {duration: 1200, steps: [{duration: 1200, power: 1.0}]}]};

jest.mock('../../src/db.js', () => ({db: {
    ftp: 250, weight: 75, elapsed: 0, lapTime: 0, power1s: 0, powerTarget: 0, speed: 0,
    cadence: 170, heartRate: 140, mode: 'sim', watchStatus: 'stopped', workoutStatus: 'stopped',
    intervalIndex: 0, stepIndex: 0, activity: [], workouts: [],
    workout: runWorkout,
}}));
jest.mock('../../src/models/intervals.js', () => ({__esModule: true, default: {
    status: jest.fn(() => ({configured: true, connected: false, status: 'disconnected'})),
    connect: jest.fn(), sync: jest.fn(), syncProfile: jest.fn(),
}}));
jest.mock('../../src/coaching/service.js', () => ({
    coachingData: jest.fn(() => ({activities: [], plan: null,
        profile: {...mockAthleteProfile, sport: 'running', thresholdPace: 300}})),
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

beforeEach(() => {
    db.watchStatus = 'stopped';
    db.workoutStatus = 'stopped';
    db.elapsed = 0;
    db.lapTime = 0;
    db.speed = 0;
    db.intervalIndex = 0;
    db.stepIndex = 0;
    db.workouts = [];
});
const launch = async route => {
    window.innerWidth = 1024;
    window.history.replaceState({}, '', `/#/${route}`);
    document.body.innerHTML = '<div id="platform"></div><div class="wrapper" hidden><training-calendar></training-calendar></div>';
    const calendar = document.querySelector('training-calendar');
    calendar.entriesForDate = () => [];
    calendar.plannedWorkouts = [];
    calendar.loadPlannedMonth = jest.fn().mockResolvedValue();
    const root = document.querySelector('#platform');
    const launched = launchPlatform(root);
    await settle();
    window.dispatchEvent(new CustomEvent('app:ready'));
    await launched;
    await settle();
    return root;
};

test('run workout detail offers Start run and starts the run trainer', async () => {
    db.workouts = [runWorkout];
    const root = await launch('workout/run-1');

    expect(root.textContent).toContain('Run · outdoors');
    expect(root.textContent).toContain('Pace profile');
    expect(root.textContent).toContain('Pace guide');
    expect(root.textContent).toContain('5:00/km'); // threshold pace for the 1.0 step
    const start = root.querySelector('[data-action="start-workout"]');
    expect(start.textContent).toBe('Start run');
    xf.dispatch.mockClear();
    start.click();
    await settle();
    expect(xf.dispatch).toHaveBeenCalledWith('workout', expect.objectContaining({id: 'run-1'}));
    expect(xf.dispatch.mock.calls.map(([event]) => event)).toEqual(['workout', 'ui:watchStart', 'ui:workoutStart']);
    expect(window.location.hash).toBe('#/player');
});

test('run cockpit shows pace guidance instead of power and trainer controls', async () => {
    const root = await launch('player');

    expect(root.querySelector('.ride-metric.primary .ride-metric-label').textContent).toBe('Live pace');
    expect(root.querySelector('.ride-live-value small').textContent).toBe('/km');
    expect(root.querySelector('#ride-profile').getAttribute('aria-label')).toContain('Workout target pace profile');
    expect(root.querySelector('#ride-profile').textContent).toContain('5:00/km');
    expect(root.querySelector('.ride-adjust').hidden).toBe(true);
    expect(root.querySelector('#ride-recovery').textContent).toContain('GPS tracks pace and distance');
    expect(root.querySelector('#ride-status').textContent).toBe('Run to start');

    // Live speed becomes pace; the target comes from the current step and threshold pace.
    db.speed = 3.33; // m/s -> ~5:00/km
    db.intervalIndex = 1; // the second interval is the 1.0 threshold step (5:00/km)
    db.watchStatus = 'started';
    db.workoutStatus = 'started';
    xf.dispatch('db:speed', db);
    await settle();
    expect(root.querySelector('#ride-power').textContent).toBe('5:00/km');
    expect(root.querySelector('#ride-target').textContent).toBe('5:00/km');
    expect(root.querySelector('#ride-power-state').textContent).toBe('On target');
    expect(root.querySelector('#ride-status').textContent).toBe('Running');
    // The effort chip names the prescribed pace-guide zone instead of a cycling power zone.
    expect(root.querySelector('#ride-zone-chip').hidden).toBe(false);
    expect(root.querySelector('#ride-zone-chip').textContent).toBe('Threshold');

    // GPS quality reports follow the run status line.
    db.gpsStatus = 'waiting';
    xf.dispatch('db:gpsStatus', db);
    await settle();
    expect(root.querySelector('#ride-status').textContent).toBe('Running · waiting for GPS');
    db.gpsStatus = 'active';
    xf.dispatch('db:gpsStatus', db);
    await settle();
    expect(root.querySelector('#ride-status').textContent).toBe('Running');
    db.gpsStatus = 'timeout';
    xf.dispatch('db:gpsStatus', db);
    await settle();
    expect(root.querySelector('#ride-status').textContent).toBe('Running · GPS timeout');
    expect(root.querySelector('#ride-route-status').textContent).toBe('GPS timeout');

    // A slower runner reads as seconds-per-km slow, never as a watt delta.
    db.speed = 2.5; // 6:40/km against a 5:00/km target
    xf.dispatch('db:speed', db);
    await settle();
    expect(root.querySelector('#ride-power').textContent).toBe('6:40/km');
    expect(root.querySelector('#ride-power-state').textContent).toBe('100 s/km slow');
    // The pace delta balance grows left (slow) clamped at 15 s/km, with pace scale labels.
    expect(root.querySelector('#ride-delta').textContent).toBe('+100');
    expect(root.querySelector('#ride-delta-under').textContent).toBe('15 s/km slow');
    expect(root.querySelector('#ride-delta-over').textContent).toBe('15 s/km fast');
    expect(root.querySelector('#ride-delta-wrap').dataset.dir).toBe('under');
    expect(root.querySelector('#ride-delta-bar').style.width).toBe('50%');
    expect(root.querySelector('#ride-delta-bar').style.left).toBe('0%');

    // A covered kilometre shows as the last split pace in the session strip.
    db.lastSplitSeconds = 312;
    xf.dispatch('db:watchStatus', db);
    await settle();
    expect(root.querySelector('#ride-split').textContent).toBe('5:12/km');
    expect(root.querySelector('#ride-split-unit').textContent).toBe('/km');
    expect(root.querySelector('#ride-split-cell').hidden).toBe(false);

    // Trainer target buttons are inert for runs.
    xf.dispatch.mockClear();
    root.querySelector('[data-action="target-up"]').click();
    await settle();
    expect(xf.dispatch.mock.calls.map(([event]) => event)).not.toContain('ui:power-target-inc');
});

test('coach run sessions start through ui:coaching:select like cycling sessions', async () => {
    const { coachingData } = jest.requireMock('../../src/coaching/service.js');
    const runSession = {id: 'coach-run', date: today({profile: mockAthleteProfile}), status: 'scheduled', sport: 'running',
        title: 'Threshold run', description: 'Comfortably hard', family: 'threshold', duration: 1800, expectedRpe: 7,
        steps: [{duration: 600, power: .75}, {duration: 1200, power: 1.0}]};
    coachingData.mockReturnValue({activities: [], plan: {status: 'active', workouts: [runSession]},
        profile: {...mockAthleteProfile, sport: 'running', thresholdPace: 300}});
    const root = await launch('workout/coach-run');

    expect(root.querySelector('[data-action="start-workout"]').textContent).toBe('Start run');
    let engineAccepts = false;
    const sub = xf.sub('ui:coaching:select', workout => { if(engineAccepts) db.workout = workout; });
    xf.dispatch.mockClear();
    root.querySelector('[data-action="start-workout"]').click();
    await settle();
    expect(xf.dispatch.mock.calls.map(([event]) => event)).toEqual(['ui:coaching:select']);
    expect(root.querySelector('#platform-message')?.textContent ?? '').not.toContain('rror');
    engineAccepts = true;
    xf.dispatch.mockClear();
    root.querySelector('[data-action="start-workout"]').click();
    await settle();
    expect(xf.dispatch.mock.calls.map(([event]) => event)).toEqual(['ui:coaching:select', 'ui:watchStart', 'ui:workoutStart']);
    expect(window.location.hash).toBe('#/player');
    xf.unsub('ui:coaching:select', sub);
});

test('dashboard today card offers Start run for a planned run session', async () => {
    const { coachingData } = jest.requireMock('../../src/coaching/service.js');
    const day = today({profile: mockAthleteProfile});
    coachingData.mockReturnValue({
        activities: [],
        profile: {...mockAthleteProfile, sport: 'running', thresholdPace: 300},
        goal: {id: 'g', name: '5K', type: 'first_5k', date: '2026-06-01'},
        plan: {status: 'active', workouts: [
            {id: 'run-today', date: day, status: 'scheduled', duration: 1800, title: 'Threshold run',
                family: 'threshold', sport: 'running', expectedRpe: 7, description: 'Comfortably hard.',
                steps: [{duration: 600, power: .75}, {duration: 1200, power: 1.0}]},
        ]},
        snapshots: [],
    });
    const root = await launch('dashboard');
    const start = root.querySelector('.overview-today [data-action="start-workout"]');
    expect(start).not.toBeNull();
    expect(start.textContent).toBe('Start run');
    let engineAccepts = false;
    const sub = xf.sub('ui:coaching:select', workout => { if(engineAccepts) db.workout = workout; });
    xf.dispatch.mockClear();
    start.click();
    await settle();
    expect(xf.dispatch.mock.calls.map(([event]) => event)).toEqual(['ui:coaching:select']);
    engineAccepts = true;
    xf.dispatch.mockClear();
    start.click();
    await settle();
    expect(xf.dispatch.mock.calls.map(([event]) => event)).toEqual(['ui:coaching:select', 'ui:watchStart', 'ui:workoutStart']);
    expect(window.location.hash).toBe('#/player');
    xf.unsub('ui:coaching:select', sub);
});
