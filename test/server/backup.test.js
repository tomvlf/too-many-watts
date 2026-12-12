/**
 * @jest-environment node
 *
 * Local browser-backup tests kept in the historical server folder; there is no Too Many Watts server here.
 * A simulated database and settings store exercise exact FIT-byte round trips, calendar references,
 * Coach restoration, credential exclusion and failures before/within writes. The database-file
 * transaction check does not claim the whole multi-store restore is atomic.
 */

import { indexedDB } from 'fake-indexeddb';
import { Blob as NodeBlob } from 'node:buffer';
import { createBackup, prepareBackupRestore, commitBackupRestore, restoreBackup,
    MAX_BACKUP_FILE_BYTES } from '../../src/storage/backup.js';
import { encodeActivityData, ACTIVITY_DATA_STORE } from '../../src/storage/activity-data-codec.js';
import { MAIN_DB_VERSION } from '../../src/storage/migrations.js';
import { openCoachingStorage } from '../../src/coaching/storage.js';
import { CoachingService } from '../../src/coaching/service.js';
import { profile, goal } from '../coaching/fixtures.js';

const workout = {id: 'custom-workout', meta: {name: 'My workout'}, intervals: []};
const calendar = [{id: 'entry', date: '2026-01-01', workoutId: workout.id, name: 'My workout'}];
let database;
/**
 * Run fixture setup or inspection in a database transaction and wait for completion, not merely for
 * one individual request to succeed.
 */
const transaction = (callback, mode = 'readwrite') => new Promise((resolve, reject) => {
    const tx = database.transaction(['workouts', 'activity', 'segments', 'activity-data', 'activity-climbs'], mode);
    callback(tx);
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error);
});

beforeAll(async () => {
    const values = new Map();
    global.localStorage = {
        getItem: key => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, value),
        removeItem: key => values.delete(key),
        clear: () => values.clear(),
    };
    global.window = {indexedDB, localStorage: global.localStorage};
    global.Blob = NodeBlob;
    database = await new Promise((resolve, reject) => {
        // Open at the app's current schema version: backup.js opens the same database at
        // MAIN_DB_VERSION, and opening it below the real version would fail with VersionError.
        const request = indexedDB.open('store', MAIN_DB_VERSION);
        request.onupgradeneeded = () => {
            request.result.createObjectStore('workouts', {keyPath: 'id'});
            request.result.createObjectStore('activity', {keyPath: 'id'});
            request.result.createObjectStore('segments', {keyPath: 'id'});
            request.result.createObjectStore('activity-data', {keyPath: 'id'});
            request.result.createObjectStore('activity-climbs', {keyPath: 'id'});
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
});
afterAll(() => {
    database.close();
    delete global.window;
    delete global.localStorage;
});
beforeEach(async () => {
    localStorage.clear();
    const storage = await openCoachingStorage(indexedDB);
    await storage.setItem('too-many-watts-coaching-v1', null);
    storage.close();
    await transaction(tx => {
        tx.objectStore('workouts').clear();
        tx.objectStore('activity').clear();
        tx.objectStore('segments').clear();
        tx.objectStore('activity-data').clear();
        tx.objectStore('activity-climbs').clear();
    });
});

test('backups round-trip workouts, raw settings, calendar and exact FIT bytes without credentials', async () => {
    const bytes = Uint8Array.of(0, 1, 128, 255);
    await transaction(tx => {
        tx.objectStore('workouts').put(workout);
        tx.objectStore('activity').put({id: 'ride', summary: {id: 'ride'}, blob: new Blob([bytes])});
    });
    localStorage.setItem('ftp', '250');
    localStorage.setItem('training-calendar', JSON.stringify(calendar));
    localStorage.setItem('integration-token', 'not-uploaded');
    const backup = await createBackup();
    expect(backup.activities[0].blob).toBe(btoa(String.fromCharCode(...bytes)));
    expect(backup.workouts).toEqual([workout]);
    expect(backup.settings.ftp).toBe('250');
    expect(backup.settings['integration-token']).toBeUndefined();
    expect(backup.calendar).toEqual(calendar);
    await transaction(tx => tx.objectStore('workouts').clear());
    await restoreBackup(backup);
    expect(localStorage.getItem('ftp')).toBe('250');
    expect(JSON.parse(localStorage.getItem('training-calendar'))).toEqual(calendar);
    let restored;
    await transaction(tx => {
        const request = tx.objectStore('activity').get('ride');
        request.onsuccess = () => { restored = request.result; };
    }, 'readonly');
    expect(restored.id).toBe('ride');
    expect(restored.summary.id).toBe('ride');
    expect(new Uint8Array(await restored.blob.arrayBuffer())).toEqual(bytes);
    expect((await createBackup()).workouts).toEqual([workout]);
});

test('createBackup opens the main database at the app schema version, not a stale one', async () => {
    // The fixture database above was created at MAIN_DB_VERSION. Opening an existing database at
    // a lower version throws VersionError, so a green createBackup proves backup.js shares the
    // version constant with db.js instead of hardcoding an old one.
    await expect(createBackup()).resolves.toMatchObject({version: 2});
});

test('restore invalidates derived activity climbs without adding them to backups', async () => {
    await transaction(tx => tx.objectStore('activity-climbs').put({id: 'cached', candidates: []}));
    localStorage.setItem('too-many-watts-segment-discovery-v1', JSON.stringify({
        suggestions: [], dismissed: [], discoveryVersion: 4, activityClimbVersion: 1,
    }));
    const backup = await createBackup();
    expect(backup.activityClimbs).toBeUndefined();
    await restoreBackup(backup);
    let records;
    await transaction(tx => {
        const request = tx.objectStore('activity-climbs').getAll();
        request.onsuccess = () => { records = request.result; };
    }, 'readonly');
    expect(records).toEqual([]);
    expect(JSON.parse(localStorage.getItem('too-many-watts-segment-discovery-v1'))
        .activityClimbVersion).toBeUndefined();
});

test('backups include segments and strip query strings from stored tile URLs', async () => {
    const segment = {id: 'seg-1', name: 'Climb', latlngs: 'packed-e7', count: 2,
        createdAt: '2026-01-01T00:00:00Z', source: 'auto', sport: 'cycling',
        classification: 'climb', directional: true, fingerprint: '1-abc',
        evidenceCount: 3, evidenceDays: 2, discoveryVersion: 1};
    await transaction(tx => tx.objectStore('segments').put(segment));
    localStorage.setItem('maps', JSON.stringify({interactive: true,
        tileLayerUrl: 'https://tiles.example.com/{z}/{x}/{y}.png?token=secret#frag'}));
    const backup = await createBackup();
    expect(backup.segments).toEqual([segment]);
    expect(JSON.parse(backup.settings.maps).tileLayerUrl).toBe('https://tiles.example.com/{z}/{x}/{y}.png');
    await transaction(tx => tx.objectStore('segments').clear());
    const report = await restoreBackup(backup);
    expect(report.segmentsRestored).toBe(true);
    let restored;
    await transaction(tx => {
        const request = tx.objectStore('segments').get('seg-1');
        request.onsuccess = () => { restored = request.result; };
    }, 'readonly');
    expect(restored).toEqual(segment);
});

test('v3 climb category and DEM provenance restore compatibly', async () => {
    const segment = {
        id: 'auto-climb-v3', name: 'Auto Category 4', latlngs: 'packed-e7', count: 2,
        createdAt: '2026-01-01T00:00:00Z', source: 'auto', sport: 'cycling',
        classification: 'climb', climbCategory: 'cat-4', climbCategoryVersion: 1,
        climbConfidence: 'provisional', directional: true, fingerprint: '3-abc',
        evidenceCount: 1, evidenceDays: 1, discoveryVersion: 3,
        altitudeSource: 'dem-altitude',
    };
    const backup = await createBackup();
    backup.segments = [segment];
    const report = await restoreBackup(backup);
    expect(report.segmentsRestored).toBe(true);
    expect((await createBackup()).segments).toContainEqual(segment);
});

test('external terrain consent is device-local and excluded from backups', async () => {
    localStorage.setItem('externalElevationLookup', 'true');
    const backup = await createBackup();
    expect(backup.settings).not.toHaveProperty('externalElevationLookup');
    localStorage.removeItem('externalElevationLookup');
    await restoreBackup(backup);
    expect(localStorage.getItem('externalElevationLookup')).toBeNull();
});

test('invalid automatic segment metadata is rejected during restore', async () => {
    const backup = await createBackup();
    backup.segments = [{id: 'auto', name: 'Bad', latlngs: 'packed', source: 'provider'}];
    await expect(restoreBackup(backup)).rejects.toThrow('Invalid local backup');
});

test('backups include full synced activity data and restore it unchanged', async () => {
    const record = encodeActivityData({id: 'ride', externalId: 'ext-1',
        analyzed: '2026-01-02T00:00:00Z', start: '2026-01-01T00:00:00Z',
        streams: {time: [0, 3600], watts: [100, 250], heartrate: [130, null]},
        route: {latlngs: [[52.0, 5.0], [52.1, 5.1]]},
        signature: {checksum: 'abc', cellCount: 1, cells: [123456789012], waypoints: [0, 1]}});
    await transaction(tx => tx.objectStore(ACTIVITY_DATA_STORE).put(record));
    const backup = await createBackup();
    expect(backup.activityData).toEqual([record]);
    await transaction(tx => tx.objectStore(ACTIVITY_DATA_STORE).clear());
    const report = await restoreBackup(backup);
    expect(report.activityDataRestored).toBe(true);
    let restored;
    await transaction(tx => {
        const request = tx.objectStore(ACTIVITY_DATA_STORE).get('ride');
        request.onsuccess = () => { restored = request.result; };
    }, 'readonly');
    expect(restored).toEqual(record);
});

test('backups without packed activity data leave the local store untouched', async () => {
    const record = encodeActivityData({id: 'local-only', start: '2026-01-01T00:00:00Z',
        streams: {watts: [100]}});
    await transaction(tx => tx.objectStore(ACTIVITY_DATA_STORE).put(record));
    const backup = await createBackup();
    delete backup.activityData;
    const report = await restoreBackup(backup);
    expect(report.activityDataRestored).toBe(false);
    let kept;
    await transaction(tx => {
        const request = tx.objectStore(ACTIVITY_DATA_STORE).get('local-only');
        request.onsuccess = () => { kept = request.result; };
    }, 'readonly');
    expect(kept).toEqual(record);
});

test('invalid packed activity data is rejected during restore', async () => {
    const backup = await createBackup();
    backup.activityData = [{id: 'ride', streams: {watts: '!!!!'}}];
    await expect(restoreBackup(backup)).rejects.toThrow('Invalid activity data in local backup');
    backup.activityData = [{id: 'ride', streams: 'not-an-object'}];
    await expect(restoreBackup(backup)).rejects.toThrow('Invalid activity data in local backup');
    expect((await createBackup()).activityData).toEqual([]);
});

test('backups include detected-segment state and restore it', async () => {
    const state = {suggestions: [{fingerprint: 'fp-1', sport: 'cycling', classification: 'climb',
        distance: 1200, evidenceCount: 3, evidenceDays: 2}],
        dismissed: ['fp-2'],
        dismissedClimbs: [{sport: 'cycling', start: [52, 4], finish: [52.01, 4.01],
            distance: 1300, points: [[52, 4], [52.005, 4.005], [52.01, 4.01]]}],
        discoveryVersion: 3, lastCompletedAt: '2026-01-01T00:00:00Z'};
    localStorage.setItem('too-many-watts-segment-discovery-v1', JSON.stringify(state));
    const backup = await createBackup();
    expect(backup.segmentDiscovery).toEqual(state);
    localStorage.removeItem('too-many-watts-segment-discovery-v1');
    const report = await restoreBackup(backup);
    expect(report.segmentDiscoveryRestored).toBe(true);
    expect(JSON.parse(localStorage.getItem('too-many-watts-segment-discovery-v1'))).toEqual(state);
});

test('backups skip an unreadable detected-segment state instead of failing', async () => {
    localStorage.setItem('too-many-watts-segment-discovery-v1', '{not json');
    const backup = await createBackup();
    expect(backup.segmentDiscovery).toBeNull();
    localStorage.setItem('too-many-watts-segment-discovery-v1',
        JSON.stringify({suggestions: [], dismissed: 'corrupt'}));
    expect((await createBackup()).segmentDiscovery).toBeNull();
});

test('the restore file cap never refuses a backup the app can export', () => {
    // Worst case: every allowed activity recording plus the packed activity-data budget,
    // base64-expanded. If a bound or the cap changes so this fails, they have drifted apart.
    const largestExportBytes = Math.ceil((250 * 1024 * 1024 + 100 * 1024 * 1024) * 4 / 3);
    expect(MAX_BACKUP_FILE_BYTES).toBeGreaterThan(largestExportBytes);
});

test('invalid detected-segment state is rejected during restore', async () => {
    const backup = await createBackup();
    backup.segmentDiscovery = {suggestions: 'nope'};
    await expect(restoreBackup(backup)).rejects.toThrow('Invalid local backup');
    backup.segmentDiscovery = {suggestions: [], dismissed: ['ok', 5]};
    await expect(restoreBackup(backup)).rejects.toThrow('Invalid local backup');
});

test('invalid backups fail before changing stored data', async () => {
    await transaction(tx => tx.objectStore('workouts').put(workout));
    const backup = await createBackup();
    await expect(restoreBackup({...backup, settings: {arbitrary: 'value'}})).rejects.toThrow('Invalid local backup');
    await expect(restoreBackup({...backup, activities: [{id: 'broken', blob: '!'}]})).rejects.toThrow('Invalid activity');
    expect((await createBackup()).workouts).toEqual([workout]);
});

test('rejects invalid base64, non-object metadata and excessive record counts', async () => {
    const backup = await createBackup();
    await expect(restoreBackup({...backup, activities: [{id: 'a', summary: {id: 'a'}, blob: '!!!!'}]}))
        .rejects.toThrow('Invalid activity data');
    await expect(restoreBackup({...backup, workouts: [{id: 'w', meta: [], intervals: []}]}))
        .rejects.toThrow('Invalid local backup');
    await expect(restoreBackup({...backup, workouts: Array.from({length: 10001}, () => null)}))
        .rejects.toThrow('Invalid local backup');
});

test('calendar backups retain referenced built-in workout IDs across devices', async () => {
    localStorage.setItem('training-calendar', JSON.stringify(calendar));
    const backup = await createBackup([workout, {...workout, id: 'unused-built-in'}]);
    expect(backup.workouts).toEqual([workout]);
    await restoreBackup(backup);
    expect((await createBackup()).workouts).toEqual([workout]);
});

test('a failed restore transaction does not partially merge workouts', async () => {
    const backup = await createBackup();
    backup.workouts = [workout, {...workout, id: {invalid: 'indexedDB key'}}];
    await expect(restoreBackup(backup)).rejects.toThrow();
    expect((await createBackup()).workouts).toEqual([]);
});

test('restore reports partial completion when localStorage fails after file data commits', async () => {
    const backup = await createBackup();
    backup.workouts = [workout];
    backup.calendar = calendar;
    backup.settings.ftp = '260';
    const prepared = prepareBackupRestore(backup);
    const setStored = localStorage.setItem.bind(localStorage);
    const setItem = jest.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
        if(key === 'training-calendar') throw new Error('Storage blocked');
        return setStored(key, value);
    });

    await expect(commitBackupRestore(prepared)).rejects.toMatchObject({
        message: expect.stringContaining('could not be restored completely'),
        restoreReport: expect.objectContaining({
            workoutCount: 1,
            settingsRestored: true,
            calendarRestored: false,
            plannedRestored: false,
        }),
    });
    expect((await createBackup()).workouts).toEqual([workout]);
    expect(localStorage.getItem('ftp')).toBe('260');
    setItem.mockRestore();
});

test('backup restore can be prepared and committed as separate stages', async () => {
    const backup = await createBackup();
    backup.workouts = [workout];
    backup.activities = [];
    const prepared = prepareBackupRestore(backup);
    expect(prepared.workouts).toEqual([workout]);
    const report = await commitBackupRestore(prepared);
    expect(report).toMatchObject({
        version: 2,
        workoutCount: 1,
        activityCount: 0,
        settingsRestored: true,
        calendarRestored: true,
        activityDataRestored: true,
        coachingRestored: true,
    });
});

test('backup restore rejects malformed nested coaching state', async () => {
    const backup = await createBackup();
    expect(() => prepareBackupRestore({...backup, coaching: {...backup.coaching, profile: []}}))
        .toThrow('Invalid coaching profile');
    expect(() => prepareBackupRestore({...backup, coaching: {...backup.coaching, plan: []}}))
        .toThrow('Invalid coaching plan');
    expect(() => prepareBackupRestore({...backup, coaching: {
        ...backup.coaching, plan: {workouts: []}, revisions: [],
    }})).toThrow('Invalid coaching plan');
    expect(() => prepareBackupRestore({...backup, coaching: {
        ...backup.coaching, revisions: [{workouts: [], weeks: []}],
    }})).toThrow('Invalid coaching plan history');
});

test('backs up independent running pace and restores it without a Coach profile', async () => {
    let storage = await openCoachingStorage(indexedDB);
    let service = new CoachingService(storage);
    await service.setThresholdPace(300, 'declared');
    storage.close();
    const backup = await createBackup();
    expect(backup.coaching.profile).toBeNull();
    expect(backup.coaching.runningThresholdPace.pace).toBe(300);
    expect(() => prepareBackupRestore({...backup, coaching: {...backup.coaching,
        runningThresholdPace: {pace: 1, source: 'declared'}}})).toThrow(/Invalid saved running threshold pace/);

    storage = await openCoachingStorage(indexedDB);
    service = new CoachingService(storage);
    await service.setThresholdPace(320, 'declared');
    storage.close();
    await restoreBackup({...backup, version: 1});
    expect((await createBackup()).coaching.runningThresholdPace.pace).toBe(320);
    await restoreBackup(backup);
    expect((await createBackup()).coaching.runningThresholdPace.pace).toBe(300);
});

test('restoring an older Coach backup retains its running pace', async () => {
    const storage = await openCoachingStorage(indexedDB);
    const service = new CoachingService(storage);
    await service.configure({...profile, sport: 'running', thresholdPace: 300,
        thresholdPaceSource: 'declared'}, {...goal, type: 'run_10k'});
    storage.close();
    const backup = await createBackup();
    delete backup.coaching.runningThresholdPace;
    await restoreBackup(backup);
    expect((await createBackup()).coaching.runningThresholdPace).toMatchObject({
        pace: 300, source: 'declared',
    });
});

test('local backup restores coaching plans and history without including the Intervals API key', async () => {
    const storage = await openCoachingStorage(indexedDB);
    const coach = new CoachingService(storage);
    await coach.configure(profile, goal);
    await coach.generate('2026-01-01');
    localStorage.setItem('too-many-watts-intervals-v1', JSON.stringify({apiKey: 'private-key'}));
    const backup = await createBackup();
    expect(backup.version).toBe(2);
    expect(backup.coaching.plan).not.toBeNull();
    expect(Array.isArray(backup.microcycleAudit)).toBe(true);
    expect(JSON.stringify(backup)).not.toContain('private-key');
    await storage.setItem('too-many-watts-coaching-v1', null);
    storage.close();
    await restoreBackup(backup);
    expect((await createBackup()).coaching).toEqual(backup.coaching);
    await expect(restoreBackup({...backup, coaching: {version: -1}})).rejects.toThrow('corrupt coaching storage');
    expect((await createBackup()).coaching).toEqual(backup.coaching);
});
