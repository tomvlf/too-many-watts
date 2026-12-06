/** @jest-environment jsdom */

import indexedDB from 'fake-indexeddb';
import { serialize, deserialize } from 'node:v8';
import { idb } from '../../src/storage/idb.js';
import { encodeActivityData, putActivityData } from '../../src/storage/activity-data.js';
import { getAllSegments, putSegment } from '../../src/storage/segments.js';
import { automaticSegmentDiscoveryEnabled, dismissSegmentSuggestion,
    runAutomaticSegmentDiscovery, segmentDiscoveryIsCurrent, segmentDiscoveryState,
    setAutomaticSegmentDiscovery } from '../../src/storage/segment-discovery.js';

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
    await idb.start('segment-discovery-test', 5, ['session', 'workouts', 'activity']);
});

beforeEach(async () => {
    localStorage.clear();
    await idb.clear('activity-data');
    await idb.clear('segments');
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

test('manual discovery persists automatic segments idempotently', async () => {
    expect(segmentDiscoveryIsCurrent()).toBe(false);
    await storeActivities(3);
    const first = await runAutomaticSegmentDiscovery(activities(3));
    expect(first).toMatchObject({activitiesScanned: 3, created: 1, updated: 0});
    const segments = await getAllSegments();
    expect(segments).toHaveLength(1);
    expect(segments[0]).toMatchObject({source: 'auto', sport: 'cycling',
        classification: 'sprint', evidenceCount: 3, directional: true,
        discoveryVersion: 2});
    expect(segmentDiscoveryIsCurrent()).toBe(true);
    const {updateSegment} = await import('../../src/storage/segments.js');
    await updateSegment(segments[0].id, {enabled: false});
    const second = await runAutomaticSegmentDiscovery(activities(3));
    expect(second).toMatchObject({created: 0, updated: 1});
    expect(await getAllSegments()).toMatchObject([{enabled: false}]);
});

test('two activities create a dismissible suggestion rather than a segment', async () => {
    await storeActivities(2);
    const result = await runAutomaticSegmentDiscovery(activities(2));
    expect(result.suggestions).toBe(1);
    expect(await getAllSegments()).toEqual([]);
    const fingerprint = segmentDiscoveryState().suggestions[0].fingerprint;
    dismissSegmentSuggestion(fingerprint);
    expect(segmentDiscoveryState().suggestions).toEqual([]);
});

test('records without an altitude stream are scanned and can form flat segments', async () => {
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
    expect(result).toMatchObject({activitiesScanned: 3, skippedWithoutRoute: 0, created: 1});
    const segments = await getAllSegments();
    expect(segments).toHaveLength(1);
    expect(segments[0]).toMatchObject({source: 'auto', classification: 'sprint',
        evidenceCount: 3, altitudeSource: null});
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
    expect(result).toMatchObject({activitiesScanned: 2, skippedWithoutRoute: 1, suggestions: 1});
});

test('automatic discovery is enabled by default and can be disabled locally', () => {
    expect(automaticSegmentDiscoveryEnabled()).toBe(true);
    setAutomaticSegmentDiscovery(false);
    expect(automaticSegmentDiscoveryEnabled()).toBe(false);
});

test('a pre-cancelled manual discovery does not write segments', async () => {
    await storeActivities(3);
    const controller = new AbortController();
    controller.abort();
    await expect(runAutomaticSegmentDiscovery(activities(3), {signal: controller.signal}))
        .rejects.toMatchObject({name: 'AbortError'});
    expect(await getAllSegments()).toEqual([]);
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
    expect(result).toMatchObject({created: 1, supersededLegacy: 1});
    const segments = await getAllSegments();
    expect(segments.find(segment => segment.id === 'legacy-flat').enabled).toBe(false);
    expect(segments.find(segment => segment.id === 'manual-flat').enabled).toBe(true);
});
