/*
 * activity-data-codec.js: pure encode/decode of full synced activity data — sensor streams, the
 * GPS route and the derived route signature. Binary fields are packed typed arrays encoded as
 * base64 so a full ride stays compact. This module owns no event wiring: activity-data.js adds
 * the IndexedDB store, the heatmap-cache notifications and the revision counter on top, and
 * heatmap-cache.js reads through here, so the storage modules never import each other in a loop.
 * Bounds mirror the validation in models/intervals.js activityData().
 */

import { idb } from './idb.js';

export const ACTIVITY_DATA_STORE = 'activity-data';

export const ACTIVITY_DATA_FORMAT_VERSION = 2;

export const MAX_RECORD_BYTES = 32 * 1024 * 1024;

export const TOTAL_BUDGET_BYTES = 100 * 1024 * 1024;

export const MAX_ROUTE_POINTS = 50_000;

const MAX_STREAM_SAMPLES = 200_000;
const FTP_BEST_SECONDS = 1200;
const powerBestEffortCache = new Map();

// Sentinel values that decode back to null, so missing samples stay unavailable, never zero.

const NULL_INT = -1;

const NULL_BYTE = 255;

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

/**
 * Find the maximum rolling mean in an array-like stream without building a second JavaScript
 * array. The codec's packed watts use -1 for missing samples. Long gaps remain pause boundaries;
 * gaps of at most ten samples are bridged with the previous finite reading.
 */
function slidingBestValues(values, seconds, nullValue = null) {
    if(!values || values.length < seconds) return null;
    let bestTotal = null;
    let ring = new Array(seconds);
    let ringCount = 0;
    let ringIndex = 0;
    let windowTotal = 0;
    let missing = 0;
    let last = null;

    const resetSegment = () => {
        ring = new Array(seconds);
        ringCount = 0;
        ringIndex = 0;
        windowTotal = 0;
    };
    const append = value => {
        if(ringCount < seconds) {
            ring[ringCount++] = value;
            if(ringCount === seconds) {
                windowTotal = ring.reduce((total, sample) => total + sample, 0);
                bestTotal = bestTotal == null ? windowTotal : Math.max(bestTotal, windowTotal);
            }
            return;
        }
        const outgoing = ring[ringIndex];
        ring[ringIndex] = value;
        ringIndex = (ringIndex + 1) % seconds;
        windowTotal += value - outgoing;
        bestTotal = bestTotal == null ? windowTotal : Math.max(bestTotal, windowTotal);
    };

    for(let i = 0; i < values.length; i++) {
        const value = values[i];
        if(value === nullValue || value == null || (typeof value === 'number' && Number.isNaN(value))) {
            missing++;
            continue;
        }
        if(!Number.isFinite(value) || value < 0) return null;
        if(missing > 10) resetSegment();
        else if(missing > 0 && ringCount > 0) {
            for(let bridged = 0; bridged < missing; bridged++) append(last);
        }
        missing = 0;
        last = value;
        append(value);
    }
    return bestTotal == null ? null : bestTotal / seconds;
}

/**
 * Return a ride's cached or directly calculated 20-minute best average without unpacking its full
 * watt stream into a JavaScript array. Existing records are decoded once and then reused via a
 * bounded id/key cache.
 */
export function powerBestEffort(record, seconds = FTP_BEST_SECONDS) {
    if(!record || !positiveSeconds(seconds)) return null;
    if(record.powerBestEffort?.seconds === seconds &&
       Number.isFinite(record.powerBestEffort.watts) && record.powerBestEffort.watts > 0) {
        return record.powerBestEffort.watts;
    }
    if(!record.streams?.watts) return null;
    const key = `${String(record.id ?? '')}:${String(record.bytes ?? '')}:${String(record.formatVersion ?? '')}:${record.streams.watts.length}`;
    const cached = powerBestEffortCache.get(key);
    if(cached?.seconds === seconds) return cached.watts;
    let packed;
    try {
        packed = unpackTypedArray(record.streams.watts, Int16Array);
    } catch {
        return null;
    }
    const watts = slidingBestValues(packed, seconds, NULL_INT);
    if(watts == null) return null;
    powerBestEffortCache.set(key, {seconds, watts});
    if(powerBestEffortCache.size > 1000) powerBestEffortCache.delete(powerBestEffortCache.keys().next().value);
    return watts;
}

function positiveSeconds(seconds) {
    return Number.isInteger(seconds) && seconds > 0;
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
 *  route: {latlngs: [[lat, lon], ...], altitudes?: [number|null, ...]}, signature?: {checksum, cellCount, cells, waypoints}}.
 * Route points are dropped when null, bounded, and strided down to MAX_ROUTE_POINTS; lat/lon are
 * quantized to E7 (fits Int32: 180e7 < 2^31). route.altitudes carries one altitude per route
 * point (null when that point has none) and is the altitude form climb detection consumes.
 * Returns the storable record with a byte size.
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
    const rawLatlngs = raw.route?.latlngs ?? [];
    const suppliedIndexes = Array.isArray(raw.route?.indexes) ? raw.route.indexes : null;
    const suppliedAltitudes = Array.isArray(raw.route?.altitudes) ? raw.route.altitudes : null;
    if(suppliedAltitudes && suppliedAltitudes.length !== rawLatlngs.length) {
        throw new Error('Invalid activity route data.');
    }
    const entries = rawLatlngs.flatMap((point, sourceIndex) => point === null ? [] : [{
        point,
        streamIndex: suppliedIndexes?.[sourceIndex] ?? sourceIndex,
        altitude: suppliedAltitudes?.[sourceIndex] ?? null,
    }]);
    if(entries.length) {
        if(entries.length > MAX_STREAM_SAMPLES || entries.some(({point, streamIndex, altitude}) =>
            !Array.isArray(point) || !Number.isInteger(streamIndex) || streamIndex < 0 ||
            point.length < 2 || !Number.isFinite(point[0]) || !Number.isFinite(point[1]) ||
            Math.abs(point[0]) > 90 || Math.abs(point[1]) > 180 || !validSample(altitude))) {
            throw new Error('Invalid activity route data.');
        }
        const stride = Math.max(1, Math.ceil(entries.length / MAX_ROUTE_POINTS));
        const kept = entries.filter((_, index) => index % stride === 0);
        if(kept.at(-1) !== entries.at(-1)) kept.push(entries.at(-1));
        const packed = new Int32Array(kept.length * 2);
        const indexes = new Int32Array(kept.length);
        kept.forEach(({point: [lat, lon], streamIndex}, index) => {
            packed[index * 2] = Math.round(lat * 1e7);
            packed[index * 2 + 1] = Math.round(lon * 1e7);
            indexes[index] = streamIndex;
        });
        route = {
            latlngs: packTypedArray(packed),
            indexes: packTypedArray(indexes),
            count: kept.length,
        };
        bytes += packed.byteLength + indexes.byteLength;
        if(suppliedAltitudes) {
            // Altitude per route point, NaN for null; written only when the caller has one,
            // so records without it stay visibly absent rather than all-null.
            const altitudes = new Float32Array(kept.length);
            kept.forEach(({altitude}, index) => {
                altitudes[index] = altitude == null ? Number.NaN : altitude;
            });
            route.altitudes = packTypedArray(altitudes);
            bytes += altitudes.byteLength;
        }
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

    const powerBestEffortWatts = slidingBestValues(
        Array.isArray(raw.streams?.watts) ? raw.streams.watts : null,
        FTP_BEST_SECONDS,
        null,
    );
    const record = {
        formatVersion: ACTIVITY_DATA_FORMAT_VERSION,
        id: raw.id,
        externalId: raw.externalId != null ? String(raw.externalId) : undefined,
        analyzed: raw.analyzed ?? null,
        start: typeof raw.start === 'string' ? raw.start : null,
        day: typeof raw.day === 'string' ? raw.day : null,
        sport: raw.sport === 'cycling' || raw.sport === 'running' ? raw.sport : null,
        indoor: typeof raw.indoor === 'boolean' ? raw.indoor : null,
        timeZone: typeof raw.timeZone === 'string' ? raw.timeZone : null,
        retained: raw.retained === true,
        bytes,
        streams,
        streamTypes,
        advertisedStreamTypes: Array.isArray(raw.advertisedStreamTypes)
            ? raw.advertisedStreamTypes.filter(streamName) : [],
        altitudeSource: ['gps-altitude', 'gpx-altitude', 'intervals-altitude', 'dem-altitude']
            .includes(raw.altitudeSource)
            ? raw.altitudeSource : null,
        unavailableResources: Array.isArray(raw.unavailableResources)
            ? raw.unavailableResources.map(String).slice(0, 100) : [],
        ...(Number.isFinite(powerBestEffortWatts) && powerBestEffortWatts > 0
            ? {powerBestEffort: {seconds: FTP_BEST_SECONDS, watts: powerBestEffortWatts}}
            : {}),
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

export function decodeActivityData(record, {
    streams: streamFilter = null, includeRoute = true, includeSignature = true,
} = {}) {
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
        const packedIndexes = record.route.indexes
            ? [...unpackTypedArray(record.route.indexes, Int32Array)]
            : [];
        const indexes = packedIndexes.length === latlngs.length &&
            packedIndexes.every(index => index >= 0)
            ? packedIndexes : Array.isArray(streams.time) &&
                streams.time.length === latlngs.length
                ? latlngs.map((_, index) => index) : null;
        // Altitude per route point (NaN unpacks to null): the only altitude form climb
        // detection consumes. Legacy records without it decode to null and are backfilled.
        const routeAltitudes = record.route.altitudes
            ? unpackFloatStream(record.route.altitudes) : null;
        map = {latlngs, indexes,
            altitudes: routeAltitudes?.length === latlngs.length ? routeAltitudes : null};
    }
    let signature = null;
    if(includeSignature && record.signature?.cells) {
        signature = {
            checksum: record.signature.checksum,
            cellCount: record.signature.cellCount,
            cells: [...unpackTypedArray(record.signature.cells, Float64Array)],
            waypoints: [...unpackTypedArray(record.signature.waypoints ?? '', Int32Array)],
        };
    }
    return {
        formatVersion: Number.isInteger(record.formatVersion) ? record.formatVersion : 1,
        day: typeof record.day === 'string' ? record.day : null,
        sport: record.sport === 'cycling' || record.sport === 'running' ? record.sport : null,
        indoor: typeof record.indoor === 'boolean' ? record.indoor : null,
        timeZone: typeof record.timeZone === 'string' ? record.timeZone : null,
        start: typeof record.start === 'string' ? record.start : null,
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

/** Read every packed record, reporting a storage failure to the caller instead of returning empty. */

export async function getAllActivityDataChecked() {
    return await idb.getAllChecked(ACTIVITY_DATA_STORE) ?? [];
}
