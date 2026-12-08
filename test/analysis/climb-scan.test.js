/** @jest-environment jsdom */

import { scanClimbsBatch } from '../../src/analysis/climb-scan.js';
import { handleScanRequest } from '../../src/analysis/climb-worker.js';

// An 80-point steady 1.5%-grade route: long and steep enough to be one climb,
// matching the fixtures in test/storage/segment-discovery.test.js. Altitude is
// one value per route point — the only altitude form the climb scan consumes.
const altitudes = Array.from({length: 80}, (_, index) => 100 + index * 1.5);
const climbRoute = altitudes.map((_, index) => [52, 4 + index * 0.0004]);
const activity = {
    id: 'climb-activity-1',
    day: '2026-11-01',
    sport: 'cycling',
    latlngs: climbRoute,
    altitudeSource: 'intervals-altitude',
    routeAltitudes: altitudes,
};

test('scanClimbsBatch detects a climb with activity attribution', () => {
    const candidates = scanClimbsBatch([activity]);
    expect(candidates).toHaveLength(1);
    const [candidate] = candidates;
    expect(candidate).toMatchObject({
        sport: 'cycling',
        classification: 'climb',
        activityId: 'climb-activity-1',
        day: '2026-11-01',
        altitudeSource: 'intervals-altitude',
    });
    expect(candidate.points.length).toBeGreaterThanOrEqual(2);
    expect(candidate.geometry.distance).toBeGreaterThan(0);
});

test('routes without per-route-point altitude produce no climb candidates', () => {
    const flat = {
        id: 'climb-activity-1',
        day: '2026-11-01',
        sport: 'cycling',
        latlngs: climbRoute,
    };
    expect(scanClimbsBatch([flat])).toEqual([]);
});

test('route altitude misaligned with the route is not used for climbs', () => {
    // A per-second stream that no longer matches the route point count must not
    // be consumed as altitude, not even partially.
    const misaligned = {...activity, routeAltitudes: altitudes.slice(0, 79)};
    expect(scanClimbsBatch([misaligned])).toEqual([]);
});

test('scanClimbsBatch is deterministic for the same input', () => {
    const first = scanClimbsBatch([activity]);
    const second = scanClimbsBatch([{...activity, routeAltitudes: [...activity.routeAltitudes]}]);
    expect(second).toEqual(first);
});

test('worker scan requests echo their id and return plain candidates', () => {
    const response = handleScanRequest({id: 7, activities: [activity]});
    expect(response.id).toBe(7);
    expect(response.candidates).toHaveLength(1);
    // The worker boundary only clones plain data: attribution must survive the protocol.
    expect(response.candidates[0]).toMatchObject({
        activityId: 'climb-activity-1',
        classification: 'climb',
    });
    expect(JSON.parse(JSON.stringify(response))).toEqual(response);
});
