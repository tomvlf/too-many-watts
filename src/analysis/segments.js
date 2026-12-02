/*
 * segments.js: user-defined segments (named stretches of a recorded GPS route) and the efforts
 * recorded over them, in the spirit of Dreeve's Segment domain (custom segments + effort
 * summaries matched with point-to-segment distances). Matching here works on raw latlngs:
 * a route "covers" a segment when a long enough contiguous stretch of it stays within a distance
 * threshold of the segment polyline. Pure functions.
 */

import { haversineDistance, densify, sanitize } from '../activity/route-signature.js';

export const SEGMENT_MATCH_THRESHOLD_METERS = 60;
export const SEGMENT_MIN_COVERAGE = 0.6;

/** Cross-track distance in metres from point p to the segment a→b (local equirectangular approximation around p). */
export function pointToSegmentDistanceMeters(p, a, b) {
    const [plat, plon] = p;
    const lat0 = ((a[0] + b[0]) / 2) * Math.PI / 180;
    // Planar coordinates in radians, with p as the origin.
    const toXY = ([lat, lon]) => [(lon - plon) * Math.PI / 180 * Math.cos(lat0), (lat - plat) * Math.PI / 180];
    const aXY = toXY(a);
    const bXY = toXY(b);
    const ab = [bXY[0] - aXY[0], bXY[1] - aXY[1]];
    const abLen2 = ab[0] ** 2 + ab[1] ** 2;
    let t = abLen2 > 0 ? ((0 - aXY[0]) * ab[0] + (0 - aXY[1]) * ab[1]) / abLen2 : 0;
    t = Math.max(0, Math.min(1, t));
    const closest = [aXY[0] + ab[0] * t, aXY[1] + ab[1] * t];
    return Math.hypot(closest[0], closest[1]) * 6371000; // radians on the sphere to metres
}

// Bucket size in degrees (~220 m in latitude, wider than the 60 m match threshold at any sane
// latitude), so one cell plus its 8 neighbours provably contain every segment edge that can be
// within the threshold of a route point.
const MATCH_CELL_DEG = 0.002;

const cellKey = (lat, lon) => `${Math.floor(lat / MATCH_CELL_DEG)}:${Math.floor(lon / MATCH_CELL_DEG)}`;

/**
 * Distance in metres from every route point to the nearest point of the segment polyline.
 * Segment edges are bucketed by the cell of their midpoint, so each route point only checks the
 * edges in its own and the 8 neighbouring cells: linear in route length instead of
 * routePoints × segmentEdges (which reached ~1B distance computations for long routes).
 */
function distancesToSegment(segmentPoints, routePoints) {
    const buckets = new Map();
    for(let i = 1; i < segmentPoints.length; i++) {
        const midLat = (segmentPoints[i - 1][0] + segmentPoints[i][0]) / 2;
        const midLon = (segmentPoints[i - 1][1] + segmentPoints[i][1]) / 2;
        const key = cellKey(midLat, midLon);
        const list = buckets.get(key);
        if(list) list.push(i); else buckets.set(key, [i]);
    }
    return routePoints.map(p => {
        const cx = Math.floor(p[0] / MATCH_CELL_DEG);
        const cy = Math.floor(p[1] / MATCH_CELL_DEG);
        let best = Infinity;
        for(let dx = -1; dx <= 1; dx++) {
            for(let dy = -1; dy <= 1; dy++) {
                const edges = buckets.get(`${cx + dx}:${cy + dy}`);
                if(!edges) continue;
                for(const i of edges) {
                    best = Math.min(best, pointToSegmentDistanceMeters(p, segmentPoints[i - 1], segmentPoints[i]));
                }
            }
        }
        return best;
    });
}

function polylineLength(points) {
    let total = 0;
    for(let i = 1; i < points.length; i++) {
        total += haversineDistance(points[i - 1][0], points[i - 1][1], points[i][0], points[i][1]);
    }
    return total;
}

/**
 * The segment's own measurements: polyline length and gradient percentages. Stored routes carry
 * no elevation, so gradients come back null (unavailable) instead of being fabricated as 0.
 */
export function segmentMetrics(segment) {
    const points = Array.isArray(segment?.latlngs) ? sanitize(segment.latlngs) : [];
    if(points.length < 2) return {distanceMeters: 0, averageGradientPct: null, maxGradientPct: null};
    const distanceMeters = polylineLength(densify(points, 0.0005, 25000));
    const altitude = Array.isArray(segment?.altitude) && segment.altitude.length === points.length
        && segment.altitude.every(Number.isFinite) ? segment.altitude : [];
    if(!altitude.length) return {distanceMeters, averageGradientPct: null, maxGradientPct: null};
    let maxGradientPct = 0;
    let covered = 0;
    for(let index = 1; index < points.length; index++) {
        const metres = haversineDistance(points[index - 1][0], points[index - 1][1],
            points[index][0], points[index][1]);
        if(!(metres > 0)) continue;
        covered += metres;
        maxGradientPct = Math.max(maxGradientPct, Math.abs(altitude[index] - altitude[index - 1]) / metres * 100);
    }
    return {
        distanceMeters,
        averageGradientPct: covered > 0 ? (altitude.at(-1) - altitude[0]) / covered * 100 : null,
        maxGradientPct: Number.isFinite(maxGradientPct) ? maxGradientPct : null,
    };
}

/**
 * Find the longest contiguous run of route points within SEGMENT_MATCH_THRESHOLD_METERS of the
 * segment, as {startIndex, endIndex, coveredMeters, segmentMeters}. Returns null when the run
 * covers less than SEGMENT_MIN_COVERAGE of the segment length.
 */
export function findSegmentWindow(segmentLatlngs, routeLatlngs) {
    const segment = densify(sanitize(segmentLatlngs), 0.0005, 25000);
    const route = sanitize(routeLatlngs);
    if(segment.length < 2 || route.length < 2) return null;
    const segmentMeters = polylineLength(segment);
    if(segmentMeters <= 0) return null;
    const distances = distancesToSegment(segment, route);
    let best = null;
    let runStart = -1;
    for(let i = 0; i <= route.length; i++) {
        const close = i < route.length && distances[i] <= SEGMENT_MATCH_THRESHOLD_METERS;
        if(close && runStart < 0) runStart = i;
        if(!close && runStart >= 0) {
            const candidate = {startIndex: runStart, endIndex: i - 1};
            if(!best || candidate.endIndex - candidate.startIndex > best.endIndex - best.startIndex) best = candidate;
            runStart = -1;
        }
    }
    if(!best) return null;
    const covered = route.slice(best.startIndex, best.endIndex + 1);
    const coveredMeters = polylineLength(covered);
    if(coveredMeters < segmentMeters * SEGMENT_MIN_COVERAGE) return null;
    return {...best, coveredMeters, segmentMeters};
}

/**
 * Efforts over one segment across activities. Each activity: {id, day, start, latlngs,
 * streams: {power, time}}. Returns efforts sorted fastest first:
 * [{activityId, day, start, duration, distance, averagePower}].
 */
export function segmentEfforts(segment, activities) {
    const segmentLatlngs = segment?.latlngs;
    if(segment?.enabled === false || !Array.isArray(segmentLatlngs) || segmentLatlngs.length < 2) return [];
    const efforts = [];
    for(const activity of Array.isArray(activities) ? activities : []) {
        if(segment?.sport && activity.sport !== segment.sport) continue;
        const latlngs = activity.latlngs || activity.map?.latlngs;
        if(!Array.isArray(latlngs) || latlngs.length < 2) continue;
        const window = findSegmentWindow(segmentLatlngs, latlngs);
        if(!window) continue;
        if(segment.directional) {
            const routeStart = latlngs[window.startIndex];
            const routeEnd = latlngs[window.endIndex];
            const segmentStart = segmentLatlngs[0];
            const segmentEnd = segmentLatlngs.at(-1);
            if(!routeStart || !routeEnd ||
                haversineDistance(...routeStart, ...segmentStart) > SEGMENT_MATCH_THRESHOLD_METERS ||
                haversineDistance(...routeEnd, ...segmentEnd) > SEGMENT_MATCH_THRESHOLD_METERS) continue;
        }
        const power = activity.streams?.power ?? activity.streams?.watts;
        const time = activity.streams?.time;
        let duration = null;
        let averagePower = null;
        let distance = window.coveredMeters;
        if(Array.isArray(power) && Array.isArray(time)) {
            const start = time[window.startIndex] ?? 0;
            const end = time[Math.min(window.endIndex, time.length - 1)] ?? start;
            duration = Math.max(0, end - start);
            const slice = power.slice(window.startIndex, window.endIndex + 1)
                .filter(v => Number.isFinite(v) && v >= 0);
            if(slice.length) averagePower = slice.reduce((a, b) => a + b, 0) / slice.length;
        }
        if(duration == null) {
            duration = window.endIndex - window.startIndex; // one-second samples
        }
        efforts.push({activityId: String(activity.id ?? ''), day: activity.day ?? null,
            start: activity.start ?? null, duration, distance, averagePower, window});
    }
    return efforts.sort((a, b) => (a.duration - b.duration) || String(b.day ?? '').localeCompare(String(a.day ?? '')));
}
