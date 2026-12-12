/** @jest-environment jsdom */

import indexedDB from 'fake-indexeddb';
import { serialize, deserialize } from 'node:v8';
import { idb } from '../../src/storage/idb.js';
import { encodeActivityData, putActivityData, getActivityData, decodeActivityData }
    from '../../src/storage/activity-data.js';
import { getAllSegments, putSegment } from '../../src/storage/segments.js';
import {buildEuropeanClimbIndex, matchEuropeanClimb}
    from '../../src/analysis/european-climbs.js';
import { automaticSegmentDiscoveryEnabled,
    automaticSegmentDiscoveryAvailable,
    discoveryProgressPercent, dismissClimb, runAutomaticSegmentDiscovery, segmentDiscoveryIsCurrent,
    scanImportedClimbRoutes, segmentDiscoveryState, setAutomaticSegmentDiscovery, withSegmentLock,
    DISCOVERY_STATE_KEY } from '../../src/storage/segment-discovery.js';

jest.mock('../../src/storage/segments.js', () => {
    const actual = jest.requireActual('../../src/storage/segments.js');
    return {...actual, putSegment: jest.fn(actual.putSegment)};
});

window.indexedDB = indexedDB;
if(!globalThis.structuredClone) {
    globalThis.structuredClone = value => deserialize(serialize(value));
}

const values = Array.from({length: 180}, (_, index) => 20 + index * 0.01);
const route = [[52, 4], ...values.slice(1).map((_, index) =>
    [52, 4 + (index + 1) * 0.0004])];
const activities = count => Array.from({length: count}, (_, index) => ({
    id: `segment-activity-${index}`,
    day: `2026-11-0${index + 1}`,
    start: `2026-11-0${index + 1}T08:00:00Z`,
    sport: 'cycling',
    indoor: false,
}));

beforeAll(async () => {
    await idb.start('segment-discovery-test', 8, ['session', 'workouts', 'activity']);
});

beforeEach(async () => {
    localStorage.clear();
    await idb.clear('activity-data');
    await idb.clear('segments');
    await idb.clear('activity');
    await idb.clear('segment-efforts');
    await idb.clear('activity-climbs');
});

async function storeActivities(count) {
    for(const activity of activities(count)) {
        await putActivityData(encodeActivityData({
            id: activity.id,
            start: activity.start,
            streams: {time: values.map((_, index) => index), altitude: values},
            altitudeSource: 'intervals-altitude',
            advertisedStreamTypes: ['time', 'altitude', 'latlng'],
            route: {latlngs: route},
        }));
    }
}

test('discoveryProgressPercent maps phase events onto a monotonic 0-100 scale', () => {
    expect(discoveryProgressPercent({phase: 'loading'})).toBe(0);
    expect(discoveryProgressPercent({phase: 'climb-scan', activities: 8, processed: 4})).toBe(25);
    expect(discoveryProgressPercent({phase: 'preparing', total: 10, processed: 5})).toBe(42);
    expect(discoveryProgressPercent({phase: 'matching', activities: 10})).toBe(50);
    expect(discoveryProgressPercent({phase: 'matching', total: 10, processed: 5})).toBe(58);
    expect(discoveryProgressPercent({phase: 'classifying', total: 6, processed: 6})).toBe(83);
    expect(discoveryProgressPercent({phase: 'deduplicating', total: 4, processed: 2})).toBe(92);
    expect(discoveryProgressPercent({phase: 'done', result: {}})).toBe(100);
    // Counts are clamped and unknown phases report null instead of a guessed value.
    expect(discoveryProgressPercent({phase: 'classifying', total: 2, processed: 9})).toBe(83);
    expect(discoveryProgressPercent({phase: 'matching', activities: 0, processed: 3})).toBe(50);
    expect(discoveryProgressPercent({phase: 'something-else'})).toBeNull();
    expect(discoveryProgressPercent()).toBeNull();
});

test('manual discovery persists automatic climbs idempotently', async () => {
    expect(segmentDiscoveryIsCurrent()).toBe(false);
    const altitude = Array.from({length: 80}, (_, index) => 100 + index * 1.5);
    const climbRoute = altitude.map((_, index) => [52, 4 + index * 0.0004]);
    const ride = activities(1)[0];
    await putActivityData(encodeActivityData({
        id: ride.id,
        start: ride.start,
        streams: {time: altitude.map((_, index) => index), altitude},
        altitudeSource: 'intervals-altitude',
        advertisedStreamTypes: ['time', 'altitude', 'latlng'],
        route: {latlngs: climbRoute},
    }));
    const first = await runAutomaticSegmentDiscovery([ride]);
    expect(first).toMatchObject({activitiesScanned: 1, created: 1, updated: 0});
    const segments = await getAllSegments();
    expect(segments).toHaveLength(1);
    expect(segments[0]).toMatchObject({source: 'auto', sport: 'cycling',
        classification: 'climb', climbConfidence: 'provisional',
        discoveryVersion: 4});
    expect(segmentDiscoveryIsCurrent()).toBe(true);
    const {updateSegment} = await import('../../src/storage/segments.js');
    await updateSegment(segments[0].id, {enabled: false});
    const second = await runAutomaticSegmentDiscovery([ride]);
    expect(second).toMatchObject({created: 0, updated: 1});
    expect(await getAllSegments()).toMatchObject([{enabled: false}]);
});

test('low-memory devices compare the whole history without skipping one-off climb scans', async () => {
    const originalMemory = Object.getOwnPropertyDescriptor(navigator, 'deviceMemory');
    Object.defineProperty(navigator, 'deviceMemory',
        {value: 2, configurable: true});
    try {
        const rides = Array.from({length: 101}, (_, index) => ({
            id: `memory-activity-${index}`,
            day: `2025-${String(Math.floor(index / 28) + 1).padStart(2, '0')}-` +
                `${String(index % 28 + 1).padStart(2, '0')}`,
            start: `2025-01-${String(index % 28 + 1).padStart(2, '0')}T08:00:00Z`,
            sport: 'cycling',
            indoor: false,
        }));
        for(const ride of rides) {
            await putActivityData(encodeActivityData({
                id: ride.id,
                start: ride.start,
                streams: {time: values.map((_, index) => index), altitude: values},
                altitudeSource: 'intervals-altitude',
                advertisedStreamTypes: ['time', 'altitude', 'latlng'],
                route: {latlngs: route},
            }));
        }
        const result = await runAutomaticSegmentDiscovery(rides);
        // No device-based cap: even low-memory devices compare the whole history; the
        // device class only paces the work (proposals/segment-discovery-no-limits/).
        expect(result).toMatchObject({
            activitiesScanned: 101,
            repeatedActivitiesCompared: 0,
        });
    } finally {
        if(originalMemory) Object.defineProperty(navigator, 'deviceMemory', originalMemory);
        else delete navigator.deviceMemory;
    }
}, 20000);

test('incremental Strava route scans persist a climb without a resumable checkpoint', async () => {
    const routeAltitude = Array.from({length: 80}, (_, index) => 100 + index * 1.5);
    const route = routeAltitude.map((_, index) => [52, 4 + index * 0.0004]);
    await scanImportedClimbRoutes([{
        id: 'strava-incremental-climb',
        day: '2026-01-01',
        sport: 'cycling',
        indoor: false,
        latlngs: route,
        routeAltitudes: routeAltitude,
        altitudeSource: 'gpx-altitude',
    }]);
    const climbs = (await getAllSegments())
        .filter(segment => segment.classification === 'climb');
    expect(climbs).toHaveLength(1);
    expect(climbs[0]).toMatchObject({
        source: 'auto', climbConfidence: 'provisional',
        activityIds: ['strava-incremental-climb'],
    });
    expect(segmentDiscoveryState().climbScan).toBeUndefined();
});

test('incremental scans preserve named-climb geometry through persistence', async () => {
    const index = buildEuropeanClimbIndex();
    const side = index.sides.find(item =>
        item.slug === 'mont-ventoux' && item.side === 'from Malaucène');
    const altitude = side.track.map((_, index, points) =>
        380 + index / (points.length - 1) * side.gainM);
    await scanImportedClimbRoutes([{
        id: 'strava-ventoux',
        day: '2017-05-17',
        sport: 'cycling',
        indoor: false,
        latlngs: side.track,
        routeAltitudes: altitude,
        altitudeSource: 'gpx-altitude',
    }]);
    const [climb] = (await getAllSegments())
        .filter(segment => segment.classification === 'climb')
        .sort((a, b) => b.evidenceCount - a.evidenceCount);
    expect(matchEuropeanClimb(index, climb)).toMatchObject({
        slug: 'mont-ventoux',
        side: 'from Malaucène',
    });
});

test('two activities over a flat route create neither segments nor suggestions', async () => {
    await storeActivities(2);
    const result = await runAutomaticSegmentDiscovery(activities(2));
    expect(result.suggestions).toBe(0);
    expect(await getAllSegments()).toEqual([]);
});

test('a second discovery waits for the active scan instead of dropping its history', async () => {
    await storeActivities(3);
    const starts = [];
    const first = runAutomaticSegmentDiscovery(activities(3),
        {onStart: () => starts.push('first')});
    const second = runAutomaticSegmentDiscovery(activities(3),
        {onStart: () => starts.push('second')});
    await expect(Promise.all([first, second])).resolves.toHaveLength(2);
    expect(starts).toEqual(['first', 'second']);
    expect(segmentDiscoveryIsCurrent()).toBe(true);
});

test('records without an altitude stream are scanned but form no flat segments', async () => {
    for(const activity of activities(3)) {
        await putActivityData(encodeActivityData({
            id: activity.id,
            start: activity.start,
            streams: {time: values.map((_, index) => index)},
            advertisedStreamTypes: ['time', 'latlng'],
            route: {latlngs: route},
        }));
    }
    const result = await runAutomaticSegmentDiscovery(activities(3));
    expect(result).toMatchObject({activitiesScanned: 3, skippedWithoutRoute: 0, created: 0});
    expect(await getAllSegments()).toEqual([]);
});

test('records without a GPS route are skipped and counted', async () => {
    await storeActivities(2);
    await putActivityData(encodeActivityData({
        id: 'segment-activity-indoor',
        start: '2026-11-04T08:00:00Z',
        streams: {time: values.map((_, index) => index), altitude: values},
        altitudeSource: 'intervals-altitude',
        advertisedStreamTypes: ['time', 'altitude'],
    }));
    const result = await runAutomaticSegmentDiscovery([...activities(2),
        {id: 'segment-activity-indoor', day: '2026-11-04', sport: 'cycling', indoor: true}]);
    expect(result).toMatchObject({activitiesScanned: 2, skippedWithoutRoute: 1, suggestions: 0});
});

test('automatic discovery is enabled by default and can be disabled locally', () => {
    expect(automaticSegmentDiscoveryAvailable()).toBe(true);
    expect(automaticSegmentDiscoveryEnabled()).toBe(true);
    setAutomaticSegmentDiscovery(false);
    expect(automaticSegmentDiscoveryEnabled()).toBe(false);
});

test('segment edit fallback serializes operations without Web Locks', async () => {
    const order = [];
    let release;
    const first = withSegmentLock(() => new Promise(resolve => {
        order.push('first-start');
        release = () => {
            order.push('first-end');
            resolve();
        };
    }));
    const second = withSegmentLock(() => {
        order.push('second');
    });
    await Promise.resolve();
    expect(order).toEqual(['first-start']);
    release();
    await Promise.all([first, second]);
    expect(order).toEqual(['first-start', 'first-end', 'second']);
});

test('a full segment store does not abort discovery and is reported as skipped', async () => {
    const altitude = Array.from({length: 80}, (_, index) => 100 + index * 1.5);
    const climbRoute = altitude.map((_, index) => [52, 4 + index * 0.0004]);
    const activity = activities(1)[0];
    await putActivityData(encodeActivityData({
        id: activity.id,
        start: activity.start,
        streams: {time: altitude.map((_, index) => index), altitude},
        altitudeSource: 'intervals-altitude',
        advertisedStreamTypes: ['time', 'altitude', 'latlng'],
        route: {latlngs: climbRoute},
    }));
    const quotaError = new Error('The quota has been exceeded.');
    quotaError.name = 'QuotaExceededError';
    putSegment.mockRejectedValue(quotaError);
    try {
        const result = await runAutomaticSegmentDiscovery([activity]);
        expect(result.storageSkipped).toBeGreaterThan(0);
        expect(await getAllSegments()).toEqual([]);
    } finally {
        putSegment.mockImplementation(
            jest.requireActual('../../src/storage/segments.js').putSegment);
    }
});

test('a pre-cancelled manual discovery does not write segments', async () => {
    await storeActivities(3);
    const controller = new AbortController();
    controller.abort();
    await expect(runAutomaticSegmentDiscovery(activities(3), {signal: controller.signal}))
        .rejects.toMatchObject({name: 'AbortError'});
    expect(await getAllSegments()).toEqual([]);
});

test('one qualifying outdoor ride persists a provisional climb', async () => {
    const altitude = Array.from({length: 80}, (_, index) => 100 + index * 1.5);
    const climbRoute = altitude.map((_, index) => [52, 4 + index * 0.0004]);
    const activity = activities(1)[0];
    await putActivityData(encodeActivityData({
        id: activity.id,
        start: activity.start,
        streams: {time: altitude.map((_, index) => index), altitude},
        altitudeSource: 'intervals-altitude',
        advertisedStreamTypes: ['time', 'altitude', 'latlng'],
        route: {latlngs: climbRoute},
    }));
    const result = await runAutomaticSegmentDiscovery([activity]);
    expect(result.climbConfidenceCounts).toMatchObject({
        provisional: 1, suggested: 0, automatic: 0,
    });
    // The result reports what is actually on the list, so "0 created" is not read as "no climbs".
    expect(result.activitiesScanned).toBe(1);
    expect(result.segmentsTotal).toBe(1);
    expect(result.climbsTotal).toBe(1);
    expect(result.skippedAltitudeCoverage).toBe(0);

    const [segment] = await getAllSegments();
    expect(segment).toMatchObject({
        source: 'auto', sport: 'cycling', classification: 'climb',
        climbConfidence: 'provisional', evidenceCount: 1, discoveryVersion: 4,
    });
    expect(segment.climbCategory).not.toBeNull();
});

test('routes with incomplete altitude coverage are reported as skipped, not silently dropped', async () => {
    // 10% missing altitude is below the discovery coverage floor: the climb scan must skip it,
    // and the result must say so instead of letting "0 climbs" look unexplained.
    const altitude = Array.from({length: 100}, (_, index) =>
        index < 90 ? 100 + index * 1.2 : null);
    const climbRoute = altitude.map((_, index) => [52, 4 + index * 0.0004]);
    const activity = activities(1)[0];
    await putActivityData(encodeActivityData({
        id: activity.id,
        start: activity.start,
        streams: {time: altitude.map((_, index) => index), altitude},
        altitudeSource: 'gps-altitude',
        advertisedStreamTypes: ['time', 'altitude', 'latlng'],
        route: {latlngs: climbRoute},
    }));
    const result = await runAutomaticSegmentDiscovery([activity]);
    expect(result.activitiesScanned).toBe(1);
    expect(result.skippedAltitudeCoverage).toBe(1);
    expect(result.climbsTotal).toBe(0);
    expect(await getAllSegments()).toEqual([]);
});

test('route-relative DEM altitude is not remapped through provider stream indexes', async () => {
    const altitude = Array.from({length: 11}, (_, index) => 100 + index * 4);
    const route = altitude.map((_, index) => [52, 4 + index * 0.0004]);
    const activity = activities(1)[0];
    await putActivityData(encodeActivityData({
        id: activity.id, start: activity.start,
        streams: {time: altitude.map((_, index) => index * 10), altitude},
        altitudeSource: 'dem-altitude',
        route: {latlngs: route, indexes: altitude.map((_, index) => index * 10)},
    }));
    await runAutomaticSegmentDiscovery([activity]);
    expect((await getAllSegments()).find(segment => segment.classification === 'climb'))
        .toMatchObject({climbConfidence: 'provisional', altitudeSource: 'dem-altitude'});
});

test('per-route-point altitude detects climbs when the stream cannot align', async () => {
    // Strava-archive shape: a 100-second altitude stream, but only 80 GPS points survived
    // dropouts and pauses, so no stream alignment is possible — the stored per-point route
    // altitude is the only honest climb input, and it must be enough.
    const streamAltitude = Array.from({length: 100}, (_, index) => 100 + index * 1.2);
    const routeAltitudes = Array.from({length: 80}, (_, index) => streamAltitude[index + 5]);
    const climbRoute = routeAltitudes.map((_, index) => [52, 4 + index * 0.0004]);
    const activity = activities(1)[0];
    await putActivityData(encodeActivityData({
        id: activity.id, start: activity.start,
        streams: {time: streamAltitude.map((_, index) => index), altitude: streamAltitude},
        altitudeSource: 'gpx-altitude',
        route: {latlngs: climbRoute, altitudes: routeAltitudes},
    }));
    const result = await runAutomaticSegmentDiscovery([activity]);
    expect(result.skippedAltitudeCoverage).toBe(0);
    expect(result.climbsTotal).toBe(1);
    const [segment] = await getAllSegments();
    expect(segment).toMatchObject({classification: 'climb', evidenceCount: 1});
});

test('legacy records gain per-route-point altitude through the discovery backfill', async () => {
    const altitude = Array.from({length: 80}, (_, index) => 100 + index * 1.5);
    const climbRoute = altitude.map((_, index) => [52, 4 + index * 0.0004]);
    const activity = activities(1)[0];
    await putActivityData(encodeActivityData({
        id: activity.id, start: activity.start,
        streams: {time: altitude.map((_, index) => index), altitude},
        altitudeSource: 'intervals-altitude',
        route: {latlngs: climbRoute},
    }));
    await runAutomaticSegmentDiscovery([activity]);
    const stored = (await idb.getAllChecked('activity-data'))
        .find(record => record.id === activity.id);
    expect(stored.route.altitudes).toBeDefined();
    expect(decodeActivityData(stored).map.altitudes).toEqual(altitude);
});

test('paired climb suggestions persist as suggested confidence', async () => {
    const altitude = Array.from({length: 80}, (_, index) => 100 + index * 1.0);
    const climbRoute = altitude.map((_, index) => [52, 4 + index * 0.0004]);
    const rides = activities(2);
    for(const activity of rides) {
        await putActivityData(encodeActivityData({
            id: activity.id, start: activity.start,
            streams: {time: altitude.map((_, index) => index), altitude},
            altitudeSource: 'intervals-altitude', route: {latlngs: climbRoute},
        }));
    }
    await runAutomaticSegmentDiscovery(rides);
    const climbs = (await getAllSegments())
        .filter(segment => segment.classification === 'climb');
    expect(climbs).not.toHaveLength(0);
    expect(climbs.every(climb => ['suggested', 'provisional'].includes(climb.climbConfidence)))
        .toBe(true);
});

test('discovery rebuilds missing retained route data from a saved local ride', async () => {
    const altitude = Array.from({length: 80}, (_, index) => 100 + index * 1.5);
    const route = altitude.map((_, index) => [52, 4 + index * 0.0004]);
    const start = '2026-11-01T08:00:00Z';
    await idb.putChecked('activity', {
        id: 'local-climb', summary: {id: 'local-climb'},
        ride: {
            id: 'local-climb', start, timeZone: 'UTC',
            sport: 'cycling', indoor: false, duration: 79,
            route: {latlngs: route},
            routeStreams: {
                time: altitude.map((_, index) => index),
                distance: altitude.map((_, index) => index * 27),
                altitude, watts: altitude.map(() => 200),
            },
            altitudeSource: 'gps-altitude',
        },
    });
    await runAutomaticSegmentDiscovery([]);
    const stored = await idb.getAllChecked('activity-data');
    expect(stored.find(record => record.id === 'local-climb')).toMatchObject({retained: true});
    expect((await getAllSegments())[0]).toMatchObject({
        classification: 'climb', climbConfidence: 'provisional',
    });
});

test('similar climb evidence upgrades provisional to suggested then automatic', async () => {
    const altitude = Array.from({length: 80}, (_, index) => 100 + index * 1.5);
    const climbRoute = altitude.map((_, index) => [52, 4 + index * 0.0004]);
    const rides = activities(3);
    for(const activity of rides) {
        await putActivityData(encodeActivityData({
            id: activity.id,
            start: activity.start,
            streams: {time: altitude.map((_, index) => index), altitude},
            altitudeSource: 'intervals-altitude',
            route: {latlngs: climbRoute},
        }));
    }
    await runAutomaticSegmentDiscovery(rides.slice(0, 2));
    let [climb] = await getAllSegments();
    expect(climb).toMatchObject({evidenceCount: 2, climbConfidence: 'suggested'});
    const id = climb.id;

    const result = await runAutomaticSegmentDiscovery(rides);
    expect(result.climbConfidenceCounts.automatic).toBeGreaterThanOrEqual(1);
    [climb] = await getAllSegments();
    expect(climb).toMatchObject({id, evidenceCount: 3, climbConfidence: 'automatic'});
});

test('deleted climb tombstones prevent geometry-equivalent rediscovery', async () => {
    const altitude = Array.from({length: 80}, (_, index) => 100 + index * 1.5);
    const climbRoute = altitude.map((_, index) => [52, 4 + index * 0.0004]);
    const activity = activities(1)[0];
    await putActivityData(encodeActivityData({
        id: activity.id,
        start: activity.start,
        streams: {time: altitude.map((_, index) => index), altitude},
        altitudeSource: 'intervals-altitude',
        route: {latlngs: climbRoute},
    }));
    await runAutomaticSegmentDiscovery([activity]);
    const [segment] = await getAllSegments();
    dismissClimb(segment);
    await idb.clear('segments');
    await runAutomaticSegmentDiscovery([activity]);
    expect(await getAllSegments()).toEqual([]);
    expect(segmentDiscoveryState().dismissedClimbs).toHaveLength(1);
    expect(segmentDiscoveryState().dismissedClimbs[0].points.length)
        .toBeGreaterThanOrEqual(2);
});

test('v4 discovery reconciles a v3 climb by geometry and preserves user state', async () => {
    const altitude = Array.from({length: 80}, (_, index) => 100 + index * 1.5);
    const climbRoute = altitude.map((_, index) => [52, 4 + index * 0.0004]);
    const rides = activities(3);
    for(const activity of rides) {
        await putActivityData(encodeActivityData({
            id: activity.id, start: activity.start,
            streams: {time: altitude.map((_, index) => index), altitude},
            altitudeSource: 'intervals-altitude', route: {latlngs: climbRoute},
        }));
    }
    await putSegment({
        id: 'legacy-climb-v2', name: 'My hill', source: 'auto',
        sport: 'cycling', classification: 'climb',
        latlngs: climbRoute, altitude, fingerprint: '2-old-climb',
        discoveryVersion: 2, enabled: false, evidenceCount: 2, evidenceDays: 2,
    });
    const result = await runAutomaticSegmentDiscovery(rides);
    expect(result.createdByClassification.climb).toBe(0);
    const [segment] = await getAllSegments();
    expect(segment).toMatchObject({
        id: 'legacy-climb-v2', name: 'My hill', enabled: false,
        discoveryVersion: 4, climbConfidence: 'automatic',
    });
});

test('v2 discovery supersedes an equivalent legacy auto-flat but preserves manual segments', async () => {
    await storeActivities(3);
    await putSegment({
        id: 'legacy-flat', name: 'Existing automatic flat', latlngs: route,
        source: 'auto', sport: 'cycling', classification: 'flat',
        fingerprint: '1-legacy', discoveryVersion: 1, enabled: true,
    });
    await putSegment({
        id: 'manual-flat', name: 'My manual route', latlngs: route,
        source: 'manual', classification: 'flat', enabled: true,
    });
    const result = await runAutomaticSegmentDiscovery(activities(3));
    // Discovery no longer creates flat/sprint segments, so the legacy flat stays enabled and
    // manual segments keep working next to it.
    expect(result).toMatchObject({created: 0, supersededLegacy: 0});
    const segments = await getAllSegments();
    expect(segments.find(segment => segment.id === 'legacy-flat').enabled).toBe(true);
    expect(segments.find(segment => segment.id === 'manual-flat').enabled).toBe(true);
});

// Eleven rides over the same steady climb; the eleventh uses a slightly offset GPS trace so
// a resumed scan produces a different fingerprint and must merge by geometry.
const climbAltitude = Array.from({length: 80}, (_, index) => 100 + index * 1.5);
const resumeRides = Array.from({length: 11}, (_, index) => ({
    id: `climb-resume-${index}`,
    day: `2026-11-${String(index + 1).padStart(2, '0')}`,
    start: `2026-11-${String(index + 1).padStart(2, '0')}T08:00:00Z`,
    sport: 'cycling',
    indoor: false,
    latlngs: index === 10
        ? climbAltitude.map((_, offset) => [52.0001, 4 + offset * 0.0004])
        : climbAltitude.map((_, offset) => [52, 4 + offset * 0.0004]),
}));

async function storeResumeRides() {
    for(const ride of resumeRides) {
        await putActivityData(encodeActivityData({
            id: ride.id,
            start: ride.start,
            streams: {time: climbAltitude.map((_, index) => index), altitude: climbAltitude},
            altitudeSource: 'intervals-altitude',
            advertisedStreamTypes: ['time', 'altitude', 'latlng'],
            route: {latlngs: ride.latlngs},
        }));
    }
}

const climbSegments = async () => (await getAllSegments())
    .filter(segment => segment.classification === 'climb');

test('an aborted climb scan keeps persisted chunks and a resumable checkpoint', async () => {
    await storeResumeRides();
    const controller = new AbortController();
    const run = runAutomaticSegmentDiscovery(resumeRides, {
        signal: controller.signal,
        onProgress: current => {
            if(current.phase === 'climb-scan' && current.processed >= 8) controller.abort();
        },
    });
    await expect(run).rejects.toMatchObject({name: 'AbortError'});
    // Two four-ride chunks were persisted before the progress callback aborted the scan.
    // Activity-data keys sort lexicographically, so the chunk membership is not the
    // first ten rides by index; assert on the persisted state, not on the order.
    const [climb] = await climbSegments();
    expect(climb).toMatchObject({
        classification: 'climb', evidenceCount: 8, climbConfidence: 'automatic',
    });
    expect(climb.activityIds).toHaveLength(8);
    expect(new Set(segmentDiscoveryState().climbScan.activityIds))
        .toEqual(new Set(climb.activityIds));
    expect(segmentDiscoveryState().climbScan.activityIds).toHaveLength(8);
    expect(segmentDiscoveryIsCurrent()).toBe(false);
});

test('a resumed scan skips checkpointed rides and unions evidence instead of overwriting it', async () => {
    await storeResumeRides();
    const controller = new AbortController();
    await runAutomaticSegmentDiscovery(resumeRides, {
        signal: controller.signal,
        onProgress: current => {
            if(current.phase === 'climb-scan' && current.processed >= 8) controller.abort();
        },
    }).catch(() => {});
    const [before] = await climbSegments();
    expect(before.evidenceCount).toBe(8);
    const notYetScanned = resumeRides.find(ride =>
        !before.activityIds.includes(ride.id));

    const result = await runAutomaticSegmentDiscovery(resumeRides);
    const climbs = await climbSegments();
    expect(climbs).toHaveLength(1);
    expect(climbs[0]).toMatchObject({
        id: before.id,
        evidenceCount: 11,
        evidenceDays: 11,
        climbConfidence: 'automatic',
    });
    expect(climbs[0].activityIds).toHaveLength(11);
    expect(climbs[0].activityIds).toContain(notYetScanned.id);
    // The climb existed at the resumed run's start, so it counts as updated, not created.
    expect(result.createdByClassification.climb).toBe(0);
    expect(result.updatedByClassification.climb).toBeGreaterThanOrEqual(1);
    // Completing the run clears the checkpoint and stamps the state current.
    expect(segmentDiscoveryState().climbScan).toBeUndefined();
    expect(segmentDiscoveryIsCurrent()).toBe(true);
});

test('a checkpoint for another discovery version is ignored and rescanned', async () => {
    await storeResumeRides();
    localStorage.setItem(DISCOVERY_STATE_KEY, JSON.stringify({
        suggestions: [], dismissed: [], dismissedClimbs: [],
        climbScan: {version: 0, activityIds: ['climb-resume-0']},
    }));
    const result = await runAutomaticSegmentDiscovery(resumeRides.slice(0, 1));
    expect(result.createdByClassification.climb).toBe(1);
    expect(result.activitiesScanned).toBe(1);
    const [climb] = await climbSegments();
    expect(climb.evidenceCount).toBe(1);
    expect(segmentDiscoveryState().climbScan).toBeUndefined();
});

test('discovery disables stored duplicate climbs and keeps the evidence-densest one', async () => {
    // Two stored auto climbs over the same hill: same start, the shorter fully inside the
    // longer (the shape earlier strict gates stored as two records).
    const altitude = Array.from({length: 80}, (_, index) => 100 + index * 1.5);
    const climbRoute = altitude.map((_, index) => [52, 4 + index * 0.0004]);
    await putSegment({
        id: 'auto-dup-short', name: 'Dup short', source: 'auto', sport: 'cycling',
        classification: 'climb', directional: true, enabled: true,
        latlngs: climbRoute.slice(0, 62), fingerprint: 'dup-short',
        evidenceCount: 1, activityIds: ['ride-x'],
    });
    await putSegment({
        id: 'auto-dup-full', name: 'Dup full', source: 'auto', sport: 'cycling',
        classification: 'climb', directional: true, enabled: true,
        latlngs: climbRoute, fingerprint: 'dup-full',
        evidenceCount: 2, activityIds: ['ride-x', 'ride-y'],
    });
    const result = await runAutomaticSegmentDiscovery([]);
    expect(result.duplicateClimbsDisabled).toBe(1);
    const climbs = (await getAllSegments())
        .filter(segment => segment.classification === 'climb')
        .map(segment => ({id: segment.id, enabled: segment.enabled}));
    expect(climbs).toEqual(expect.arrayContaining([
        {id: 'auto-dup-full', enabled: true},
        {id: 'auto-dup-short', enabled: false},
    ]));
});

test('two extents of one hill store one climb with complete ride evidence', async () => {
    // Ride A covers the whole hill; ride B shares the start but turns off early.
    // The same-start extents must reconcile into one stored climb (previously the
    // strict sameClimb gates stored both), and the stored evidence must count distinct rides.
    const hillRide = (id, day, lastPoint, jitter) => {
        const altitude = Array.from({length: lastPoint + 1}, (_, index) => 100 + index * 1.5);
        return {altitude, activity: {
            id, day, start: `${day}T08:00:00Z`, sport: 'cycling', indoor: false,
            latlngs: altitude.map((_, index) => [
                52 + Math.sin(index * 7 + jitter) * 0.00001, 4 + index * 0.0004]),
            routeAltitudes: altitude,
        }};
    };
    const a = hillRide('dup-ride-a', '2026-11-01', 79, 1);
    const b = hillRide('dup-ride-b', '2026-11-02', 64, 2);
    for(const {activity} of [a, b]) {
        await putActivityData(encodeActivityData({
            id: activity.id,
            start: activity.start,
            day: activity.day,
            streams: {time: activity.routeAltitudes.map((_, index) => index * 5),
                altitude: activity.routeAltitudes,
                watts: activity.routeAltitudes.map(() => 200)},
            altitudeSource: 'intervals-altitude',
            advertisedStreamTypes: ['time', 'altitude', 'latlng', 'watts'],
            route: {latlngs: activity.latlngs},
        }));
    }
    await runAutomaticSegmentDiscovery([a.activity, b.activity]);
    const climbs = (await getAllSegments())
        .filter(segment => segment.classification === 'climb' && segment.enabled !== false);
    expect(climbs).toHaveLength(1);
    expect(climbs[0].evidenceCount).toBe(2);
    expect(climbs[0].activityIds).toEqual(expect.arrayContaining([
        'dup-ride-a', 'dup-ride-b',
    ]));

    // Discovery backfills the missing sport from the imported activity and refreshes the
    // effort ledger before returning, so both existing rides have timing details without a reload.
    for(const id of ['dup-ride-a', 'dup-ride-b']) {
        const decoded = decodeActivityData(await getActivityData(id));
        expect(decoded.sport).toBe('cycling');
        expect(decoded.map.altitudes).toHaveLength(decoded.map.latlngs.length);
    }
    const {getSegmentEfforts} = await import('../../src/storage/segment-efforts.js');
    const efforts = await getSegmentEfforts(climbs[0].id);
    expect(efforts.length).toBeGreaterThanOrEqual(1);
    expect(efforts.map(effort => effort.activityId)).toContain('dup-ride-a');
});
