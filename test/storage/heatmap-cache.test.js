/*
 * Exercises the route-heatmap cache (src/storage/heatmap-cache.js): rebuild from the
 * activity-data store when no persisted cache exists, incremental updates through
 * putActivityData, eviction, debounced persistence across "reloads", and the fallbacks for
 * corrupt, outdated or unwritable cache documents. fake-indexeddb backs the real store.
 */

/**
 * @jest-environment jsdom
 */

import indexedDB from 'fake-indexeddb';
import { serialize, deserialize } from 'node:v8';
import { idb } from '../../src/storage/idb.js';
import { accountStorage, setAccountScope } from '../../src/storage/account.js';
import { ACTIVITY_DATA_STORE, encodeActivityData, putActivityData, evictActivityData,
         getAllActivityData } from '../../src/storage/activity-data.js';
import { HEATMAP_CACHE_KEY, routeHeatmapRecords, heatmapCacheAdd, heatmapCacheRemove,
         heatmapCacheReset, flushHeatmapCache } from '../../src/storage/heatmap-cache.js';

window.indexedDB = indexedDB;
if(!globalThis.structuredClone) {
    globalThis.structuredClone = value => deserialize(serialize(value));
}

const signatureA = {checksum: 'a', cellCount: 2, cells: [11, 12], waypoints: [0, 1]};
const signatureB = {checksum: 'b', cellCount: 2, cells: [12, 13], waypoints: [0, 1]};

const recordA = () => encodeActivityData({id: 'act-a', streams: {time: [0, 1]}, signature: signatureA});
const recordB = () => encodeActivityData({id: 'act-b', streams: {time: [0, 1]}, signature: signatureB});
const noSignature = () => encodeActivityData({id: 'act-c', streams: {time: [0, 1]}});

// Seed the store directly, bypassing the cache, to exercise the rebuild path.
async function seedStore(...records) {
    for(const record of records) await idb.putChecked(ACTIVITY_DATA_STORE, record);
}

const persistedIds = () => Object.keys(JSON.parse(accountStorage.getItem(HEATMAP_CACHE_KEY)).records);

beforeAll(async () => {
    await idb.start('heatmap-cache-test', 4, ['session', 'workouts', 'activity']);
});

beforeEach(async () => {
    heatmapCacheReset();
    window.localStorage.clear();
    setAccountScope(null);
    await evictActivityData(0); // empty the store (and the cache) between tests
    jest.useRealTimers();
});

afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
});

test('rebuilds from the activity-data store when no persisted cache exists', async () => {
    await seedStore(recordA(), recordB(), noSignature());
    const records = await routeHeatmapRecords();
    expect(records).toHaveLength(2); // the record without a signature is skipped
    expect(records.find(r => r.id === 'act-a').signature.cells).toEqual([11, 12]);
    // The rebuild is persisted for the next visit.
    expect(persistedIds().sort()).toEqual(['act-a', 'act-b']);
});

test('putActivityData updates the cache incrementally so page visits never re-read the store', async () => {
    await putActivityData(recordA());
    await putActivityData(recordB());
    flushHeatmapCache();
    expect(persistedIds().sort()).toEqual(['act-a', 'act-b']);
    // Simulate a reload: memory is gone, the persisted document remains, the store is emptied.
    heatmapCacheReset();
    accountStorage.setItem(HEATMAP_CACHE_KEY, JSON.stringify({
        version: 1, records: {['act-a']: [11, 12], ['act-b']: [12, 13]},
    }));
    await evictActivityData(0);
    const records = await routeHeatmapRecords();
    expect(records.map(r => r.id).sort()).toEqual(['act-a', 'act-b']);
    expect(records.find(r => r.id === 'act-b').signature.cells).toEqual([12, 13]);
});

test('a re-sync without a route removes the stale cells', async () => {
    await putActivityData(recordA());
    // Same activity re-synced without GPS data: no signature, so no heatmap cells may remain.
    await putActivityData(encodeActivityData({id: 'act-a', streams: {time: [0]}}));
    flushHeatmapCache();
    expect(await routeHeatmapRecords()).toEqual([]);
    expect(persistedIds()).toEqual([]);
});

test('eviction drops the evicted records from the cache', async () => {
    await putActivityData(recordA());
    await putActivityData(recordB());
    flushHeatmapCache();
    const evicted = await evictActivityData(0); // budget 0 evicts everything
    expect(evicted).toBe(2);
    expect(await routeHeatmapRecords()).toEqual([]);
    flushHeatmapCache(); // the removal persists on the debounce; flush it now
    expect(persistedIds()).toEqual([]);
});

test('heatmapCacheRemove only schedules a write when the id was cached', async () => {
    await putActivityData(recordA());
    flushHeatmapCache(); // drop the pending real debounce timer before faking time
    const setSpy = jest.spyOn(accountStorage, 'setItem');
    jest.useFakeTimers();
    heatmapCacheRemove('act-a');
    heatmapCacheRemove('never-cached');
    jest.advanceTimersByTime(1000);
    expect(setSpy).toHaveBeenCalledTimes(1);
    expect(await routeHeatmapRecords()).toEqual([]);
});

test('persistence is debounced across a burst of adds and flushed on demand', async () => {
    await putActivityData(recordA());
    flushHeatmapCache(); // drop the pending real debounce timer before faking time
    const setSpy = jest.spyOn(accountStorage, 'setItem');
    jest.useFakeTimers();
    await heatmapCacheAdd('act-x', [1, 2]);
    await heatmapCacheAdd('act-y', [3]);
    await heatmapCacheAdd('act-z', [4]);
    expect(setSpy).not.toHaveBeenCalled(); // debounced, not one write per add
    jest.advanceTimersByTime(1000);
    expect(setSpy).toHaveBeenCalledTimes(1);
    expect(persistedIds().sort()).toEqual(['act-a', 'act-x', 'act-y', 'act-z']);
});

test('a corrupt or outdated cache document is rebuilt from the store', async () => {
    await seedStore(recordA());
    accountStorage.setItem(HEATMAP_CACHE_KEY, '{not json');
    let records = await routeHeatmapRecords();
    expect(records.map(r => r.id)).toEqual(['act-a']);
    heatmapCacheReset();
    accountStorage.setItem(HEATMAP_CACHE_KEY, JSON.stringify({version: 99, records: {stale: [1]}}));
    records = await routeHeatmapRecords();
    expect(records.map(r => r.id)).toEqual(['act-a']);
    // malformed cell values also force a rebuild
    heatmapCacheReset();
    accountStorage.setItem(HEATMAP_CACHE_KEY, JSON.stringify({version: 1, records: {bad: [1.5]}}));
    records = await routeHeatmapRecords();
    expect(records.map(r => r.id)).toEqual(['act-a']);
});

test('an unwritable localStorage keeps the in-memory cache working', async () => {
    jest.spyOn(accountStorage, 'setItem').mockImplementation(() => {
        throw new DOMException('quota', 'QuotaExceededError');
    });
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    await putActivityData(recordA());
    flushHeatmapCache();
    expect(warn).toHaveBeenCalled();
    expect((await routeHeatmapRecords()).map(r => r.id)).toEqual(['act-a']);
});

test('heatmapCacheReset clears memory and storage', async () => {
    await putActivityData(recordA());
    flushHeatmapCache();
    heatmapCacheReset();
    expect(accountStorage.getItem(HEATMAP_CACHE_KEY)).toBeNull();
    // With the store emptied too, the next read sees an empty heatmap, never stale cells.
    await evictActivityData(0);
    expect(await routeHeatmapRecords()).toEqual([]);
    expect(await getAllActivityData()).toEqual([]);
});
