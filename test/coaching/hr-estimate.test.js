/**
 * Automatic per-sport heart-rate reference and zone estimation from recorded sessions
 * (src/coaching/hr-estimate.js). Synthetic streams with a known deflection verify the D-max
 * threshold, the sustained-window fallback, the observed maximum and the per-sport separation.
 * All data is fictional sample input; estimates are labelled observations, not measurements.
 */

import { estimateHeartRateReferences, estimateHeartRateZones } from '../../src/coaching/hr-estimate.js';
import { normalizeActivity } from '../../src/coaching/normalizer.js';
import { DEFAULTS } from '../../src/coaching/domain.js';
import { profile, start } from './fixtures.js';

// Piecewise HR-power curve with a clear kink (lactate-threshold-like deflection) at 260 W:
// HR = 155 bpm there, rising steeply above it, so the D-max point should land near 260 W / 155 bpm.
const hrAtPower = p => p < 260 ? 90 + 0.25 * p : 155 + 0.8 * (p - 260);
const cyclingRide = (id, duration = 3600) => {
    const power = [], heartRate = [];
    for(let i = 0; i < duration; i++) {
        const p = Math.round(100 + 250 * (0.5 + 0.5 * Math.sin(i / 37)));
        power.push(p);
        heartRate.push(Math.round(hrAtPower(p)));
    }
    return normalizeActivity({id, sport: 'cycling', start: `${start}T09:00:00Z`, duration,
        streams: {power, heartRate}}, profile);
};
// A run with a warm-up, a long sustained block and a short end sprint (so the best sustained
// average sits below the observed maximum and passes the plausibility gate).
const runWithHr = (id, sustained = 168, sprint = 193) => normalizeActivity({
    id, sport: 'running', start: `${start}T08:00:00Z`, duration: 3600,
    streams: {heartRate: Array.from({length: 3600}, (_, i) => i < 600 ? 120 : i >= 3540 ? sprint : sustained)},
}, profile);

describe('estimateHeartRateReferences', () => {
    test('D-max method estimates LTHR from paired power/HR streams, plus observed max and min', () => {
        const rides = [1, 2, 3, 4].map(i => cyclingRide(`ride-${i}`));
        const refs = estimateHeartRateReferences(rides, 'cycling');
        expect(refs.method).toBe('dmax-hr-power');
        // The kink sits at 260 W / 155 bpm; the binned cubic fit should land close to it.
        expect(refs.thresholdHeartRate).toBeGreaterThanOrEqual(145);
        expect(refs.thresholdHeartRate).toBeLessThanOrEqual(165);
        expect(refs.maxHeartRate).toBe(227);
        expect(refs.restingHeartRate).toBe(115);
        expect(refs.sessionsUsed).toBe(4);
        expect(refs.confidence).toBe('low');
        expect(refs.reason).toMatch(/D-max/i);
    });
    test('falls back to the best sustained-window average HR without power streams (running)', () => {
        const runs = [1, 2, 3].map(i => runWithHr(`run-${i}`));
        const refs = estimateHeartRateReferences(runs, 'running');
        expect(refs.method).toBe('field-window');
        // Best 20-minute window slightly above the 168 bpm block because it can include the sprint.
        expect(refs.thresholdHeartRate).toBeGreaterThanOrEqual(166);
        expect(refs.thresholdHeartRate).toBeLessThanOrEqual(172);
        expect(refs.maxHeartRate).toBe(193);
    });
    test('keeps sports separate: cycling rides never set running references', () => {
        const mixed = [cyclingRide('c1'), cyclingRide('c2'), cyclingRide('c3'), runWithHr('r1'), runWithHr('r2')];
        const running = estimateHeartRateReferences(mixed, 'running');
        expect(running.sessionsUsed).toBe(2);
        expect(running.maxHeartRate).toBe(193);
        expect(running.method).toBeNull();
        const cycling = estimateHeartRateReferences(mixed, 'cycling');
        expect(cycling.sessionsUsed).toBe(3);
        expect(cycling.maxHeartRate).toBe(227);
    });
    test('rejects implausible threshold candidates and keeps unavailable values null', () => {
        // All-out sessions: the best window average equals the observed maximum, so no LTHR.
        const allOut = [1, 2, 3].map(i => normalizeActivity({id: `a${i}`, sport: 'running',
            start: `${start}T08:00:00Z`, duration: 3600,
            streams: {heartRate: new Array(3600).fill(190)}}, profile));
        const refs = estimateHeartRateReferences(allOut, 'running');
        expect(refs.thresholdHeartRate).toBeNull();
        expect(refs.method).toBeNull();
        expect(refs.maxHeartRate).toBe(190);
    });
    test('needs the configured minimum number of sessions before estimating a threshold', () => {
        const two = [runWithHr('r1'), runWithHr('r2')];
        const refs = estimateHeartRateReferences(two, 'running');
        expect(refs.thresholdHeartRate).toBeNull();
        expect(refs.maxHeartRate).toBe(193);
        expect(refs.sessionsUsed).toBe(2);
    });
    test('uses summary maximum HR without streams; no heart rate at all stays unavailable', () => {
        const summaries = [1, 2, 3].map(i => normalizeActivity({id: `s${i}`, sport: 'cycling',
            start: `${start}T09:00:00Z`, duration: 3600, averageHeartRate: 140, maximumHeartRate: 180,
            averagePower: 200}, profile));
        const refs = estimateHeartRateReferences(summaries, 'cycling');
        expect(refs.maxHeartRate).toBe(180);
        expect(refs.thresholdHeartRate).toBeNull();
        expect(refs.restingHeartRate).toBeNull();
        const none = estimateHeartRateReferences([normalizeActivity({id: 'n', sport: 'cycling',
            start: `${start}T09:00:00Z`, duration: 3600, averagePower: 200}, profile)], 'cycling');
        expect(none.maxHeartRate).toBeNull();
        expect(none.sessionsUsed).toBe(0);
        expect(none.confidence).toBe('unavailable');
    });
});

describe('estimateHeartRateZones', () => {
    test('anchors zones to the estimated LTHR with the built-in LTHR fractions', () => {
        const zones = estimateHeartRateZones([1, 2, 3].map(i => runWithHr(`r${i}`)), 'running');
        expect(zones.reference).toBe('thresholdHeartRate');
        expect(zones.cuts).toEqual([...DEFAULTS.heartRateZonesLthr]);
        expect(zones.referenceValue).toBeGreaterThanOrEqual(166);
        expect(zones.estimate.source).toBe('estimated');
        expect(zones.estimate.method).toBe('field-window');
        expect(zones.estimate.sessionsUsed).toBe(3);
    });
    test('anchors zones to the observed maximum HR when no threshold can be estimated', () => {
        const short = [1, 2, 3].map(i => normalizeActivity({id: `s${i}`, sport: 'cycling',
            start: `${start}T09:00:00Z`, duration: 600,
            streams: {heartRate: Array.from({length: 600}, (_, j) => 120 + Math.round(j / 6))}}, profile));
        const zones = estimateHeartRateZones(short, 'cycling');
        expect(zones.reference).toBe('maxHeartRate');
        expect(zones.cuts).toEqual([...DEFAULTS.heartRateZones]);
        expect(zones.referenceValue).toBe(220);
    });
    test('returns null when the history has no usable heart-rate data', () => {
        const zones = estimateHeartRateZones([normalizeActivity({id: 'x', sport: 'cycling',
            start: `${start}T09:00:00Z`, duration: 3600, averagePower: 200}, profile)], 'cycling');
        expect(zones).toBeNull();
    });
});
