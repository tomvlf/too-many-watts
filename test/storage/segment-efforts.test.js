/*
 * Exercises the persisted segment-effort ledger (src/storage/segment-efforts.js) against
 * fake-indexeddb: the version-7 migration, record validation, the full first pass over seeded
 * segments and activity routes, idempotence, incremental and forced re-matching after a
 * re-stored activity, segment changes, pruning and the disabled-segment rule. The matching
 * itself is the real implementation, so these tests also pin the count/best values the segments
 * and climbs pages display.
 */

/**
 * @jest-environment jsdom
 */

import indexedDB from 'fake-indexeddb';
import { serialize, deserialize } from 'node:v8';

import { idb } from '../../src/storage/idb.js';
import { mainDatabaseMigrations } from '../../src/storage/migrations.js';
import { getAllSegments, putSegment, removeSegment, getSegmentsRevision } from '../../src/storage/segments.js';
import { encodeActivityData, putActivityData } from '../../src/storage/activity-data.js';
import { getAllSegmentEfforts, getSegmentEffortsRevision, putSegmentEffortsRecord,
    encodeSegmentEffortsRecord, segmentSignature, segmentEffortLedgerPlan,
    refreshSegmentEfforts, SEGMENT_EFFORTS_META_ID, SEGMENT_EFFORTS_STORE }
    from '../../src/storage/segment-efforts.js';

window.indexedDB = indexedDB;
if(!globalThis.structuredClone) {
    globalThis.structuredClone = value => deserialize(serialize(value));
}

// ~1.11 km north line at 52.000 / 4.000; `offset` moves a copy away from the segment.
const line = offset => Array.from({length: 21}, (_, i) => [52.000 + offset + i * 0.0005, 4.000]);
const mkSegment = (id, name, offset = 0) => ({
    id, name, latlngs: line(offset), source: 'manual', sport: 'cycling',
});
const mkActivity = (id, day, secondsPerPoint, offset = 0) => encodeActivityData({
    id, day, sport: 'cycling', start: `${day}T10:00:00Z`,
    streams: {time: Array.from({length: 21}, (_, i) => i * secondsPerPoint),
        watts: new Array(21).fill(250)},
    route: {latlngs: line(offset)},
});

const seedSegment = async (id, name, offset = 0) => putSegment(mkSegment(id, name, offset));
const storeActivity = async record =>
    putActivityData(record, {evict: false, refreshEfforts: false});

beforeAll(async () => {
    await idb.start('segment-efforts-test', 8, ['session', 'workouts', 'activity']);
});

beforeEach(async () => {
    for(const store of ['segments', 'activity-data', SEGMENT_EFFORTS_STORE]) {
        const keys = await idb.getAllKeysChecked(store) ?? [];
        for(const key of keys) await idb.removeChecked(store, key);
    }
});

test('version-7 migration creates the segment-efforts store', () => {
    const migration = mainDatabaseMigrations.find(entry => entry.version === 7);
    expect(migration?.name).toBe('add-segment-efforts-store');
    return idb.getAllChecked(SEGMENT_EFFORTS_STORE).then(records => expect(records).toEqual([]));
});

test('encodeSegmentEffortsRecord validates, sorts fastest first and rejects a meta id', () => {
    expect(() => encodeSegmentEffortsRecord({segmentId: SEGMENT_EFFORTS_META_ID, efforts: []})).toThrow();
    expect(() => encodeSegmentEffortsRecord({efforts: []})).toThrow();
    const record = encodeSegmentEffortsRecord({segmentId: 's1', efforts: [
        {activityId: 'slow', day: '2026-11-01', start: null, duration: 500, distance: 1000, averagePower: 100},
        {activityId: 'broken', day: '2026-11-02', start: null, duration: 'fast', distance: 'far', averagePower: 0},
        {activityId: 'fast', day: '2026-11-03', start: null, duration: 120, distance: 1000, averagePower: 300},
    ]});
    expect(record.efforts.map(effort => effort.activityId)).toEqual(['fast', 'slow']);
    expect(record.efforts[1].averagePower).toBe(100);
});

test('segmentSignature covers matching inputs but not name or enabled flag', () => {
    const base = mkSegment('s1', 'River loop');
    expect(segmentSignature(base)).toBe(segmentSignature({...base, name: 'Renamed'}));
    expect(segmentSignature(base)).toBe(segmentSignature({...base, enabled: false}));
    expect(segmentSignature(base)).not.toBe(segmentSignature({...base, directional: true}));
    expect(segmentSignature(base)).not.toBe(segmentSignature({...base, sport: 'running'}));
    expect(segmentSignature(base)).not.toBe(segmentSignature({...base, latlngs: line(0.5)}));
});

test('the first ledger pass matches every segment against every stored route', async () => {
    await seedSegment('s1', 'River loop');
    await seedSegment('s2', 'Hill climb', 0.5); // ~55 km away: never matched
    await storeActivity(mkActivity('a1', '2026-11-01', 10));
    await storeActivity(mkActivity('a2', '2026-11-20', 8));

    await expect(refreshSegmentEfforts()).resolves.toBe(true);
    const records = await getAllSegmentEfforts();
    const s1 = records.find(record => record.segmentId === 's1');
    const s2 = records.find(record => record.segmentId === 's2');
    expect(s1.efforts).toHaveLength(2);
    // Fastest first: a2 rode the segment in 160 s (8 s/point), a1 in 200 s.
    expect(s1.efforts[0].activityId).toBe('a2');
    expect(s1.efforts[0].duration).toBe(160);
    expect(s1.efforts[0].averagePower).toBe(250);
    expect(s1.efforts[1].activityId).toBe('a1');
    expect(s2.efforts).toEqual([]);

    // Idempotent: an unchanged ledger never writes again.
    const revision = getSegmentEffortsRevision();
    await expect(refreshSegmentEfforts()).resolves.toBe(false);
    expect(getSegmentEffortsRevision()).toBe(revision);
});

test('adding a route calculates climb count and best time before storage resolves', async () => {
    await seedSegment('s1', 'River loop');
    await putActivityData(mkActivity('a1', '2026-11-01', 10), {evict: false});

    const s1 = (await getAllSegmentEfforts()).find(record => record.segmentId === 's1');
    expect(s1.efforts).toHaveLength(1);
    expect(s1.efforts[0]).toMatchObject({activityId: 'a1', duration: 200});
});

test('a newly stored activity is matched incrementally', async () => {
    await seedSegment('s1', 'River loop');
    await storeActivity(mkActivity('a1', '2026-11-01', 10));
    await refreshSegmentEfforts();

    await storeActivity(mkActivity('a3', '2026-11-25', 5)); // faster still
    await expect(refreshSegmentEfforts()).resolves.toBe(true);
    const s1 = (await getAllSegmentEfforts()).find(record => record.segmentId === 's1');
    expect(s1.efforts).toHaveLength(2);
    expect(s1.efforts[0].activityId).toBe('a3');
    expect(s1.efforts[0].day).toBe('2026-11-25');
});

test('storing a route refreshes climb efforts and queues writes during an active refresh', async () => {
    await seedSegment('s1', 'River loop');
    await storeActivity(mkActivity('a1', '2026-11-01', 10));

    let secondWrite;
    const firstRefresh = refreshSegmentEfforts({
        onProgress: () => {
            secondWrite ??= putActivityData(mkActivity('a2', '2026-11-20', 8), {evict: false});
        },
    });
    await firstRefresh;
    await secondWrite;

    const s1 = (await getAllSegmentEfforts()).find(record => record.segmentId === 's1');
    expect(s1.efforts.map(effort => effort.activityId)).toEqual(['a2', 'a1']);
    expect(s1.efforts[0].duration).toBe(160);
});

test('a re-stored activity is force-rematched, not double-counted', async () => {
    await seedSegment('s1', 'River loop');
    await storeActivity(mkActivity('a1', '2026-11-01', 10));
    await refreshSegmentEfforts();

    // Same id re-synced with new streams: putActivityData hands the id to the next pass.
    await storeActivity(mkActivity('a1', '2026-11-01', 20));
    await expect(refreshSegmentEfforts()).resolves.toBe(true);
    const s1 = (await getAllSegmentEfforts()).find(record => record.segmentId === 's1');
    expect(s1.efforts).toHaveLength(1);
    expect(s1.efforts[0].duration).toBe(400);
});

test('a changed segment route triggers a full rematch of that segment', async () => {
    await seedSegment('s1', 'River loop');
    await storeActivity(mkActivity('a1', '2026-11-01', 10));
    await refreshSegmentEfforts();

    // Move the segment onto the other route: the signature mismatch forces the rematch.
    await seedSegment('s1', 'River loop', 0.5);
    await expect(refreshSegmentEfforts()).resolves.toBe(true);
    const s1 = (await getAllSegmentEfforts()).find(record => record.segmentId === 's1');
    expect(s1.efforts).toEqual([]);

    // And back again: the efforts return through the same path.
    await seedSegment('s1', 'River loop');
    await expect(refreshSegmentEfforts()).resolves.toBe(true);
    const restored = (await getAllSegmentEfforts()).find(record => record.segmentId === 's1');
    expect(restored.efforts).toHaveLength(1);
});

test('a deleted segment prunes its ledger entry; a disabled one keeps its history', async () => {
    await seedSegment('s1', 'River loop');
    await seedSegment('gone', 'Old segment');
    await storeActivity(mkActivity('a1', '2026-11-01', 10));
    await refreshSegmentEfforts();

    await removeSegment('gone');
    await expect(refreshSegmentEfforts()).resolves.toBe(true);
    const ids = (await getAllSegmentEfforts()).map(record => record.segmentId);
    expect(ids).toEqual(['s1']);

    // Disabling never rewrites the stored history; the pages apply the enabled rule at read time.
    const record = await putSegmentEffortsRecord({segmentId: 'paused',
        efforts: [{activityId: 'a1', day: '2026-11-01', start: null, duration: 300,
            distance: 1000, averagePower: 200}]});
    expect(record.efforts).toHaveLength(1);
    await putSegment({...mkSegment('paused', 'Paused'), enabled: false});
    const revision = getSegmentEffortsRevision();
    await expect(refreshSegmentEfforts()).resolves.toBe(false);
    expect(getSegmentEffortsRevision()).toBe(revision);
});

test('an aborted pass (isCurrent) leaves the ledger untouched for the next visit', async () => {
    await seedSegment('s1', 'River loop');
    await storeActivity(mkActivity('a1', '2026-11-01', 10));
    await expect(refreshSegmentEfforts({isCurrent: () => false})).resolves.toBe(false);
    expect((await getAllSegmentEfforts()).find(record => record.segmentId === 's1')).toBeUndefined();
});

test('segmentEffortLedgerPlan classifies pending, stale and prunable work', () => {
    const segments = [mkSegment('s1', 'Matched'), mkSegment('s2', 'Changed'), mkSegment('s3', 'Disabled')];
    const records = [
        {segmentId: 's1', efforts: []},
        {segmentId: 's3', efforts: []},
        {segmentId: 'ghost', efforts: []},
        {segmentId: SEGMENT_EFFORTS_META_ID, activityIds: ['a1'], signatures: {
            [segments[0].id]: segmentSignature(segments[0]),
            [segments[1].id]: 'different',
            [segments[2].id]: segmentSignature(segments[2]),
        }},
    ];
    const plan = segmentEffortLedgerPlan(segments, records, ['a1', 'a2'], []);
    expect(plan.pendingActivityIds).toEqual(['a2']); // a1 already matched
    // The disabled s3 is never rematched; its record and history stay as they are.
    expect(plan.staleSegmentIds).toEqual(['s2']);
    expect(plan.pruneSegmentIds).toEqual(['ghost']);
    expect(plan.stale).toBe(true);

    const clean = segmentEffortLedgerPlan(segments, [
        {segmentId: 's1', efforts: []},
        {segmentId: 's2', efforts: []},
        {segmentId: 's3', efforts: []},
        {segmentId: SEGMENT_EFFORTS_META_ID, activityIds: ['a1'], signatures: {
            s1: segmentSignature(segments[0]),
            s2: segmentSignature(segments[1]),
            s3: segmentSignature(segments[2]),
        }},
    ], ['a1'], []);
    expect(clean.pendingActivityIds).toEqual([]);
    expect(clean.staleSegmentIds).toEqual([]);
    expect(clean.pruneSegmentIds).toEqual([]);
    expect(clean.stale).toBe(false);
});

test('an activity evicted from activity-data keeps its derived efforts and is not re-queued', async () => {
    await seedSegment('s1', 'River loop');
    await storeActivity(mkActivity('a1', '2026-11-01', 10));
    await refreshSegmentEfforts();

    // Eviction removes the packed record; the ledger keeps the derived effort.
    await idb.removeChecked('activity-data', 'a1');
    const revision = getSegmentEffortsRevision();
    await expect(refreshSegmentEfforts()).resolves.toBe(false);
    expect(getSegmentEffortsRevision()).toBe(revision);
    const s1 = (await getAllSegmentEfforts()).find(record => record.segmentId === 's1');
    expect(s1.efforts).toHaveLength(1);
});

test('an interrupted group rematch resumes instead of restarting or duplicating', async () => {
    await seedSegment('resume-1', 'one');
    await seedSegment('resume-2', 'two');
    await seedSegment('resume-3', 'three');
    await storeActivity(mkActivity('resume-ride', '2026-01-01', 60));

    // Three stale segments, one group each; the refresh is abandoned when group two starts.
    let calls = 0;
    const changed = await refreshSegmentEfforts({
        rematchGroupSize: 1,
        isCurrent: () => ++calls <= 2,
    });
    expect(changed).toBe(false);
    const afterAbort = await getAllSegmentEfforts();
    expect(afterAbort.map(record => record.segmentId)).toEqual(['resume-1']);
    expect(afterAbort[0].efforts).toHaveLength(1);

    // The next visit completes the remaining groups without duplicating efforts.
    await refreshSegmentEfforts();
    const records = await getAllSegmentEfforts();
    expect(records.map(record => record.segmentId).sort())
        .toEqual(['resume-1', 'resume-2', 'resume-3']);
    for(const record of records) {
        expect(record.efforts).toHaveLength(1);
        expect(record.efforts[0].activityId).toBe('resume-ride');
    }
});
