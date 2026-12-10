/*
 * Exercises the activity-data store against fake-indexeddb: packing round-trips with null
 * sentinels, record size caps, oldest-first eviction under the total budget, and the version-4
 * migration that creates the store. No real browser storage is touched.
 */

/**
 * @jest-environment jsdom
 */

import indexedDB from 'fake-indexeddb';
import { serialize, deserialize } from 'node:v8';
import { idb } from '../../src/storage/idb.js';
import { mainDatabaseMigrations } from '../../src/storage/migrations.js';
import { ACTIVITY_DATA_FORMAT_VERSION, ACTIVITY_DATA_STORE, MAX_RECORD_BYTES, TOTAL_BUDGET_BYTES,
         packTypedArray, unpackTypedArray, encodeActivityData, decodeActivityData,
         getActivityData, getAllActivityData, putActivityData, evictActivityData } from '../../src/storage/activity-data.js';
import { powerBestEffort } from '../../src/storage/activity-data-codec.js';

window.indexedDB = indexedDB;
if(!globalThis.structuredClone) {
    globalThis.structuredClone = value => deserialize(serialize(value));
}

const streams = {
    time: [0, 1, null, 3],
    watts: [200, null, 250, 3000],
    heartrate: [120, 200, 130, null],
    cadence: [90, 0, null, 95],
};
const latlngs = [[52.37, 4.89], [52.371, 4.891], null, [52.372, 4.892]];
const signature = {checksum: 'abc12345', cellCount: 12, cells: [5, 9, 12, 77], waypoints: [1, 2, 3, 4]};

beforeAll(async () => {
    await idb.start('activity-data-test', 4, ['session', 'workouts', 'activity']);
});

test('version-4 migration creates the activity-data store', () => {
    const migration = mainDatabaseMigrations.find(entry => entry.version === 4);
    expect(migration?.name).toBe('add-activity-data-store');
    return idb.getAllChecked(ACTIVITY_DATA_STORE).then(records => expect(records).toEqual([]));
});

test('typed-array packing round-trips through base64', () => {
    const values = Int32Array.from([-1_800_000_000, -5, 0, 900_000_000, 2_147_483_647]);
    expect([...unpackTypedArray(packTypedArray(values), Int32Array)]).toEqual([...values]);
});

test('encoded records cache the 20-minute power effort and legacy records derive it once', () => {
    const watts = new Array(1201).fill(250);
    watts[1200] = 300;
    const record = encodeActivityData({id: 'ftp-cache', streams: {watts}});
    expect(record.powerBestEffort).toEqual({seconds: 1200, watts: 250 + 50 / 1200});
    expect(powerBestEffort(record)).toBe(record.powerBestEffort.watts);

    delete record.powerBestEffort;
    expect(powerBestEffort(record)).toBeCloseTo(250 + 50 / 1200);
    expect(powerBestEffort(record)).toBeCloseTo(250 + 50 / 1200);
});

test('encode/decode round-trips streams with null sentinels and the route', () => {
    const record = encodeActivityData({id: 'intervals:1', externalId: '1', analyzed: 7,
        start: '2026-11-19T07:00:00Z',
        day: '2026-11-19', sport: 'cycling', indoor: false, timeZone: 'Europe/Brussels',
        streams: {...streams, altitude: [5, 6, 7, 8], velocity_smooth: [2.1, null, 2.3, 2.4]},
        altitudeSource: 'intervals-altitude',
        advertisedStreamTypes: ['altitude', 'velocity_smooth'], unavailableResources: ['gpx'],
        route: {latlngs}, signature});
    expect(record.formatVersion).toBe(ACTIVITY_DATA_FORMAT_VERSION);
    expect(record.bytes).toBeGreaterThan(0);
    expect(record.bytes).toBeLessThanOrEqual(MAX_RECORD_BYTES);
    expect(record.route.count).toBe(3); // null point dropped
    const decoded = decodeActivityData(record);
    expect(decoded.streams.watts).toEqual([200, null, 250, 3000]);
    expect(decoded.streams.heartrate).toEqual([120, 200, 130, null]);
    expect(decoded.streams.cadence).toEqual([90, 0, null, 95]);
    expect(decoded.streams.time).toEqual([0, 1, null, 3]);
    expect(decoded.streams.altitude).toEqual([5, 6, 7, 8]);
    expect(decoded.streams.velocity_smooth[1]).toBeNull();
    expect(decoded.altitudeSource).toBe('intervals-altitude');
    expect(decoded.unavailableResources).toEqual(['gpx']);
    expect(decoded.map.latlngs[0][0]).toBeCloseTo(52.37, 6);
    expect(decoded.map.latlngs[2][1]).toBeCloseTo(4.892, 6);
    expect(decoded.signature).toEqual(signature);
    expect(decoded).toMatchObject({day: '2026-11-19', sport: 'cycling',
        indoor: false, timeZone: 'Europe/Brussels',
        start: '2026-11-19T07:00:00Z'});
});

test('encode rejects invalid or oversized data instead of storing it', () => {
    expect(() => encodeActivityData({id: 'x', streams: {watts: [Number.NaN]}})).toThrow();
    expect(() => encodeActivityData({id: 'x', route: {latlngs: [[91, 0]]}})).toThrow();
    expect(() => encodeActivityData({id: 'x', route: {latlngs: [[52.3, 999]]}})).toThrow();
    expect(() => encodeActivityData({})).toThrow();
    const huge = new Array(200_001).fill(1);
    expect(() => encodeActivityData({id: 'x', streams: {watts: huge}})).toThrow();
});

test('route source indexes survive codec striding for effort timing', () => {
    const points = Array.from({length: 12}, (_, index) => [52, 4 + index * 0.001]);
    const indexes = Array.from({length: 12}, (_, index) => index * 3);
    const decoded = decodeActivityData(encodeActivityData({
        id: 'sparse-route',
        route: {latlngs: points, indexes},
    }));
    expect(decoded.map.indexes).toEqual(indexes);

    const legacy = encodeActivityData({
        id: 'legacy-sparse-route',
        streams: {time: [0, 1, 2, 3]},
        route: {latlngs: points.slice(0, 3)},
    });
    delete legacy.route.indexes;
    expect(decodeActivityData(legacy).map.indexes).toBeNull();
});

test('put/get round-trip and eviction removes oldest records first under the budget', async () => {
    await idb.clear(ACTIVITY_DATA_STORE);
    const make = (id, start, bytes) => ({id, start, bytes, streams: {}});
    await putActivityData(make('intervals:old', '2026-01-01T00:00:00Z', 1000));
    await putActivityData(make('intervals:mid', '2026-03-01T00:00:00Z', 1000));
    await putActivityData(make('intervals:new', '2026-06-01T00:00:00Z', 2000));
    expect((await getActivityData('intervals:old'))?.bytes).toBe(1000);
    expect((await getAllActivityData()).map(record => record.id).sort())
        .toEqual(['intervals:mid', 'intervals:new', 'intervals:old']);
    // Under the real budget nothing is evicted.
    expect(await evictActivityData()).toBe(0);
    // A 2500-byte budget forces out the two oldest records, newest stays.
    expect(await evictActivityData(2500)).toBe(2);
    expect((await getAllActivityData()).map(record => record.id)).toEqual(['intervals:new']);
    expect(TOTAL_BUDGET_BYTES).toBeGreaterThan(MAX_RECORD_BYTES);
    expect(await getActivityData('missing')).toBeNull();
    await idb.clear(ACTIVITY_DATA_STORE);
});

test('provider eviction never removes retained local climb data', async () => {
    await idb.clear(ACTIVITY_DATA_STORE);
    await putActivityData({id: 'local', start: '2026-01-01T00:00:00Z',
        retained: true, bytes: 900, streams: {}}, {evict: false});
    await putActivityData({id: 'provider', start: '2026-02-01T00:00:00Z',
        bytes: 900, streams: {}}, {evict: false});
    expect(await evictActivityData(1000)).toBe(1);
    expect((await getAllActivityData()).map(record => record.id)).toEqual(['local']);

    await expect(putActivityData({id: 'local-2',
        start: '2026-03-01T00:00:00Z', retained: true,
        bytes: 900, streams: {}}, {evict: false, budgetBytes: 1000}))
        .rejects.toThrow('storage budget');
    expect((await getAllActivityData()).map(record => record.id)).toEqual(['local']);
});

test('bulk writes can defer one eviction pass until the import batch completes', async () => {
    await idb.clear(ACTIVITY_DATA_STORE);
    const chunk = 60 * 1024 * 1024;
    await putActivityData({id: 'intervals:bulk-old', start: '2026-01-01T00:00:00Z',
        bytes: chunk, streams: {}}, {evict: false});
    await putActivityData({id: 'intervals:bulk-new', start: '2026-02-01T00:00:00Z',
        bytes: chunk, streams: {}}, {evict: false});
    expect((await getAllActivityData()).map(record => record.id).sort())
        .toEqual(['intervals:bulk-new', 'intervals:bulk-old']);
    expect(await evictActivityData()).toBe(1);
    expect((await getAllActivityData()).map(record => record.id)).toEqual(['intervals:bulk-new']);
    await idb.clear(ACTIVITY_DATA_STORE);
});
