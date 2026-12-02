/*
 * activity-data.js: on-device store for full synced activity data — sensor streams, the GPS
 * route and the derived route signature used by "Similar efforts". Records live in the
 * "activity-data" object store of the main database (schema version 4), keyed by the normalized
 * activity id. Binary fields are packed
 * typed arrays encoded as base64 so a full ride stays compact. This store is a derived cache:
 * the provider remains the source of truth, it is excluded from backups, and it rebuilds on the
 * next Intervals.icu sync. Bounds mirror the validation in models/intervals.js activityData().
 */

import { idb } from './idb.js';
import { heatmapCacheAdd, heatmapCacheRemove } from './heatmap-cache.js';

export const ACTIVITY_DATA_STORE = 'activity-data';
export const ACTIVITY_DATA_FORMAT_VERSION = 2;
export const MAX_RECORD_BYTES = 32 * 1024 * 1024;
export const TOTAL_BUDGET_BYTES = 100 * 1024 * 1024;
export const MAX_ROUTE_POINTS = 50_000;
const MAX_STREAM_SAMPLES = 200_000;

// Sentinel values that decode back to null, so missing samples stay unavailable, never zero.
const NULL_INT = -1;
const NULL_BYTE = 255;
let revision = 0;

/** Revision of packed-record writes/removals in this page, used to invalidate derived caches. */
export function getActivityDataRevision() {
    return revision;
}

/** Encode a typed array as base64, chunked so large rides do not blow the argument limit. */
export function packTypedArray(typed) {
    const bytes = new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength);
    let text = '';
    for(let offset = 0; offset < bytes.length; offset += 8192) {
        text += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
    }
    return btoa(text);
}

/** Decode base64 back into the requested typed-array constructor. */
export function unpackTypedArray(encoded, Ctor) {
    const text = atob(encoded);
    const bytes = new Uint8Array(text.length);
    for(let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
    return new Ctor(bytes.buffer);
}

/** Reject values outside the provider bounds; null stays null and never becomes a number. */
function validSample(value) {
    return value == null || (typeof value === 'number' && Number.isFinite(value));
}

function packStream(values, Ctor, clamp, nullValue) {
    if(!Array.isArray(values)) return undefined;
    if(values.length > MAX_STREAM_SAMPLES || values.some(value => !validSample(value))) {
        throw new Error('Invalid activity stream data.');
    }
    const packed = new Ctor(values.length);
    for(let i = 0; i < values.length; i++) {
        packed[i] = values[i] == null ? nullValue : clamp(values[i]);
    }
    return packTypedArray(packed);
}

function unpackStream(encoded, Ctor, nullValue) {
    const packed = unpackTypedArray(encoded, Ctor);
    const values = new Array(packed.length);
    for(let i = 0; i < packed.length; i++) values[i] = packed[i] === nullValue ? null : packed[i];
    return values;
}

const FLOAT_NULL = Number.NaN;
const packFloatStream = values => packStream(values, Float32Array, value => {
    if(value < -1e12 || value > 1e12) throw new Error('Activity stream value is out of range.');
    return value;
}, FLOAT_NULL);
const unpackFloatStream = encoded => {
    const values = unpackStream(encoded, Float32Array, FLOAT_NULL);
    return values.map(value => Number.isNaN(value) ? null : value);
};

const streamName = name => typeof name === 'string' && /^[a-z][a-z0-9_-]{0,63}$/.test(name);

/**
 * Validate and pack one activity's full data. raw shape:
 * {id, externalId, analyzed, start, streams: {time?, watts?, heartrate?, cadence?, ...},
 *  route: {latlngs: [[lat, lon], ...]}, signature?: {checksum, cellCount, cells, waypoints}}.
 * Route points are dropped when null, bounded, and strided down to MAX_ROUTE_POINTS; lat/lon are
 * quantized to E7 (fits Int32: 180e7 < 2^31). Returns the storable record with a byte size.
 */
export function encodeActivityData(raw) {
    if(typeof raw?.id !== 'string' || !raw.id) throw new Error('Activity data needs a stable id.');
    const streams = {};
    let bytes = 0;
    const add = (name, encoded, sampleBytes) => {
        if(encoded === undefined) return;
        streams[name] = encoded;
        bytes += sampleBytes;
    };
    add('time', packStream(raw.streams?.time, Int32Array, v => Math.max(0, Math.round(v)), NULL_INT), (raw.streams?.time?.length ?? 0) * 4);
    add('watts', packStream(raw.streams?.watts, Int16Array, v => Math.min(3000, Math.max(0, Math.round(v))), NULL_INT), (raw.streams?.watts?.length ?? 0) * 2);
    add('heartrate', packStream(raw.streams?.heartrate, Uint8Array, v => Math.min(254, Math.max(0, Math.round(v))), NULL_BYTE), raw.streams?.heartrate?.length ?? 0);
    add('cadence', packStream(raw.streams?.cadence, Uint8Array, v => Math.min(254, Math.max(0, Math.round(v))), NULL_BYTE), raw.streams?.cadence?.length ?? 0);
    const altitude = Array.isArray(raw.streams?.altitude) && raw.streams.altitude.some(value =>
        value != null && (value < -500 || value > 10000)) ? null : raw.streams?.altitude;
    if(Array.isArray(raw.streams?.altitude) && altitude === null) {
        throw new Error('Activity altitude is out of range.');
    }
    add('altitude', packFloatStream(altitude), (altitude?.length ?? 0) * 4);
    const streamTypes = {};
    for(const [name, values] of Object.entries(raw.streams ?? {})) {
        if(['time', 'watts', 'heartrate', 'cadence', 'altitude'].includes(name)) continue;
        if(!streamName(name)) throw new Error('Invalid activity stream name.');
        streams[name] = packFloatStream(values);
        bytes += (values?.length ?? 0) * 4;
        streamTypes[name] = 'float32';
    }

    let route;
    const latlngs = (raw.route?.latlngs ?? []).filter(point => point !== null);
    if(latlngs.length) {
        if(latlngs.length > MAX_STREAM_SAMPLES || latlngs.some(point => !Array.isArray(point) ||
            point.length < 2 || !Number.isFinite(point[0]) || !Number.isFinite(point[1]) ||
            Math.abs(point[0]) > 90 || Math.abs(point[1]) > 180)) {
            throw new Error('Invalid activity route data.');
        }
        const stride = Math.max(1, Math.ceil(latlngs.length / MAX_ROUTE_POINTS));
        const kept = latlngs.filter((_, index) => index % stride === 0);
        if(kept[kept.length - 1] !== latlngs[latlngs.length - 1]) kept.push(latlngs[latlngs.length - 1]);
        const packed = new Int32Array(kept.length * 2);
        kept.forEach(([lat, lon], index) => {
            packed[index * 2] = Math.round(lat * 1e7);
            packed[index * 2 + 1] = Math.round(lon * 1e7);
        });
        route = {latlngs: packTypedArray(packed), count: kept.length};
        bytes += packed.byteLength;
    }

    let signature;
    if(raw.signature && Number.isInteger(raw.signature.cellCount) && Array.isArray(raw.signature.cells)) {
        signature = {
            checksum: String(raw.signature.checksum ?? ''),
            cellCount: raw.signature.cellCount,
            // Cell keys combine two cell indices and exceed Int32; Float64 keeps them exact (< 2^53).
            cells: packTypedArray(Float64Array.from(raw.signature.cells)),
            waypoints: packTypedArray(Int32Array.from(raw.signature.waypoints ?? [])),
        };
        bytes += raw.signature.cells.length * 8 + (raw.signature.waypoints?.length ?? 0) * 4;
    }

    const record = {
        formatVersion: ACTIVITY_DATA_FORMAT_VERSION,
        id: raw.id,
        externalId: raw.externalId != null ? String(raw.externalId) : undefined,
        analyzed: raw.analyzed ?? null,
        start: typeof raw.start === 'string' ? raw.start : null,
        bytes,
        streams,
        streamTypes,
        advertisedStreamTypes: Array.isArray(raw.advertisedStreamTypes)
            ? raw.advertisedStreamTypes.filter(streamName) : [],
        altitudeSource: raw.altitudeSource === 'gpx-altitude' || raw.altitudeSource === 'intervals-altitude'
            ? raw.altitudeSource : null,
        unavailableResources: Array.isArray(raw.unavailableResources)
            ? raw.unavailableResources.map(String).slice(0, 100) : [],
        ...(route ? {route} : {}),
        ...(signature ? {signature} : {}),
    };
    if(bytes > MAX_RECORD_BYTES) throw new Error('Activity data record is too large.');
    return record;
}

/**
 * Unpack a stored record into the shape activityData() consumers expect:
 * {streams, map: {latlngs} | null, signature | null}.
 * options.streams limits which streams are unpacked (null = all); options.includeRoute=false
 * skips the GPS route. Page-level readers that only need the signature or two streams use the
 * narrow form: unpacking every 200k-sample stream of every ride froze mobile page loads.
 */
export function decodeActivityData(record, {streams: streamFilter = null, includeRoute = true} = {}) {
    if(!record) return null;
    const wanted = streamFilter ? new Set(streamFilter) : null;
    const streams = {};
    if(record.streams?.time && (!wanted || wanted.has('time'))) streams.time = unpackStream(record.streams.time, Int32Array, NULL_INT);
    if(record.streams?.watts && (!wanted || wanted.has('watts'))) streams.watts = unpackStream(record.streams.watts, Int16Array, NULL_INT);
    if(record.streams?.heartrate && (!wanted || wanted.has('heartrate'))) streams.heartrate = unpackStream(record.streams.heartrate, Uint8Array, NULL_BYTE);
    if(record.streams?.cadence && (!wanted || wanted.has('cadence'))) streams.cadence = unpackStream(record.streams.cadence, Uint8Array, NULL_BYTE);
    if(record.streams?.altitude && (!wanted || wanted.has('altitude'))) streams.altitude = unpackFloatStream(record.streams.altitude);
    for(const [name, encoding] of Object.entries(record.streamTypes ?? {})) {
        if(encoding === 'float32' && record.streams?.[name] && (!wanted || wanted.has(name))) {
            streams[name] = unpackFloatStream(record.streams[name]);
        }
    }
    let map = null;
    if(includeRoute && record.route?.latlngs) {
        const packed = unpackTypedArray(record.route.latlngs, Int32Array);
        const latlngs = [];
        for(let i = 0; i + 1 < packed.length; i += 2) latlngs.push([packed[i] / 1e7, packed[i + 1] / 1e7]);
        map = {latlngs};
    }
    let signature = null;
    if(record.signature?.cells) {
        signature = {
            checksum: record.signature.checksum,
            cellCount: record.signature.cellCount,
            cells: [...unpackTypedArray(record.signature.cells, Float64Array)],
            waypoints: [...unpackTypedArray(record.signature.waypoints ?? '', Int32Array)],
        };
    }
    return {
        formatVersion: Number.isInteger(record.formatVersion) ? record.formatVersion : 1,
        streams, map, signature,
        altitudeSource: record.altitudeSource ?? null,
        advertisedStreamTypes: Array.isArray(record.advertisedStreamTypes) ? [...record.advertisedStreamTypes] : [],
        unavailableResources: Array.isArray(record.unavailableResources) ? [...record.unavailableResources] : [],
    };
}

/** Read one packed record; null when absent or the store is not there yet. */
export async function getActivityData(id) {
    try { return await idb.getChecked(ACTIVITY_DATA_STORE, id) ?? null; }
    catch { return null; }
}

/** Read every packed record; empty when the store is not there yet. */
export async function getAllActivityData() {
    try { return await idb.getAllChecked(ACTIVITY_DATA_STORE) ?? []; }
    catch { return []; }
}

/**
 * Enforce the total storage budget: evict oldest-first by activity start until the summed byte
 * sizes fit. Records are derived provider data, so eviction never loses source data. The budget
 * is a parameter so tests can force eviction without writing 100 MB.
 */
export async function evictActivityData(budgetBytes = TOTAL_BUDGET_BYTES) {
    const records = await idb.getAllChecked(ACTIVITY_DATA_STORE);
    let total = records.reduce((sum, record) => sum + (record.bytes || 0), 0);
    if(total <= budgetBytes) return 0;
    const oldestFirst = [...records].sort((a, b) => String(a.start ?? '').localeCompare(String(b.start ?? '')));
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
    if(!record?.signature?.cells) return null;
    try {
        return [...unpackTypedArray(record.signature.cells, Float64Array)];
    } catch {
        return null;
    }
}

/**
 * Store one packed record, update the route-heatmap cache incrementally (so heatmap pages never
 * have to re-read the store), then evict if the budget was exceeded.
 */
export async function putActivityData(record, {evict = true} = {}) {
    await idb.putChecked(ACTIVITY_DATA_STORE, record);
    await heatmapCacheAdd(String(record.id), signatureCellsOf(record));
    revision++;
    return evict ? evictActivityData() : 0;
}
