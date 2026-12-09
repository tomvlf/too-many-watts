/**
 * Matching of detected climbs against the vendored European climbs dataset (CycleTrip,
 * CC BY 4.0 — see european-climbs-data.md and the attribution fields below, which the
 * climb UI must display alongside any matched names). Pure analysis: no DOM, no storage.
 *
 * A detected climb matches a dataset side when the ride anchors to that side — its end
 * point reaches the side's hand-verified summit, or its start point begins at the side's
 * start — and the climb's route actually follows the side's road (corridor coverage over
 * the side track). Anchoring alone is not enough because several sides share one summit
 * and GPS noise alone is not proof of a road. A climb that anchors to neither endpoint
 * can still match when it follows most of the side's road (high corridor coverage in
 * both directions), which covers rides that join or leave the climb mid-road.
 */

import {haversineDistance} from '../activity/route-signature.js';
import europeanClimbsData from './european-climbs-data.json';

/** Attribution notice that must accompany every displayed match (CC BY 4.0). */
export const EUROPEAN_CLIMBS_ATTRIBUTION = europeanClimbsData.attribution;
export const EUROPEAN_CLIMBS_VERSION = europeanClimbsData.version;

const QUANTUM = europeanClimbsData.quantum;
/** Summit anchor: a matching climb ends within this distance of the side's summit. */
const SUMMIT_ANCHOR_METERS = 250;
/** Start anchor: a climb that stops short may instead anchor at the side's start. */
const START_ANCHOR_METERS = 250;
/**
 * Corridor tolerance: dataset track points can be several hundred meters apart, so
 * coverage is measured against the track line (point-to-segment), plus GPS error.
 */
const CORRIDOR_TOLERANCE_METERS = 200;
const MIN_SUMMIT_MATCH_COVERAGE = 0.4;
const MIN_START_MATCH_COVERAGE = 0.75;
/**
 * Endpoint-free match: the climb follows most of the side's road and covers most of the
 * side itself, so a ride that joins the climb mid-road or turns around early still names.
 */
const MIN_FOLLOW_COVERAGE = 0.6;
const MIN_SIDE_COVERAGE = 0.5;
/**
 * Anchor strength for choosing among several matching sides: a climb finishing at a
 * side's summit is stronger evidence than one merely starting at the side's start
 * (a shared approach road can start-anchor several sides), which in turn beats a
 * road-follow without endpoint anchors.
 */
const ANCHOR_RANK = {summit: 2, start: 1, road: 0};
/** A climb following the side's road cannot be much longer than the side itself. */
const MAX_LENGTH_RATIO = 1.35;
/** Summit grid cell (~2.2 km) for candidate lookup; the 3x3 neighborhood is scanned. */
const CELL_DEGREES = 0.02;
/** Corridor coverage is measured on at most this many climb points. */
const MAX_COVERAGE_POINTS = 200;

/** Decode one delta-encoded track into [lat, lon] points. */
function decodeTrack(packed) {
    const points = [[packed[0] / QUANTUM, packed[1] / QUANTUM]];
    let lat = packed[0];
    let lon = packed[1];
    for(let index = 2; index < packed.length; index += 2) {
        lat += packed[index];
        lon += packed[index + 1];
        points.push([lat / QUANTUM, lon / QUANTUM]);
    }
    return points;
}

const cellKey = point =>
    `${Math.floor(point[0] / CELL_DEGREES)}:${Math.floor(point[1] / CELL_DEGREES)}`;

function addToIndex(byCell, point, side) {
    const key = cellKey(point);
    const sides = byCell.get(key) ?? [];
    if(!sides.includes(side)) sides.push(side);
    byCell.set(key, sides);
}

/**
 * Decode the vendored asset into matchable sides plus grid indexes over each side's
 * summit, start and full track. Built once per page by the caller; matching many climbs
 * against the returned index is cheap.
 */
export function buildEuropeanClimbIndex(data = europeanClimbsData) {
    const sides = data.sides.map((side, id) => {
        const climb = data.climbs[side[0]];
        const track = decodeTrack(side[12]);
        return {
            id,
            slug: climb[0],
            name: climb[1],
            country: climb[2],
            region: climb[3],
            wikidataId: climb[4] ?? null,
            side: side[1],
            category: side[2],
            lengthKm: side[3],
            gainM: side[4],
            avgGradePct: side[5],
            maxGradePct: side[6],
            summitElevationM: side[7],
            summit: [side[8], side[9]],
            start: [side[10], side[11]],
            track,
            segments: track.slice(1).map((point, index) => [track[index], point]),
            url: `https://cycletrip.pro/climbs/${climb[0]}`,
        };
    });
    const bySummitCell = new Map();
    const byStartCell = new Map();
    const byTrackCell = new Map();
    for(const side of sides) {
        addToIndex(bySummitCell, side.summit, side);
        addToIndex(byStartCell, side.start, side);
        for(const point of side.track) addToIndex(byTrackCell, point, side);
    }
    return {sides, bySummitCell, byStartCell, byTrackCell};
}

function nearbySides(byCell, point) {
    const found = [];
    const latCell = Math.floor(point[0] / CELL_DEGREES);
    const lonCell = Math.floor(point[1] / CELL_DEGREES);
    for(let latOffset = -1; latOffset <= 1; latOffset++) {
        for(let lonOffset = -1; lonOffset <= 1; lonOffset++) {
            found.push(...(byCell.get(`${latCell + latOffset}:${lonCell + lonOffset}`) ?? []));
        }
    }
    return found;
}

function routeDistanceMeters(points) {
    let total = 0;
    for(let index = 1; index < points.length; index++) {
        total += haversineDistance(points[index - 1][0], points[index - 1][1],
            points[index][0], points[index][1]);
    }
    return total;
}

/**
 * Distance in meters from a point to a track segment, via a local equirectangular
 * projection around the point (accurate at the sub-kilometer segment scale).
 */
function pointToSegmentDistanceMeters(point, from, to) {
    const cosLat = Math.cos(point[0] * Math.PI / 180);
    const fromX = (from[1] - point[1]) * Math.PI / 180 * cosLat;
    const fromY = (from[0] - point[0]) * Math.PI / 180;
    const toX = (to[1] - point[1]) * Math.PI / 180 * cosLat;
    const toY = (to[0] - point[0]) * Math.PI / 180;
    const dx = toX - fromX;
    const dy = toY - fromY;
    const lengthSquared = dx * dx + dy * dy;
    const t = lengthSquared === 0 ? 0
        : Math.max(0, Math.min(1, -(fromX * dx + fromY * dy) / lengthSquared));
    return Math.hypot(fromX + t * dx, fromY + t * dy) * 6371000;
}

/**
 * Share of climb points that run within the corridor tolerance of the side track.
 * Measured point-to-segment so points between sparse dataset track points still
 * count as following the road.
 */
function corridorCoverage(points, segments) {
    let covered = 0;
    for(const point of points) {
        if(segments.some(([from, to]) =>
            pointToSegmentDistanceMeters(point, from, to) <= CORRIDOR_TOLERANCE_METERS)) {
            covered++;
        }
    }
    return points.length ? covered / points.length : 0;
}

/** Evenly sample at most MAX_COVERAGE_POINTS route points for corridor measurement. */
function sampleForCoverage(points) {
    if(points.length <= MAX_COVERAGE_POINTS) return points;
    const step = (points.length - 1) / (MAX_COVERAGE_POINTS - 1);
    return Array.from({length: MAX_COVERAGE_POINTS}, (_, index) =>
        points[Math.round(index * step)]);
}

/**
 * Match one detected climb (an object with `latlngs` or `points`, such as a stored climb
 * segment or a scan candidate) against the dataset. Returns the matched side's full
 * record with `matchCoverage` and `matchAnchor` ('summit', 'start' or 'road'), or null.
 * When several sides qualify (sides sharing a summit), the one whose road the climb
 * follows longest wins.
 */
export function matchEuropeanClimb(index, climb) {
    if(!index?.sides?.length) return null;
    const latlngs = Array.isArray(climb?.latlngs) ? climb.latlngs
        : Array.isArray(climb?.points) ? climb.points : null;
    if(!latlngs || latlngs.length < 2) return null;
    const start = latlngs[0];
    const finish = latlngs[latlngs.length - 1];
    const sampled = sampleForCoverage(latlngs);
    const possible = new Set([...nearbySides(index.bySummitCell, finish),
        ...nearbySides(index.byStartCell, start)]);
    for(const point of sampled) {
        for(const side of nearbySides(index.byTrackCell, point)) possible.add(side);
    }
    if(!possible.size) return null;
    const distanceMeters = routeDistanceMeters(latlngs);
    const climbSegments = sampled.slice(1).map((point, index) => [sampled[index], point]);
    let best = null;
    for(const side of possible) {
        if(side.lengthKm && distanceMeters > side.lengthKm * 1000 * MAX_LENGTH_RATIO) continue;
        const coverage = corridorCoverage(sampled, side.segments);
        const summitAnchor = haversineDistance(finish[0], finish[1],
            side.summit[0], side.summit[1]) <= SUMMIT_ANCHOR_METERS;
        const startAnchor = haversineDistance(start[0], start[1],
            side.start[0], side.start[1]) <= START_ANCHOR_METERS;
        const matched = summitAnchor && coverage >= MIN_SUMMIT_MATCH_COVERAGE
            ? 'summit' : startAnchor && coverage >= MIN_START_MATCH_COVERAGE
                ? 'start' : coverage >= MIN_FOLLOW_COVERAGE &&
                    corridorCoverage(side.track, climbSegments) >= MIN_SIDE_COVERAGE
                ? 'road' : null;
        if(!matched) continue;
        // Prefer the stronger anchor, then the longest-followed road, then the
        // side whose summit is nearest the climb's finish (sides sharing one
        // summit area would otherwise be resolved by candidate order).
        const rank = ANCHOR_RANK[matched];
        const finishDistance = haversineDistance(finish[0], finish[1],
            side.summit[0], side.summit[1]);
        const better = !best || rank > ANCHOR_RANK[best.matchAnchor]
            || (rank === ANCHOR_RANK[best.matchAnchor]
                && (coverage > best.matchCoverage + 1e-9
                    || (Math.abs(coverage - best.matchCoverage) <= 1e-9
                        && finishDistance < best.matchFinishDistance)));
        if(better) {
            best = {...side, matchCoverage: coverage, matchAnchor: matched,
                matchFinishDistance: finishDistance};
        }
    }
    return best;
}
