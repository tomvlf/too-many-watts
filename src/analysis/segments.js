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

/** Distance in metres from every route point to the nearest point of the segment polyline. */
function distancesToSegment(segmentPoints, routePoints) {
    return routePoints.map(p => {
        let best = Infinity;
        for(let i = 1; i < segmentPoints.length; i++) {
            best = Math.min(best, pointToSegmentDistanceMeters(p, segmentPoints[i - 1], segmentPoints[i]));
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
    if(!Array.isArray(segmentLatlngs) || segmentLatlngs.length < 2) return [];
    const efforts = [];
    for(const activity of Array.isArray(activities) ? activities : []) {
        const latlngs = activity.latlngs || activity.map?.latlngs;
        if(!Array.isArray(latlngs) || latlngs.length < 2) continue;
        const window = findSegmentWindow(segmentLatlngs, latlngs);
        if(!window) continue;
        const power = activity.streams?.power;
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
