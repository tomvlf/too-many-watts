import { classifyCandidate, discoverSegments, sampleRouteForDiscovery,
    SEGMENT_DISCOVERY_VERSION } from '../../src/analysis/segment-discovery.js';

const route = (altitude, startLon = 4, reverse = false) => {
    const points = altitude.map((_, index) => [52, startLon + index * 0.0004]);
    const latlngs = reverse ? [...points].reverse() : points;
    return {
        latlngs,
        streams: {altitude: reverse ? [...altitude].reverse() : altitude,
            time: altitude.map((_, index) => index)},
    };
};

test('sample and classification distinguish flat routes from climbs and rolling profiles', () => {
    const flat = sampleRouteForDiscovery(
        Array.from({length: 80}, (_, index) => [52, 4 + index * 0.0002]),
        Array.from({length: 80}, (_, index) => 10 + index * 0.005), 20);
    expect(classifyCandidate(flat.points, 'cycling').classification).toBe('flat');
    const climb = sampleRouteForDiscovery(
        Array.from({length: 80}, (_, index) => [52, 4 + index * 0.0002]),
        Array.from({length: 80}, (_, index) => index * 0.7), 20);
    expect(classifyCandidate(climb.points, 'cycling').classification).toBe('climb');
    const missing = sampleRouteForDiscovery([[52, 4], [52.01, 4]], [1, null]);
    expect(missing).toBeNull();
});

test('discovery creates a suggestion at two activities and an automatic candidate at three', () => {
    const values = Array.from({length: 180}, (_, index) => 20 + index * 0.01);
    const activities = (count, sport = 'cycling') => Array.from({length: count}, (_, index) => ({
        id: `a${index}`, day: index === 0 ? '2026-11-01' : `2026-11-0${index + 1}`,
        start: `2026-11-0${index + 1}T08:00:00Z`, sport, indoor: false,
        ...route(values, 4 + index * 0.0000001),
    }));
    const two = discoverSegments(activities(2), {now: new Date('2026-11-10T00:00:00Z')});
    expect(two[0].confidence).toBe('suggestion');
    const three = discoverSegments(activities(3), {now: new Date('2026-11-10T00:00:00Z')});
    expect(three[0].confidence).toBe('automatic');
    expect(three[0].fingerprint.startsWith(`${SEGMENT_DISCOVERY_VERSION}-`)).toBe(true);
    expect(three[0].evidenceCount).toBe(3);
    expect(three[0].directional).toBeUndefined();
});

test('discovery ignores no day limit and scans rides older than 180 days', () => {
    const values = Array.from({length: 180}, (_, index) => 20 + index * 0.01);
    const activities = [1, 2, 3].map(index => ({
        id: `old${index}`, day: `2024-01-0${index}`,
        start: `2024-01-0${index}T08:00:00Z`, sport: 'cycling', indoor: false,
        ...route(values, 4 + index * 0.0000001),
    }));
    const found = discoverSegments(activities, {now: new Date('2026-11-10T00:00:00Z')});
    expect(found).toHaveLength(1);
    expect(found[0].confidence).toBe('automatic');
    expect(found[0].evidenceCount).toBe(3);
});

test('routes without an altitude stream are sampled flat and can form flat segments', () => {
    const values = Array.from({length: 180}, (_, index) => 20 + index * 0.01);
    const noAltitude = index => {
        const {latlngs, streams} = route(values, 4 + index * 0.0000001);
        return {id: `n${index}`, day: `2026-11-0${index + 1}`,
            start: `2026-11-0${index + 1}T08:00:00Z`, sport: 'cycling', indoor: false,
            latlngs, streams: {time: streams.time}};
    };
    const sampled = sampleRouteForDiscovery(noAltitude(0).latlngs, undefined, 20);
    expect(sampled).not.toBeNull();
    expect(sampled.points.every(point => point.altitude === 0)).toBe(true);
    const found = discoverSegments([noAltitude(1), noAltitude(2), noAltitude(3)],
        {now: new Date('2026-11-10T00:00:00Z')});
    expect(found).toHaveLength(1);
    expect(found[0].classification).toBe('flat');
    expect(found[0].confidence).toBe('automatic');
});

test('altitude noise no longer kills a true flat segment (smoothed merged classification)', () => {
    // Alternating +/-1.5 m barometric noise: raw per-sample grades far exceed the flat limits,
    // but the ~200 m moving average on the merged representative is flat.
    const noisy = Array.from({length: 180}, (_, index) => 10 + (index % 2 ? 1.5 : -1.5));
    const activities = [1, 2, 3].map(index => ({
        id: `noisy${index}`, day: `2026-11-0${index}`,
        start: `2026-11-0${index}T08:00:00Z`, sport: 'cycling', indoor: false,
        ...route(noisy, 4 + index * 0.0000001),
    }));
    const found = discoverSegments(activities, {now: new Date('2026-11-10T00:00:00Z')});
    expect(found).toHaveLength(1);
    expect(found[0].classification).toBe('flat');
    expect(found[0].confidence).toBe('automatic');
});

test('gps jitter of a few metres still pairs rides on the same route (coarse 3-cell seeds)', () => {
    const values = Array.from({length: 180}, (_, index) => 20 + index * 0.01);
    const jittered = index => {
        const points = values.map((_, i) =>
            [52 + ((i % 5) - 2) * 0.00002 + index * 0.00001,
                4 + i * 0.0004 + ((i % 3) - 1) * 0.00003]);
        return {
            id: `j${index}`, day: `2026-11-0${index + 1}`,
            start: `2026-11-0${index + 1}T08:00:00Z`, sport: 'cycling', indoor: false,
            latlngs: points, streams: {altitude: values},
        };
    };
    const found = discoverSegments([jittered(1), jittered(2), jittered(3)],
        {now: new Date('2026-11-10T00:00:00Z')});
    expect(found).toHaveLength(1);
    expect(found[0].confidence).toBe('automatic');
    expect(found[0].evidenceCount).toBe(3);
});

test('discovery rejects reverse, different-sport and insufficient-altitude evidence', () => {
    const values = Array.from({length: 120}, (_, index) => 10);
    const base = route(values);
    const activities = [
        {id: 'a', day: '2026-11-01', sport: 'cycling', ...base},
        {id: 'b', day: '2026-11-02', sport: 'running', ...base},
        {id: 'c', day: '2026-11-03', sport: 'cycling', ...route(values, 4, true)},
    ];
    expect(discoverSegments(activities, {now: new Date('2026-11-10T00:00:00Z')})).toEqual([]);
});
