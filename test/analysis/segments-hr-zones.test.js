/*
 * Segment matching (point-to-segment windows and efforts) and the per-activity HR zone
 * distribution.
 */

import { pointToSegmentDistanceMeters, findSegmentWindow, segmentEfforts,
    SEGMENT_MATCH_THRESHOLD_METERS } from '../../src/analysis/segments.js';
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
