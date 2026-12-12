import {idb} from './idb.js';
import {ACTIVITY_CLIMB_VERSION, climbInputFingerprint, validActivityClimbStats}
    from '../analysis/activity-climbs.js';
import {packTypedArray, unpackTypedArray} from './activity-data-codec.js';
import {MAX_SEGMENT_POINTS} from './segments.js';

export const ACTIVITY_CLIMBS_STORE = 'activity-climbs';

export function storedClimbInputFingerprint(record) {
    return climbInputFingerprint([
        record.sport, record.indoor, record.day, record.start, record.timeZone,
        record.altitudeSource, record.route?.latlngs, record.route?.indexes,
        record.route?.altitudes ?? record.streams?.altitude,
    ]);
}

export function encodeActivityClimbs(record) {
    if(typeof record?.id !== 'string' || !record.id ||
        typeof record.inputFingerprint !== 'string' ||
        !['analyzed', 'unavailable'].includes(record.status) ||
        !Array.isArray(record.candidates)) {
        throw new Error('Invalid per-activity climb record.');
    }
    return {...record, version: ACTIVITY_CLIMB_VERSION,
        candidates: record.candidates.map(candidate => {
            if(!Array.isArray(candidate.points) || candidate.points.length < 2 ||
                candidate.points.length > MAX_SEGMENT_POINTS ||
                candidate.points.some(point => !Array.isArray(point) || point.length !== 2 ||
                    !Number.isFinite(point[0]) || !Number.isFinite(point[1]) ||
                    Math.abs(point[0]) > 90 || Math.abs(point[1]) > 180) ||
                !Array.isArray(candidate.altitude) ||
                candidate.altitude.length !== candidate.points.length ||
                candidate.altitude.some(value => !Number.isFinite(value)) ||
                typeof candidate.fingerprint !== 'string' ||
                !validActivityClimbStats(candidate.stats)) {
                throw new Error('Invalid per-activity climb candidate.');
            }
            const points = Int32Array.from(candidate.points.flatMap(([lat, lon]) =>
                [Math.round(lat * 1e7), Math.round(lon * 1e7)]));
            return {...candidate, points: packTypedArray(points),
                altitude: packTypedArray(Float32Array.from(candidate.altitude))};
        })};
}

export function decodeActivityClimbs(record) {
    if(!record || record.version !== ACTIVITY_CLIMB_VERSION) return null;
    return {...record, candidates: record.candidates.map(candidate => {
        const packed = unpackTypedArray(candidate.points, Int32Array);
        const points = [];
        for(let index = 0; index < packed.length; index += 2) {
            points.push([packed[index] / 1e7, packed[index + 1] / 1e7]);
        }
        return {...candidate, points,
            altitude: [...unpackTypedArray(candidate.altitude, Float32Array)]};
    })};
}

export async function getActivityClimbs(id) {
    return decodeActivityClimbs(await idb.getChecked(ACTIVITY_CLIMBS_STORE, String(id)));
}

export async function putActivityClimbs(record) {
    await idb.putChecked(ACTIVITY_CLIMBS_STORE, encodeActivityClimbs(record));
}
