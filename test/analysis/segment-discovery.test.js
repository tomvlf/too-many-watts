import { classifyCandidate, discoverSegments, discoverSegmentsAsync, sampleRouteForDiscovery,
    prepareRouteForDiscovery, SEGMENT_DISCOVERY_VERSION, splitTerrainAtoms }
    from '../../src/analysis/segment-discovery.js';
import { detectClimbs } from '../../src/analysis/climbs.js';

const route = (altitude, startLon = 4, reverse = false) => {
    const points = altitude.map((_, index) => [52, startLon + index * 0.0004]);
    const latlngs = reverse ? [...points].reverse() : points;
    // Altitude is one value per route point: the only altitude form discovery consumes.
    return {latlngs, routeAltitudes: reverse ? [...altitude].reverse() : altitude};
};

const interpolateProfile = (stations, meters) => {
    const values = Array.from({length: meters + 1});
    for(let index = 0; index <= meters; index++) {
        const rightIndex = stations.findIndex(([distance]) => distance >= index);
        if(rightIndex <= 0) {
            values[index] = stations[rightIndex === -1 ? stations.length - 1 : 0][1];
            continue;
        }
        const [rightDistance, rightAltitude] = stations[rightIndex];
        const [leftDistance, leftAltitude] = stations[rightIndex - 1];
        const ratio = (index - leftDistance) / (rightDistance - leftDistance);
        values[index] = leftAltitude + (rightAltitude - leftAltitude) * ratio;
    }
    return values;
};

test('real Strava HC profile remains one long climb in direct and terrain discovery', () => {
    // Rounded altitude/distance stations from the supplied 2017 Mont Ventoux activity:
    // 20.95 km, 1,543 m climbed, followed by the summit hairpins rather than a linear grade.
    const stations = [
        [0, 339], [1600, 545.8], [3200, 657.1], [4800, 754.8],
        [6400, 864.8], [8000, 965.1], [9600, 1088.5], [11200, 1214.6],
        [12800, 1355.5], [14400, 1440.1], [16000, 1560.6], [17600, 1692.8],
        [19200, 1798.9], [20950, 1882.4],
    ];
    const altitude = interpolateProfile(stations, 20950);
    const metresPerLongitude = 111320 * Math.cos(44.173 * Math.PI / 180);
    const latlngs = altitude.map((_, distance) =>
        [44.173 + Math.sin(distance / 900) * 0.00002,
            5.134 + distance / metresPerLongitude]);
    const sampled = sampleRouteForDiscovery(latlngs, altitude, 20);
    const direct = detectClimbs(sampled.points, 'cycling');
    const atoms = splitTerrainAtoms(
        sampled.points.map(point => point.point),
        sampled.points.map(point => point.altitude),
        {hasAltitude: true, sport: 'cycling'},
    );

    expect(direct).toHaveLength(1);
    expect(direct[0]).toMatchObject({classification: 'climb', category: 'hc'});
    expect(direct[0].geometry.distance).toBeGreaterThan(20900);
    expect(direct[0].geometry.distance).toBeLessThan(21100);
    expect(direct[0].elevation.gain).toBeGreaterThan(1540);
    expect(direct[0].elevation.netGrade).toBeGreaterThan(0.07);
    expect(atoms).toHaveLength(1);
    expect(atoms[0].classification).toBe('climb');
});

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

test('altitude resampling follows cumulative distance instead of point index', () => {
    const sampled = sampleRouteForDiscovery(
        [[0, 0], [0, 0.001], [0, 0.011]],
        [0, 0, 100], 50);
    const point = sampled.points.reduce((nearest, item) =>
        Math.abs(item.distance - 600) < Math.abs(nearest.distance - 600) ? item : nearest);
    expect(point.altitude).toBeGreaterThan(35);
    expect(point.altitude).toBeLessThan(55);
});

test('discovery preparation keeps only compact sampled route data', () => {
    const compact = prepareRouteForDiscovery({
        id: 'large-history-ride',
        day: '2026-01-01',
        sport: 'cycling',
        indoor: false,
        altitudeSource: 'intervals-altitude',
        latlngs: Array.from({length: 1000}, (_, index) => [52, 4 + index * 0.00001]),
        routeAltitudes: Array.from({length: 1000}, (_, index) => 20 + index * 0.1),
    });
    expect(compact.sampled.points.length).toBeLessThan(100);
    expect(compact.cells.length).toBeGreaterThan(2);
    expect(compact).not.toHaveProperty('latlngs');
    expect(compact).not.toHaveProperty('routeAltitudes');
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

test('cooperative discovery reports bounded repeated-route progress', async () => {
    const values = Array.from({length: 180}, (_, index) => 20 + index * 0.01);
    const rides = Array.from({length: 3}, (_, index) => ({
        id: `progress-${index}`, day: `2026-11-0${index + 1}`,
        sport: 'cycling', indoor: false,
        ...route(values, 4 + index * 0.0000001),
    }));
    const progress = [];
    await discoverSegmentsAsync(rides, {onProgress: event => progress.push(event)});
    const matching = progress.filter(event => event.phase === 'matching');
    expect(matching.length).toBeGreaterThan(0);
    expect(matching.every(event => Number.isInteger(event.total) &&
        Number.isInteger(event.processed) && event.total >= event.processed)).toBe(true);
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

test('routes without per-point altitude are sampled flat and can form flat segments', () => {
    const values = Array.from({length: 180}, (_, index) => 20 + index * 0.01);
    const noAltitude = index => {
        const {latlngs} = route(values, 4 + index * 0.0000001);
        return {id: `n${index}`, day: `2026-11-0${index + 1}`,
            start: `2026-11-0${index + 1}T08:00:00Z`, sport: 'cycling', indoor: false,
            latlngs};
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
            latlngs: points, routeAltitudes: values,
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
// start/end offsets and micro-jitter, as a scale regression for unbounded matching: no
// budget cuts the matching, so every repeated road is detected regardless of history size.
const roadRide = ({id, day, lat, altitude, drop, jitter}) => ({
    id, day, start: `${day}T08:00:00Z`, sport: 'cycling', indoor: false,
    latlngs: altitude.slice(drop).map((_, index) =>
        [lat + ((index % 5) - 2) * 0.00002 + jitter, 4 + (index + drop) * 0.0004]),
    routeAltitudes: altitude.slice(drop),
});

test('discovery keeps detecting older roads when a newer road saturates the matching load', () => {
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
        routeAltitudes: altitude,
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

test('the matching worker protocol echoes the id and returns plain candidates', async () => {
    const {handleMatchingRequest} = await import(
        '../../src/analysis/segment-matching-worker.js');
    const altitude = Array.from({length: 220}, (_, index) => {
        if(index < 70) return 10;
        if(index < 130) return 10 + (index - 70) * 1.2;
        if(index < 150) return 82 - (index - 130);
        return 62;
    });
    const activities = [0, 1].map(index => ({
        id: `match-${index}`,
        day: `2026-11-0${index + 1}`,
        start: `2026-11-0${index + 1}T08:00:00Z`,
        sport: 'cycling',
        indoor: false,
        latlngs: altitude.map((_, pointIndex) => [52, 4 + pointIndex * 0.0004]),
        routeAltitudes: altitude,
    }));
    const response = await handleMatchingRequest({id: 9, activities});
    expect(response.id).toBe(9);
    expect(Array.isArray(response.candidates)).toBe(true);
    expect(response.candidates.length).toBeGreaterThan(0);
    expect(response.candidates.some(candidate => candidate.classification === 'climb'))
        .toBe(true);
    expect(typeof response.matchingPairEvaluations).toBe('number');
    // Evidence travels as Maps: postMessage's structured clone preserves them, so the
    // protocol boundary keeps attribution intact without flattening to JSON.
    expect(response.candidates[0].evidence).toBeInstanceOf(Map);
});
