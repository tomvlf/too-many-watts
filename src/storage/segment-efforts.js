/*
 * segment-efforts.js: the persisted effort ledger for user-defined segments and climbs. Every
 * effort shown on the segments and climbs pages (count, best time, last effort, per-activity
 * history) is precalculated here when activities are stored instead of being re-derived by
 * GPS-matching every route on every page show. Derived from src/storage/segments.js and the
 * activity-data store, so it lives in the same database, is rebuildable from scratch, and is
 * deliberately excluded from backups. Writes are validated and reject on failure, so a storage
 * problem never masquerades as an empty ledger.
 */

import {idb} from './idb.js';
import {getAllActivityDataKeys, getActivityData, decodeActivityData, drainStoredActivityDataIds}
    from './activity-data.js';
import {getAllSegments} from './segments.js';
import {withSegmentLock} from './segment-discovery.js';
import {createSegmentEffortMatcher, sortSegmentEfforts} from '../analysis/segments.js';

export const SEGMENT_EFFORTS_STORE = 'segment-efforts';
export const SEGMENT_EFFORTS_META_ID = '_ledger-meta';
export const MAX_SEGMENT_EFFORTS = 2000;

let revision = 0;

/** Revision of ledger writes in this page, used to invalidate derived page caches. */
export function getSegmentEffortsRevision() {
    return revision;
}

const validEffort = effort => Boolean(effort)
    && typeof effort.activityId === 'string' && effort.activityId
    && (effort.day === null || typeof effort.day === 'string')
    && (effort.start === null || typeof effort.start === 'string')
    && (effort.duration === null || Number.isFinite(effort.duration))
    && Number.isFinite(effort.distance)
    && (effort.averagePower === null || Number.isFinite(effort.averagePower));

/** Validate and sort one ledger record's efforts; fastest first, as the matcher produced them. */
export function encodeSegmentEffortsRecord(raw) {
    if(typeof raw?.segmentId !== 'string' || !raw.segmentId
        || raw.segmentId === SEGMENT_EFFORTS_META_ID) {
        throw new Error('Effort ledger record needs a segment id.');
    }
    const efforts = (Array.isArray(raw.efforts) ? raw.efforts : [])
        .filter(validEffort)
        .slice(0, MAX_SEGMENT_EFFORTS);
    return {
        // The main-database store convention is an `id` keyPath; the id is the segment id.
        id: raw.segmentId,
        updatedAt: new Date().toISOString(),
        efforts: sortSegmentEfforts(efforts).map(effort => ({
            activityId: effort.activityId,
            day: effort.day ?? null,
            start: effort.start ?? null,
            duration: effort.duration ?? null,
            distance: effort.distance,
            averagePower: effort.averagePower ?? null,
        })),
    };
}

function decodeSegmentEffortsRecord(record) {
    if(!record || record.id === SEGMENT_EFFORTS_META_ID) return null;
    return {
        segmentId: String(record.id),
        efforts: Array.isArray(record.efforts) ? record.efforts.filter(validEffort) : [],
    };
}

function encodeMeta(raw) {
    return {
        id: SEGMENT_EFFORTS_META_ID,
        updatedAt: new Date().toISOString(),
        // Every activity id whose route was ever matched into the ledger. Ids of activities
        // evicted since stay listed: their derived efforts remain historically true and the
        // packed records no longer exist, so they must never be re-queued.
        activityIds: [...new Set(Array.isArray(raw?.activityIds) ? raw.activityIds : [])]
            .filter(id => typeof id === 'string' && id),
        // Cheap per-segment route signature; a mismatch means the segment's matching inputs
        // changed (created, re-routed, sport, direction) and it needs a full rematch.
        signatures: raw && typeof raw.signatures === 'object' && raw.signatures !== null
            ? Object.fromEntries(Object.entries(raw.signatures)
                .filter(([id, signature]) => typeof id === 'string' && typeof signature === 'string'))
            : {},
    };
}

/** Read every per-segment ledger record (small: one entry per segment; the meta record is separate). */
export async function getAllSegmentEfforts() {
    const records = await idb.getAllChecked(SEGMENT_EFFORTS_STORE) ?? [];
    return records.map(decodeSegmentEffortsRecord).filter(Boolean);
}

export async function getSegmentEfforts(segmentId) {
    const record = await idb.getChecked(SEGMENT_EFFORTS_STORE, String(segmentId));
    return decodeSegmentEffortsRecord(record)?.efforts ?? null;
}

/** Replace one segment's ledger entry and bump the revision. */
export async function putSegmentEffortsRecord(raw) {
    const encoded = encodeSegmentEffortsRecord(raw);
    await idb.putChecked(SEGMENT_EFFORTS_STORE, encoded);
    revision++;
    return encoded;
}

export async function removeSegmentEfforts(segmentId) {
    await idb.removeChecked(SEGMENT_EFFORTS_STORE, String(segmentId));
    revision++;
}

/**
 * Cheap signature of the inputs route matching depends on. Deliberately excludes the name and
 * the enabled flag: a rename affects nothing, and a disabled segment keeps its recorded history
 * so re-enabling it restores the counts immediately (the pages apply the enabled rule at read
 * time, mirroring the live matcher's disabled-segment behavior).
 */
export function segmentSignature(segment) {
    const latlngs = Array.isArray(segment?.latlngs) ? segment.latlngs : [];
    const point = point => Array.isArray(point) && point.length >= 2
        ? `${point[0].toFixed(6)},${point[1].toFixed(6)}` : 'none';
    return [
        segment?.id ?? '', latlngs.length, point(latlngs[0]), point(latlngs.at(-1)),
        segment?.directional === true ? 'dir' : 'any', segment?.sport ?? 'all',
    ].join('|');
}

async function loadLedger() {
    const rawRecords = await idb.getAllChecked(SEGMENT_EFFORTS_STORE) ?? [];
    const meta = encodeMeta(rawRecords.find(record => record?.id === SEGMENT_EFFORTS_META_ID));
    const records = rawRecords.map(decodeSegmentEffortsRecord).filter(Boolean);
    return {meta, records};
}

/**
 * Decode the packed records of one id batch into matcher inputs (GPS route plus time/power
 * streams only), the same narrowed decode the pages used before the ledger.
 */
async function routeBatch(ids) {
    const records = await Promise.all(ids.map(id => getActivityData(id)));
    return records.flatMap(record => {
        if(!record) return [];
        const decoded = decodeActivityData(record, {
            streams: ['time', 'watts'], includeSignature: false,
        });
        const latlngs = decoded?.map?.latlngs;
        if(!Array.isArray(latlngs) || latlngs.length < 2) return [];
        return [{
            id: String(record.id),
            day: decoded.day ?? null,
            sport: decoded.sport ?? null,
            start: decoded.start ?? null,
            latlngs,
            streamIndexes: decoded.map.indexes,
            streams: decoded.streams,
        }];
    });
}

const BATCH_SIZE = 4;
const yieldToUi = () => new Promise(resolve => setTimeout(resolve, 0));

/**
 * Match one batch of decoded routes against matchers and collect the efforts per segment.
 * `replaceActivityIds` marks activities being re-matched (a resync replaced their streams), so
 * their previous ledger efforts are removed instead of double-counted.
 */
function mergeBatchResults(results, matchers, routes, replaceActivityIds) {
    for(const [segmentId, matcher] of matchers) {
        const found = matcher(routes);
        if(!found.length && !replaceActivityIds.size) continue;
        const bucket = results.get(segmentId) ?? {efforts: [], replace: new Set()};
        results.set(segmentId, bucket);
        for(const id of replaceActivityIds) bucket.replace.add(id);
        bucket.efforts.push(...found);
    }
}

/**
 * Determine the outstanding ledger work for the current segments and activity-data keys:
 * unseen or re-stored activities (incremental), active segments whose matching inputs changed
 * or that have no ledger entry yet (full rematch), and ledger entries for deleted segments
 * (prune). Pure given its inputs; exported for tests.
 */
export function segmentEffortLedgerPlan(segments, records, keys, extraActivityIds = []) {
    const meta = records.find(record => record.segmentId === SEGMENT_EFFORTS_META_ID);
    const matched = new Set(meta?.activityIds ?? []);
    const signatures = meta?.signatures ?? {};
    const keySet = new Set((Array.isArray(keys) ? keys : []).map(String));
    const extraSet = new Set((Array.isArray(extraActivityIds) ? extraActivityIds : []).map(String));
    const segmentList = Array.isArray(segments) ? segments : [];
    const recordList = Array.isArray(records) ? records : [];
    const active = segmentList.filter(segment => segment.enabled !== false);
    const pendingActivityIds = [...keySet].filter(id => !matched.has(id) || extraSet.has(id));
    const staleSegmentIds = active
        .filter(segment => signatures[segment.id] !== segmentSignature(segment)
            || !recordList.some(record => record.segmentId === segment.id))
        .map(segment => segment.id);
    const pruneSegmentIds = recordList
        .map(record => record.segmentId)
        .filter(id => id !== SEGMENT_EFFORTS_META_ID
            && !segmentList.some(segment => segment.id === id));
    return {
        pendingActivityIds,
        staleSegmentIds,
        pruneSegmentIds,
        // True when any write is needed, so unchanged visits never touch IndexedDB.
        stale: pendingActivityIds.length > 0 || staleSegmentIds.length > 0
            || pruneSegmentIds.length > 0,
    };
}

let refreshInFlight = null;

/**
 * Bring the ledger up to date with the stored segments and activity routes, taking the matching
 * hit here instead of on the segments and climbs pages. Single-flight and lock-serialized with
 * segment discovery. Returns true when the ledger changed (callers re-read and repaint).
 */
export function refreshSegmentEfforts({
    onProgress = () => {}, isCurrent = () => true,
} = {}) {
    if(refreshInFlight) return refreshInFlight;
    refreshInFlight = withSegmentLock(async () => {
        try {
            const [segments, {meta, records}, keys] = await Promise.all([
                getAllSegments(), loadLedger(), getAllActivityDataKeys(),
            ]);
            if(!isCurrent()) return false;
            // Activities stored in this page since the last pass are force-rematched even when
            // the ledger meta already lists them (a resync may have replaced their streams).
            const extraActivityIds = drainStoredActivityDataIds()
                .filter(id => keys.some(key => String(key) === id));
            const plan = segmentEffortLedgerPlan(segments,
                [...records, {segmentId: SEGMENT_EFFORTS_META_ID,
                    activityIds: meta.activityIds, signatures: meta.signatures}],
                keys, extraActivityIds);
            if(!plan.stale) return false;
            const results = new Map();
            const existing = new Map(records.map(record => [record.segmentId, record.efforts]));
            for(const segmentId of plan.pruneSegmentIds) {
                await idb.removeChecked(SEGMENT_EFFORTS_STORE, segmentId);
                revision++;
            }
            const done = {value: 0};
            const total = plan.staleSegmentIds.length + plan.pendingActivityIds.length;
            const track = () => {
                done.value += 1;
                onProgress(Math.min(1, done.value / Math.max(1, total)));
            };
            // A rematched segment always ends up with a ledger record, even an empty one: a
            // recorded zero ("no ride covers it") is different from "not calculated yet".
            // full: the rematch replaces the stored efforts outright instead of merging.
            for(const segmentId of plan.staleSegmentIds) {
                if(!results.has(segmentId)) {
                    results.set(segmentId, {efforts: [], replace: new Set(), full: true});
                }
            }
            // Pass 1: full rematch of changed segments across every stored route.
            const rematchMatchers = new Map((Array.isArray(segments) ? segments : [])
                .filter(segment => segment.enabled !== false
                    && plan.staleSegmentIds.includes(segment.id))
                .map(segment => [segment.id, createSegmentEffortMatcher(segment)]));
            for(let start = 0; start < keys.length && rematchMatchers.size; start += BATCH_SIZE) {
                if(!isCurrent()) return false;
                const routes = await routeBatch(keys.slice(start, start + BATCH_SIZE));
                mergeBatchResults(results, rematchMatchers, routes, new Set());
                track();
                await yieldToUi();
            }
            // Pass 2: only the newly stored or re-stored activities, against every unchanged
            // active segment.
            const steadyMatchers = new Map((Array.isArray(segments) ? segments : [])
                .filter(segment => segment.enabled !== false
                    && !plan.staleSegmentIds.includes(segment.id))
                .map(segment => [segment.id, createSegmentEffortMatcher(segment)]));
            const forceIds = new Set(extraActivityIds.filter(id =>
                plan.pendingActivityIds.includes(id)));
            for(let index = 0; index < plan.pendingActivityIds.length; index += BATCH_SIZE) {
                if(!isCurrent()) return false;
                const batch = plan.pendingActivityIds.slice(index, index + BATCH_SIZE);
                const routes = await routeBatch(batch);
                mergeBatchResults(results, steadyMatchers, routes, forceIds);
                track();
                await yieldToUi();
            }
            // Rewrite the affected ledger entries; untouched segments keep their stored record.
            for(const [segmentId, bucket] of results) {
                const kept = bucket.full ? [] : existing.get(segmentId)
                    ?.filter(effort => !bucket.replace.has(effort.activityId)) ?? [];
                await putSegmentEffortsRecord({
                    segmentId, efforts: [...kept, ...bucket.efforts],
                });
            }
            await idb.putChecked(SEGMENT_EFFORTS_STORE, encodeMeta({
                activityIds: [...new Set([...(meta?.activityIds ?? []), ...keys.map(String)])],
                signatures: Object.fromEntries((Array.isArray(segments) ? segments : [])
                    .map(segment => [segment.id, segmentSignature(segment)])),
            }));
            revision++;
            return true;
        } finally {
            refreshInFlight = null;
        }
    });
    return refreshInFlight;
}
