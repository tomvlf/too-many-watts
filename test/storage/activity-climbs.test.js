/** @jest-environment jsdom */
import indexedDB from 'fake-indexeddb';
import {serialize, deserialize} from 'node:v8';
import {idb} from '../../src/storage/idb.js';
import {MAIN_DB_VERSION} from '../../src/storage/migrations.js';
import {encodeActivityData, putActivityData} from '../../src/storage/activity-data.js';
import {getActivityClimbs, ACTIVITY_CLIMBS_STORE} from '../../src/storage/activity-climbs.js';
import {getAllSegments, putSegment} from '../../src/storage/segments.js';
import {scanImportedClimbRoutes, setAutomaticSegmentDiscovery}
    from '../../src/storage/segment-discovery.js';
import * as scan from '../../src/analysis/climb-scan.js';

jest.mock('../../src/storage/idb.js', () => {
    const actual = jest.requireActual('../../src/storage/idb.js');
    return {...actual, idb: {...actual.idb,
        putManyChecked: jest.fn(actual.idb.putManyChecked)}};
});
window.indexedDB = indexedDB;
globalThis.structuredClone ??= value => deserialize(serialize(value));

const activity = (id = 'a', offset = 0) => ({
    id, day: '2026-11-01', sport: 'cycling', indoor: false,
    altitudeSource: 'gpx-altitude',
    latlngs: Array.from({length: 80}, (_, index) => [52 + offset, 4 + index * 0.0004]),
    routeAltitudes: Array.from({length: 80}, (_, index) => 100 + index * 1.5),
});

beforeAll(async () => {
    await idb.start('activity-climbs-test', MAIN_DB_VERSION, ['session', 'workouts', 'activity']);
});
beforeEach(async () => {
    jest.clearAllMocks();
    localStorage.clear();
    for(const name of ['segments', 'activity-data', 'segment-efforts', ACTIVITY_CLIMBS_STORE]) {
        await idb.clear(name);
    }
});
afterEach(() => jest.restoreAllMocks());

test('per-activity cache persists stats and links without redetecting unchanged routes', async () => {
    const detector = jest.spyOn(scan, 'scanClimbsBatch');
    await scanImportedClimbRoutes([activity()]);
    const first = await getActivityClimbs('a');
    const [segment] = await getAllSegments();
    expect(first).toMatchObject({status: 'analyzed', linked: true});
    expect(first.candidates[0]).toMatchObject({
        segmentId: segment.id, stats: {fiets: expect.any(Number)},
    });
    expect(first.candidates[0].stats.windows[100].gradePct).toBeGreaterThan(0);
    expect(first.candidates[0].stats.windows[1000].endMeters).toBeGreaterThan(1000);
    expect(first.candidates[0].points.length).toBe(first.candidates[0].altitude.length);
    expect(segment.activityIds).toEqual(['a']);
    const writes = jest.spyOn(idb, 'putManyChecked');
    writes.mockClear();
    await scanImportedClimbRoutes([activity()]);
    expect(detector).toHaveBeenCalledTimes(1);
    expect(writes).not.toHaveBeenCalled();
    expect(await getActivityClimbs('a')).toEqual(first);
});

test('new GPS-offset evidence links to the same canonical climb and survives route eviction', async () => {
    await scanImportedClimbRoutes([activity('a'), activity('b', 0.00001)]);
    const [segment] = await getAllSegments();
    expect(segment.activityIds).toEqual(['a', 'b']);
    expect((await getActivityClimbs('b')).candidates[0].segmentId).toBe(segment.id);
    await idb.clear('activity-data');
    expect((await getActivityClimbs('a')).candidates[0].segmentId).toBe(segment.id);
});

test('altitude changes invalidate cache and remove stale climb evidence', async () => {
    await scanImportedClimbRoutes([activity('a'), activity('b')]);
    const before = await getActivityClimbs('a');
    const flat = {...activity(), routeAltitudes: Array(80).fill(100)};
    await scanImportedClimbRoutes([flat]);
    const after = await getActivityClimbs('a');
    expect(after.inputFingerprint).not.toBe(before.inputFingerprint);
    expect(after).toMatchObject({status: 'analyzed', linked: true, candidates: []});
    const [segment] = await getAllSegments();
    expect(segment.activityIds).toEqual(['b']);
    expect(segment.evidenceCount).toBe(1);
});

test('unavailable altitude is distinct from an analyzed flat activity', async () => {
    await scanImportedClimbRoutes([{...activity(), routeAltitudes: null}]);
    expect(await getActivityClimbs('a')).toMatchObject({status: 'unavailable', candidates: []});
});

test('changing an activity day refreshes canonical evidence without keeping its old day', async () => {
    await scanImportedClimbRoutes([activity('a'), activity('b')]);
    await scanImportedClimbRoutes([{...activity('a'), day: '2026-11-02'}]);
    let [segment] = await getAllSegments();
    expect(segment.activityIds).toEqual(['a', 'b']);
    expect(segment.activityDays.sort()).toEqual(['2026-11-01', '2026-11-02']);
    await scanImportedClimbRoutes([{...activity('b'), day: '2026-11-02'}]);
    [segment] = await getAllSegments();
    expect(segment.activityDays).toEqual(['2026-11-02']);
    expect(segment.evidenceDays).toBe(1);
});

test('activity writes analyze before resolving and reuse the existing effort ledger', async () => {
    const ride = activity();
    await putActivityData(encodeActivityData({
        id: ride.id, day: ride.day, sport: ride.sport, indoor: false,
        altitudeSource: ride.altitudeSource,
        route: {latlngs: ride.latlngs, altitudes: ride.routeAltitudes},
        streams: {time: ride.latlngs.map((_, index) => index)},
    }));
    const cache = await getActivityClimbs('a');
    expect(cache).toMatchObject({linked: true, status: 'analyzed'});
    const ledger = await idb.getAllChecked('segment-efforts');
    expect(ledger.some(record => record.id === cache.candidates[0].segmentId)).toBe(true);
});

test('disabled automatic discovery caches analysis without creating segments', async () => {
    setAutomaticSegmentDiscovery(false);
    const ride = activity();
    await putActivityData(encodeActivityData({
        id: ride.id, sport: ride.sport, indoor: false,
        route: {latlngs: ride.latlngs, altitudes: ride.routeAltitudes},
    }));
    expect(await getActivityClimbs('a')).toMatchObject({status: 'analyzed', linked: false});
    expect(await getAllSegments()).toEqual([]);
});

test.each([new Error('Transaction failed'),
    new DOMException('Storage quota exhausted', 'QuotaExceededError')])(
    'failed atomic segment/link commit (%s) leaves a retryable candidate rather than a dangling link', async error => {
        const write = jest.spyOn(idb, 'putManyChecked');
        write.mockRejectedValueOnce(error);
        await expect(scanImportedClimbRoutes([activity()])).rejects.toThrow(error.message);
        expect(await getAllSegments()).toEqual([]);
        expect(await getActivityClimbs('a')).toMatchObject({linked: false,
            candidates: [{segmentId: null}]});
        await scanImportedClimbRoutes([activity()]);
        expect((await getActivityClimbs('a')).candidates[0].segmentId)
            .toBe((await getAllSegments())[0].id);
    });

test('full discovery reports quota-skipped links and remains retryable without redetecting', async () => {
    const ride = activity();
    await idb.putChecked('activity-data', encodeActivityData({
        id: ride.id, day: ride.day, sport: ride.sport, indoor: false,
        altitudeSource: ride.altitudeSource,
        route: {latlngs: ride.latlngs, altitudes: ride.routeAltitudes},
    }));
    const detector = jest.spyOn(scan, 'scanClimbsBatch');
    idb.putManyChecked.mockRejectedValueOnce(
        new DOMException('Storage quota exhausted', 'QuotaExceededError'));
    const {runAutomaticSegmentDiscovery, segmentDiscoveryIsCurrent} =
        await import('../../src/storage/segment-discovery.js');
    expect(await runAutomaticSegmentDiscovery([ride])).toMatchObject({storageSkipped: 1});
    expect(segmentDiscoveryIsCurrent()).toBe(false);
    expect((await getActivityClimbs('a')).linked).toBe(false);
    await runAutomaticSegmentDiscovery([ride]);
    expect(segmentDiscoveryIsCurrent()).toBe(true);
    expect((await getActivityClimbs('a')).linked).toBe(true);
    expect(detector).toHaveBeenCalledTimes(1);
});

test('manual climbs and disabled canonical segments retain user-owned state', async () => {
    const ride = activity();
    await putSegment({id: 'manual', name: 'Manual', latlngs: ride.latlngs, source: 'manual'});
    await putSegment({id: 'canonical', name: 'My hill', latlngs: ride.latlngs,
        sport: 'cycling', classification: 'climb', source: 'auto', enabled: false});
    await scanImportedClimbRoutes([ride]);
    expect((await getActivityClimbs('a')).candidates[0].segmentId).toBe('canonical');
    expect(await getAllSegments()).toEqual(expect.arrayContaining([
        expect.objectContaining({id: 'manual', name: 'Manual', source: 'manual'}),
        expect.objectContaining({id: 'canonical', name: 'My hill', enabled: false}),
    ]));
});

test('legacy route backfill detects once and subsequent discovery reads cached links', async () => {
    const ride = activity();
    await idb.putChecked('activity-data', encodeActivityData({
        id: ride.id, day: ride.day, sport: ride.sport, indoor: false,
        altitudeSource: 'intervals-altitude',
        streams: {altitude: ride.routeAltitudes},
        route: {latlngs: ride.latlngs},
    }));
    const detector = jest.spyOn(scan, 'scanClimbsBatch');
    const {runAutomaticSegmentDiscovery} = await import('../../src/storage/segment-discovery.js');
    await runAutomaticSegmentDiscovery([ride]);
    await runAutomaticSegmentDiscovery([ride]);
    expect(detector).toHaveBeenCalledTimes(1);
    expect((await getActivityClimbs('a')).linked).toBe(true);
});
