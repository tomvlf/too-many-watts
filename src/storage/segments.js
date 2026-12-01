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

/** Validate and pack one segment. raw shape: {id, name, latlngs: [[lat, lon], ...], createdAt}. */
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
    return {id: raw.id, name: raw.name.trim(), latlngs: packTypedArray(packed), count: latlngs.length,
        createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString()};
}

/** Unpack a stored segment into {id, name, latlngs, createdAt}. */
export function decodeSegment(record) {
    if(!record) return null;
    const packed = unpackTypedArray(record.latlngs, Int32Array);
    const latlngs = [];
    for(let i = 0; i < packed.length; i += 2) latlngs.push([packed[i] / 1e7, packed[i + 1] / 1e7]);
    return {id: record.id, name: record.name, latlngs, createdAt: record.createdAt ?? null};
}

export async function getAllSegments() {
    const records = await idb.getAllChecked(SEGMENTS_STORE) ?? [];
    return records.map(decodeSegment).filter(Boolean);
}

export async function putSegment(raw) {
    const encoded = encodeSegment(raw);
    await idb.putChecked(SEGMENTS_STORE, encoded);
    return decodeSegment(encoded);
}

export async function removeSegment(id) {
    await idb.removeChecked(SEGMENTS_STORE, String(id));
}
