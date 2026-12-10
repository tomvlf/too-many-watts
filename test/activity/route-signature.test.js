/*
 * Exercises the route-signature matcher with the same scenarios as the reference
 * FindRouteMatchesQueryHandler / RouteGrid tests. Synthetic routes are generated locally; no
 * storage or network is involved.
 */

import { GRID, haversineDistance, sanitize, sanitizeRoute, densify, cellsFor, waypointsFor, checksumFor,
         signatureFor, maxWaypointDriftMeters, findRouteMatches } from '../../src/activity/route-signature.js';

// A straight route of lengthKm starting at (startLat, startLon), sampled every ~50 m.
function route(startLat, startLon, lengthKm, bearingDeg = 90) {
    const points = [];
    const steps = Math.round(lengthKm * 1000 / 50);
    for(let i = 0; i <= steps; i++) {
        const d = i * 50 / 1000;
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

const base = route(52.37, 4.89, 10);

test('haversine matches known distances and sanitizes invalid points', () => {
    // 0.01 deg of longitude at 52.37 deg N is ~679 m; 0.01 deg of latitude is ~1112 m.
    expect(Math.round(haversineDistance(52.37, 4.89, 52.37, 4.90))).toBe(679);
    expect(Math.round(haversineDistance(52.37, 4.89, 52.38, 4.89))).toBe(1112);
    expect(sanitize([[95, 10], [10, 200], [NaN, 5], [52.3, 4.9]])).toEqual([[10, -160], [52.3, 4.9]]);
});

test('sanitizeRoute keeps only the longest usable GPS segment', () => {
    expect(sanitizeRoute([
        [52.3700, 4.8900],
        [52.3750, 4.8950],
        [52.3800, 4.9000],
        [35.0000, -5.0000],
        [34.9995, -5.0005],
        [34.9990, -5.0010],
        [0, 0],
    ])).toEqual([
        [52.3700, 4.8900],
        [52.3750, 4.8950],
        [52.3800, 4.9000],
    ]);
});

test('densify caps the point count and never exceeds the step', () => {
    const dense = densify(route(52.37, 4.89, 10), GRID.DENSIFY_STEP_IN_DEGREES, GRID.DENSIFY_MAX_COORDINATES);
    expect(dense.length).toBeGreaterThan(100);
    for(let i = 1; i < dense.length; i++) {
        expect(Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1]))
            .toBeLessThanOrEqual(GRID.DENSIFY_STEP_IN_DEGREES * 1.001);
    }
    // Densify only adds points, so the cap bites through the step size on sparse input.
    expect(densify([[52.37, 4.89], [52.37, 12.24]], 0.0005, 100).length).toBeLessThanOrEqual(101);
});

test('signature shape: enough cells, 7 waypoint pairs, stable but route-sensitive checksum', () => {
    const signature = signatureFor(base);
    expect(signature.cellCount).toBeGreaterThanOrEqual(GRID.MIN_CELL_COUNT);
    expect(signature.waypoints).toHaveLength(GRID.WAYPOINT_COUNT * 2);
    expect(cellsFor(base).length).toBe(signature.cellCount);
    expect(waypointsFor(base)).toEqual(signature.waypoints);
    expect(checksumFor(base)).toBe(checksumFor(route(52.37, 4.89, 10)));
    expect(checksumFor(base)).not.toBe(checksumFor(route(52.37, 4.90, 10)));
});

test('same route matches fastest-first and flags the current activity', () => {
    const subject = subjectWith(base);
    const matches = findRouteMatches(subject, [
        {signature: signatureFor(base), activity: activity('faster', {movingTime: 3000})},
        {signature: subject.signature, activity: subject.activity},
        {signature: signatureFor(base), activity: activity('slower', {movingTime: 4200})},
    ]);
    expect(matches.map(m => [m.activity.id, m.rank, m.isCurrentActivity])).toEqual([
        ['faster', 1, false], ['subject', 2, true], ['slower', 3, false],
    ]);
});

test('recency and speed ranks are computed independently of the time rank', () => {
    const subject = subjectWith(base);
    const matches = findRouteMatches(subject, [
        {signature: signatureFor(base), activity: activity('faster',
            {movingTime: 3000, averageSpeed: 25 / 3.6, start: '2026-09-01T10:00:00Z'})},
        {signature: subject.signature, activity: activity('subject',
            {averageSpeed: 30 / 3.6, start: '2026-10-10T10:00:00Z'})},
        {signature: signatureFor(base), activity: activity('slower',
            {movingTime: 4200, averageSpeed: 28 / 3.6, start: '2026-11-20T10:00:00Z'})},
    ]);
    expect(matches.map(m => [m.activity.id, m.recencyRank, m.speedRank])).toEqual([
        ['faster', 3, 3], ['subject', 2, 1], ['slower', 1, 2],
    ]);
});

test('other route, sport, indoor flag, distance, mirrored route, big detour and missing GPS are rejected', () => {
    const subject = subjectWith(base);
    const detoured = route(52.37, 4.89, 10);
    detoured[Math.floor(detoured.length / 2)] = [detoured[Math.floor(detoured.length / 2)][0] + 0.036,
        detoured[Math.floor(detoured.length / 2)][1]]; // ~4 km detour at one waypoint
    const matches = findRouteMatches(subject, [
        {signature: signatureFor(route(52.37, 4.89, 5)), activity: activity('other-route')},
        {signature: signatureFor(base), activity: activity('other-sport', {sport: 'running'})},
        {signature: signatureFor(base), activity: activity('indoor', {indoor: true})},
        {signature: signatureFor(base), activity: activity('too-far', {distance: 20_000})},
        {signature: signatureFor(base.map(([lat, lon]) => [lat, -lon])), activity: activity('mirrored')},
        {signature: signatureFor(detoured), activity: activity('detoured')},
        {signature: {checksum: 'x', cellCount: 3, cells: [1, 2, 3], waypoints: []}, activity: activity('no-gps')},
    ]);
    expect(matches).toEqual([]);
});

test('a small detour within the drift cap still matches, and the distance band is enforced', () => {
    const subject = subjectWith(base);
    const smallDetour = route(52.37, 4.89, 10);
    smallDetour[Math.floor(smallDetour.length / 2)] = [smallDetour[Math.floor(smallDetour.length / 2)][0] + 0.004,
        smallDetour[Math.floor(smallDetour.length / 2)][1]]; // ~450 m
    const drift = maxWaypointDriftMeters(signatureFor(base).waypoints, signatureFor(smallDetour).waypoints);
    expect(drift).toBeGreaterThan(100);
    expect(drift).toBeLessThanOrEqual(Math.min(GRID.MAX_WAYPOINT_DRIFT_RATIO * 10_000, GRID.MAX_WAYPOINT_DRIFT_IN_METER));
    const matches = findRouteMatches(subject, [
        {signature: signatureFor(smallDetour), activity: activity('small-detour')},
        {signature: signatureFor(route(52.37, 4.89, 9.5)), activity: activity('close-distance', {distance: 9500})},
        {signature: signatureFor(route(52.37, 4.89, 8.9)), activity: activity('far-distance', {distance: 8900})},
    ]);
    expect(matches.map(m => m.activity.id).sort()).toEqual(['close-distance', 'small-detour']);
});

test('a subject with too few cells never matches anything', () => {
    const tiny = {signature: {checksum: 'x', cellCount: 3, cells: [1, 2, 3], waypoints: []},
        activity: activity('tiny', {distance: 300})};
    expect(findRouteMatches(tiny, [{signature: tiny.signature, activity: tiny.activity}])).toEqual([]);
});
