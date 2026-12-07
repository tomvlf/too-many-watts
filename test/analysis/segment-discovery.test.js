import { classifyCandidate, discoverSegments, sampleRouteForDiscovery,
    SEGMENT_DISCOVERY_VERSION, splitTerrainAtoms } from '../../src/analysis/segment-discovery.js';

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
    expect(classifyCandidate(flat.points, 'cycling').classification).toBe('sprint');
    const climb = sampleRouteForDiscovery(
        Array.from({length: 80}, (_, index) => [52, 4 + index * 0.0002]),
        Array.from({length: 80}, (_, index) => index * 0.7), 20);
    expect(classifyCandidate(climb.points, 'cycling').classification).toBe('climb');
    const missing = sampleRouteForDiscovery([[52, 4], [52.01, 4]], [1, null]);
    expect(missing).toBeNull();
});

test('altitude resampling follows cumulative distance instead of sample index', () => {
    const sampled = sampleRouteForDiscovery(
        [[0, 0], [0, 0.001], [0, 0.011]],
        [0, 0, 100], 50, [0, 111, 1223]);
    const point = sampled.points.reduce((nearest, item) =>
        Math.abs(item.distance - 600) < Math.abs(nearest.distance - 600) ? item : nearest);
    expect(point.altitude).toBeGreaterThan(35);
    expect(point.altitude).toBeLessThan(55);
});

test('short altitude gaps are interpolated without fabricating zero elevation', () => {
    const altitude = Array.from({length: 101}, (_, index) => 100 + index);
    altitude[50] = null;
    altitude[51] = null;
    const sampled = sampleRouteForDiscovery(
        altitude.map((_, index) => [52, 4 + index * 0.0001]),
        altitude);
    expect(sampled.points.every(point => Number.isFinite(point.altitude))).toBe(true);
});

test('source altitude coverage is checked before resampling hides missing samples', () => {
    const route = Array.from({length: 1000}, (_, index) =>
        [52, 4 + index * 0.00001]);
    const altitude = Array.from({length: 1000}, (_, index) => 100 + index * 0.1);
    for(let index = 470; index < 530; index++) altitude[index] = null;
    expect(sampleRouteForDiscovery(route, altitude, 1000000)).toBeNull();
});

test('cycling climbs can be as short as 200 metres when the other gates pass', () => {
    const short = Array.from({length: 11}, (_, index) => ({
        point: [52, 4 + index * 0.0003],
        altitude: 10 + index * 3,
        distance: index * 20,
    }));
    const tooShort = Array.from({length: 10}, (_, index) => ({
        point: [52, 4 + index * 0.0003],
        altitude: 10 + index * 4,
        distance: index * 20,
    }));
    expect(classifyCandidate(short, 'cycling').classification).toBe('climb');
    expect(classifyCandidate(tooShort, 'cycling')).toBeNull();
});

test('classifyCandidate accepts switchback climbs (low directness) but not flat routes', () => {
    // Zigzag legs alternating east/west at 5% net grade: directness/progression ~0.38, which the
    // old straight-road gates (0.75/0.9) rejected even though every leg climbs.
    const mPerDegLat = 111320;
    const mPerDegLon = 111320 * Math.cos(52 * Math.PI / 180);
    let lat = 52, lon = 4, altitude = 100, distance = 0;
    const zigzag = [];
    for(let leg = 0; leg < 40; leg++) {
        const dir = leg % 2 === 0 ? 1 : -1;
        for(let step = 0; step < 10; step++) {
            const stepMeters = Math.hypot(2.5, 6);
            lat += 2.5 / mPerDegLat;
            lon += dir * 6 / mPerDegLon;
            distance += stepMeters;
            altitude += 0.05 * stepMeters;
            zigzag.push({point: [lat, lon], altitude, distance});
        }
    }
    const classified = classifyCandidate(zigzag, 'cycling');
    expect(classified?.classification).toBe('climb');
    expect(classified.geometry.directness).toBeLessThan(0.75);
    const flat = zigzag.map(point => ({...point, altitude: 100}));
    expect(classifyCandidate(flat, 'cycling')).toBeNull();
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
    expect(found[0].classification).toBe('sprint');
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
    expect(found[0].classification).toBe('sprint');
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

// 200-point straight roads (~5.5 km at 0.0004 deg spacing) with deterministic per-ride
// start/end offsets and micro-jitter, as a scale regression for the pairing budget: before
// star pairing with the covered-range memo, a 60-ride road alone demanded more corridor
// walks than the whole maxPairEvaluations budget, so only the newest activities' routes
// were ever compared and older repeated roads went undetected.
const roadRide = ({id, day, lat, altitude, drop, jitter}) => ({
    id, day, start: `${day}T08:00:00Z`, sport: 'cycling', indoor: false,
    latlngs: altitude.slice(drop).map((_, index) =>
        [lat + ((index % 5) - 2) * 0.00002 + jitter, 4 + (index + drop) * 0.0004]),
    streams: {altitude: altitude.slice(drop)},
});

test('discovery keeps detecting older roads when a newer road saturates the pairing budget', () => {
    const flat = Array.from({length: 200}, (_, index) => 10);
    const climb = Array.from({length: 200}, (_, index) => 10 + index * 1.2);
    const olderRoad = Array.from({length: 60}, (_, index) => roadRide({
        id: `old${index}`, day: `2026-01-${String((index % 28) + 1).padStart(2, '0')}`,
        lat: 53, altitude: climb, drop: index % 20, jitter: index * 0.00001,
    }));
    const newerRoad = Array.from({length: 60}, (_, index) => roadRide({
        id: `new${index}`, day: `2026-06-${String((index % 28) + 1).padStart(2, '0')}`,
        lat: 52, altitude: flat, drop: index % 20, jitter: index * 0.00001,
    }));
    const found = discoverSegments([...olderRoad, ...newerRoad]);
    const byRoad = lat => found.filter(candidate =>
        Math.abs(candidate.latlngs[0][0] - lat) < 0.01);
    expect(byRoad(53).length).toBeGreaterThan(0);
    expect(byRoad(52).length).toBeGreaterThan(0);
    expect(byRoad(53).some(candidate => candidate.confidence === 'automatic')).toBe(true);
    expect(byRoad(52).some(candidate => candidate.confidence === 'automatic')).toBe(true);
});

test('a popular road consolidates evidence from partial overlaps into its main segment', () => {
    const flat = Array.from({length: 200}, (_, index) => 10);
    const rides = Array.from({length: 30}, (_, index) => roadRide({
        id: `p${index}`, day: `2026-11-${String(index + 1).padStart(2, '0')}`,
        lat: 52, altitude: flat, drop: index, jitter: index * 0.00001,
    }));
    const found = discoverSegments(rides);
    expect(found.length).toBeGreaterThan(0);
    const main = found.reduce((best, candidate) =>
        candidate.evidenceCount > best.evidenceCount ? candidate : best);
    expect(main.classification).toBe('sprint');
    expect(main.evidenceCount).toBeGreaterThanOrEqual(10);
    expect(main.confidence).toBe('automatic');
});

test('terrain splitting extracts a climb from an otherwise repeated straight route', () => {
    const altitude = Array.from({length: 220}, (_, index) => {
        if(index < 70) return 10;
        if(index < 130) return 10 + (index - 70) * 1.2;
        if(index < 150) return 82 - (index - 130);
        return 62;
    });
    const route = altitude.map((_, index) => [52, 4 + index * 0.0004]);
    const atoms = splitTerrainAtoms(route, altitude, {hasAltitude: true, sport: 'cycling'});
    expect(atoms.map(atom => atom.classification)).toEqual(['sprint', 'climb', 'sprint']);

    const activities = [0, 1, 2].map(index => ({
        id: `terrain-${index}`,
        day: `2026-11-0${index + 1}`,
        start: `2026-11-0${index + 1}T08:00:00Z`,
        sport: 'cycling',
        indoor: false,
        latlngs: route.map(([lat, lon]) => [lat + index * 0.0000001, lon]),
        streams: {altitude, time: altitude.map((_, sample) => sample)},
        altitudeSource: 'intervals-altitude',
    }));
    const found = discoverSegments(activities);
    const climb = found.find(candidate => candidate.classification === 'climb');
    expect(climb).toMatchObject({confidence: 'automatic', evidenceCount: 3});
    expect(climb.geometry.distance).toBeGreaterThanOrEqual(750);
    expect(climb.elevation.gain).toBeGreaterThanOrEqual(30);
    expect(climb.elevation.netGrade).toBeGreaterThanOrEqual(0.03);
    expect(found.filter(candidate => candidate.classification === 'sprint')).not.toHaveLength(0);
});
