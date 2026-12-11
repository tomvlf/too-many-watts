/**
 * A connected desktop-interface scenario using real platform rendering with controlled engine,
 * storage and provider test doubles. Exercises navigation, filtering/imports, ride commands, live
 * display updates, profile locking, save/delete failures and Coach-start acceptance.
 * Provider-looking values and error strings are fictional; no external account or trainer is used.
 */

/** @jest-environment jsdom */
import { launchPlatform } from '../../src/platform/ui.js';
// The calendar hosts the merged activity list; upgrade the real element for list-view coverage.
import '../../src/views/training-calendar.js';
// The coaching panel must be upgraded so the hosting test exercises the real element.
import '../../src/views/coaching-panel.js';
import { xf } from '../../src/functions.js';
import { db } from '../../src/db.js';
import intervals from '../../src/models/intervals.js';
import { coachingData, coachingService } from '../../src/coaching/service.js';
import { normalizeActivity } from '../../src/coaching/normalizer.js';
import { models } from '../../src/models/models.js';
import { idb } from '../../src/storage/idb.js';
import { listAutoBackups, readAutoBackup, writeBeforeRestoreSnapshot } from '../../src/storage/auto-backup.js';
import { prepareBackupRestore, commitBackupRestore } from '../../src/storage/backup.js';
import { getAllSegments, removeSegment, updateSegment } from '../../src/storage/segments.js';
import { heatmapCacheReset } from '../../src/storage/heatmap-cache.js';
import { runAutomaticSegmentDiscovery,
    setAutomaticSegmentDiscovery } from '../../src/storage/segment-discovery.js';
import { profile as coachingProfile } from '../coaching/fixtures.js';
import { today } from '../../src/platform/format.js';

/**
 * Signal app:ready without launching hardware/recording initialization. Other mocks below provide
 * predictable state and let the scenario deliberately fail storage or provider actions.
 */
jest.mock('../../src/index.js', () => {
    queueMicrotask(() => globalThis.window.dispatchEvent(new CustomEvent('app:ready')));
    return {};
});
jest.mock('../../src/db.js', () => ({db: {
    ftp: 250, weight: 75, elapsed: 0, lapTime: 60, power1s: 180, powerTarget: 200,
    cadence: 90, heartRate: 140, mode: 'erg', watchStatus: 'stopped', workoutStatus: 'stopped',
    intervalIndex: 0, stepIndex: 0, activity: [], colorScheme: 'brand',
    workout: {id: 'ride', meta: {name: 'Session', duration: 120},
        intervals: [{duration: 60, steps: [{duration: 60, power: .8}]},
            {duration: 60, steps: [{duration: 60, power: 1.1}]}]},
    workouts: [{id: 'ride', meta: {name: 'Session', duration: 120, category: 'Endurance',
        description: '<script>not executable</script>'}, intervals: [{duration: 120, steps: [{duration: 120, power: .8}]}]}],
}}));
jest.mock('../../src/models/intervals.js', () => ({__esModule: true, default: {
    status: jest.fn(() => ({configured: true, connected: false, status: 'disconnected'})),
    connect: jest.fn(),
    sync: jest.fn(),
    resync: jest.fn(),
    syncProfile: jest.fn().mockResolvedValue({ftp: 280, weight: 73}),
}}));
jest.mock('../../src/coaching/service.js', () => ({
    coachingData: jest.fn(), coachingService: jest.fn(() => ({data: {}, revision: 1})),
}));
jest.mock('../../src/storage/idb.js', () => ({idb: {
    getChecked: jest.fn(), getAllChecked: jest.fn(), removeChecked: jest.fn(),
}}));
// Incrementing per call keeps the segments-page overview cache (keyed on these revisions)
// from serving rows cached under an earlier test's storage doubles.
let mockSegmentRevisionSeq = 0;
jest.mock('../../src/storage/segments.js', () => ({
    getSegmentsRevision: jest.fn(() => mockSegmentRevisionSeq += 1),
    getAllSegments: jest.fn().mockRejectedValue(new Error('no segments store')),
    putSegment: jest.fn(),
    removeSegment: jest.fn(),
    updateSegment: jest.fn(),
}));
// The climbs page reads only the activity-data key list; keep every other real behavior.
jest.mock('../../src/storage/activity-data.js', () => ({
    ...jest.requireActual('../../src/storage/activity-data.js'),
    getAllActivityDataKeys: jest.fn().mockResolvedValue([]),
    getActivityDataRevision: jest.fn(() => 0),
}));
// The segments and climbs pages paint efforts from the persisted ledger; no route matching here.
jest.mock('../../src/storage/segment-efforts.js', () => ({
    getAllSegmentEfforts: jest.fn().mockResolvedValue([]),
    getSegmentEfforts: jest.fn().mockResolvedValue([]),
    getSegmentEffortsRevision: jest.fn(() => mockSegmentRevisionSeq += 1),
    refreshSegmentEfforts: jest.fn().mockResolvedValue(false),
}));
jest.mock('../../src/storage/segment-discovery.js', () => ({
    automaticSegmentDiscoveryAvailable: jest.fn(() => true),
    automaticSegmentDiscoveryEnabled: jest.fn(() => true),
    segmentDiscoveryIsCurrent: jest.fn(() => false),
    setAutomaticSegmentDiscovery: jest.fn(),
    segmentDiscoveryState: jest.fn(() => ({suggestions: [], dismissed: []})),
    dismissClimb: jest.fn(),
    withSegmentLock: jest.fn(operation => operation()),
    // Same band mapping as the real discoveryProgressPercent; keeps the double self-contained.
    discoveryProgressPercent: jest.fn(event => {
        const bands = {loading: 0, matching: 1, preparing: 2, 'climb-scan': 3,
            classifying: 4, deduplicating: 5, done: 6};
        const band = bands[event?.phase];
        if(band == null) return null;
        const total = event.total ?? event.activities ?? 0;
        const processed = event.processed ?? event.seeds ?? 0;
        const fraction = total > 0 ? Math.min(1, processed / total) : 0;
        return Math.round(Math.min(6, band + fraction) / 6 * 100);
    }),
    runAutomaticSegmentDiscovery: jest.fn().mockResolvedValue({
        activitiesScanned: 3, created: 1, updated: 0, suggestions: 0, skippedWithoutRoute: 0,
        segmentsTotal: 5, climbsTotal: 2,
        createdByClassification: {sprint: 1, climb: 0},
        updatedByClassification: {sprint: 0, climb: 0},
        suggestionsByClassification: {sprint: 0, climb: 0},
    }),
}));
jest.mock('../../src/storage/erase.js', () => ({eraseLocalData: jest.fn()}));
/** The automatic snapshot flow is covered by test/storage/auto-backup.test.js; here it is a double. */
jest.mock('../../src/storage/auto-backup.js', () => ({
    startAutoBackups: jest.fn().mockReturnValue(jest.fn()),
    listAutoBackups: jest.fn().mockResolvedValue([]),
    readAutoBackup: jest.fn(),
    writeBeforeRestoreSnapshot: jest.fn().mockResolvedValue({id: 'safety'}),
}));
/** The two-step restore only needs its prepared/committed shape here; payload rules are covered by test/server/backup.test.js. */
jest.mock('../../src/storage/backup.js', () => ({
    MAX_BACKUP_FILE_BYTES: 1024 * 1024,
    createBackup: jest.fn().mockResolvedValue({version: 2, workouts: [], activities: [], calendar: []}),
    restoreBackup: jest.fn().mockResolvedValue({}),
    prepareBackupRestore: jest.fn(backup => ({version: backup.version, workouts: backup.workouts,
        activities: backup.activities})),
    commitBackupRestore: jest.fn().mockResolvedValue({workoutCount: 1}),
}));
jest.mock('../../src/models/models.js', () => ({models: {
    ftp: {toAbsolute: (value, ftp) => value < 9 ? Math.round(value * ftp) : value},
    activity: {},
    planned: {list: () => [], getIntervals: jest.fn().mockResolvedValue([])},
    api: {intervals: {getAthlete: jest.fn()}},
    workout: {readFromFile: jest.fn(), parse: jest.fn()},
    workouts: {save: jest.fn()},
}}));
jest.mock('../../src/functions.js', () => {
    const actual = jest.requireActual('../../src/functions.js');
    return {...actual, xf: {...actual.xf, dispatch: jest.fn(actual.xf.dispatch)}};
});

/**
 * Drain a bounded number of queued promise callbacks so assertions observe the result of the
 * previous UI action.
 */
const settle = async () => { for(let i = 0; i < 10; i++) await Promise.resolve(); };
/** Several macrotasks: fillClimbs yields with setTimeout around its effort batches and
 * restores input focus only after the full pass resolves. */
const frames = async (count = 6) => { for(let i = 0; i < count; i++) await new Promise(resolve => setTimeout(resolve, 0)); };
/** Update the desktop hash route, emit the navigation event and wait for the page update. */
const go = async route => {
    window.history.replaceState({}, '', `/#/${route}`);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await settle();
};

test('desktop shell wires every screen to real data, workout commands, accessible controls and integration settings', async () => {
    window.innerWidth = 1024;
    window.history.replaceState({}, '', '/mobile');
    document.body.innerHTML = '<div id="platform"></div><div class="wrapper" hidden><training-calendar></training-calendar><connection-switch></connection-switch></div>';
    const calendar = document.querySelector('training-calendar');
    calendar.entriesForDate = () => [];
    calendar.plannedWorkouts = [];
    calendar.loadPlannedMonth = jest.fn().mockResolvedValue();
    const root = document.querySelector('#platform');
    coachingData.mockReturnValue({activities: [], plan: null, profile: null});
    await launchPlatform(root, {email: 'athlete@example.com'});
    await settle();
    expect(document.body.classList.contains('mobile-app')).toBe(false);
    expect(root.querySelector('.sidebar .brand').getAttribute('aria-label')).toBe('Too Many Watts home');
    expect(root.querySelector('.sidebar .brand .brand-name').textContent).toBe('Too Many Watts');
    expect(root.querySelector('.sidebar .brand .brand-tagline').textContent).toBe('Indoor training');
    expect(root.querySelector('.sidebar .brand .brand-mark').getAttribute('aria-hidden')).toBe('true');
    expect(root.querySelector('.mobile-brand-mark').getAttribute('aria-hidden')).toBe('true');
    const versions = root.querySelector('.sidebar > .app-versions');
    expect(versions).not.toBeNull();
    expect(root.querySelector('#main-content .app-versions')).toBeNull();
    expect(versions.querySelector('[data-frontend-version]').textContent).toBe('development');
    expect(versions.querySelector('[data-backend-version]')).toBeNull();
    expect(versions.querySelector('[data-refresh-version]')).toBeNull();
    expect(root.textContent).toContain('Give your training a target');
    expect(root.querySelector('#daily-goal-form')).toBeNull();
    root.querySelector('[data-today-goal-card]').click();
    await settle();
    expect(root.textContent).toContain('Set your goal');
    expect(root.querySelectorAll('[data-daily-sport]').length).toBe(2);
    expect(root.innerHTML).not.toContain('&lt;button');
    const sixWeek = root.querySelector('[data-daily-timeline="42"]');
    expect(sixWeek).not.toBeNull();
    sixWeek.click();
    await settle();
    expect(root.querySelector('[name=dailyTimeline]').value).toBe('42');
    expect(root.querySelector('[data-daily-timeline="42"]').getAttribute('aria-pressed')).toBe('true');
    expect(root.innerHTML).not.toContain('%20');
    expect(root.textContent).not.toContain('%20');
    expect(root.querySelector('[aria-current="page"]').textContent).toBe('Overview');
    expect(root.querySelector('.skip-link')).not.toBeNull();
    root.querySelector('.skip-link').click();
    expect(document.activeElement.id).toBe('main-content');
    const connection = document.querySelector('connection-switch');
    const activate = jest.fn();
    connection.addEventListener('pointerup', activate);
    connection.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter'}));
    expect(connection.getAttribute('role')).toBe('button');
    expect(connection.tabIndex).toBe(0);
    expect(activate).toHaveBeenCalledTimes(1);

    await go('plan');
    expect(document.body.dataset.route).toBe('coach');
    await go('activities');
    expect(document.body.dataset.route).toBe('calendar');
    expect(root.textContent).toContain('No recordings match these filters.');
    await go('progress');
    expect(root.querySelector('#progress-analysis')).not.toBeNull();
    expect(root.querySelector('#progress-analysis').textContent).not.toContain('Last seven days');
    await go('calendar');
    expect(document.querySelector('.wrapper').hidden).toBe(false);
    expect(calendar.loadPlannedMonth).toHaveBeenCalled();
    await go('coach');
    expect(document.body.dataset.route).toBe('coach');
    expect(root.querySelector('[data-coach-host]')).not.toBeNull();
    await go('devices');
    expect(document.body.dataset.route).toBe('settings');
    expect(root.textContent).toContain('Pair the trainer and sensors that power your ride');
    expect(root.querySelectorAll('[data-device]')).toHaveLength(4);
    await go('editor');
    expect(document.body.dataset.route).toBe('editor');

    await go('library');
    expect(root.querySelector('.workout-card h2').textContent).toBe('Session');
    expect(root.querySelector('.library-layout').firstElementChild.matches('aside.library-filters')).toBe(true);
    expect(root.querySelector('#workout-search').closest('aside')).not.toBeNull();
    expect(root.querySelector('.workout-card a').getAttribute('href')).toBe('#/workout/ride');
    const search = root.querySelector('#workout-search');
    search.value = 'unmatched';
    search.dispatchEvent(new Event('input', {bubbles: true}));
    expect(root.textContent).toContain('No workouts match your search.');
    expect(document.activeElement.id).toBe('workout-search');
    search.value = '';
    root.querySelector('#workout-search').value = '';
    root.querySelector('#workout-search').dispatchEvent(new Event('input', {bubbles: true}));

    db.workouts.push(
        {id: 'long', meta: {name: 'Long ride', category: 'Endurance', duration: 4000},
            intervals: [{steps: [{duration: 4000, power: .6}]}]},
        {id: 'course', meta: {name: 'Hill course', category: 'Course', distance: 12000},
            points: [{x: 0, y: 10}, {x: 12000, y: 300}]},
    );
    xf.dispatch('db:workouts', db);
    /**
     * Change one filter and emit the same bubbling event as user input, also asserting that
     * rendering preserves keyboard focus.
     */
    const change = (id, value) => {
        const field = root.querySelector(`#${id}`);
        field.value = value;
        field.dispatchEvent(new Event('change', {bubbles: true}));
        expect(document.activeElement.id).toBe(id);
    };
    change('workout-category', 'Endurance');
    change('workout-duration', 'long');
    expect([...root.querySelectorAll('.workout-card h2')].map(element => element.textContent)).toEqual(['Long ride']);
    change('workout-type', 'course');
    expect(root.textContent).toContain('No workouts match your search.');
    root.querySelector('[data-library-reset]').click();
    expect(document.activeElement.id).toBe('workout-search');
    expect(root.querySelectorAll('.workout-card')).toHaveLength(3);
    change('workout-sort', 'name');
    expect([...root.querySelectorAll('.workout-card h2')].map(element => element.textContent))
        .toEqual(['Hill course', 'Long ride', 'Session']);
    change('workout-type', 'course');
    expect(root.querySelector('[aria-label="Course elevation profile"]')).not.toBeNull();
    await go('dashboard');
    await go('library');
    expect(root.querySelector('#workout-type').value).toBe('course');
    expect(root.querySelectorAll('.workout-card')).toHaveLength(1);
    root.querySelector('[data-library-reset]').click();

    /**
     * Simulate one successful import followed by a storage failure: only the saved workout may
     * appear in the library.
     */
    const files = [new File(['first'], 'first.zwo'), new File(['second'], 'second.zwo')];
    models.workout.readFromFile.mockImplementation(async file => ({result: file.name, name: file.name}));
    models.workout.parse.mockImplementation((result, name) => ({
        id: name, meta: {name, category: 'Imported', duration: 600},
        intervals: [{steps: [{duration: 600, power: .5}]}],
    }));
    models.workouts.save.mockResolvedValueOnce().mockRejectedValueOnce(new Error('Device storage is full.'));
    const upload = root.querySelector('#platform-upload');
    Object.defineProperty(upload, 'files', {value: files});
    xf.dispatch.mockClear();
    upload.dispatchEvent(new Event('change', {bubbles: true}));
    await settle();
    expect(models.workouts.save).toHaveBeenCalledTimes(2);
    expect(xf.dispatch).toHaveBeenCalledWith('db:workouts', db);
    expect(root.textContent).toContain('first.zwo');
    expect(root.textContent).not.toContain('second.zwo');
    expect(root.querySelector('#platform-message').getAttribute('role')).toBe('alert');
    expect(root.querySelector('#platform-message').textContent).toBe('Device storage is full.');
    db.workouts = db.workouts.filter(workout => workout.id === 'ride');
    xf.dispatch('db:workouts', db);
    await go('workout/ride');
    expect(root.textContent).toContain('<script>not executable</script>');
    expect(root.querySelector('script')).toBeNull();
    expect(root.textContent).toContain('200 W');
    expect(root.querySelector('.workout-detail--profile .profile-graph')).not.toBeNull();
    expect(root.querySelector('.workout-detail--profile .metric-chart')).toBeNull();
    expect(root.querySelector('.workout-detail--blocks').textContent).toContain('Self-selected');
    db.workouts[0].intervals[0].steps[0].cadence = 95;
    await go('workout/ride');
    expect(root.querySelector('.workout-detail--blocks').textContent).toContain('95 rpm');
    delete db.workouts[0].intervals[0].steps[0].cadence;
    const dispatch = xf.dispatch;
    const startWorkout = root.querySelector('[data-action="start-workout"]');
    expect(startWorkout.textContent).toBe('Open ride');
    for(const [status, elapsed] of [['started', 0], ['paused', 30], ['stopped', 30]]) {
        db.watchStatus = status;
        db.elapsed = elapsed;
        dispatch.mockClear();
        startWorkout.click();
        await settle();
        expect(dispatch).not.toHaveBeenCalled();
        expect(window.location.hash).toBe('#/workout/ride');
        expect(root.querySelector('#platform-message').textContent).toContain('Finish and save your current ride');
    }
    db.watchStatus = 'stopped';
    db.elapsed = 0;
    models.activity.pendingRecording = {id: 'unsaved'};
    dispatch.mockClear();
    startWorkout.click();
    await settle();
    expect(dispatch).not.toHaveBeenCalled();
    expect(root.querySelector('#platform-message').textContent).toContain('unsaved FIT recording');
    models.activity.pendingRecording = null;
    dispatch.mockClear();
    startWorkout.click();
    await settle();
    expect(dispatch).toHaveBeenCalledWith('workout', expect.objectContaining({id: 'ride'}));
    expect(window.location.hash).toBe('#/player');
    // Indoor cycling arms the cockpit; the watch starts on the first pedal stroke, not on entry.
    expect(dispatch.mock.calls.map(([event]) => event)).toEqual(['workout']);

    /**
     * Follow the ride controls and live readings through start, pause, resume, skip, disconnect and
     * save recovery without rebuilding the entire interface.
     */
    db.workout.intervals[0].steps[0].cadence = 88;
    db.cadenceTarget = 88;
    await go('player');
    expect(root.textContent).not.toContain('Original trainer controls');
    expect(root.querySelector('#ride-advanced')).toBeNull();
    expect(document.querySelector('.wrapper').hidden).toBe(true);
    expect(root.querySelector('#ride-workout')).toBeNull();
    expect(root.querySelector('.ride-library-link')).toBeNull();
    expect(root.querySelector('.ride-exit').getAttribute('href')).toBe('#/dashboard');
    expect(root.querySelector('#ride-power').textContent).toBe('180');
    expect(root.querySelector('#ride-target').textContent).toBe('200');
    expect(root.querySelector('#ride-target-zone')).toBeNull();
    // Session strip: elapsed always shows; totals without a session or source stay --.
    expect(root.querySelector('#ride-elapsed').textContent).toBe('0:00');
    expect(root.querySelector('#ride-distance').textContent).toBe('--');
    expect(root.querySelector('#ride-speed').textContent).toBe('--');
    expect(root.querySelector('#ride-kcal').textContent).toBe('--');
    expect(root.querySelector('#ride-grade-cell').hidden).toBe(true);
    expect(root.querySelector('[data-action="ride-back"]')).not.toBeNull();
    expect(root.querySelector('[data-action="ride-pause"]').textContent).toBe('Pause');
    expect(root.querySelector('#ride-power-state').textContent).toBe('20 W low');
    // Prototype-21 cockpit structure: interval bar with countdown, TARGET/REMAINING row,
    // zone chip and the delta balance under the hero reading.
    expect(root.querySelector('.ride-interval-bar #ride-interval').textContent).toBe('Interval 1 / 2');
    expect(root.querySelector('.ride-interval-bar #ride-countdown').textContent).toBe('1:00');
    expect(root.querySelector('.ride-targets #ride-target').textContent).toBe('200');
    expect(root.querySelector('#ride-target-pct').textContent).toBe('80%');
    expect(root.querySelector('.ride-target-cell--right #ride-remaining').textContent).toBe('2:00');
    expect(root.querySelector('#ride-zone-chip').textContent).toBe('Z3 · Tempo');
    expect(root.querySelector('#ride-zone-chip').hidden).toBe(false);
    expect(root.querySelector('#ride-delta').textContent).toBe('-20');
    expect(root.querySelector('#ride-delta-wrap').dataset.dir).toBe('under');
    expect(root.querySelector('#ride-delta-bar').style.width).toBe(`${20 / 30 * 50}%`);
    expect(root.querySelector('#ride-delta-bar').style.left).toBe(`${50 - 20 / 30 * 50}%`);
    // The cockpit accents itself with the live zone colour, so it follows the active scheme tokens.
    expect(root.querySelector('.ride-panel').style.getPropertyValue('--ride-zone')).toBe('#44A5AB');
    expect(root.querySelector('#ride-cadence-target').textContent).toBe('88');
    expect(root.querySelector('#ride-cadence-prescription').hidden).toBe(false);
    expect(root.querySelector('#ride-cadence-label').textContent).toBe('Cadence target');
    expect(root.querySelector('#ride-profile svg')).not.toBeNull();
    expect(root.querySelector('#ride-profile-cursor').style.left).toBe('0%');
    expect(root.querySelector('#ride-profile').closest('details')).toBeNull();
    db.connectedDevices = {};
    db.sources = {power: 'ble:controllable'};
    xf.dispatch('db:power1s', db);
    expect(root.querySelector('#ride-power').textContent).toBe('--');
    db.connectedDevices['ble:controllable'] = true;
    xf.dispatch('db:power1s', db);
    expect(root.querySelector('#ride-power').textContent).toBe('180');
    delete db.connectedDevices;
    delete db.sources;
    expect(root.querySelector('#ride-next').textContent).toContain('275 W');
    expect(root.querySelector('#ride-progress').value).toBe(0);
    expect(root.querySelector('[data-action="ride-toggle"]')).toBeNull();
    expect(root.querySelector('#ride-status').textContent).toBe('Pedal to start');
    db.watchStatus = 'started';
    db.workoutStatus = 'started';
    db.elapsed = 30;
    db.lapTime = 30;
    xf.dispatch('db:elapsed', db);
    expect(root.querySelector('.ride-library-link')).toBeNull();
    expect(root.querySelector('#ride-progress').value).toBe(.25);
    expect(root.querySelector('#ride-profile-cursor').style.left).toBe('25%');
    expect(root.querySelector('#ride-profile-completed').getAttribute('width')).toBe('250');
    expect(root.querySelector('#ride-status').textContent).toBe('Riding');
    db.cadenceTarget = 95;
    xf.dispatch('db:cadenceTarget', db);
    expect(root.querySelector('#ride-cadence-target').textContent).toBe('95');
    db.cadenceTarget = 0;
    xf.dispatch('db:cadenceTarget', db);
    expect(root.querySelector('#ride-cadence-target').textContent).toBe('88');
    db.watchStatus = 'paused';
    xf.dispatch('db:watchStatus', db);
    expect(root.querySelector('#ride-status').textContent).toBe('Paused · pedal to resume');
    db.watchStatus = 'started';
    xf.dispatch('db:watchStatus', db);
    root.querySelector('[data-action="ride-skip"]').click();
    await settle();
    expect(dispatch).toHaveBeenCalledWith('ui:watchLap');
    db.intervalIndex = 1;
    db.lapTime = 60;
    db.cadenceTarget = 0;
    xf.dispatch('db:intervalIndex', db);
    expect(root.querySelector('#ride-progress').value).toBe(.5);
    expect(root.querySelector('#ride-profile-cursor').style.left).toBe('50%');
    expect(root.querySelector('#ride-profile-active').getAttribute('x')).toBe('500');
    expect(root.querySelector('#ride-profile-active').getAttribute('width')).toBe('500');
    expect(root.querySelector('#ride-cadence-target').textContent).toBe('');
    expect(root.querySelector('#ride-cadence-prescription').hidden).toBe(true);
    expect(root.querySelector('#ride-cadence-label').textContent).toBe('Cadence');
    expect(root.querySelector('#ride-cadence').textContent).toBe('90');
    expect(root.querySelector('#ride-cadence-unit').textContent).toBe('');
    db.cadenceTarget = 95;
    xf.dispatch('db:cadenceTarget', db);
    expect(root.querySelector('#ride-cadence-prescription').hidden).toBe(false);
    expect(root.querySelector('#ride-cadence-target').textContent).toBe('95');
    expect(root.querySelector('#ride-cadence-unit').textContent).toBe('rpm');
    expect(root.querySelector('#ride-cadence-label').textContent).toBe('Cadence target');
    db.cadenceTarget = 0;
    xf.dispatch('db:cadenceTarget', db);
    expect(root.querySelector('#ride-remaining').textContent).toBe('1:00');
    root.querySelector('[data-action="target-up"]').click();
    await settle();
    expect(dispatch).toHaveBeenCalledWith('ui:power-target-inc');
    db.mode = 'resistance';
    root.querySelector('[data-action="target-down"]').click();
    await settle();
    expect(dispatch).toHaveBeenCalledWith('ui:resistance-target-dec');
    root.querySelector('[data-device="controllable"]').click();
    expect(dispatch).toHaveBeenCalledWith('ui:ble:controllable:switch');
    xf.dispatch('ble:controllable:connected');
    expect(dispatch).toHaveBeenCalledWith('sources', {
        control: 'ble:controllable', power: 'ble:controllable',
        cadence: 'ble:controllable', speed: 'ble:controllable',
    });
    dispatch.mockClear();
    xf.dispatch('ble:controllable:connected');
    expect(dispatch).not.toHaveBeenCalledWith('sources', expect.anything());
    db.watchStatus = 'started';
    xf.dispatch('ble:controllable:disconnected');
    expect(root.querySelector('#platform-message').textContent).toContain('disconnected');
    expect(root.querySelector('[data-sensor="controllable"]').textContent).toBe('Disconnected');
    expect(root.querySelector('[data-action="logout"]')).toBeNull();
    models.activity.pendingRecording = {id: 'failed'};
    xf.dispatch('activity:save:fail');
    expect(root.querySelector('#ride-unsaved').hidden).toBe(false);
    root.querySelector('[data-action="recover-save"]').click();
    await settle();
    expect(dispatch).toHaveBeenCalledWith('ui:activity:retry-save');
    models.activity.pendingRecording = null;
    db.workoutStatus = 'done';
    xf.dispatch('db:workoutStatus', db);
    expect(root.querySelector('#ride-profile-cursor').style.left).toBe('100%');
    expect(root.querySelector('#ride-profile-cursor span').textContent).toBe('Done');
    expect(root.querySelector('#ride-cadence-target').textContent).toBe('');
    expect(root.querySelector('#ride-cadence-prescription').hidden).toBe(true);
    expect(root.querySelector('#ride-target').textContent).toBe('--');

    await go('settings');
    await settle();
    /** Settings exposes the app license, source and attribution notices for used resources. */
    const licensesJump = root.querySelector('[data-settings-jump="settings-licenses"]');
    expect(licensesJump).not.toBeNull();
    const licenses = root.querySelector('#settings-licenses');
    expect(licenses).not.toBeNull();
    expect(licenses.textContent).toContain('GNU Affero General Public License v3');
    expect(licenses.querySelector('a[href="https://github.com/tomvlf/too-many-watts"]')).not.toBeNull();
    expect(licenses.querySelector('a[href="https://github.com/tomvlf/too-many-watts/blob/master/LICENSE.txt"]')).not.toBeNull();
    expect(licenses.textContent).toContain('Leaflet');
    expect(licenses.textContent).toContain('Garmin FIT SDK');
    expect(licenses.textContent).toContain('CycleTrip');
    expect(licenses.textContent).toContain('OpenStreetMap');
    expect(licenses.textContent).toContain('Open-Meteo');
    /** The Appearance group lists every scheme the CSS implements and dispatches its choice. */
    const schemeSelect = root.querySelector('#color-scheme');
    expect(schemeSelect).not.toBeNull();
    expect(schemeSelect.options).toHaveLength(9);
    expect(schemeSelect.value).toBe('brand');
    schemeSelect.value = 'plum';
    schemeSelect.dispatchEvent(new Event('change', {bubbles: true}));
    expect(dispatch).toHaveBeenCalledWith('ui:color-scheme', 'plum');
    /** The Appearance group also carries the opt-in interactive-map controls, off by default. */
    const mapsToggle = root.querySelector('#maps-interactive');
    const tileUrl = root.querySelector('#maps-tile-url');
    expect(mapsToggle).not.toBeNull();
    expect(tileUrl).not.toBeNull();
    expect(mapsToggle.checked).toBe(false);
    expect(tileUrl.value).toBe('');
    mapsToggle.checked = true;
    tileUrl.value = '/tiles/{z}/{x}/{y}.png';
    mapsToggle.dispatchEvent(new Event('change', {bubbles: true}));
    expect(dispatch).toHaveBeenCalledWith('ui:maps-settings-set', {
        interactive: true, tileLayerUrl: '/tiles/{z}/{x}/{y}.png',
    });
    const profile = root.querySelector('#profile-form');
    profile.elements.ftp.value = '270';
    profile.elements.weight.value = '74';
    for(const width of [700, 701]) {
        window.innerWidth = width;
        window.dispatchEvent(new Event('resize'));
        expect(root.querySelector('#profile-form')).toBe(profile);
        expect(profile.elements.ftp.value).toBe('270');
        expect(profile.elements.weight.value).toBe('74');
        expect(document.body.dataset.route).toBe('settings');
    }
    /**
     * The stepper buttons nudge the same fields the form saves and stop at the documented range.
     * Values are restored afterwards so the submit assertion below still proves 270/74 is saved.
     */
    const ftpStep = root.querySelector('[data-settings-field="ftp"][data-settings-step="5"]');
    ftpStep.click();
    expect(profile.elements.ftp.value).toBe('275');
    profile.elements.ftp.value = '1500';
    ftpStep.click();
    expect(profile.elements.ftp.value).toBe('1500');
    root.querySelector('[data-settings-field="weight"][data-settings-step="-0.5"]').click();
    expect(profile.elements.weight.value).toBe('73.5');
    profile.elements.ftp.value = '270';
    profile.elements.weight.value = '74';
    profile.dispatchEvent(new Event('submit', {bubbles: true, cancelable: true}));
    await settle();
    expect(dispatch).toHaveBeenCalledWith('ui:ftp-set', 270);
    expect(dispatch).toHaveBeenCalledWith('ui:weight-set', 74);
    // Section chips move between groups without rebuilding the forms they contain.
    const backupChip = root.querySelector('[data-settings-jump="settings-backup"]');
    backupChip.click();
    expect(backupChip.getAttribute('aria-current')).toBe('true');
    expect(root.querySelector('[data-settings-jump="settings-athlete"]').getAttribute('aria-current')).toBe('false');
    expect(root.querySelector('#settings-backup details').open).toBe(true);
    expect(root.querySelector('#profile-form')).toBe(profile);
    const form = root.querySelector('#intervals-connect');
    form.elements.apiKey.value = 'local-only-key';
    form.elements.oldest.value = '2026-01-01';
    const connectionStatus = {configured: true, connected: true, status: 'connected', lastSuccess: null};
    intervals.connect.mockResolvedValueOnce(connectionStatus);
    intervals.status.mockReturnValue(connectionStatus);
    form.dispatchEvent(new Event('submit', {bubbles: true, cancelable: true}));
    await settle();
    expect(intervals.connect).toHaveBeenCalledWith({apiKey: 'local-only-key', oldest: '2026-01-01', remember: true});
    expect(intervals.syncProfile).toHaveBeenCalledTimes(1);
    expect(root.innerHTML).not.toContain('local-only-key');
    expect(root.textContent).toContain('Import history');
    const lockedProfile = root.querySelector('#profile-form');
    expect(lockedProfile.elements.ftp.disabled).toBe(true);
    expect(lockedProfile.elements.weight.disabled).toBe(true);
    expect(lockedProfile.querySelector('button').disabled).toBe(true);
    dispatch.mockClear();
    lockedProfile.dispatchEvent(new Event('submit', {bubbles: true, cancelable: true}));
    await settle();
    expect(dispatch).not.toHaveBeenCalledWith('ui:ftp-set', expect.anything());
    expect(dispatch).not.toHaveBeenCalledWith('ui:weight-set', expect.anything());
    expect(root.querySelector('#platform-message').textContent).toContain('managed by Intervals.icu');
    db.watchStatus = 'stopped';
    intervals.syncProfile.mockClear();
    root.querySelector('[data-action="import-profile"]').click();
    await settle();
    expect(intervals.syncProfile).toHaveBeenCalledTimes(1);
    db.activity = [{id: 'pending', name: 'Local recording', duration: 60, pendingSync: true, timestamp: Date.now(), source: 'too-many-watts'}];
    await go('activities');
    // The retired #/activities alias lands on the trimmed list: rows only, no file actions.
    expect(root.querySelector('.activity-row[data-entry="pending"]')).not.toBeNull();
    expect(root.querySelector('[data-download]')).toBeNull();
    // File actions live on the dedicated activity page.
    await go('activity/pending');
    expect(document.body.dataset.route).toBe('activity');
    expect(root.querySelector('.activity-page')).not.toBeNull();
    expect(root.querySelector('[data-download="pending"]')).not.toBeNull();
    expect(root.querySelector('[data-delete-ride="pending"]')).not.toBeNull();

    const profileData = {...coachingProfile, timeZone: 'UTC'};
    const synced = normalizeActivity({
        id: 'synced', source: 'too-many-watts', name: 'Synchronized ride', start: new Date().toISOString(), duration: 1800,
        distance: 12000, normalizedPower: 210, averagePower: 190, averageHeartRate: 140, rpe: 6,
    }, profileData);
    db.activity = [
        {id: 'synced', name: 'Synchronized ride', duration: 1800, timestamp: Date.now(),
            powerProfile: [120, 200, 240], ftp: 250, pendingSync: true},
        {id: 'pending', name: 'Pending ride', duration: 600, timestamp: Date.now(), source: 'too-many-watts',
            powerProfile: [100, 150, 200], pendingSync: true},
    ];
    coachingData.mockReturnValue({activities: [synced], plan: null, profile: profileData});
    xf.dispatch('coaching:changed');
    await settle();
    // The week/month totals cards are not part of the calendar page anymore.
    expect(root.querySelector('[aria-label="This week activity totals"]')).toBeNull();
    expect(root.querySelector('.activity-overview')).toBeNull();
    await go('activity/synced');
    expect(root.querySelector('.activity-page').textContent).toContain('Synchronized ride');
    expect(root.querySelectorAll('.power-profile--recorded')).toHaveLength(1);
    expect(root.querySelector('.activity-history')).toBeNull();
    expect(root.querySelector('[data-download="synced"]')).not.toBeNull();
    models.activity.download = jest.fn().mockResolvedValue();
    root.querySelector('[data-download="synced"]').click();
    await settle();
    expect(models.activity.download).toHaveBeenCalledWith('synced');

    /**
     * Exercise two-stage deletion: local recording removal may succeed before Coach history removal
     * fails, so the remaining history must stay retryable.
     */
    const service = {data: {activities: []}, deleteRide: jest.fn()};
    coachingService.mockReturnValue(service);
    idb.removeChecked.mockResolvedValue();
    jest.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
    await go('activity/pending');
    root.querySelector('[data-delete-ride="pending"]').click();
    await settle();
    expect(idb.removeChecked).not.toHaveBeenCalled();
    root.querySelector('[data-delete-ride="pending"]').click();
    await settle();
    expect(idb.removeChecked).toHaveBeenCalledWith('activity', 'pending');
    expect(db.activity.some(item => item.id === 'pending')).toBe(false);
    expect(service.deleteRide).not.toHaveBeenCalled();
    expect(root.querySelector('#platform-message').textContent).toContain('Activity deleted');
    service.data.activities = [synced];
    service.deleteRide.mockRejectedValueOnce(new Error('Server unavailable')).mockImplementationOnce(async () => {
        service.data.activities = [];
        coachingData.mockReturnValue({activities: [], plan: null, profile: null});
    });
    await go('activity/synced');
    root.querySelector('[data-delete-ride="synced"]').click();
    await settle();
    expect(idb.removeChecked).toHaveBeenCalledWith('activity', 'synced');
    expect(root.querySelector('#platform-message').textContent).toContain('retry');
    expect(root.querySelector('[data-delete-ride="synced"]')).not.toBeNull();
    root.querySelector('[data-delete-ride="synced"]').click();
    await settle();
    expect(service.deleteRide).toHaveBeenCalledTimes(2);
    expect(root.querySelector('[data-delete-ride="synced"]')).toBeNull();
    window.confirm.mockRestore();

    service.advance = jest.fn().mockResolvedValue();
    intervals.status.mockReturnValue({configured: true, connected: true, status: 'connected'});
    intervals.sync.mockResolvedValue();
    await go('settings');
    const automaticSegments = root.querySelector('#segment-auto-discovery');
    automaticSegments.checked = false;
    automaticSegments.dispatchEvent(new Event('change', {bubbles: true}));
    expect(setAutomaticSegmentDiscovery).toHaveBeenCalledWith(false);
    expect(root.querySelector('#platform-message').textContent).toContain('Existing segments are unchanged');
    setAutomaticSegmentDiscovery.mockImplementationOnce(() => {
        throw new Error('Storage is unavailable.');
    });
    automaticSegments.checked = true;
    automaticSegments.dispatchEvent(new Event('change', {bubbles: true}));
    expect(root.querySelector('#platform-message').getAttribute('role')).toBe('alert');
    expect(root.querySelector('#platform-message').textContent).toContain('Storage is unavailable');
    root.querySelector('[data-action="sync"]').click();
    await settle();
    expect(intervals.sync).toHaveBeenCalledWith(service, expect.any(Function));
    expect(runAutomaticSegmentDiscovery).toHaveBeenCalled();
    expect(root.querySelector('#platform-message').textContent).toContain('Local Coach and training plan are up to date');
    intervals.resync.mockResolvedValue();
    runAutomaticSegmentDiscovery.mockRejectedValueOnce(new Error('Local segment cache could not be updated.'));
    root.querySelector('#intervals-resync-oldest').value = '2026-01-01';
    root.querySelector('#intervals-resync-newest').value = '2026-01-31';
    root.querySelector('[data-action="intervals-resync"]').click();
    await settle();
    expect(intervals.resync).toHaveBeenCalledWith(service, {
        oldest: '2026-01-01', newest: '2026-01-31', forceFullData: false,
    }, expect.any(Function));
    expect(root.querySelector('#platform-message').getAttribute('role')).toBe('alert');
    expect(root.querySelector('#platform-message').textContent).toContain('Local segment cache could not be updated');
    let finishSync;
    intervals.sync.mockImplementationOnce(() => new Promise(resolve => { finishSync = resolve; }));
    root.querySelector('[data-action="sync"]').click();
    await settle();
    await go('player');
    db.watchStatus = 'stopped';
    db.elapsed = 0;
    dispatch.mockClear();
    root.querySelector('[data-action="target-up"]').click();
    await settle();
    expect(dispatch).toHaveBeenCalledWith('ui:resistance-target-inc');
    finishSync();
    await settle();
    await go('settings');
    intervals.sync.mockRejectedValueOnce(new Error('Intervals.icu rejected the API key. Reconnect.'));
    root.querySelector('[data-action="sync"]').click();
    await settle();
    expect(root.querySelector('#platform-message').getAttribute('role')).toBe('alert');
    expect(root.querySelector('#platform-message').textContent).toContain('Reconnect');

    const session = {id: 'coach-today', date: today({profile: profileData}), status: 'scheduled', sport: 'cycling',
        title: 'Coach endurance', description: 'Steady aerobic ride', family: 'endurance', duration: 60, expectedRpe: 3,
        steps: [{duration: 60, power: .6}]};
    const coachPlan = {status: 'active', workouts: [session]};
    coachingData.mockReturnValue({activities: [], plan: coachPlan, profile: profileData});
    await go('workout/coach-today');
    /**
     * The platform may request a Coach session, but must not start the clock until the engine has
     * actually accepted that selection.
     */
    let engineAccepts = false;
    xf.sub('ui:coaching:select', workout => { if(engineAccepts) db.workout = workout; });
    const loadedWorkout = db.workout;
    dispatch.mockClear();
    root.querySelector('[data-action="start-workout"]').click();
    await settle();
    expect(dispatch.mock.calls.map(([event]) => event)).toEqual(['ui:coaching:select']);
    expect(window.location.hash).toBe('#/workout/coach-today');
    expect(db.workout).toBe(loadedWorkout);
    engineAccepts = true;
    dispatch.mockClear();
    root.querySelector('[data-action="start-workout"]').click();
    await settle();
    // A cycling coach session arms the ride like a library workout; only runs start immediately.
    expect(dispatch.mock.calls.map(([event]) => event)).toEqual(['ui:coaching:select']);
    expect(window.location.hash).toBe('#/player');
    expect(db.workout.coachingWorkoutId).toBe('coach-today');
});

test('progress route renders analysis cards without a segments card', async () => {
    window.innerWidth = 1024;
    window.history.replaceState({}, '', '/mobile');
    coachingData.mockReturnValue({activities: [], plan: null, profile: null});
    coachingService.mockReturnValue({data: {activities: [], plan: {workouts: []},
        profile: {timeZone: 'UTC', adultAthleteConfirmed: true}}, revision: 1});
    document.body.innerHTML = '<div id="platform"></div><div class="wrapper" hidden><training-calendar></training-calendar><connection-switch></connection-switch></div>';
    const calendar = document.querySelector('training-calendar');
    calendar.entriesForDate = () => [];
    calendar.plannedWorkouts = [];
    calendar.loadPlannedMonth = jest.fn().mockResolvedValue();
    const root = document.querySelector('#platform');
    // The index.js mock fired app:ready once for the first test in this file; fire it again.
    const launched = launchPlatform(root, {email: 'athlete@example.com'});
    await settle();
    window.dispatchEvent(new CustomEvent('app:ready'));
    await launched;
    await settle();
    await go('progress');
    await settle();
    // The progress page no longer reads segment storage (the idb double has no getAllChecked and
    // getAllSegments rejects here): it must still render its analysis cards without a segments card.
    const container = root.querySelector('#progress-analysis');
    expect(container.textContent).toContain('Power curve');
    expect(container.textContent).not.toContain('Segments');
    expect(container.querySelector('[data-action="segment-delete"]')).toBeNull();
});

test('segments route renders the page shell and surfaces a storage failure as an alert', async () => {
    window.innerWidth = 1024;
    window.history.replaceState({}, '', '/mobile');
    coachingData.mockReturnValue({activities: [], plan: null, profile: null});
    coachingService.mockReturnValue({data: {activities: [], plan: {workouts: []},
        profile: {timeZone: 'UTC', adultAthleteConfirmed: true}}, revision: 1});
    document.body.innerHTML = '<div id="platform"></div><div class="wrapper" hidden><training-calendar></training-calendar><connection-switch></connection-switch></div>';
    const calendar = document.querySelector('training-calendar');
    calendar.entriesForDate = () => [];
    calendar.plannedWorkouts = [];
    calendar.loadPlannedMonth = jest.fn().mockResolvedValue();
    const root = document.querySelector('#platform');
    const launched = launchPlatform(root, {email: 'athlete@example.com'});
    await settle();
    window.dispatchEvent(new CustomEvent('app:ready'));
    await launched;
    await settle();
    expect(root.querySelector('nav a[href="#/segments"]')).not.toBeNull();
    await go('segments');
    await settle();
    expect(document.body.dataset.route).toBe('segments');
    expect(root.querySelector('#route-title').textContent).toBe('Segments');
    // The idb double has no getAllChecked, so the load rejects: the page must say so, not show an
    // empty "No segments yet" list.
    const panel = root.querySelector('#segments-panel');
    expect(panel.querySelector('[role="alert"]')).not.toBeNull();
    expect(panel.textContent).toContain('Segments could not be loaded');
    // Detail addresses parse to the same route with a selected id.
    await go('segments/seg-1');
    await settle();
    expect(document.body.dataset.route).toBe('segments');
    expect(root.querySelector('#segments-panel [role="alert"]')).not.toBeNull();
});

test('segment delete asks for confirmation and never reports a failed delete as success', async () => {
    window.innerWidth = 1024;
    window.history.replaceState({}, '', '/mobile');
    coachingData.mockReturnValue({activities: [], plan: null, profile: null});
    coachingService.mockReturnValue({data: {activities: [], plan: {workouts: []},
        profile: {timeZone: 'UTC', adultAthleteConfirmed: true}}, revision: 1});
    document.body.innerHTML = '<div id="platform"></div><div class="wrapper" hidden><training-calendar></training-calendar><connection-switch></connection-switch></div>';
    const calendar = document.querySelector('training-calendar');
    calendar.entriesForDate = () => [];
    calendar.plannedWorkouts = [];
    calendar.loadPlannedMonth = jest.fn().mockResolvedValue();
    const root = document.querySelector('#platform');
    const launched = launchPlatform(root, {email: 'athlete@example.com'});
    await settle();
    window.dispatchEvent(new CustomEvent('app:ready'));
    await launched;
    await settle();
    getAllSegments.mockResolvedValue([{id: 'seg-1', name: 'Loop', latlngs: [[52, 4], [52.01, 4]], createdAt: null}]);
    await go('segments');
    await settle();
    const button = root.querySelector('#segments-panel [data-action="segment-delete"]');
    expect(button).not.toBeNull();
    // Cancelled confirmation: no storage call at all.
    window.confirm = jest.fn(() => false);
    button.click();
    await settle();
    expect(window.confirm).toHaveBeenCalled();
    expect(removeSegment).not.toHaveBeenCalled();
    // Confirmed but the delete fails: the error is reported, not "Segment deleted."
    window.confirm = jest.fn(() => true);
    removeSegment.mockRejectedValueOnce(new Error('delete failed'));
    button.click();
    await settle();
    expect(removeSegment).toHaveBeenCalledWith('seg-1');
    expect(root.querySelector('#platform-message').textContent).toContain('delete failed');
    expect(root.querySelector('#platform-message').textContent).not.toContain('Segment deleted');
    // Confirmed and committed: success is reported.
    removeSegment.mockResolvedValueOnce(undefined);
    button.click();
    await settle();
    expect(root.querySelector('#platform-message').textContent).toContain('Segment deleted.');
});

test('heatmap route renders the page shell and surfaces a storage failure as an alert', async () => {
    window.localStorage.clear();
    heatmapCacheReset();
    idb.getAllChecked.mockRejectedValue(new Error('heatmap storage unavailable'));
    window.innerWidth = 1024;
    window.history.replaceState({}, '', '/mobile');
    coachingData.mockReturnValue({activities: [], plan: null, profile: null});
    coachingService.mockReturnValue({data: {activities: [], plan: {workouts: []},
        profile: {timeZone: 'UTC', adultAthleteConfirmed: true}}, revision: 1});
    document.body.innerHTML = '<div id="platform"></div><div class="wrapper" hidden><training-calendar></training-calendar><connection-switch></connection-switch></div>';
    const calendar = document.querySelector('training-calendar');
    calendar.entriesForDate = () => [];
    calendar.plannedWorkouts = [];
    calendar.loadPlannedMonth = jest.fn().mockResolvedValue();
    const root = document.querySelector('#platform');
    const launched = launchPlatform(root, {email: 'athlete@example.com'});
    await settle();
    window.dispatchEvent(new CustomEvent('app:ready'));
    await launched;
    await settle();
    expect(root.querySelector('nav a[href="#/heatmap"]')).not.toBeNull();
    await go('heatmap');
    await frames();
    expect(document.body.dataset.route).toBe('heatmap');
    expect(root.querySelector('#route-title').textContent).toBe('Route heatmap');
    // The idb double rejects getAllChecked, so the rebuild fails: the page must surface the
    // failure as an alert, never silently show an empty heatmap that looks like "no routes".
    const panel = root.querySelector('#heatmap-panel');
    expect(panel.querySelector('[role="alert"]')).not.toBeNull();
    expect(panel.textContent).toContain('Heatmap could not be loaded');
    // The sport filter re-fills the panel through the same action handler and still reports it.
    const select = document.createElement('select');
    select.dataset.action = 'heatmap-sport';
    select.value = 'all';
    panel.append(select);
    select.dispatchEvent(new Event('change', {bubbles: true}));
    await frames();
    expect(panel.textContent).toContain('Heatmap could not be loaded');
});

test('segments route applies and resets filters and supports keyboard-focusable sorting', async () => {
    window.innerWidth = 1024;
    window.history.replaceState({}, '', '/mobile');
    coachingData.mockReturnValue({activities: [], plan: null, profile: null});
    coachingService.mockReturnValue({data: {activities: [], plan: {workouts: []},
        profile: {timeZone: 'UTC', adultAthleteConfirmed: true}}, revision: 1});
    document.body.innerHTML = '<div id="platform"></div><div class="wrapper" hidden><training-calendar></training-calendar><connection-switch></connection-switch></div>';
    const calendar = document.querySelector('training-calendar');
    calendar.entriesForDate = () => [];
    calendar.plannedWorkouts = [];
    calendar.loadPlannedMonth = jest.fn().mockResolvedValue();
    getAllSegments.mockResolvedValue([
        {id: 'zulu', name: 'Zulu loop', latlngs: [[52, 4], [52.001, 4]]},
        {id: 'alpha', name: 'Alpha climb', latlngs: [[52, 4], [52.002, 4]]},
    ]);
    const root = document.querySelector('#platform');
    const launched = launchPlatform(root, {email: 'athlete@example.com'});
    await settle();
    window.dispatchEvent(new CustomEvent('app:ready'));
    await launched;
    await settle();
    await go('segments');
    await settle();
    const segmentNames = () => [...root.querySelectorAll('.segments-table tbody a')]
        .map(link => link.textContent.trim());
    expect(segmentNames()).toEqual(['Alpha climb', 'Zulu loop']);
    root.querySelector('[data-action="segment-toggle"]').click();
    await settle();
    expect(updateSegment).toHaveBeenCalledWith('alpha', {enabled: false});
    root.querySelector('[data-action="segment-discover"]').click();
    await settle();
    expect(runAutomaticSegmentDiscovery).toHaveBeenCalledWith([], expect.objectContaining({
        onProgress: expect.any(Function),
    }));
    expect(root.querySelector('#platform-message').textContent)
        .toContain('Scanned 3 activities: 1 segments created (1 sprint, 0 climb)');
    expect(root.querySelector('#platform-message').textContent)
        .toContain('Your lists now hold 5 segments, 2 of them climbs');

    runAutomaticSegmentDiscovery.mockRejectedValueOnce(new Error('Automatic segment scan failed.'));
    root.querySelector('[data-action="segment-discover"]').click();
    await settle();
    expect(root.querySelector('#platform-message').getAttribute('role')).toBe('alert');
    expect(root.querySelector('#platform-message').textContent).toContain('Automatic segment scan failed');

    let discoverySignal;
    let cancelDiscovery;
    runAutomaticSegmentDiscovery.mockImplementationOnce((_, options) => {
        discoverySignal = options.signal;
        options.onProgress({phase: 'matching', activities: 2});
        return new Promise((resolve, reject) => { cancelDiscovery = reject; });
    });
    root.querySelector('[data-action="segment-discover"]').click();
    await settle();
    // The matching phase event repaints the panel with a progress bar and its message.
    const discoveryBar = root.querySelector('#segments-panel [role="progressbar"]');
    expect(discoveryBar).not.toBeNull();
    expect(discoveryBar.getAttribute('aria-valuenow')).toBe('17');
    expect(root.querySelector('.segments-discovery').textContent)
        .toContain('Comparing 2 eligible GPS routes…');
    root.querySelector('[data-action="segment-discover-cancel"]').click();
    expect(discoverySignal.aborted).toBe(true);
    cancelDiscovery(new Error('Discovery cancelled.'));
    await settle();
    expect(root.querySelector('#platform-message').getAttribute('role')).toBe('alert');

    const search = root.querySelector('#segment-search');
    search.value = 'Zulu';
    search.dispatchEvent(new Event('input', {bubbles: true}));
    await settle();
    expect(segmentNames()).toEqual(['Zulu loop']);
    expect(document.activeElement.id).toBe('segment-search');

    const reset = root.querySelector('[data-segment-reset]');
    reset.click();
    await settle();
    expect(segmentNames()).toEqual(['Alpha climb', 'Zulu loop']);
    expect(document.activeElement.id).toBe('segment-search');

    const minDistance = root.querySelector('#segment-min-distance');
    minDistance.value = '2';
    minDistance.dispatchEvent(new Event('input', {bubbles: true}));
    await settle();
    expect(root.textContent).toContain('No segments match your filters');
    expect(document.activeElement.id).toBe('segment-min-distance');
    root.querySelector('[data-segment-reset]').click();
    await settle();

    const from = root.querySelector('#segment-last-from');
    from.value = '2026-01-01';
    from.dispatchEvent(new Event('change', {bubbles: true}));
    await settle();
    expect(root.textContent).toContain('No segments match your filters');
    expect(document.activeElement.id).toBe('segment-last-from');
    root.querySelector('[data-segment-reset]').click();
    await settle();

    const effortsOnly = root.querySelector('#segment-efforts-only');
    effortsOnly.checked = true;
    effortsOnly.dispatchEvent(new Event('change', {bubbles: true}));
    await settle();
    expect(root.textContent).toContain('No segments match your filters');
    expect(document.activeElement.id).toBe('segment-efforts-only');
    root.querySelector('[data-segment-reset]').click();
    await settle();

    const titleSort = root.querySelector('[data-segment-sort="name"]');
    titleSort.click();
    await settle();
    expect(segmentNames()).toEqual(['Zulu loop', 'Alpha climb']);
    expect(document.activeElement.dataset.segmentSort).toBe('name');

    root.querySelector('[data-segment-sort="distance"]').click();
    await settle();
    expect(segmentNames()).toEqual(['Zulu loop', 'Alpha climb']);
    expect(document.activeElement.dataset.segmentSort).toBe('distance');
});

test('climbs route applies and resets filters and supports sortable columns', async () => {
    window.innerWidth = 1024;
    window.history.replaceState({}, '', '/mobile');
    coachingData.mockReturnValue({activities: [], plan: null, profile: null});
    coachingService.mockReturnValue({data: {activities: [], plan: {workouts: []},
        profile: {timeZone: 'UTC', adultAthleteConfirmed: true}}, revision: 1});
    document.body.innerHTML = '<div id="platform"></div><div class="wrapper" hidden><training-calendar></training-calendar><connection-switch></connection-switch></div>';
    const calendar = document.querySelector('training-calendar');
    calendar.entriesForDate = () => [];
    calendar.plannedWorkouts = [];
    calendar.loadPlannedMonth = jest.fn().mockResolvedValue();
    getAllSegments.mockResolvedValue([
        {id: 'zulu-hill', name: 'Zulu hill', source: 'auto', sport: 'cycling',
            classification: 'climb', climbCategory: 'cat-4', climbConfidence: 'automatic',
            latlngs: [[52, 4], [52.001, 4]], altitude: [100, 105], directional: true, enabled: true},
        {id: 'alpha-hill', name: 'Alpha hill', source: 'auto', sport: 'cycling',
            classification: 'climb', climbCategory: 'hc', climbConfidence: 'automatic',
            latlngs: [[52, 4], [52.002, 4]], altitude: [100, 130], directional: true, enabled: true},
    ]);
    const root = document.querySelector('#platform');
    const launched = launchPlatform(root, {email: 'athlete@example.com'});
    await settle();
    await frames();
    window.dispatchEvent(new CustomEvent('app:ready'));
    await launched;
    await settle();
    await frames();
    await go('climbs');
    await settle();
    await frames();
    const climbNames = () => [...root.querySelectorAll('.climbs-table tbody a')]
        .map(link => link.textContent.trim());
    // Store order: higher categories first (HC before Category 4), then longest distance.
    expect(climbNames()).toEqual(['Alpha hill', 'Zulu hill']);
    expect(root.textContent).toContain('Showing 2 of 2 climbs');
    // The category badge carries the exact climb map marker color without the icon.
    expect(root.querySelector('.climb-category-badge .climb-category-marker')).toBeNull();
    expect(root.querySelector('.climb-category-badge')
        .getAttribute('style')).toContain('--climb-marker:#f7d046');

    const search = root.querySelector('#climb-search');
    search.value = 'Zulu';
    search.dispatchEvent(new Event('input', {bubbles: true}));
    await settle();
    await frames();
    expect(climbNames()).toEqual(['Zulu hill']);
    expect(document.activeElement.id).toBe('climb-search');

    root.querySelector('[data-climb-reset]').click();
    await settle();
    await frames();
    expect(climbNames()).toEqual(['Alpha hill', 'Zulu hill']);
    expect(document.activeElement.id).toBe('climb-search');

    const category = root.querySelector('#climb-category');
    category.value = 'hc';
    category.dispatchEvent(new Event('change', {bubbles: true}));
    await settle();
    await frames();
    expect(climbNames()).toEqual(['Alpha hill']);
    expect(document.activeElement.id).toBe('climb-category');
    root.querySelector('[data-climb-reset]').click();
    await settle();
    await frames();

    const minDistance = root.querySelector('#climb-min-distance');
    minDistance.value = '1';
    minDistance.dispatchEvent(new Event('input', {bubbles: true}));
    await settle();
    await frames();
    expect(root.textContent).toContain('No climbs match your filters');
    expect(document.activeElement.id).toBe('climb-min-distance');
    root.querySelector('[data-climb-reset]').click();
    await settle();
    await frames();

    root.querySelector('[data-climb-sort="name"]').click();
    await settle();
    await frames();
    expect(climbNames()).toEqual(['Alpha hill', 'Zulu hill']);
    expect(root.querySelector('[data-climb-sort="name"]').closest('th')
        .getAttribute('aria-sort')).toBe('ascending');
    expect(document.activeElement.dataset.climbSort).toBe('name');

    root.querySelector('[data-climb-sort="name"]').click();
    await settle();
    await frames();
    expect(climbNames()).toEqual(['Zulu hill', 'Alpha hill']);
    expect(root.querySelector('[data-climb-sort="name"]').closest('th')
        .getAttribute('aria-sort')).toBe('descending');
});

test('discovery progress events move the segments progress bar in place without reloading the panel', async () => {
    window.innerWidth = 1024;
    window.history.replaceState({}, '', '/mobile');
    coachingData.mockReturnValue({activities: [], plan: null, profile: null});
    coachingService.mockReturnValue({data: {activities: [], plan: {workouts: []},
        profile: {timeZone: 'UTC', adultAthleteConfirmed: true}}, revision: 1});
    document.body.innerHTML = '<div id="platform"></div><div class="wrapper" hidden><training-calendar></training-calendar><connection-switch></connection-switch></div>';
    const calendar = document.querySelector('training-calendar');
    calendar.entriesForDate = () => [];
    calendar.plannedWorkouts = [];
    calendar.loadPlannedMonth = jest.fn().mockResolvedValue();
    getAllSegments.mockResolvedValue([
        {id: 'alpha', name: 'Alpha climb', latlngs: [[52, 4], [52.002, 4]]},
    ]);
    const root = document.querySelector('#platform');
    const launched = launchPlatform(root, {email: 'athlete@example.com'});
    await settle();
    window.dispatchEvent(new CustomEvent('app:ready'));
    await launched;
    await settle();
    await go('segments');
    await settle();

    let emit;
    runAutomaticSegmentDiscovery.mockImplementationOnce((_, options) => {
        emit = options.onProgress;
        return new Promise(() => {});
    });
    root.querySelector('[data-action="segment-discover"]').click();
    await settle();
    const panel = root.querySelector('#segments-panel');
    const bar = panel.querySelector('[role="progressbar"]');
    expect(bar).not.toBeNull();
    expect(bar.getAttribute('aria-valuenow')).toBe('0');

    // Later phase events must update the same bar element in place: no full panel reload
    // (which re-read the whole activity store per event and flashed the loading placeholder).
    emit({phase: 'matching', activities: 4, seeds: 2});
    emit({phase: 'classifying', total: 10, processed: 5});
    expect(panel.querySelector('[role="progressbar"]')).toBe(bar);
    expect(bar.getAttribute('aria-valuenow')).toBe('75');
    expect(bar.querySelector('i').style.width).toBe('75%');
    expect(panel.textContent).not.toContain('Loading segments');
    expect(panel.querySelector('[data-discovery-message]').textContent)
        .toBe('Splitting and classifying terrain 5 of 10…');
});

test('delete-all warns instead of reloading when a database is blocked by another tab', async () => {
    const { eraseLocalData } = await import('../../src/storage/erase.js');
    eraseLocalData.mockResolvedValue({failed: ['too-many-watts-coaching']});
    window.innerWidth = 1024;
    window.history.replaceState({}, '', '/mobile');
    document.body.innerHTML = '<div id="platform"></div><div class="wrapper" hidden><training-calendar></training-calendar><connection-switch></connection-switch></div>';
    const calendar = document.querySelector('training-calendar');
    calendar.entriesForDate = () => [];
    calendar.plannedWorkouts = [];
    calendar.loadPlannedMonth = jest.fn().mockResolvedValue();
    const root = document.querySelector('#platform');
    const launched = launchPlatform(root, {email: 'athlete@example.com'});
    await settle();
    window.dispatchEvent(new CustomEvent('app:ready'));
    await launched;
    await settle();
    await go('settings');
    await settle();
    window.prompt = jest.fn(() => 'DELETE');
    db.watchStatus = 'stopped';
    root.querySelector('[data-action="delete-all"]').click();
    await settle();
    expect(eraseLocalData).toHaveBeenCalledTimes(1);
    const message = root.querySelector('#platform-message');
    expect(message.getAttribute('role')).toBe('alert');
    expect(message.textContent).toContain('could not be erased');
    expect(message.textContent).toContain('too-many-watts-coaching');
});

test('delete-all reloads after a complete erase and the editor route renders an empty shell', async () => {
    const { eraseLocalData } = await import('../../src/storage/erase.js');
    eraseLocalData.mockClear();
    eraseLocalData.mockResolvedValue({failed: []});
    window.innerWidth = 1024;
    window.history.replaceState({}, '', '/mobile');
    document.body.innerHTML = '<div id="platform"></div><div class="wrapper" hidden><training-calendar></training-calendar><connection-switch></connection-switch></div>';
    const calendar = document.querySelector('training-calendar');
    calendar.entriesForDate = () => [];
    calendar.plannedWorkouts = [];
    calendar.loadPlannedMonth = jest.fn().mockResolvedValue();
    const root = document.querySelector('#platform');
    const launched = launchPlatform(root, {email: 'athlete@example.com'});
    await settle();
    window.dispatchEvent(new CustomEvent('app:ready'));
    await launched;
    await settle();
    await go('settings');
    await settle();
    window.prompt = jest.fn(() => 'DELETE');
    db.watchStatus = 'stopped';
    root.querySelector('[data-action="delete-all"]').click();
    await settle();
    expect(eraseLocalData).toHaveBeenCalledTimes(1);
    // A complete erase shows no partial-failure alert.
    expect(root.querySelector('#platform-message').getAttribute('role')).not.toBe('alert');
    // The editor detail route has no platform renderer and renders an empty content shell.
    await go('editor');
    await settle();
    expect(document.body.dataset.route).toBe('editor');
    expect(root.querySelector('#route-title').textContent).toBe('Workout editor');
    expect(root.querySelector('#platform-content').textContent).toBe('');
});

test('library, workout detail, pace guide and dashboard routes render through the renderer map', async () => {
    window.innerWidth = 1024;
    window.history.replaceState({}, '', '/mobile');
    coachingData.mockReturnValue({activities: [], plan: null, profile: null});
    coachingService.mockReturnValue({data: {activities: [], plan: {workouts: []},
        profile: {timeZone: 'UTC', adultAthleteConfirmed: true}}, revision: 1});
    document.body.innerHTML = '<div id="platform"></div><div class="wrapper" hidden><training-calendar></training-calendar><connection-switch></connection-switch></div>';
    const calendar = document.querySelector('training-calendar');
    calendar.entriesForDate = () => [];
    calendar.plannedWorkouts = [];
    calendar.loadPlannedMonth = jest.fn().mockResolvedValue();
    const root = document.querySelector('#platform');
    const launched = launchPlatform(root, {email: 'athlete@example.com'});
    await settle();
    window.dispatchEvent(new CustomEvent('app:ready'));
    await launched;
    await settle();
    for(const [route, title] of [['dashboard', 'Overview'], ['library', 'Workout library'],
        ['workout/ride', 'Workout details'], ['pace-guide', 'Running pace guide']]) {
        await go(route);
        await settle();
        expect(document.body.dataset.route).toBe(route.split('/')[0]);
        expect(root.querySelector('#route-title').textContent).toBe(title);
        expect(root.querySelector('#platform-content').children.length).toBeGreaterThan(0);
    }
});

test.each([null, {...coachingProfile, sport: 'cycling'}])('pace guide saves and detects pace independently of Coach: %s', async profile => {
    window.innerWidth = 1024;
    window.history.replaceState({}, '', '/mobile');
    const now = Date.now();
    const runs = [1, 2, 3].map(i => ({id: `run-${i}`, sport: 'running',
        timestamp: now - i * 86400000, duration: 3000, distance: 10000}));
    const previousActivity = db.activity;
    const previousMeasurement = db.measurement;
    db.activity = runs.slice(0, 2);
    db.measurement = 'metric';
    const data = {activities: runs.slice(0, 2), plan: null, profile};
    const setThresholdPace = jest.fn(async (pace, source) => {
        data.runningThresholdPace = {pace, source};
    });
    coachingData.mockReturnValue(data);
    coachingService.mockReturnValue({data, setThresholdPace});
    document.body.innerHTML = '<div id="platform"></div><div class="wrapper" hidden><training-calendar></training-calendar><connection-switch></connection-switch></div>';
    const calendar = document.querySelector('training-calendar');
    calendar.entriesForDate = () => [];
    calendar.plannedWorkouts = [];
    calendar.loadPlannedMonth = jest.fn().mockResolvedValue();
    const root = document.querySelector('#platform');
    try {
        const launched = launchPlatform(root, {email: 'athlete@example.com'});
        await settle();
        window.dispatchEvent(new CustomEvent('app:ready'));
        await launched;
        await go('pace-guide');
        root.querySelector('[name="thresholdPace"]').value = '5:00';
        root.querySelector('[data-action="save-pace"]').click();
        await settle();
        expect(setThresholdPace).toHaveBeenLastCalledWith(300, 'declared');
        expect(root.querySelector('.running-pace-guide--source').textContent).toContain('5:00/km');

        root.querySelector('[data-action="detect-pace"]').click();
        await settle();
        expect(setThresholdPace).toHaveBeenCalledTimes(1);
        expect(root.querySelector('#platform-message').textContent).toContain('at least 3 runs');

        data.activities.push(runs[2]);
        root.querySelector('[data-action="detect-pace"]').click();
        await settle();
        expect(setThresholdPace).toHaveBeenLastCalledWith(303, 'history-estimate');
    } finally {
        db.activity = previousActivity;
        db.measurement = previousMeasurement;
    }
});

test('settings export, reload and pwa error reporting run their action branches', async () => {
    window.innerWidth = 1024;
    window.history.replaceState({}, '', '/mobile');
    coachingData.mockReturnValue({activities: [], plan: null, profile: null});
    coachingService.mockReturnValue({data: {activities: [], plan: {workouts: []},
        profile: {timeZone: 'UTC', adultAthleteConfirmed: true}}, revision: 1});
    document.body.innerHTML = '<div id="platform"></div><div class="wrapper" hidden><training-calendar></training-calendar><connection-switch></connection-switch></div>';
    const calendar = document.querySelector('training-calendar');
    calendar.entriesForDate = () => [];
    calendar.plannedWorkouts = [];
    calendar.loadPlannedMonth = jest.fn().mockResolvedValue();
    const root = document.querySelector('#platform');
    const launched = launchPlatform(root, {email: 'athlete@example.com'});
    await settle();
    window.dispatchEvent(new CustomEvent('app:ready'));
    await launched;
    await settle();
    await go('settings');
    await settle();
    // Export history downloads the coaching JSON without throwing.
    root.querySelector('[data-action="export"]').click();
    await settle();
    // Reload and ride-retry actions run their branches without throwing.
    for(const action of ['reload', 'retry-rides']) {
        const button = document.createElement('button');
        button.dataset.action = action;
        root.append(button);
        button.click();
        await settle();
        button.remove();
    }
    // A service-worker cache error is surfaced as an alert.
    window.dispatchEvent(new CustomEvent('pwa:error', {detail: 'cache failed'}));
    await settle();
    expect(root.querySelector('#platform-message').textContent).toContain('cache failed');
});

/**
 * Settings > Local backup lists the automatic snapshots with their verification state. Restore
 * previews the verified counts before any data changes, then writes the safety snapshot and
 * commits; a corrupt copy offers no actions. Downloading hands the stored payload to the same
 * download path as the manual backup.
 */
test('settings lists automatic snapshots with verified counts, restore preview and download', async () => {
    window.innerWidth = 1024;
    window.history.replaceState({}, '', '/mobile');
    coachingData.mockReturnValue({activities: [], plan: null, profile: null});
    coachingService.mockReturnValue({data: {activities: [], plan: null, profile: null}, revision: 1});
    document.body.innerHTML = '<div id="platform"></div><div class="wrapper" hidden><training-calendar></training-calendar><connection-switch></connection-switch></div>';
    const calendar = document.querySelector('training-calendar');
    calendar.entriesForDate = () => [];
    calendar.plannedWorkouts = [];
    calendar.loadPlannedMonth = jest.fn().mockResolvedValue();
    const root = document.querySelector('#platform');
    const snapshots = [
        {id: 'snap-2', name: 'too-many-watts-snapshot-2026-12-08T10-00-00-000Z.json',
            at: '2026-12-08T10:00:00.000Z', reason: 'automatic',
            counts: {workouts: 3, activities: 2, calendar: 1, segments: 0}, verified: true, corrupt: false},
        {id: 'snap-1', name: 'too-many-watts-snapshot-old.json', at: '2026-12-01T09:00:00.000Z',
            reason: 'before-restore', counts: {}, verified: false, corrupt: true},
    ];
    listAutoBackups.mockResolvedValue(snapshots);
    const payload = {version: 2, workouts: [{id: 'w'}], activities: []};
    readAutoBackup.mockResolvedValue({backup: payload, info: snapshots[0]});
    const launched = launchPlatform(root, {email: 'athlete@example.com'});
    await settle();
    window.dispatchEvent(new CustomEvent('app:ready'));
    await launched;
    await settle();
    await go('settings');
    await settle();
    const card = root.querySelector('#auto-backups');
    expect(card).not.toBeNull();
    expect(card.textContent).toContain('3 workouts, 2 recordings, 1 calendar entries');
    expect(card.textContent).toContain('checksum verified');
    expect(card.textContent).toContain('Unreadable copy');
    const items = card.querySelectorAll('.auto-backups--item');
    expect(items).toHaveLength(2);
    expect(items[0].querySelectorAll('button')).toHaveLength(2);
    // A corrupt copy cannot be restored or downloaded, so it offers no actions.
    expect(items[1].querySelector('button')).toBeNull();
    // Download hands the stored payload to the same download path as the manual backup.
    items[0].querySelector('[data-action="auto-backup-download"]').click();
    await settle();
    expect(readAutoBackup).toHaveBeenCalledWith('snap-2');
    // Restore previews the verified counts before any data is changed. Earlier tests replace
    // window.confirm outright, so the same direct assignment keeps the mock isolated here.
    const realConfirm = window.confirm;
    const confirm = jest.fn(() => true);
    window.confirm = confirm;
    items[0].querySelector('[data-action="auto-backup-restore"]').click();
    await settle();
    expect(readAutoBackup).toHaveBeenCalledWith('snap-2');
    expect(prepareBackupRestore).toHaveBeenCalledWith(payload);
    expect(confirm.mock.calls[0][0]).toContain('1 workout entries');
    expect(confirm.mock.calls[0][0]).toContain('A snapshot of the current data is saved first');
    expect(writeBeforeRestoreSnapshot).toHaveBeenCalled();
    expect(commitBackupRestore).toHaveBeenCalledWith(prepareBackupRestore(payload));
    // Cancelling the preview changes nothing.
    confirm.mockImplementation(() => false);
    writeBeforeRestoreSnapshot.mockClear();
    commitBackupRestore.mockClear();
    items[0].querySelector('[data-action="auto-backup-restore"]').click();
    await settle();
    expect(writeBeforeRestoreSnapshot).not.toHaveBeenCalled();
    expect(commitBackupRestore).not.toHaveBeenCalled();
    window.confirm = realConfirm;
});

/**
 * Coach lives on its own page again: the single <coaching-panel> instance is hosted inside the
 * Coach page's host element, parks back in its hidden legacy home on other routes, and survives
 * page re-renders as the same element.
 */
test('the coaching panel hosts on the coach page and parks in its legacy home elsewhere', async () => {
    window.innerWidth = 1024;
    window.history.replaceState({}, '', '/mobile');
    document.body.innerHTML = `<div id="platform"></div><div class="wrapper" hidden>
        <div id="view--workouts-calendar"><coaching-panel></coaching-panel><training-calendar></training-calendar></div>
        <connection-switch></connection-switch></div>`;
    const calendar = document.querySelector('training-calendar');
    calendar.entriesForDate = () => [];
    calendar.plannedWorkouts = [];
    calendar.loadPlannedMonth = jest.fn().mockResolvedValue();
    const root = document.querySelector('#platform');
    coachingData.mockReturnValue({activities: [], plan: null, profile: null});
    const launched = launchPlatform(root, {email: 'athlete@example.com'});
    await settle();
    window.dispatchEvent(new CustomEvent('app:ready'));
    await launched;
    await settle();
    const panel = document.querySelector('coaching-panel');
    expect(panel).not.toBeNull();
    // Coach opens on its own page, hosting the panel instance.
    await go('coach');
    expect(document.body.dataset.route).toBe('coach');
    const host = root.querySelector('[data-coach-host]');
    expect(host).not.toBeNull();
    expect(panel.closest('[data-coach-host]')).toBe(host);
    // Leaving the page parks the same element instance in its hidden legacy home.
    await go('calendar');
    expect(document.querySelector('#view--workouts-calendar').contains(panel)).toBe(true);
    expect(root.querySelector('[data-coach-host]')).toBeNull();
    // The dashboard keeps a Coach guidance card but no longer hosts the panel itself.
    await go('dashboard');
    expect(root.querySelector('[data-coach-host]')).toBeNull();
    expect(root.querySelector('.overview-coach')).not.toBeNull();
    expect(document.querySelector('#view--workouts-calendar').contains(panel)).toBe(true);
    // Returning to the Coach page re-hosts the same instance, not a rebuilt copy.
    await go('coach');
    expect(panel.closest('[data-coach-host]')).toBe(root.querySelector('[data-coach-host]'));
    expect(root.querySelector('a[href="#/coach"]')).not.toBeNull();
});
