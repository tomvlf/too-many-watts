/**
 * User-defined segments: named stretches of a recorded GPS route, stored in the main IndexedDB
 * next to activity-data. Segments are small (name + quantized route points), so the activity-data
 * E7 packing is reused. Reads and writes use the Checked helpers and reject on failure, so a
 * storage problem never masquerades as an empty list or a successful delete.
 */

import { idb } from './idb.js';
import { packTypedArray, unpackTypedArray } from './activity-data.js';

export const SEGMENTS_STORE = 'segments';
export const MAX_SEGMENT_POINTS = 5000;
export const MAX_SEGMENT_NAME = 80;
let revision = 0;

export function getSegmentsRevision() {
    return revision;
}

/** Validate and pack one segment. */
export function encodeSegment(raw) {
    if(typeof raw?.id !== 'string' || !raw.id) throw new Error('Segment needs a stable id.');
    if(typeof raw?.name !== 'string' || !raw.name.trim() || raw.name.length > MAX_SEGMENT_NAME) {
        throw new Error(`Segment name must be 1-${MAX_SEGMENT_NAME} characters.`);
    }
    const latlngs = (Array.isArray(raw.latlngs) ? raw.latlngs : []).filter(p => Array.isArray(p) && p.length >= 2);
    if(latlngs.length < 2 || latlngs.length > MAX_SEGMENT_POINTS ||
       latlngs.some(([lat, lon]) => !Number.isFinite(lat) || !Number.isFinite(lon) ||
           Math.abs(lat) > 90 || Math.abs(lon) > 180)) {
        throw new Error(`Segment route must have 2-${MAX_SEGMENT_POINTS} valid [lat, lon] points.`);
    }
    const packed = new Int32Array(latlngs.length * 2);
    latlngs.forEach(([lat, lon], index) => {
        packed[index * 2] = Math.round(lat * 1e7);
        packed[index * 2 + 1] = Math.round(lon * 1e7);
    });
    const altitude = Array.isArray(raw.altitude) && raw.altitude.length === latlngs.length &&
        raw.altitude.every(value => Number.isFinite(value))
        ? Float32Array.from(raw.altitude) : null;
    const source = raw.source === 'auto' ? 'auto' : 'manual';
    const sport = ['cycling', 'running'].includes(raw.sport) ? raw.sport : null;
    const classification = ['flat', 'sprint', 'climb'].includes(raw.classification) ? raw.classification : null;
    return {
        id: raw.id, name: raw.name.trim(), latlngs: packTypedArray(packed), count: latlngs.length,
        createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
        source, sport, classification, directional: source === 'auto' && raw.directional !== false,
        fingerprint: typeof raw.fingerprint === 'string' && raw.fingerprint
            ? raw.fingerprint.slice(0, 100) : null,
        evidenceCount: Number.isInteger(raw.evidenceCount) && raw.evidenceCount >= 0
            ? raw.evidenceCount : 0,
        evidenceDays: Number.isInteger(raw.evidenceDays) && raw.evidenceDays >= 0
            ? raw.evidenceDays : 0,
        discoveryVersion: Number.isInteger(raw.discoveryVersion) ? raw.discoveryVersion : null,
        enabled: raw.enabled !== false,
        altitudeSource: raw.altitudeSource === 'intervals-altitude' || raw.altitudeSource === 'gpx-altitude'
            ? raw.altitudeSource : null,
        ...(altitude ? {altitude: packTypedArray(altitude)} : {}),
    };
}

/** Unpack a stored segment into {id, name, latlngs, createdAt}. */
export function decodeSegment(record) {
    if(!record) return null;
    const packed = unpackTypedArray(record.latlngs, Int32Array);
    const latlngs = [];
    for(let i = 0; i < packed.length; i += 2) latlngs.push([packed[i] / 1e7, packed[i + 1] / 1e7]);
    const altitude = record.altitude
        ? [...unpackTypedArray(record.altitude, Float32Array)] : [];
    return {
        id: record.id, name: record.name, latlngs, altitude, createdAt: record.createdAt ?? null,
        source: record.source === 'auto' ? 'auto' : 'manual',
        sport: ['cycling', 'running'].includes(record.sport) ? record.sport : null,
        classification: ['flat', 'sprint', 'climb'].includes(record.classification) ? record.classification : null,
        directional: record.directional === true,
        fingerprint: typeof record.fingerprint === 'string' ? record.fingerprint : null,
        evidenceCount: Number.isInteger(record.evidenceCount) ? record.evidenceCount : 0,
        evidenceDays: Number.isInteger(record.evidenceDays) ? record.evidenceDays : 0,
        discoveryVersion: Number.isInteger(record.discoveryVersion) ? record.discoveryVersion : null,
        enabled: record.enabled !== false,
        altitudeSource: record.altitudeSource ?? null,
    };
}

export async function getAllSegments() {
    const records = await idb.getAllChecked(SEGMENTS_STORE) ?? [];
    return records.map(decodeSegment).filter(Boolean);
}

export async function putSegment(raw) {
    const encoded = encodeSegment(raw);
    await idb.putChecked(SEGMENTS_STORE, encoded);
    revision++;
    return decodeSegment(encoded);
}

export async function removeSegment(id) {
    await idb.removeChecked(SEGMENTS_STORE, String(id));
    revision++;
}

export async function updateSegment(id, changes) {
    const record = await idb.getChecked(SEGMENTS_STORE, String(id));
    if(!record) throw new Error('Segment no longer exists. Reload the page and retry.');
    const segment = decodeSegment(record);
    return putSegment({...segment, ...changes, id: segment.id});
}
