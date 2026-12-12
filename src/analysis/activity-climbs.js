import {haversineDistance} from '../activity/route-signature.js';

export const ACTIVITY_CLIMB_VERSION = 1;

export function climbInputFingerprint(parts) {
    let hash = 0x811c9dc5;
    for(const part of parts) {
        for(const character of String(part ?? 'unavailable')) {
            hash = Math.imul(hash ^ character.charCodeAt(0), 0x01000193) >>> 0;
        }
        hash = Math.imul(hash ^ 255, 0x01000193) >>> 0;
    }
    return `${ACTIVITY_CLIMB_VERSION}-${hash.toString(16).padStart(8, '0')}`;
}

export function validActivityClimbStats(stats) {
    const fields = ['distanceMeters', 'gainMeters', 'lossMeters', 'netGainMeters', 'gradePct', 'fiets'];
    if(!stats || Object.keys(stats).length !== fields.length + 1 ||
        fields.some(field => !Number.isFinite(stats[field])) ||
        stats.distanceMeters <= 0 || stats.gainMeters < 0 || stats.lossMeters < 0 ||
        stats.fiets < 0 || !stats.windows || Object.keys(stats.windows).length !== 3) return false;
    return [100, 500, 1000].every(meters => {
        const window = stats.windows[meters];
        return window === null || Boolean(window && Object.keys(window).length === 4 &&
            ['distanceMeters', 'gradePct', 'startMeters', 'endMeters']
                .every(field => Number.isFinite(window[field])) &&
            window.distanceMeters === meters && window.startMeters >= 0 &&
            window.endMeters <= stats.distanceMeters + 0.001 &&
            Math.abs(window.endMeters - window.startMeters - meters) < 0.001);
    });
}

/** Calculate immutable per-occurrence stats once, alongside detection rather than rendering. */
export function activityClimbStats(candidate) {
    const {points, altitude} = candidate;
    const distances = [0];
    let gain = 0, loss = 0;
    for(let index = 1; index < points.length; index++) {
        distances.push(distances[index - 1] + haversineDistance(
            ...points[index - 1], ...points[index]));
        const delta = altitude[index] - altitude[index - 1];
        if(delta > 0) gain += delta; else loss -= delta;
    }
    const distanceMeters = distances.at(-1);
    const netGainMeters = altitude.at(-1) - altitude[0];
    const windows = {};
    for(const meters of [100, 500, 1000]) {
        let vertex = 0, finishVertex = 0, left = 1, right = 1;
        let best = null;
        // A piecewise-linear profile changes window slope at either endpoint's vertices.
        while(vertex < distances.length || finishVertex < distances.length) {
            const startVertex = distances[vertex] ?? Infinity;
            const endVertex = (distances[finishVertex] ?? Infinity) - meters;
            const start = Math.min(startVertex, endVertex);
            if(startVertex === start) vertex++;
            if(endVertex === start) finishVertex++;
            if(start < 0) continue;
            const target = start + meters;
            if(target > distanceMeters) break;
            while(left < distances.length && distances[left] < start) left++;
            while(right < distances.length && distances[right] < target) right++;
            if(right >= distances.length) break;
            const startSpan = distances[left] - distances[left - 1];
            const startFraction = startSpan > 0 ? (start - distances[left - 1]) / startSpan : 0;
            const startAltitude = altitude[left - 1] +
                (altitude[left] - altitude[left - 1]) * startFraction;
            const span = distances[right] - distances[right - 1];
            const fraction = span > 0 ? (target - distances[right - 1]) / span : 0;
            const endAltitude = altitude[right - 1] +
                (altitude[right] - altitude[right - 1]) * fraction;
            const gradePct = (endAltitude - startAltitude) / meters * 100;
            if(!best || gradePct > best.gradePct) {
                best = {distanceMeters: meters, gradePct,
                    startMeters: start, endMeters: target};
            }
        }
        windows[meters] = best;
    }
    return {
        distanceMeters, gainMeters: gain, lossMeters: loss, netGainMeters,
        gradePct: netGainMeters / distanceMeters * 100,
        fiets: netGainMeters ** 2 / (distanceMeters * 10),
        windows,
    };
}
