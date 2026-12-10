/**
 * Exercises the Settings page wiring for the offline Strava archive import with the real platform
 * renderer and controlled test doubles: the import section is present, choosing a file starts the
 * import with a confirmation, progress and results render, and oversized files or an active ride
 * are refused without touching the import. The import model is a test double; no archive, account
 * or network is involved.
 */

/** @jest-environment jsdom */
import { launchPlatform } from '../../src/platform/ui.js';
// The calendar and coaching panel must be upgraded so the settings page renders against them.
import '../../src/views/training-calendar.js';
import '../../src/views/coaching-panel.js';
import { db } from '../../src/db.js';
import strava from '../../src/models/strava.js';
import { coachingData, coachingService } from '../../src/coaching/service.js';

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
    workouts: [{id: 'ride', meta: {name: 'Session', category: 'Endurance'}, intervals: []}],
}}));
jest.mock('../../src/models/intervals.js', () => ({__esModule: true, default: {
    status: jest.fn(() => ({configured: true, connected: false, status: 'disconnected'})),
    connect: jest.fn(), sync: jest.fn(), resync: jest.fn(),
    syncProfile: jest.fn().mockResolvedValue({ftp: 280, weight: 73}),
}}));
jest.mock('../../src/models/strava.js', () => ({__esModule: true, default: {
    importArchive: jest.fn().mockResolvedValue({activitiesFound: 3, imported: 1, updated: 1,
        routesStored: 1, streamsStored: 1, skipped: ['22 nov 2026, 07:00:09 Ochtendrit (unreadable activity date)'],
        skippedTotal: 2, truncated: 0}),
    MAX_ARCHIVE_BYTES: 2 * 1024 * 1024 * 1024,
}}));
jest.mock('../../src/coaching/service.js', () => ({
    coachingData: jest.fn(), coachingService: jest.fn(() => ({data: {activities: []}, revision: 1,
        advance: jest.fn().mockResolvedValue(), syncPending: false})),
}));
jest.mock('../../src/storage/idb.js', () => ({idb: {getChecked: jest.fn(), removeChecked: jest.fn()}}));
jest.mock('../../src/storage/segments.js', () => ({
    getSegmentsRevision: jest.fn(() => 0),
    getAllSegments: jest.fn().mockRejectedValue(new Error('no segments store')),
    putSegment: jest.fn(), removeSegment: jest.fn(), updateSegment: jest.fn(),
}));
jest.mock('../../src/storage/segment-discovery.js', () => ({
    automaticSegmentDiscoveryAvailable: jest.fn(() => true),
    automaticSegmentDiscoveryEnabled: jest.fn(() => true),
    segmentDiscoveryIsCurrent: jest.fn(() => false),
    setAutomaticSegmentDiscovery: jest.fn(),
    segmentDiscoveryState: jest.fn(() => ({suggestions: [], dismissed: []})),
    scanImportedClimbRoutes: jest.fn().mockResolvedValue({activitiesScanned: 1}),
    runAutomaticSegmentDiscovery: jest.fn().mockResolvedValue({
        created: 0, updated: 0, suggestions: 0,
        createdByClassification: {sprint: 0, climb: 0},
        updatedByClassification: {sprint: 0, climb: 0},
        suggestionsByClassification: {sprint: 0, climb: 0},
    }),
    dismissClimb: jest.fn(),
    withSegmentLock: jest.fn(operation => operation()),
    discoveryProgressPercent: jest.fn(() => null),
}));
jest.mock('../../src/storage/erase.js', () => ({eraseLocalData: jest.fn()}));
jest.mock('../../src/models/models.js', () => ({models: {
    ftp: {toAbsolute: (value, ftp) => value < 9 ? Math.round(value * ftp) : value},
    activity: {},
    planned: {list: () => [], getIntervals: jest.fn().mockResolvedValue([])},
    api: {intervals: {getAthlete: jest.fn()}},
    workout: {readFromFile: jest.fn(), parse: jest.fn()},
    workouts: {save: jest.fn()},
}}));

const settle = async () => { for(let i = 0; i < 20; i++) await Promise.resolve(); };
const go = async route => {
    window.history.replaceState({}, '', `/#/${route}`);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await settle();
};

/** Choose a file on the import input the way a browser does and dispatch its change event. */
const chooseArchive = (root, file) => {
    const input = root.querySelector('#strava-archive');
    Object.defineProperty(input, 'files', {value: [file], configurable: true});
    input.dispatchEvent(new Event('change', {bubbles: true}));
};

let root;

beforeEach(() => {
    window.innerWidth = 1024;
    window.confirm = jest.fn(() => true);
    window.history.replaceState({}, '', '/mobile');
    document.body.innerHTML = '<div id="platform"></div><div class="wrapper" hidden><training-calendar></training-calendar><connection-switch></connection-switch></div>';
    const calendar = document.querySelector('training-calendar');
    calendar.entriesForDate = () => [];
    calendar.plannedWorkouts = [];
    calendar.loadPlannedMonth = jest.fn().mockResolvedValue();
    root = document.querySelector('#platform');
    coachingData.mockReturnValue({activities: [], plan: null, profile: null});
});

test('settings offers the Strava archive import and guards it with size, ride and confirmation checks', async () => {
    await launchPlatform(root, {email: 'athlete@example.com'});
    await settle();
    await go('settings');
    const group = root.querySelector('#settings-strava');
    expect(group).not.toBeNull();
    expect(group.textContent).toContain('no Strava account is connected');
    const input = group.querySelector('#strava-archive');
    expect(input.getAttribute('type')).toBe('file');
    expect(input.getAttribute('accept')).toBe('.zip,application/zip');
    expect(root.querySelector('[data-settings-jump="settings-strava"]')).not.toBeNull();
    expect(strava.importArchive).not.toHaveBeenCalled();

    // Oversized archives are refused before the import runs.
    chooseArchive(root, {name: 'huge.zip', size: 3 * 1024 * 1024 * 1024});
    await settle();
    expect(strava.importArchive).not.toHaveBeenCalled();
    expect(root.querySelector('#settings-strava').textContent).toContain('too large to import');

    // A ride in progress blocks the import so history never changes mid-recording.
    db.watchStatus = 'started';
    chooseArchive(root, {name: 'export_98765.zip', size: 5 * 1024 * 1024});
    await settle();
    expect(strava.importArchive).not.toHaveBeenCalled();
    expect(root.querySelector('#settings-strava').textContent).toContain('Finish your current ride');
    db.watchStatus = 'stopped';

    // Declining the confirmation cancels the import.
    window.confirm = jest.fn(() => false);
    chooseArchive(root, {name: 'export_98765.zip', size: 5 * 1024 * 1024});
    await settle();
    expect(strava.importArchive).not.toHaveBeenCalled();
    window.confirm = jest.fn(() => true);

    // A failed import shows its error in the section.
    strava.importArchive.mockRejectedValueOnce(new Error('This archive has no activities.csv. Download the complete Strava export ZIP and retry.'));
    chooseArchive(root, {name: 'export_98765.zip', size: 5 * 1024 * 1024});
    await settle();
    expect(strava.importArchive).toHaveBeenCalledTimes(1);
    expect(root.querySelector('#settings-strava').textContent).toContain('no activities.csv');

    // A successful import asks for confirmation, imports through the coaching service and renders results.
    expect(window.confirm).toHaveBeenCalledWith('Import activities from "export_98765.zip" into this browser?');
    chooseArchive(root, {name: 'export_98765.zip', size: 5 * 1024 * 1024});
    await settle();
    expect(strava.importArchive).toHaveBeenCalledTimes(2);
    expect(coachingService).toHaveBeenCalled();
    const current = root.querySelector('#settings-strava');
    expect(current.textContent).toContain('Imported');
    expect(current.textContent).toContain('Refreshed');
    // The skipped count is the true total, not the capped list length.
    expect(root.querySelector('#settings-strava .settings-skipped summary').textContent)
        .toContain('2 activities skipped');
    expect(root.querySelector('#settings-strava .settings-skipped ul').children).toHaveLength(1);
    // The input clears so choosing the same archive again still fires a change event.
    expect(root.querySelector('#strava-archive').value).toBe('');
});

test('a running import shows a progress bar with the processed count and ARIA values', async () => {
    // The index.js mock fired app:ready once for the first test in this file; fire it again.
    const launched = launchPlatform(root, {email: 'athlete@example.com'});
    await settle();
    window.dispatchEvent(new CustomEvent('app:ready'));
    await launched;
    await settle();
    await go('settings');
    db.watchStatus = 'stopped';
    strava.importArchive.mockClear();

    // Hold the import open after reporting progress so the running state stays observable.
    let finishImport;
    strava.importArchive.mockImplementationOnce((service, file, onProgress) => {
        onProgress({processed: 1, total: 4});
        onProgress({processed: 3, total: 4});
        return new Promise(resolve => {
            finishImport = () => resolve({activitiesFound: 4, imported: 3, updated: 0,
                routesStored: 0, streamsStored: 0, skipped: [], skippedTotal: 0, truncated: 0});
        });
    });
    chooseArchive(root, {name: 'export_98765.zip', size: 5 * 1024 * 1024});
    await settle();

    const section = root.querySelector('#settings-strava');
    const bar = section.querySelector('[role="progressbar"]');
    expect(bar).not.toBeNull();
    expect(bar.getAttribute('aria-valuemin')).toBe('0');
    expect(bar.getAttribute('aria-valuemax')).toBe('100');
    expect(bar.getAttribute('aria-valuenow')).toBe('75');
    expect(bar.getAttribute('aria-valuetext')).toBe('3 of 4 activities processed');
    expect(bar.querySelector('i').style.width).toBe('75%');
    expect(section.textContent).toContain('3 of 4');
    expect(section.textContent).toContain('Importing export_98765.zip');

    // Finishing the import replaces the bar with the results.
    finishImport();
    await settle();
    expect(root.querySelector('#settings-strava [role="progressbar"]')).toBeNull();
    expect(root.querySelector('#settings-strava').textContent).toContain('Imported');
});

test('a Strava import discovers climbs before archive route compaction', async () => {
    const launched = launchPlatform(root, {email: 'athlete@example.com'});
    await settle();
    window.dispatchEvent(new CustomEvent('app:ready'));
    await launched;
    await settle();
    await go('settings');
    db.watchStatus = 'stopped';
    strava.importArchive.mockClear();
    const discovery = jest.requireMock('../../src/storage/segment-discovery.js');
    discovery.runAutomaticSegmentDiscovery.mockClear();
    strava.importArchive.mockImplementationOnce(async (service, file, onProgress, options) => {
        await options.onRouteBatch({activities: [{id: 'strava:1', sport: 'cycling'}], result: {}});
        await options.beforeEviction({activities: service.data.activities, result: {}});
        return {activitiesFound: 1, imported: 1, updated: 0, routesStored: 1, streamsStored: 1,
            routesRetained: 0, streamsRetained: 0, activityDataEvicted: 1,
            skipped: [], skippedTotal: 0, truncated: 0};
    });

    chooseArchive(root, {name: 'large-history.zip', size: 150 * 1024 * 1024});
    await settle();

    expect(discovery.runAutomaticSegmentDiscovery).toHaveBeenCalledWith(
        expect.any(Array), expect.objectContaining({onProgress: expect.any(Function)}));
    expect(discovery.scanImportedClimbRoutes).toHaveBeenCalledWith(
        [expect.objectContaining({id: 'strava:1', sport: 'cycling'})]);
    expect(root.querySelector('#settings-strava').textContent.replace(/\s+/g, ' '))
        .toContain('1 old cached route record exceeded the local storage budget and was compacted');
});
