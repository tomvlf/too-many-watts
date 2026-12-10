/*
 * route-signature.js: pure route matching for "Similar efforts", ported from Dreeve's
 * "Similar activities" (dreeveapp/dreeve: RouteGrid, RouteWaypoints, GeoMath,
 * FindRouteMatchesQueryHandler). A route signature is the set of ~111 m grid cells a
 * densified route passes through plus a few arc-length-equidistant waypoints; two routes
 * match when their cell sets overlap enough and the waypoints barely drift apart.
 *
 * Input is raw [lat, lng] pairs (what the Intervals.icu /activity/{id}/map endpoint returns),
 * not an encoded polyline, so the checksum hashes the quantized latlngs instead. All
 * functions are pure calculations: they never read storage or touch the network.
 */

export const GRID = Object.freeze({
    GRID_SIZE: 100,                    // cell size in E5 units => 0.001 deg (~111 m)
    DENSIFY_STEP_IN_DEGREES: 0.0005,   // ~55 m between densified points
    DENSIFY_MAX_COORDINATES: 25000,
    THRESHOLD: 0.75,                   // min intersection / max(cellCounts), and cell-count band
    MIN_CELL_COUNT: 10,                // shorter routes never match
    MAX_DISTANCE_RATIO: 0.9,           // candidate distance within [d*0.9, d/0.9]
    WAYPOINT_COUNT: 7,                 // arc-length-equidistant waypoints
    MAX_WAYPOINT_DRIFT_RATIO: 0.10,    // of the shorter distance ...
    MAX_WAYPOINT_DRIFT_IN_METER: 2000, // ... but never more than 2 km
});

/** Discard an implausible jump instead of drawing or densifying a chord across distant places. */
export const ROUTE_SEGMENT_MAX_JUMP_METRES = 10_000;

const LAT_OFFSET = 9_000_000;
const LNG_OFFSET = 18_000_000;
const LNG_CELL_COUNT = Math.floor(36_000_000 / GRID.GRID_SIZE) + 1;
const EARTH_RADIUS_IN_METERS = 6371000;

/** Great-circle distance in metres between two lat/lng points (Dreeve's GeoMath::haversineDistance). */
export function haversineDistance(lat1, lon1, lat2, lon2) {
    const dLat = lat2 - lat1;
    let dLon = lon2 - lon1;
    if(dLon > 180) dLon -= 360;
    if(dLon < -180) dLon += 360;
    const a = Math.sin(dLat * Math.PI / 360) ** 2 +
        Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
        Math.sin(dLon * Math.PI / 360) ** 2;
    return EARTH_RADIUS_IN_METERS * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, Math.min(1, 1 - a))));
}

/** Drop non-finite and out-of-range points and wrap longitude into [-180, 180). */
export function sanitize(latlngs) {
    const out = [];
    for(const [lat, lon] of latlngs) {
        if(!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
        if(Math.abs(lat) > 90) continue;
        let wrapped = lon;
        if(Math.abs(wrapped) > 180) wrapped = ((wrapped + 180) % 360 + 360) % 360 - 180;
        out.push([lat, wrapped]);
    }
    return out;
}

/** Split valid route points at disjoint jumps and reject the common [0, 0] null fix. */
export function sanitizeRouteSegments(latlngs) {
    const valid = [];
    for(const [lat, lon] of Array.isArray(latlngs) ? latlngs : []) {
        if(!Number.isFinite(lat) || !Number.isFinite(lon) ||
            Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
        if(lat === 0 && lon === 0) continue;
        let wrapped = lon;
        if(Math.abs(wrapped) > 180) wrapped = ((wrapped + 180) % 360 + 360) % 360 - 180;
        valid.push([lat, wrapped]);
    }
    const filtered = [];
    for(let index = 0; index < valid.length; index++) {
        const point = valid[index];
        if(index > 0 && index + 1 < valid.length) {
            const previous = valid[index - 1];
            const next = valid[index + 1];
            const previousDistance = haversineDistance(previous[0], previous[1], point[0], point[1]);
            const nextDistance = haversineDistance(point[0], point[1], next[0], next[1]);
            const neighbourDistance = haversineDistance(previous[0], previous[1], next[0], next[1]);
            if(previousDistance > ROUTE_SEGMENT_MAX_JUMP_METRES &&
                nextDistance > ROUTE_SEGMENT_MAX_JUMP_METRES &&
                neighbourDistance < ROUTE_SEGMENT_MAX_JUMP_METRES) continue;
        }
        filtered.push(point);
    }
    const segments = [];
    let segment = [];
    for(let index = 0; index < filtered.length; index++) {
        const point = filtered[index];
        if(segment.length) {
            const previous = segment[segment.length - 1];
            if(haversineDistance(previous[0], previous[1], point[0], point[1]) >
                ROUTE_SEGMENT_MAX_JUMP_METRES) {
                if(segment.length) segments.push(segment);
                segment = [];
            }
        }
        segment.push(point);
    }
    if(segment.length) segments.push(segment);
    return segments;
}

/** Return the longest continuous GPS segment; disjoint travel never becomes a heatmap chord. */
export function sanitizeRoute(latlngs) {
    let longest = [];
    let longestLength = -1;
    for(const segment of sanitizeRouteSegments(latlngs)) {
        let length = 0;
        for(let index = 1; index < segment.length; index++) {
            length += haversineDistance(
                segment[index - 1][0], segment[index - 1][1],
                segment[index][0], segment[index][1]);
        }
        if(length > longestLength) {
            longest = segment;
            longestLength = length;
        }
    }
    return longest;
}

function shortestLongitudeDelta(from, to) {
    let delta = to - from;
    if(delta > 180) delta -= 360;
    if(delta < -180) delta += 360;
    return delta;
}

/** Interpolate points so no step exceeds maxStepInDegrees, capped at maxCoordinates points. */
export function densify(latlngs, maxStepInDegrees = 0.002, maxCoordinates = 25000) {
    if(latlngs.length < 2) return latlngs;
    let length = 0;
    for(let i = 1; i < latlngs.length; i++) {
        length += Math.hypot(shortestLongitudeDelta(latlngs[i - 1][1], latlngs[i][1]),
            latlngs[i][0] - latlngs[i - 1][0]);
    }
    const step = Math.max(maxStepInDegrees, length / maxCoordinates);
    const out = [latlngs[0]];
    for(let i = 1; i < latlngs.length; i++) {
        const [prevLat, prevLon] = latlngs[i - 1];
        const [lat, lon] = latlngs[i];
        const dLon = shortestLongitudeDelta(prevLon, lon);
        const dLat = lat - prevLat;
        const steps = Math.ceil(Math.hypot(dLon, dLat) / step);
        for(let s = 1; s < steps; s++) {
            out.push([prevLat + dLat * s / steps, prevLon + dLon * s / steps]);
        }
        out.push([lat, lon]);
    }
    return out;
}

/** Sorted integer cell keys covering the densified route (Dreeve's RouteGrid::cellsFor). */
export function cellsFor(latlngs) {
    const cells = new Set();
    for(const [lat, lon] of densify(sanitizeRoute(latlngs), GRID.DENSIFY_STEP_IN_DEGREES, GRID.DENSIFY_MAX_COORDINATES)) {
        const latE5 = Math.round(lat * 100_000);
        const lonE5 = Math.round(lon * 100_000);
        cells.add(Math.floor((latE5 + LAT_OFFSET) / GRID.GRID_SIZE) * LNG_CELL_COUNT +
            Math.floor((lonE5 + LNG_OFFSET) / GRID.GRID_SIZE));
    }
    return [...cells].sort((a, b) => a - b);
}

/** WAYPOINT_COUNT points at equal arc-length fractions, as interleaved E5 ints (lat, lon, ...). */
export function waypointsFor(latlngs) {
    const coords = densify(sanitizeRoute(latlngs), GRID.DENSIFY_STEP_IN_DEGREES, GRID.DENSIFY_MAX_COORDINATES);
    if(coords.length < 2) return [];
    const cumulative = [0];
    for(let i = 1; i < coords.length; i++) {
        cumulative.push(cumulative[i - 1] + Math.hypot(
            shortestLongitudeDelta(coords[i - 1][1], coords[i][1]), coords[i][0] - coords[i - 1][0]));
    }
    const total = cumulative[coords.length - 1];
    if(total <= 0) return [];
    const waypoints = [];
    let index = 0;
    for(let n = 1; n <= GRID.WAYPOINT_COUNT; n++) {
        const target = total * n / (GRID.WAYPOINT_COUNT + 1);
        while(index < coords.length - 1 && cumulative[index] < target) index++;
        waypoints.push(Math.round(coords[index][0] * 100_000), Math.round(coords[index][1] * 100_000));
    }
    return waypoints;
}

/** Checksum over the algorithm parameters and quantized latlngs, to detect route changes on re-sync. */
export function checksumFor(latlngs) {
    let hash = 0x811c9dc5;
    const mix = value => {
        hash ^= value & 0xffff;
        hash = Math.imul(hash, 0x01000193) >>> 0;
        hash ^= (value >>> 16) & 0xffff;
        hash = Math.imul(hash, 0x01000193) >>> 0;
    };
    mix(GRID.GRID_SIZE); mix(Math.round(GRID.DENSIFY_STEP_IN_DEGREES * 1e9));
    mix(GRID.WAYPOINT_COUNT); mix(latlngs.length);
    for(const [lat, lon] of latlngs) { mix(Math.round(lat * 100_000)); mix(Math.round(lon * 100_000)); }
    return hash.toString(16).padStart(8, '0');
}

/** Full signature for a latlng route: checksum, sorted cell keys and equidistant waypoints. */
export function signatureFor(latlngs) {
    const route = sanitizeRoute(latlngs);
    const cells = cellsFor(route);
    return {checksum: checksumFor(route), cellCount: cells.length, cells, waypoints: waypointsFor(route)};
}

/** Max pairwise haversine distance (metres) between two waypoint sets; Infinity when shapes differ. */
export function maxWaypointDriftMeters(a, b) {
    if(a.length !== b.length || !a.length) return Infinity;
    let max = 0;
    for(let i = 0; i < a.length; i += 2) {
        max = Math.max(max, haversineDistance(a[i] / 100_000, a[i + 1] / 100_000, b[i] / 100_000, b[i + 1] / 100_000));
    }
    return max;
}

/**
 * Find activities that follow (nearly) the same route as the subject — the port of Dreeve's
 * FindRouteMatchesQueryHandler. subject and candidates are {signature, activity} pairs where
 * activity carries {id, name, sport, indoor, distance (m), movingTime (s), averageSpeed (m/s),
 * start}. Candidates must share sport and indoor flag, sit within the distance and cell-count
 * bands, overlap >= THRESHOLD of the larger cell set, and keep waypoint drift under
 * min(10% of the shorter distance, 2 km). Returns matches fastest-first (movingTime, then
 * start, then id), each with 1-based rank, recencyRank and speedRank, and isCurrentActivity.
 */
export function findRouteMatches(subject, candidates) {
    const {signature: s, activity: sa} = subject;
    if(s.cellCount < GRID.MIN_CELL_COUNT) return [];
    const matches = [];
    for(const {signature: c, activity: ca} of candidates) {
        if(ca.sport !== sa.sport || Boolean(ca.indoor) !== Boolean(sa.indoor)) continue;
        if(!(ca.distance >= sa.distance * GRID.MAX_DISTANCE_RATIO &&
             ca.distance <= sa.distance / GRID.MAX_DISTANCE_RATIO)) continue;
        if(c.cellCount < GRID.MIN_CELL_COUNT ||
           c.cellCount < s.cellCount * GRID.THRESHOLD || c.cellCount > s.cellCount / GRID.THRESHOLD) continue;
        // Intersect via the smaller cell set so the pass stays linear in it.
        const small = c.cellCount <= s.cellCount ? c.cells : s.cells;
        const largeSet = new Set(c.cellCount <= s.cellCount ? s.cells : c.cells);
        const intersection = small.filter(cell => largeSet.has(cell)).length;
        if(intersection < GRID.THRESHOLD * Math.max(s.cellCount, c.cellCount)) continue;
        const maxDrift = Math.min(GRID.MAX_WAYPOINT_DRIFT_RATIO * Math.min(sa.distance, ca.distance),
            GRID.MAX_WAYPOINT_DRIFT_IN_METER);
        if(maxWaypointDriftMeters(s.waypoints, c.waypoints) > maxDrift) continue;
        matches.push({activity: ca});
    }
    matches.sort((a, b) => (a.activity.movingTime - b.activity.movingTime) ||
        String(a.activity.start).localeCompare(String(b.activity.start)) ||
        String(a.activity.id).localeCompare(String(b.activity.id)));
    const byRecency = [...matches].sort((a, b) => String(b.activity.start).localeCompare(String(a.activity.start)));
    const bySpeed = [...matches].sort((a, b) => (b.activity.averageSpeed - a.activity.averageSpeed));
    const recencyRank = new Map(byRecency.map((m, i) => [m.activity.id, i + 1]));
    const speedRank = new Map(bySpeed.map((m, i) => [m.activity.id, i + 1]));
    return matches.map((m, i) => ({...m, rank: i + 1, recencyRank: recencyRank.get(m.activity.id),
        speedRank: speedRank.get(m.activity.id), isCurrentActivity: m.activity.id === sa.id}));
}
