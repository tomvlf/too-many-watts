import {haversineDistance} from '../activity/route-signature.js';

export const ROUTE_CORRIDOR_METERS = 90;

export function polylineDistance(points) {
    if(!Array.isArray(points)) return 0;
    let distance = 0;
    for(let index = 1; index < points.length; index++) {
        distance += haversineDistance(...points[index - 1], ...points[index]);
    }
    return distance;
}

function sampleCoveragePoints(points, sampleLimit = 200) {
    if(points.length <= sampleLimit) return points;
    const step = (points.length - 1) / (sampleLimit - 1);
    return Array.from({length: sampleLimit}, (_, index) =>
        points[Math.round(index * step)]);
}

export function routeCorridorCoverage(shorter, longer, {
    thresholdMeters = ROUTE_CORRIDOR_METERS, sampleLimit = 200,
} = {}) {
    if(!Array.isArray(shorter) || !Array.isArray(longer) ||
        shorter.length < 2 || longer.length < 2) return 0;
    const cellSize = 0.001;
    const byCell = new Map();
    const key = point => `${Math.floor(point[0] / cellSize)}:${Math.floor(point[1] / cellSize)}`;
    for(const point of longer) {
        const cell = key(point);
        const points = byCell.get(cell) ?? [];
        points.push(point);
        byCell.set(cell, points);
    }
    const sampled = sampleCoveragePoints(shorter, sampleLimit);
    const covered = sampled.filter(point => {
        const [latCell, lonCell] = key(point).split(':').map(Number);
        for(let latOffset = -1; latOffset <= 1; latOffset++) {
            for(let lonOffset = -1; lonOffset <= 1; lonOffset++) {
                const points = byCell.get(
                    `${latCell + latOffset}:${lonCell + lonOffset}`) ?? [];
                if(points.some(other => haversineDistance(...point, ...other) <=
                    thresholdMeters)) return true;
            }
        }
        return false;
    }).length;
    return sampled.length ? covered / sampled.length : 0;
}

export function sameClimbRoute(a, b) {
    if(a?.sport !== b?.sport || a?.classification !== b?.classification ||
        b?.classification !== 'climb' || !Array.isArray(a.points) ||
        !Array.isArray(b.points) || a.points.length < 2 || b.points.length < 2) return false;
    const aDistance = polylineDistance(a.points);
    const bDistance = polylineDistance(b.points);
    const shorter = aDistance <= bDistance ? a.points : b.points;
    const longer = shorter === a.points ? b.points : a.points;
    const coverage = routeCorridorCoverage(shorter, longer);
    const startDistance = haversineDistance(...a.points[0], ...b.points[0]);
    const endDistance = haversineDistance(...a.points.at(-1), ...b.points.at(-1));
    const reverseDistance = haversineDistance(...a.points[0], ...b.points.at(-1)) +
        haversineDistance(...a.points.at(-1), ...b.points[0]);
    if(reverseDistance < startDistance + endDistance) return false;
    const sharedEvidence = (a.activityIds ?? []).some(id =>
        (b.activityIds ?? []).includes(id));
    if(sharedEvidence && coverage >= 0.85) return true;
    if((startDistance <= ROUTE_CORRIDOR_METERS ||
        endDistance <= ROUTE_CORRIDOR_METERS) && coverage >= 0.85) return true;
    if(startDistance > ROUTE_CORRIDOR_METERS ||
        endDistance > ROUTE_CORRIDOR_METERS) return false;
    return Math.min(aDistance, bDistance) / Math.max(aDistance, bDistance) >= 0.75 &&
        coverage >= 0.8;
}
