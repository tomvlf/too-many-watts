/*
 * activity-data.js: on-device store for full synced activity data — sensor streams, the GPS
 * route and the derived route signature used by "Similar efforts". Records live in the
 * "activity-data" object store of the main database (schema version 4), keyed by the normalized
 * activity id. Provider records are derived and rebuildable; retained local recordings are the
 * authoritative climb-route copy and are included in local backups.
 *
 * The pure encode/decode codec lives in activity-data-codec.js so heatmap-cache.js can read the
 * store without importing this module (the two must never form an import loop): this file adds
 * the revision counter, budget eviction and the heatmap-cache notifications on top, and
 * re-exports the codec for existing callers.
 */

import { idb } from './idb.js';
import { heatmapCacheAdd, heatmapCacheRemove } from './heatmap-cache.js';
import { ACTIVITY_DATA_STORE, TOTAL_BUDGET_BYTES, unpackTypedArray,
    getActivityData, getAllActivityData, decodeActivityData } from './activity-data-codec.js';
import { encodeRouteLine, simplifyRouteLine, MAX_ROUTE_LINE_POINTS } from '../analysis/heatmap.js';
import { signatureFor } from '../activity/route-signature.js';
import {localDay} from '../coaching/domain.js';
import {storedClimbInputFingerprint} from './activity-climbs.js';

export { ACTIVITY_DATA_STORE, ACTIVITY_DATA_FORMAT_VERSION, MAX_RECORD_BYTES, TOTAL_BUDGET_BYTES,
    MAX_ROUTE_POINTS, packTypedArray, unpackTypedArray, encodeActivityData, decodeActivityData,
    getActivityData, getAllActivityData, getAllActivityDataChecked } from './activity-data-codec.js';

let revision = 0;

/** Revision of packed-record writes/removals in this page, used to invalidate derived caches. */

export function getActivityDataRevision() {
    return revision;
}

// Ids stored in this page since the last drain. The segment-effort ledger takes the route-matching
// hit when activities are stored instead of on every page show; the drain hands the new ids to
// that background pass. Durability needs no extra persistence: a pass missed before shutdown is
// re-derived from the ledger meta diff on the next page visit.
const storedActivityDataIds = new Set();

/** New-and-updated packed-record ids since the previous call, then empty. */
export function drainStoredActivityDataIds() {
    const ids = [...storedActivityDataIds];
    storedActivityDataIds.clear();
    return ids;
}

export async function getAllActivityDataKeys() {
    return idb.getAllKeysChecked(ACTIVITY_DATA_STORE);
}

/**
 * Enforce the total storage budget: evict oldest-first by activity start until the summed byte
 * sizes fit. Provider data is derived and rebuildable; retained local recordings are never evicted.
 * The budget is a parameter so tests can force eviction without writing 100 MB.
 */

export async function evictActivityData(budgetBytes = TOTAL_BUDGET_BYTES) {
    const records = [];
    let total = 0;
    const keys = await idb.getAllKeysChecked(ACTIVITY_DATA_STORE);
    for(const key of keys) {
        const record = await idb.getChecked(ACTIVITY_DATA_STORE, key);
        if(!record) continue;
        const metadata = {id: record.id, start: record.start ?? null,
            bytes: record.bytes || 0, retained: record.retained === true};
        total += metadata.bytes;
        records.push(metadata);
    }
    if(total <= budgetBytes) return 0;
    const oldestFirst = [...records]
        .filter(record => record.retained !== true)
        .sort((a, b) => String(a.start ?? '').localeCompare(String(b.start ?? '')));
    const evicted = [];
    for(const record of oldestFirst) {
        if(total <= budgetBytes) break;
        evicted.push(record);
        total -= record.bytes || 0;
    }
    await idb.removeManyChecked(ACTIVITY_DATA_STORE, evicted.map(record => record.id));
    for(const record of evicted) heatmapCacheRemove(record.id);
    revision++;
    return evicted.length;
}

/** Signature cell keys of a packed record, already unpacked; null when it has no signature. */

function signatureCellsOf(record) {
    try {
        if(record?.route?.latlngs) {
            const packed = unpackTypedArray(record.route.latlngs, Int32Array);
            const latlngs = [];
            for(let i = 0; i + 1 < packed.length; i += 2) {
                latlngs.push([packed[i] / 1e7, packed[i + 1] / 1e7]);
            }
            const cells = signatureFor(latlngs).cells;
            return cells.length ? cells : null;
        }
        if(!record?.signature?.cells) return null;
        return [...unpackTypedArray(record.signature.cells, Float64Array)];
    } catch {
        return null;
    }
}

/**
 * Simplified track line of a packed record, delta-encoded for the route-heatmap cache; null
 * when it has no route. The line is strided down to the heatmap's point cap, so a long ride
 * costs a bounded number of cache bytes.
 */

function routeLineOf(record) {
    if(!record?.route?.latlngs) return null;
    try {
        const packed = unpackTypedArray(record.route.latlngs, Int32Array);
        const latlngs = [];
        for(let i = 0; i + 1 < packed.length; i += 2) latlngs.push([packed[i] / 1e7, packed[i + 1] / 1e7]);
        return encodeRouteLine(simplifyRouteLine(latlngs, MAX_ROUTE_LINE_POINTS));
    } catch {
        return null;
    }
}

/**
 * Store one packed record, update the route-heatmap cache incrementally (so heatmap pages never
 * have to re-read the store), then evict if the budget was exceeded. Stored routes also refresh
 * climb efforts unless the caller is already inside the discovery lock.
 */

export async function putActivityData(record, {
    evict = true, budgetBytes = TOTAL_BUDGET_BYTES, refreshEfforts = true,
} = {}) {
    if(record?.retained === true) {
        const existing = await idb.getAllChecked(ACTIVITY_DATA_STORE);
        const retainedBytes = existing
            .filter(item => item.id !== record.id && item.retained === true)
            .reduce((sum, item) => sum + (item.bytes || 0), 0);
        if(retainedBytes + (record.bytes || 0) > budgetBytes) {
            throw new Error('Retained local route data exceeds the local storage budget.');
        }
    }
    await idb.putChecked(ACTIVITY_DATA_STORE, record);
    await heatmapCacheAdd(String(record.id), signatureCellsOf(record), routeLineOf(record));
    storedActivityDataIds.add(String(record.id));
    revision++;
    if(refreshEfforts && ['cycling', 'running'].includes(record.sport)) {
        const {scanImportedClimbRoutes, automaticSegmentDiscoveryEnabled} =
            await import('./segment-discovery.js');
        const decoded = decodeActivityData(record, {
            streams: record.route?.altitudes ? [] : ['altitude'], includeSignature: false,
        });
        const route = decoded.map;
        const altitude = route?.altitudes ??
            (record.altitudeSource === 'intervals-altitude'
                ? route?.indexes.map(index => decoded.streams.altitude?.[index] ?? null)
                : decoded.streams.altitude?.length === route?.latlngs.length
                    ? decoded.streams.altitude : null);
        await scanImportedClimbRoutes([{
            id: record.id, sport: record.sport, indoor: record.indoor,
            day: record.day ?? (record.start ? localDay(record.start, record.timeZone ??
                Intl.DateTimeFormat().resolvedOptions().timeZone) : null),
            latlngs: route?.latlngs, routeAltitudes: altitude,
            altitudeSource: record.altitudeSource,
            inputFingerprint: storedClimbInputFingerprint(record),
        }], {link: automaticSegmentDiscoveryEnabled()});
    }
    const evicted = evict || record?.retained === true
        ? await evictActivityData(budgetBytes) : 0;
    if(refreshEfforts && record?.route?.latlngs) {
        try {
            const {refreshSegmentEfforts} = await import('./segment-efforts.js');
            await refreshSegmentEfforts();
        } catch(error) {
            console.error('Activity route stored, but climb effort refresh failed:', error);
        }
    }
    return evicted;
}
