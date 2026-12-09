/** @jest-environment jsdom */

import indexedDB from 'fake-indexeddb';
import { db } from '../../src/db.js';
import { xf } from '../../src/functions.js';
import { models } from '../../src/models/models.js';
import { idb } from '../../src/storage/idb.js';
import { MAIN_DB_VERSION } from '../../src/storage/migrations.js';
import { coachingService } from '../../src/coaching/service.js';
import { syncRecordedRides } from '../../src/storage/ride-sync.js';

jest.mock('../../src/coaching/service.js', () => ({
    initializeCoaching: jest.fn(),
    coachingService: jest.fn(),
}));
jest.mock('../../src/storage/ride-sync.js', () => ({
    syncRecordedRides: jest.fn(),
}));

window.indexedDB = indexedDB;
let database;

const nextEvent = name => new Promise(resolve => {
    const listener = event => {
        window.removeEventListener(name, listener);
        resolve(event.detail.data);
    };
    window.addEventListener(name, listener);
});

beforeAll(async () => {
    database = await idb.open('store', MAIN_DB_VERSION, ['session', 'workouts', 'activity']);
});

afterAll(() => database.close());

beforeEach(async () => {
    models.activity.pendingRecording = null;
    await Promise.all([
        idb.putChecked('session', {id: 0, elapsed: 0}),
        idb.removeManyChecked('activity', (await idb.getAllChecked('activity')).map(record => record.id)),
    ]);
    Object.assign(db, {
        activity: [],
        elapsed: 75,
        lapTime: 75,
        records: [
            {timestamp: 1000, power: 120, powerValid: true, heart_rate: 140,
                heartRateValid: true, cadence: 85},
            {timestamp: 2000, power: 140, powerValid: true, heart_rate: 141,
                heartRateValid: true, cadence: 86},
        ],
        events: [],
        laps: [],
        lap: [],
        ftp: 250,
        powerAvg: 130,
        heartRateAvg: 141,
        heartRateMax: 141,
        cadenceAvg: 86,
        distance: 0,
        workout: {meta: {name: 'Recovery contract'}},
    });
    syncRecordedRides.mockResolvedValue({synced: 1, planReviewRequired: true});
    coachingService.mockReturnValue({syncPending: false, advance: jest.fn().mockResolvedValue()});
    jest.spyOn(models.activity, 'encode').mockReturnValue(new Uint8Array([0x0e, 0x10, 0x00]));
});

afterEach(() => {
    jest.restoreAllMocks();
});

test('duplicate stop events save and hand off one recording, clear recovery and reset only after commit', async () => {
    const saved = nextEvent('activity:save:success');
    const original = models.activity.createFromCurrent.bind(models.activity);
    let release;
    const blocked = new Promise(resolve => { release = resolve; });
    const create = jest.spyOn(models.activity, 'createFromCurrent').mockImplementation(async liveDb => {
        await blocked;
        return original(liveDb);
    });

    xf.dispatch('watch:stopped', {discard: false});
    xf.dispatch('watch:stopped', {discard: false});

    expect(create).toHaveBeenCalledTimes(1);
    expect(db.elapsed).toBe(75);
    release();
    const ride = await saved;

    expect(syncRecordedRides).toHaveBeenCalledTimes(1);
    expect(db.elapsed).toBe(0);
    expect(models.activity.pendingRecording).toBeNull();
    expect(await idb.getAllChecked('activity')).toEqual([
        expect.objectContaining({id: ride.id, pendingSync: true}),
    ]);
    expect(await idb.getChecked('session', 0)).toMatchObject({id: 0, elapsed: 0});
});

test('a failed atomic save retains the complete retry and only resets after a successful retry', async () => {
    await idb.putChecked('session', {id: 0, elapsed: 75});
    const ride = {
        id: 'retry-ride',
        blob: new Blob([Uint8Array.of(1, 2, 3)]),
        summary: {id: 'retry-ride', timestamp: 1000, duration: 75, pendingSync: true},
        ride: {id: 'retry-ride', duration: 75},
        pendingSync: true,
    };
    models.activity.pendingRecording = ride;
    const failed = nextEvent('activity:save:fail');
    const retry = jest.spyOn(models.activity, 'retrySave')
        .mockRejectedValueOnce(new Error('Quota exceeded'));

    xf.dispatch('watch:stopped', {discard: false});
    await failed;

    expect(models.activity.pendingRecording).toMatchObject({
        ride: {duration: 75},
        summary: {duration: 75, pendingSync: true},
    });
    expect(db.elapsed).toBe(75);
    expect(await idb.getAllChecked('activity')).toEqual([]);
    expect(await idb.getChecked('session', 0)).toMatchObject({elapsed: 75});

    await new Promise(resolve => setTimeout(resolve, 0));
    const saved = nextEvent('activity:save:success');
    retry.mockRestore();
    xf.dispatch('ui:activity:retry-save');
    await saved;

    expect(db.elapsed).toBe(0);
    expect(await idb.getAllChecked('activity')).toHaveLength(1);
    expect(await idb.getChecked('session', 0)).toMatchObject({elapsed: 0});
});
