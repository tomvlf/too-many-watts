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
export const MAX_SEGMENT_ACTIVITIES = 500;
const CLIMB_CATEGORIES = ['hc', 'cat-1', 'cat-2', 'cat-3', 'cat-4',
    'short-hill', 'standard-climb', 'mountain-pass'];
const CLIMB_CONFIDENCE = ['provisional', 'suggested', 'automatic'];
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
    // Auto segments record which activities back them, so a resumed discovery scan can
    // union fresh evidence with already-persisted evidence instead of overwriting it.
    const activityIds = [...new Set(Array.isArray(raw.activityIds) ? raw.activityIds : [])]
        .filter(id => typeof id === 'string' && id).slice(0, MAX_SEGMENT_ACTIVITIES);
    const activityDays = [...new Set(Array.isArray(raw.activityDays) ? raw.activityDays : [])]
        .filter(day => typeof day === 'string' && day).slice(0, MAX_SEGMENT_ACTIVITIES);
    const sport = ['cycling', 'running'].includes(raw.sport) ? raw.sport : null;
    const classification = ['flat', 'sprint', 'climb'].includes(raw.classification) ? raw.classification : null;
    const climbCategory = CLIMB_CATEGORIES.includes(raw.climbCategory) ? raw.climbCategory : null;
    const climbConfidence = CLIMB_CONFIDENCE.includes(raw.climbConfidence)
        ? raw.climbConfidence : null;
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
        climbCategory,
        climbCategoryVersion: Number.isInteger(raw.climbCategoryVersion)
            ? raw.climbCategoryVersion : null,
        climbConfidence,
        altitudeSource: ['gps-altitude', 'dem-altitude', 'intervals-altitude', 'gpx-altitude']
            .includes(raw.altitudeSource)
            ? raw.altitudeSource : null,
        ...(activityIds.length ? {activityIds, activityDays} : {}),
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
        climbCategory: CLIMB_CATEGORIES.includes(record.climbCategory) ? record.climbCategory : null,
        climbCategoryVersion: Number.isInteger(record.climbCategoryVersion)
            ? record.climbCategoryVersion : null,
        climbConfidence: CLIMB_CONFIDENCE.includes(record.climbConfidence)
            ? record.climbConfidence : null,
        directional: record.directional === true,
        fingerprint: typeof record.fingerprint === 'string' ? record.fingerprint : null,
        evidenceCount: Number.isInteger(record.evidenceCount) ? record.evidenceCount : 0,
        evidenceDays: Number.isInteger(record.evidenceDays) ? record.evidenceDays : 0,
        discoveryVersion: Number.isInteger(record.discoveryVersion) ? record.discoveryVersion : null,
        enabled: record.enabled !== false,
        altitudeSource: ['gps-altitude', 'dem-altitude', 'intervals-altitude', 'gpx-altitude']
            .includes(record.altitudeSource) ? record.altitudeSource : null,
        activityIds: Array.isArray(record.activityIds) && record.activityIds.length
            ? record.activityIds.filter(id => typeof id === 'string') : null,
        activityDays: Array.isArray(record.activityDays) && record.activityDays.length
            ? record.activityDays.filter(day => typeof day === 'string') : null,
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
