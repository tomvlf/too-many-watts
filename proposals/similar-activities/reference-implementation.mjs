/*
 * Reference implementation of Dreeve's "Similar activities" route matching, ported to plain
 * ES-module JavaScript as a design artifact for proposals/similar-activities/README.md.
 *
 * Source: github.com/dreeveapp/dreeve
 *   src/Domain/Geography/Grid/RouteGrid.php            (constants, cells, waypoints, densify)
 *   src/Domain/Geography/Grid/RouteWaypoints.php       (max haversine drift)
 *   src/Infrastructure/ValueObject/Geography/GeoMath.php (haversine)
 *   src/Domain/Activity/Route/Match/FindRouteMatches/FindRouteMatchesQueryHandler.php (matching)
 *
 * Dreeve computes signatures from a Google encoded polyline; Too Many Watts receives raw
 * [lat, lng] pairs from the Intervals.icu /activity/{id}/map endpoint, so this port works on
 * latlngs directly and skips polyline decoding. The checksum therefore hashes the quantized
 * latlngs instead of the encoded polyline.
 *
 * Re-runnable from the repo root:  node proposals/similar-activities/reference-implementation.mjs
 * Exits non-zero if any self-test fails.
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

const LAT_OFFSET = 9_000_000;
const LNG_OFFSET = 18_000_000;
const LNG_CELL_COUNT = Math.floor(36_000_000 / GRID.GRID_SIZE) + 1;
const EARTH_RADIUS_IN_METERS = 6371000;

export function haversineDistance(lat1, lon1, lat2, lon2) {
    const dLat = lat2 - lat1, dLon = lon2 - lon1;
    const a = Math.sin(dLat * Math.PI / 360) ** 2 +
        Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
        Math.sin(dLon * Math.PI / 360) ** 2;
    return EARTH_RADIUS_IN_METERS * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, Math.min(1, 1 - a))));
}

// Port of Polyline::sanitize — drop non-finite and out-of-range points, wrap longitude.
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

function shortestLongitudeDelta(from, to) {
    let delta = to - from;
    if(delta > 180) delta -= 360;
    if(delta < -180) delta += 360;
    return delta;
}

// Port of Polyline::densify — interpolate so no step exceeds maxStepInDegrees, capped in count.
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

// Port of RouteGrid::cellsFor — set of integer cell keys covering the densified route.
export function cellsFor(latlngs) {
    const cells = new Set();
    for(const [lat, lon] of densify(sanitize(latlngs), GRID.DENSIFY_STEP_IN_DEGREES, GRID.DENSIFY_MAX_COORDINATES)) {
        const latE5 = Math.round(lat * 100_000);
        const lonE5 = Math.round(lon * 100_000);
        cells.add(Math.floor((latE5 + LAT_OFFSET) / GRID.GRID_SIZE) * LNG_CELL_COUNT +
            Math.floor((lonE5 + LNG_OFFSET) / GRID.GRID_SIZE));
    }
    return [...cells].sort((a, b) => a - b);
}

// Port of RouteGrid::waypointsFor — WAYPOINT_COUNT points at equal arc-length fractions.
export function waypointsFor(latlngs) {
    const coords = densify(sanitize(latlngs), GRID.DENSIFY_STEP_IN_DEGREES, GRID.DENSIFY_MAX_COORDINATES);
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

// Checksum over the algorithm parameters and quantized latlngs (replaces crc32b of the polyline).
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

export function signatureFor(latlngs) {
    const cells = cellsFor(latlngs);
    return {checksum: checksumFor(sanitize(latlngs)), cellCount: cells.length, cells, waypoints: waypointsFor(latlngs)};
}

// Port of RouteWaypoints::maxDistanceInMeterTo — max pairwise haversine over waypoints.
export function maxWaypointDriftMeters(a, b) {
    if(a.length !== b.length || !a.length) return Infinity;
    let max = 0;
    for(let i = 0; i < a.length; i += 2) {
        max = Math.max(max, haversineDistance(a[i] / 100_000, a[i + 1] / 100_000, b[i] / 100_000, b[i + 1] / 100_000));
    }
    return max;
}

/**
 * Port of FindRouteMatchesQueryHandler::handle. subject/candidates: {signature, activity} where
 * activity carries {id, name, sport, indoor, distance (m), movingTime (s), averageSpeed (m/s), start}.
 * Returns matches sorted fastest-first, each with rank, recencyRank and speedRank (1-based).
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
        const small = c.cellCount <= s.cellCount ? c.cells : s.cells;
        const large = c.cellCount <= s.cellCount ? s.cells : c.cells;
        const largeSet = new Set(large);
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

//
// Self-test: the scenarios mirror dreeve's FindRouteMatchesQueryHandlerTest and RouteGridTest.
//

// A 10 km straight eastbound route near Amsterdam, sampled every ~50 m.
function route(startLat, startLon, lengthKm, bearingDeg = 90) {
    const points = [];
    const steps = Math.round(lengthKm * 1000 / 50);
    for(let i = 0; i <= steps; i++) {
        const d = i * 50 / 1000; // km along the route
        const lat = startLat + (d * Math.cos(bearingDeg * Math.PI / 180)) / 111.32;
        const lon = startLon + (d * Math.sin(bearingDeg * Math.PI / 180)) / (111.32 * Math.cos(startLat * Math.PI / 180));
        points.push([lat, lon]);
    }
    return points;
}

function activity(id, overrides = {}) {
    return {id, name: `Activity ${id}`, sport: 'cycling', indoor: false, distance: 10_000,
        movingTime: 3600, averageSpeed: 10_000 / 3600, start: '2026-01-01T10:00:00Z', ...overrides};
}

function subjectWith(latlngs, overrides = {}) {
    return {signature: signatureFor(latlngs), activity: activity('subject', overrides)};
}

let failures = 0;
function check(label, actual, expected) {
    const ok = JSON.stringify(actual) === JSON.stringify(expected);
    if(!ok) failures++;
    console.log(`${ok ? 'PASS' : 'FAIL'} ${label}${ok ? '' : ` — expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`}`);
}

const base = route(52.37, 4.89, 10);
const subject = subjectWith(base);

// Same route, faster/slower times: all match, ordered fastest first, current flagged.
const sameRoute = findRouteMatches(subject, [
    {signature: signatureFor(base), activity: activity('faster', {movingTime: 3000})},
    {signature: subject.signature, activity: subject.activity},
    {signature: signatureFor(base), activity: activity('slower', {movingTime: 4200})},
]);
check('same route matches fastest-first with current flagged',
    sameRoute.map(m => [m.activity.id, m.rank, m.isCurrentActivity]),
    [['faster', 1, false], ['subject', 2, true], ['slower', 3, false]]);

// Recency and speed ranks are independent of the time rank.
const ranked = findRouteMatches(subject, [
    {signature: signatureFor(base), activity: activity('faster', {movingTime: 3000, averageSpeed: 25 / 3.6, start: '2026-09-01T10:00:00Z'})},
    {signature: subject.signature, activity: activity('subject', {averageSpeed: 30 / 3.6, start: '2026-10-10T10:00:00Z'})},
    {signature: signatureFor(base), activity: activity('slower', {movingTime: 4200, averageSpeed: 28 / 3.6, start: '2026-11-20T10:00:00Z'})},
]);
check('recency/speed ranks computed independently',
    ranked.map(m => [m.activity.id, m.recencyRank, m.speedRank]),
    [['faster', 3, 3], ['subject', 2, 1], ['slower', 1, 2]]);

// Rejections mirroring the dreeve test: other route, other sport, indoor, too far, reversed, no GPS.
const detoured = route(52.37, 4.89, 10);
detoured[Math.floor(detoured.length / 2)] = [detoured[Math.floor(detoured.length / 2)][0] + 0.036, detoured[Math.floor(detoured.length / 2)][1]]; // ~4 km detour
const rejections = findRouteMatches(subject, [
    {signature: signatureFor(route(52.37, 4.89, 5)), activity: activity('other-route')}, // different route
    {signature: signatureFor(base), activity: activity('other-sport', {sport: 'running'})},
    {signature: signatureFor(base), activity: activity('indoor', {indoor: true})},
    {signature: signatureFor(base), activity: activity('too-far', {distance: 20_000})},
    {signature: signatureFor(base.map(([lat, lon]) => [lat, -lon])), activity: activity('mirrored')},
    {signature: signatureFor(detoured), activity: activity('detoured')}, // one waypoint ~4 km off
    {signature: {checksum: 'x', cellCount: 3, cells: [1, 2, 3], waypoints: []}, activity: activity('no-gps')}, // below MIN_CELL_COUNT
]);
check('non-matching activities are rejected', rejections.map(m => m.activity.id), []);

// A small detour within the 2 km cap still matches (max drift <= min(10% of 10 km, 2000 m) = 1000 m here).
const smallDetour = route(52.37, 4.89, 10);
smallDetour[Math.floor(smallDetour.length / 2)] = [smallDetour[Math.floor(smallDetour.length / 2)][0] + 0.004, smallDetour[Math.floor(smallDetour.length / 2)][1]]; // ~450 m
const nearMiss = findRouteMatches(subject, [{signature: signatureFor(smallDetour), activity: activity('small-detour')}]);
check('detour within drift cap still matches', nearMiss.map(m => m.activity.id), ['small-detour']);

// Distance band: 9.5 km (within 0.9x..1/0.9x) matches, 8.9 km does not.
const distanceBand = findRouteMatches(subject, [
    {signature: signatureFor(route(52.37, 4.89, 9.5)), activity: activity('close-distance', {distance: 9500})},
    {signature: signatureFor(route(52.37, 4.89, 8.9)), activity: activity('far-distance', {distance: 8900})},
]);
check('distance ratio band is enforced', distanceBand.map(m => m.activity.id), ['close-distance']);

// Signature sanity: densified 10 km route covers >= MIN_CELL_COUNT cells and 14 waypoint values.
check('signature shape', [subject.signature.cellCount >= GRID.MIN_CELL_COUNT, subject.signature.waypoints.length],
    [true, GRID.WAYPOINT_COUNT * 2]);
check('checksum is stable and route-sensitive',
    [checksumFor(base) === checksumFor(route(52.37, 4.89, 10)), checksumFor(base) === checksumFor(route(52.37, 4.90, 10))],
    [true, false]);

console.log(failures ? `\n${failures} self-test(s) FAILED` : '\nAll self-tests passed');
process.exit(failures ? 1 : 0);
