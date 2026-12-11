/*
 * Segment matching (point-to-segment windows and efforts) and the per-activity HR zone
 * distribution.
 */

import { pointToSegmentDistanceMeters, findSegmentWindow, segmentEfforts,
    createSegmentRouteMatcher, SEGMENT_MATCH_STATUS, SEGMENT_MATCH_THRESHOLD_METERS }
    from '../../src/analysis/segments.js';
import { hrZoneDistribution } from '../../src/analysis/hr-zones.js';

const segment = [[52.000, 4.000], [52.010, 4.000]]; // ~1.11 km north

test('pointToSegmentDistanceMeters measures cross-track distance', () => {
    const on = pointToSegmentDistanceMeters([52.005, 4.000], segment[0], segment[1]);
    expect(on).toBeLessThan(1);
    const off = pointToSegmentDistanceMeters([52.005, 4.001], segment[0], segment[1]);
    expect(off).toBeGreaterThan(60); // ~78 m east at this latitude
    expect(off).toBeLessThan(120);
    // beyond the end clamps to the endpoint
    const beyond = pointToSegmentDistanceMeters([52.020, 4.000], segment[0], segment[1]);
    expect(beyond).toBeGreaterThan(1000);
});

test('findSegmentWindow finds the covered stretch and rejects short coverage', () => {
    // route that follows the segment then detours away
    const route = [];
    for(let i = 0; i <= 20; i++) route.push([52.000 + i * 0.0005, 4.000]);
    for(let i = 1; i <= 5; i++) route.push([52.010 + i * 0.001, 4.000]); // detour north
    const window = findSegmentWindow(segment, route);
    expect(window).not.toBeNull();
    expect(window.startIndex).toBe(0);
    expect(window.endIndex).toBe(20);
    expect(window.coveredMeters).toBeGreaterThan(window.segmentMeters * 0.9);
    // a route far away never matches
    expect(findSegmentWindow(segment, [[53.0, 5.0], [53.001, 5.0]])).toBeNull();
    expect(findSegmentWindow(segment, [[52.0, 4.0]])).toBeNull();
});

test('small GPS offset still matches the same segment', () => {
    const offsetRoute = segment.map(([lat, lon]) => [lat + 0.000675, lon]);
    expect(findSegmentWindow(segment, offsetRoute)).not.toBeNull();
});

test('a road far outside the matching corridor remains unmatched', () => {
    const separateRoute = segment.map(([lat, lon]) => [lat + 0.001, lon]);
    expect(findSegmentWindow(segment, separateRoute)).toBeNull();
});

test('segmentEfforts pairs the matched window with power and sorts fastest first', () => {
    const latlngs = [];
    for(let i = 0; i <= 20; i++) latlngs.push([52.000 + i * 0.0005, 4.000]);
    const mk = (id, day, watts) => ({
        id, day, start: `${day}T10:00:00Z`, latlngs,
        streams: {time: Array.from({length: 21}, (_, i) => i), power: new Array(21).fill(watts)},
    });

    const efforts = segmentEfforts({id: 's1', name: 'Test', latlngs: segment}, [mk('slow', '2026-11-01', 200), mk('fast', '2026-11-02', 300)]);
    expect(efforts.map(e => e.activityId)).toEqual(['fast', 'slow']); // equal duration -> newest day first
    expect(efforts[0].duration).toBe(20);
    expect(efforts[0].averagePower).toBe(300);
    expect(efforts[0].distance).toBeGreaterThan(0);
    expect(segmentEfforts({latlngs: []}, [])).toEqual([]);
    expect(segmentEfforts({latlngs: segment}, [{id: 'x', latlngs: [[53, 5], [53.001, 5]]}])).toEqual([]);
    void SEGMENT_MATCH_THRESHOLD_METERS;
});

test('automatic segment matching respects sport and direction', () => {
    const route = Array.from({length: 21}, (_, index) => [52 + index * 0.0005, 4]);
    const reverse = [...route].reverse();
    const automatic = {id: 'auto', latlngs: route, sport: 'cycling', directional: true};
    const activity = (id, sport, latlngs) => ({id, sport, latlngs,
        streams: {time: Array.from({length: 21}, (_, index) => index)}});
    expect(segmentEfforts(automatic, [activity('ride', 'cycling', route)])).toHaveLength(1);
    expect(segmentEfforts(automatic, [activity('run', 'running', route)])).toEqual([]);
    expect(segmentEfforts(automatic, [activity('reverse', 'cycling', reverse)])).toEqual([]);
    expect(segmentEfforts({...automatic, enabled: false}, [activity('ride', 'cycling', route)])).toEqual([]);
});

test('route matching reports why a ride cannot produce an effort', () => {
    const route = Array.from({length: 21}, (_, index) => [52 + index * 0.0005, 4]);
    const match = createSegmentRouteMatcher({
        latlngs: route, sport: 'cycling', directional: true,
    });
    expect(match({sport: 'cycling', latlngs: route}).status)
        .toBe(SEGMENT_MATCH_STATUS.matched);
    expect(match({sport: 'running', latlngs: route}).status)
        .toBe(SEGMENT_MATCH_STATUS.sportMismatch);
    expect(match({sport: 'cycling', latlngs: []}).status)
        .toBe(SEGMENT_MATCH_STATUS.routeUnavailable);
    expect(match({sport: 'cycling',
        latlngs: [[null, null], [null, null]]}).status)
        .toBe(SEGMENT_MATCH_STATUS.routeUnavailable);
    expect(match({sport: 'cycling', latlngs: [...route].reverse()}).status)
        .toBe(SEGMENT_MATCH_STATUS.wrongDirection);
    expect(match({sport: 'cycling',
        latlngs: [[53, 5], [53.001, 5]]}).status)
        .toBe(SEGMENT_MATCH_STATUS.outsideCorridor);
    expect(match({sport: 'cycling', latlngs: route.slice(0, 5)}).status)
        .toBe(SEGMENT_MATCH_STATUS.insufficientCoverage);
    expect(createSegmentRouteMatcher({
        latlngs: [[null, null], [null, null]],
    })({latlngs: route}).status)
        .toBe(SEGMENT_MATCH_STATUS.segmentUnavailable);
});

test('GPS-only climb efforts use elapsed time without a power stream', () => {
    const route = Array.from({length: 21}, (_, index) => [52 + index * 0.0005, 4]);
    const effort = segmentEfforts({latlngs: route.slice(2, 19), sport: 'cycling',
        directional: true}, [{
        id: 'gps', sport: 'cycling', latlngs: route,
        streams: {time: Array.from({length: 21}, (_, index) => index * 3)},
    }])[0];
    expect(effort.duration).toBeGreaterThan(40);
    expect(effort.averagePower).toBeNull();
});

test('route source indexes align effort timing and power after dropped GPS samples', () => {
    const route = Array.from({length: 21}, (_, index) => [52 + index * 0.0005, 4]);
    const kept = [route[0], route[10], route[20]];
    const streamIndexes = [0, 10, 20];
    const effort = segmentEfforts({latlngs: kept, sport: 'cycling', directional: true}, [{
        id: 'sparse', sport: 'cycling', latlngs: kept, streamIndexes,
        streams: {
            time: Array.from({length: 21}, (_, index) => index * 3),
            watts: Array.from({length: 21}, (_, index) => 200 + index),
        },
    }])[0];
    expect(effort.duration).toBe(60);
    expect(effort.averagePower).toBeCloseTo(210);

    const missingEnd = segmentEfforts({latlngs: kept, sport: 'cycling', directional: true}, [{
        id: 'missing-time', sport: 'cycling', latlngs: kept, streamIndexes,
        streams: {time: Array.from({length: 21}, (_, index) => index === 20 ? null : index)},
    }])[0];
    expect(missingEnd.duration).toBeNull();
});

test('legacy mismatched route/time data reports timing unavailable', () => {
    const route = Array.from({length: 3}, (_, index) => [52 + index * 0.0005, 4]);
    const effort = segmentEfforts({latlngs: route, sport: 'cycling', directional: true}, [{
        id: 'legacy', sport: 'cycling', latlngs: route,
        streams: {time: Array.from({length: 21}, (_, index) => index)},
    }])[0];
    expect(effort.duration).toBeNull();
});

test('hrZoneDistribution bands one-second samples against profile zones', () => {
    const profile = {sport: 'cycling', maxHeartRate: 180, ftp: 250, timeZone: 'UTC',
        availableDays: [1], maxSessionMinutes: {1: 120}, longRideDay: 6, experience: 'beginner',
        typicalWeeklyHours: 4, weight: 75, id: 'p1'};
    const activity = {streams: {heartRate: [100, 110, 130, 150, 170, 179, -5, NaN]}};
    const dist = hrZoneDistribution(activity, profile);
    expect(dist.available).toBe(true);
    expect(dist.reference).toBe(180);
    expect(dist.seconds.reduce((a, b) => a + b, 0)).toBe(6);
    expect(dist.seconds).toHaveLength(5); // 4 cuts -> 5 zones
    expect(dist.threeZoneSeconds.reduce((a, b) => a + b, 0)).toBe(6);
});

test('hrZoneDistribution reports unavailable without samples or reference', () => {
    expect(hrZoneDistribution({}, {maxHeartRate: 180}).available).toBe(false);
    expect(hrZoneDistribution({streams: {heartRate: [120]}}, {}).available).toBe(false);
    expect(hrZoneDistribution(null, null).available).toBe(false);
});
