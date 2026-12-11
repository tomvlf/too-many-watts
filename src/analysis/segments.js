/*
 * segments.js: user-defined segments (named stretches of a recorded GPS route) and the efforts
 * recorded over them, in the spirit of Dreeve's Segment domain (custom segments + effort
 * summaries matched with point-to-segment distances). Matching here works on raw latlngs:
 * a route "covers" a segment when a long enough contiguous stretch of it stays within a distance
 * threshold of the segment polyline. Pure functions.
 */

import { haversineDistance, densify, sanitize } from '../activity/route-signature.js';
import {ROUTE_CORRIDOR_METERS} from './route-corridor.js';

export const SEGMENT_MATCH_THRESHOLD_METERS = ROUTE_CORRIDOR_METERS;
export const SEGMENT_MIN_COVERAGE = 0.6;
export const SEGMENT_MATCH_STATUS = Object.freeze({
    matched: 'matched',
    routeUnavailable: 'route-unavailable',
    segmentUnavailable: 'segment-unavailable',
    sportMismatch: 'sport-mismatch',
    outsideCorridor: 'outside-corridor',
    insufficientCoverage: 'insufficient-coverage',
    wrongDirection: 'wrong-direction',
});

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

// Numeric cell key (latCell * 131072 + lonCell) instead of a string: the per-point neighbour
// lookups below run millions of times per page load and string keys dominated the profile.
const CELL_LON_SPAN = 131072;
const cellKey = (lat, lon) => Math.floor(lat / MATCH_CELL_DEG) * CELL_LON_SPAN +
    Math.floor(lon / MATCH_CELL_DEG);

const RAD = Math.PI / 180;
const EARTH_RADIUS_METERS = 6371000;

/**
 * Precomputed geometry of one densified segment, reused for every route point of every
 * activity: per edge the projection constants (which never depend on the route point) plus
 * the segment bounding box padded by the match threshold, so points provably farther than
 * SEGMENT_MATCH_THRESHOLD_METERS are rejected with four comparisons and no trigonometry.
 */
function prepareSegmentGeometry(segmentPoints) {
    const edges = [];
    const buckets = new Map();
    let minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
    for(let i = 1; i < segmentPoints.length; i++) {
        const a = segmentPoints[i - 1];
        const b = segmentPoints[i];
        const cosLat0 = Math.cos((a[0] + b[0]) / 2 * RAD);
        const abX = (b[1] - a[1]) * RAD * cosLat0;
        const abY = (b[0] - a[0]) * RAD;
        edges.push({aLat: a[0], aLon: a[1], cosLat0, abX, abY, abLen2: abX * abX + abY * abY});
        const key = cellKey((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
        const list = buckets.get(key);
        if(list) list.push(i - 1); else buckets.set(key, [i - 1]);
        if(a[0] < minLat) minLat = a[0];
        if(a[0] > maxLat) maxLat = a[0];
        if(b[0] < minLat) minLat = b[0];
        if(b[0] > maxLat) maxLat = b[0];
        if(a[1] < minLon) minLon = a[1];
        if(a[1] > maxLon) maxLon = a[1];
        if(b[1] < minLon) minLon = b[1];
        if(b[1] > maxLon) maxLon = b[1];
    }
    // Padding in degrees that provably covers the threshold: the equirectangular distance to any
    // segment point is at least the latitude gap (and the cos-scaled longitude gap) times R.
    const padLat = SEGMENT_MATCH_THRESHOLD_METERS / EARTH_RADIUS_METERS / RAD;
    const minAbsLat = Math.min(Math.abs(minLat), Math.abs(maxLat));
    const cosMin = Math.cos(minAbsLat * RAD);
    const padLon = cosMin > 0.01 ? padLat / cosMin : 180;
    return {edges, buckets,
        bbox: {minLat: minLat - padLat, maxLat: maxLat + padLat,
            minLon: minLon - padLon, maxLon: maxLon + padLon}};
}

// Match threshold in squared radians: comparing squared distances avoids a hypot per edge,
// and squaring is monotonic so the <= threshold decisions are unchanged.
const MATCH_THRESHOLD_RAD_SQ = (SEGMENT_MATCH_THRESHOLD_METERS / EARTH_RADIUS_METERS) ** 2;

/** Squared distance in radians from one route point to one precomputed segment edge. */
function pointToEdgeDistanceSq(p, edge) {
    const aX = (edge.aLon - p[1]) * RAD * edge.cosLat0;
    const aY = (edge.aLat - p[0]) * RAD;
    // Cheap reject: the closest point on the edge is within the edge's span of a, so a point
    // farther than the threshold from a in either axis cannot be within the threshold.
    if(Math.abs(aY) - Math.abs(edge.abY) > SEGMENT_MATCH_THRESHOLD_METERS / EARTH_RADIUS_METERS ||
        Math.abs(aX) - Math.abs(edge.abX) > SEGMENT_MATCH_THRESHOLD_METERS / EARTH_RADIUS_METERS) {
        return Infinity;
    }
    let t = edge.abLen2 > 0 ? (-aX * edge.abX - aY * edge.abY) / edge.abLen2 : 0;
    t = Math.max(0, Math.min(1, t));
    const cX = aX + edge.abX * t;
    const cY = aY + edge.abY * t;
    return cX * cX + cY * cY;
}

/**
 * Squared distance in radians from every route point to the nearest point of the segment
 * polyline. Segment edges are bucketed by the cell of their midpoint, so each route point only
 * checks the edges in its own and the 8 neighbouring cells: linear in route length instead of
 * routePoints × segmentEdges (which reached ~1B distance computations for long routes).
 * Points outside the padded segment bounding box are rejected before any edge lookup.
 */
function distancesToSegment(geometry, routePoints) {
    const {edges, buckets, bbox} = geometry;
    return routePoints.map(p => {
        if(p[0] < bbox.minLat || p[0] > bbox.maxLat || p[1] < bbox.minLon || p[1] > bbox.maxLon) {
            return Infinity;
        }
        const baseKey = cellKey(p[0], p[1]);
        let best = Infinity;
        for(let dx = -1; dx <= 1; dx++) {
            const rowKey = baseKey + dx * CELL_LON_SPAN;
            for(let dy = -1; dy <= 1; dy++) {
                const edgeIndexes = buckets.get(rowKey + dy);
                if(!edgeIndexes) continue;
                for(const i of edgeIndexes) {
                    const distance = pointToEdgeDistanceSq(p, edges[i]);
                    if(distance < best) best = distance;
                }
            }
        }
        return best;
    });
}

/** Bounding box of a route; used to skip activities whose route cannot reach the segment. */
export function routeBBox(routePoints) {
    let minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
    for(const p of routePoints) {
        if(p[0] < minLat) minLat = p[0];
        if(p[0] > maxLat) maxLat = p[0];
        if(p[1] < minLon) minLon = p[1];
        if(p[1] > maxLon) maxLon = p[1];
    }
    return {minLat, maxLat, minLon, maxLon};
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
 * covers less than SEGMENT_MIN_COVERAGE of the segment length. `geometry` is the precomputed
 * segment geometry from prepareSegmentGeometry, so matching many routes against one segment
 * densifies and projects the segment only once.
 */
function findWindowInRoute(geometry, segmentMeters, route, routeBox = routeBBox(route)) {
    if(segmentMeters <= 0 || route.length < 2) {
        return {status: SEGMENT_MATCH_STATUS.routeUnavailable, window: null};
    }
    if(routeBox.maxLat < geometry.bbox.minLat || routeBox.minLat > geometry.bbox.maxLat ||
        routeBox.maxLon < geometry.bbox.minLon || routeBox.minLon > geometry.bbox.maxLon) {
        return {status: SEGMENT_MATCH_STATUS.outsideCorridor, window: null};
    }
    const distances = distancesToSegment(geometry, route);
    let best = null;
    let runStart = -1;
    for(let i = 0; i <= route.length; i++) {
        const close = i < route.length && distances[i] <= MATCH_THRESHOLD_RAD_SQ;
        if(close && runStart < 0) runStart = i;
        if(!close && runStart >= 0) {
            const candidate = {startIndex: runStart, endIndex: i - 1};
            if(!best || candidate.endIndex - candidate.startIndex > best.endIndex - best.startIndex) best = candidate;
            runStart = -1;
        }
    }
    if(!best) return {status: SEGMENT_MATCH_STATUS.outsideCorridor, window: null};
    const covered = route.slice(best.startIndex, best.endIndex + 1);
    const coveredMeters = polylineLength(covered);
    if(coveredMeters < segmentMeters * SEGMENT_MIN_COVERAGE) {
        return {status: SEGMENT_MATCH_STATUS.insufficientCoverage, window: null};
    }
    return {
        status: SEGMENT_MATCH_STATUS.matched,
        window: {...best, coveredMeters, segmentMeters},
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
    return findWindowInRoute(prepareSegmentGeometry(segment), segmentMeters, route).window;
}

export function createSegmentRouteMatcher(segment) {
    const segmentLatlngs = segment?.latlngs;
    if(segment?.enabled === false || !Array.isArray(segmentLatlngs) ||
        segmentLatlngs.length < 2) {
        return () => ({status: SEGMENT_MATCH_STATUS.segmentUnavailable});
    }
    const segmentPoints = densify(sanitize(segmentLatlngs), 0.0005, 25000);
    if(segmentPoints.length < 2) {
        return () => ({status: SEGMENT_MATCH_STATUS.segmentUnavailable});
    }
    const geometry = prepareSegmentGeometry(segmentPoints);
    const segmentMeters = polylineLength(segmentPoints);
    return activity => {
        if(segment.sport && activity?.sport !== segment.sport) {
            return {status: SEGMENT_MATCH_STATUS.sportMismatch};
        }
        const latlngs = activity?.latlngs || activity?.map?.latlngs;
        if(!Array.isArray(latlngs) || latlngs.length < 2) {
            return {status: SEGMENT_MATCH_STATUS.routeUnavailable};
        }
        const route = sanitize(latlngs);
        const matched = findWindowInRoute(geometry, segmentMeters, route,
            activity.bbox ?? routeBBox(route));
        if(matched.status !== SEGMENT_MATCH_STATUS.matched) return matched;
        const {window} = matched;
        if(segment.directional) {
            const routeStart = route[window.startIndex];
            const routeEnd = route[window.endIndex];
            const segmentStart = segmentLatlngs[0];
            const segmentEnd = segmentLatlngs.at(-1);
            if(!routeStart || !routeEnd ||
                haversineDistance(...routeStart, ...segmentStart) >
                    SEGMENT_MATCH_THRESHOLD_METERS ||
                haversineDistance(...routeEnd, ...segmentEnd) >
                    SEGMENT_MATCH_THRESHOLD_METERS) {
                return {status: SEGMENT_MATCH_STATUS.wrongDirection};
            }
        }
        return {...matched, route};
    };
}

/**
 * Efforts over one segment across activities. Each activity: {id, day, start, latlngs,
 * streams: {power, time}}. Returns efforts sorted fastest first:
 * [{activityId, day, start, duration, distance, averagePower}].
 */
export function createSegmentEffortMatcher(segment) {
    const matchRoute = createSegmentRouteMatcher(segment);
    return activities => {
        const efforts = [];
        for(const activity of Array.isArray(activities) ? activities : []) {
            const matched = matchRoute(activity);
            if(matched.status !== SEGMENT_MATCH_STATUS.matched) continue;
            const {route, window} = matched;
            const latlngs = activity.latlngs || activity.map?.latlngs;
            const power = activity.streams?.power ?? activity.streams?.watts;
            const time = activity.streams?.time;
            const indexes = Array.isArray(activity.streamIndexes)
                ? activity.streamIndexes
                : Array.isArray(time) && time.length === latlngs.length
                    ? latlngs.map((_, index) => index) : null;
            const streamIndex = routeIndex => Number.isInteger(indexes?.[routeIndex])
                ? indexes[routeIndex] : routeIndex;
            const streamStart = streamIndex(window.startIndex);
            const streamEnd = streamIndex(window.endIndex);
            let duration = null;
            let averagePower = null;
            const distance = window.coveredMeters;
            if(Array.isArray(time) && indexes) {
                const start = time[streamStart];
                const end = time[streamEnd];
                if(Number.isFinite(start) && Number.isFinite(end)) {
                    duration = Math.max(0, end - start);
                }
            }
            if(Array.isArray(power) && indexes) {
                const slice = power.slice(streamStart, streamEnd + 1);
                const valid = slice.filter(v => Number.isFinite(v) && v >= 0);
                if(valid.length) averagePower = valid.reduce((a, b) => a + b, 0) / valid.length;
            }
            efforts.push({activityId: String(activity.id ?? ''), day: activity.day ?? null,
                start: activity.start ?? null, duration, distance, averagePower, window});
        }
        return efforts;
    };
}

export function sortSegmentEfforts(efforts) {
    return [...efforts].sort((a, b) => {
        if(a.duration == null && b.duration != null) return 1;
        if(a.duration != null && b.duration == null) return -1;
        return (a.duration ?? 0) - (b.duration ?? 0) ||
            String(b.day ?? '').localeCompare(String(a.day ?? ''));
    });
}

export function segmentEfforts(segment, activities) {
    return sortSegmentEfforts(createSegmentEffortMatcher(segment)(activities));
}
