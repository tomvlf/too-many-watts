/*
 * Exercises the segments store against fake-indexeddb: encode/decode round-trips, validation,
 * CRUD and the version-5 migration that creates the store. No real browser storage is touched.
 */

/**
 * @jest-environment jsdom
 */

import indexedDB from 'fake-indexeddb';
import { serialize, deserialize } from 'node:v8';

import { idb } from '../../src/storage/idb.js';
import { mainDatabaseMigrations } from '../../src/storage/migrations.js';
import { SEGMENTS_STORE, encodeSegment, decodeSegment, getAllSegments, putSegment, removeSegment,
    getSegmentsRevision, MAX_SEGMENT_POINTS, MAX_SEGMENT_NAME } from '../../src/storage/segments.js';

window.indexedDB = indexedDB;
if(!globalThis.structuredClone) {
    globalThis.structuredClone = value => deserialize(serialize(value));
}

beforeAll(async () => {
    await idb.start('segments-test', 5, ['session', 'workouts', 'activity']);
});

test('version-5 migration creates the segments store', () => {
    const migration = mainDatabaseMigrations.find(entry => entry.version === 5);
    expect(migration?.name).toBe('add-segments-store');
    return idb.getAllChecked(SEGMENTS_STORE).then(records => expect(records).toEqual([]));
});

test('encode/decode round-trips a quantized route', () => {
    const raw = {id: 'seg-1', name: 'River loop', latlngs: [[52.370403, 4.895211], [52.371, 4.9]], createdAt: '2026-11-30T10:00:00Z'};
    const decoded = decodeSegment(encodeSegment(raw));
    expect(decoded.id).toBe('seg-1');
    expect(decoded.name).toBe('River loop');
    expect(decoded.latlngs[0][0]).toBeCloseTo(52.370403, 6);
    expect(decoded.latlngs[1]).toEqual([52.371, 4.9]);
    expect(decoded.createdAt).toBe('2026-11-30T10:00:00Z');
    expect(decodeSegment(null)).toBeNull();
});

test('automatic segment metadata and altitude round-trip compatibly', () => {
    const decoded = decodeSegment(encodeSegment({
        id: 'auto-1', name: 'Auto cycling climb',
        latlngs: [[52.37, 4.89], [52.371, 4.891], [52.372, 4.892]],
        altitude: [10, 15, 20], source: 'auto', sport: 'cycling',
        classification: 'climb', directional: true, fingerprint: '1-abc',
        evidenceCount: 3, evidenceDays: 2, discoveryVersion: 1,
        altitudeSource: 'intervals-altitude',
    }));
    expect(decoded).toMatchObject({source: 'auto', sport: 'cycling', classification: 'climb',
        directional: true, fingerprint: '1-abc', evidenceCount: 3,
        altitudeSource: 'intervals-altitude'});
    expect(decoded.altitude).toHaveLength(3);
    expect(decoded.altitude[2]).toBeCloseTo(20);
});

test('v2 sprint classification round-trips while v1 flat records remain readable', () => {
    const route = [[52.37, 4.89], [52.371, 4.891], [52.372, 4.892]];
    expect(decodeSegment(encodeSegment({
        id: 'auto-sprint', name: 'Auto cycling sprint', latlngs: route,
        classification: 'sprint', discoveryVersion: 2,
    }))).toMatchObject({classification: 'sprint', discoveryVersion: 2});
    expect(decodeSegment({...encodeSegment({
        id: 'auto-flat', name: 'Auto cycling flat', latlngs: route,
    }), classification: 'flat', discoveryVersion: 1}))
        .toMatchObject({classification: 'flat', discoveryVersion: 1});
});

test('v3 climb category, confidence and DEM provenance round-trip', () => {
    const decoded = decodeSegment(encodeSegment({
        id: 'auto-climb-v3', name: 'Auto Category 4 · 2.4 km',
        latlngs: [[52, 4], [52.01, 4.01], [52.02, 4.02]],
        altitude: [10, 50, 100], source: 'auto', classification: 'climb',
        sport: 'cycling', climbCategory: 'cat-4', climbCategoryVersion: 1,
        climbConfidence: 'provisional', discoveryVersion: 3,
        altitudeSource: 'dem-altitude',
    }));
    expect(decoded).toMatchObject({
        climbCategory: 'cat-4', climbCategoryVersion: 1,
        climbConfidence: 'provisional', altitudeSource: 'dem-altitude',
    });
});

test('ride ids normalize automatic climb counts and confidence at the storage boundary', () => {
    const route = [[52, 4], [52.01, 4.01], [52.02, 4.02]];
    const encoded = encodeSegment({
        id: 'auto-climb-evidence', name: 'Auto climb', latlngs: route,
        source: 'auto', classification: 'climb', activityIds: ['ride-b', 'ride-a', 'ride-b'],
        activityDays: ['2026-12-01', '2026-12-02', '2026-12-01'],
        evidenceCount: 9, evidenceDays: 9, climbConfidence: 'provisional',
    });
    expect(encoded.evidenceCount).toBe(2);
    expect(encoded.evidenceDays).toBe(2);
    expect(encoded.climbConfidence).toBe('suggested');

    const decoded = decodeSegment({
        ...encoded, evidenceCount: 1, evidenceDays: 1, climbConfidence: 'provisional',
    });
    expect(decoded.evidenceCount).toBe(2);
    expect(decoded.evidenceDays).toBe(2);
    expect(decoded.climbConfidence).toBe('suggested');
    expect(decoded.activityIds).toEqual(['ride-b', 'ride-a']);
});

test('encodeSegment rejects invalid input', () => {
    expect(() => encodeSegment({id: 'a', name: 'ok', latlngs: [[1, 2], [3, 4]],
        climbStats: {distanceMeters: 200, gradePct: Infinity}})).toThrow('climb statistics');
    expect(() => encodeSegment({name: 'x', latlngs: [[1, 2], [3, 4]]})).toThrow('stable id');
    expect(() => encodeSegment({id: 'a', name: ' ', latlngs: [[1, 2], [3, 4]]})).toThrow('name');
    expect(() => encodeSegment({id: 'a', name: 'x'.repeat(MAX_SEGMENT_NAME + 1), latlngs: [[1, 2], [3, 4]]})).toThrow('name');
    expect(() => encodeSegment({id: 'a', name: 'ok', latlngs: [[1, 2]]})).toThrow('route');
    expect(() => encodeSegment({id: 'a', name: 'ok', latlngs: [[91, 0], [0, 0]]})).toThrow('route');
    expect(() => encodeSegment({id: 'a', name: 'ok',
        latlngs: Array.from({length: MAX_SEGMENT_POINTS + 1}, () => [1, 2])})).toThrow('route');
});

test('put/get/remove round-trip through the store', async () => {
    const revision = getSegmentsRevision();
    const saved = await putSegment({id: 'seg-2', name: 'Hill', latlngs: [[52.0, 4.0], [52.01, 4.0]]});
    expect(getSegmentsRevision()).toBe(revision + 1);
    expect(saved.name).toBe('Hill');
    let all = await getAllSegments();
    expect(all.map(s => s.id)).toEqual(['seg-2']);
    await removeSegment('seg-2');
    all = await getAllSegments();
    expect(all).toEqual([]);
    expect(getSegmentsRevision()).toBe(revision + 2);
    await removeSegment('missing'); // does not throw
    expect(getSegmentsRevision()).toBe(revision + 3);
});

test('segment updates preserve route data and can disable or rename a segment', async () => {
    const {updateSegment} = await import('../../src/storage/segments.js');
    const saved = await putSegment({id: 'seg-managed', name: 'Original',
        latlngs: [[52, 4], [52.001, 4]], source: 'auto', fingerprint: '1-managed'});
    const disabled = await updateSegment(saved.id, {name: 'Renamed', enabled: false});
    expect(disabled).toMatchObject({name: 'Renamed', enabled: false, fingerprint: '1-managed'});
    expect(disabled.latlngs).toHaveLength(2);
    await expect(updateSegment('missing', {name: 'Missing'}))
        .rejects.toThrow('Segment no longer exists');
    await removeSegment(saved.id);
});
