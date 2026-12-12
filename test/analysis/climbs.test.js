import {classifyClimb, detectClimbs, mergeSimilarClimbs, sameClimb} from '../../src/analysis/climbs.js';
import {activityClimbStats, validActivityClimbStats} from '../../src/analysis/activity-climbs.js';

test('steepest windows include a finish on an altitude turning point', () => {
    const stats = activityClimbStats({
        points: [0, 80, 150, 250].map(meters => [0, meters / 6371000 * 180 / Math.PI]),
        altitude: [0, 0, 14, 4],
    });
    expect(stats.windows[100].gradePct).toBeCloseTo(14);
    expect(stats.windows[100].startMeters).toBeCloseTo(50);
    expect(stats.windows[100].endMeters).toBeCloseTo(150);
});

const sampled = (distanceMetres, altitude) => altitude.map((value, index) => ({
    point: [52, 4 + (distanceMetres / (altitude.length - 1) * index) / 68000],
    altitude: value,
    distance: distanceMetres / (altitude.length - 1) * index,
}));

test('climb categories use hardest matching race category before descriptive labels', () => {
    expect(classifyClimb({distanceMeters: 20000, elevationGainMeters: 1200, gradePct: 6}))
        .toMatchObject({key: 'hc'});
    expect(classifyClimb({distanceMeters: 12000, elevationGainMeters: 720, gradePct: 6}))
        .toMatchObject({key: 'cat-1'});
    expect(classifyClimb({distanceMeters: 8000, elevationGainMeters: 480, gradePct: 6}))
        .toMatchObject({key: 'cat-2'});
    expect(classifyClimb({distanceMeters: 4000, elevationGainMeters: 240, gradePct: 6}))
        .toMatchObject({key: 'cat-3'});
    expect(classifyClimb({distanceMeters: 2400, elevationGainMeters: 144, gradePct: 6}))
        .toMatchObject({key: 'cat-4'});
    expect(classifyClimb({distanceMeters: 500, elevationGainMeters: 45, gradePct: 9}))
        .toMatchObject({key: 'cat-4'});
    expect(classifyClimb({distanceMeters: 500, elevationGainMeters: 25, gradePct: 5}))
        .toMatchObject({key: 'short-hill'});
    expect(classifyClimb({distanceMeters: 900, elevationGainMeters: 54, gradePct: 6})).toBeNull();
    expect(classifyClimb({distanceMeters: 3000, elevationGainMeters: 243, gradePct: 8.1})).toBeNull();
});

test('one activity yields a provisional climb at 200 metres but not below it', () => {
    const exact = detectClimbs(sampled(200, Array.from({length: 11}, (_, index) =>
        100 + index * 3.2)), 'cycling');
    expect(exact).toHaveLength(1);
    expect(exact[0]).toMatchObject({category: 'cat-4', confidence: 'provisional'});
    expect(exact[0].geometry.distance).toBeGreaterThanOrEqual(200);

    const gentle = detectClimbs(sampled(200, Array.from({length: 11}, (_, index) =>
        100 + index * 0.82)), 'cycling');
    expect(gentle).toHaveLength(1);
    expect(gentle[0].elevation.netGrade).toBeGreaterThanOrEqual(0.04);

    const tooShort = detectClimbs(sampled(180, Array.from({length: 10}, (_, index) =>
        100 + index * 3.2)), 'cycling');
    expect(tooShort).toEqual([]);
});

test('sustained 3% ascents are climbs, but gentler 2.5% rollers are not', () => {
    // 3.5% over 400 m sits above the shared climb floor and must be detected.
    const atFloor = detectClimbs(sampled(400, Array.from({length: 41}, (_, index) =>
        100 + index * 0.35)), 'cycling');
    expect(atFloor).toHaveLength(1);
    expect(atFloor[0].elevation.netGrade).toBeGreaterThanOrEqual(0.03);

    // 2.5% over 400 m starts a climb run but fails the net-grade floor: rolling, not a climb.
    const belowFloor = detectClimbs(sampled(400, Array.from({length: 41}, (_, index) =>
        100 + index * 0.25)), 'cycling');
    expect(belowFloor).toEqual([]);
});

test('switchback mountain roads are climbs despite low directness, low-grade zigzags are not', () => {
    // Legs alternating east/west while steadily gaining: directness and progression land
    // around 0.38, far below the straight-road gates (0.75/0.9) that used to reject pass roads.
    const mPerDegLat = 111320;
    const mPerDegLon = 111320 * Math.cos(52 * Math.PI / 180);
    const zigzag = grade => {
        let lat = 52, lon = 4, altitude = 100, distance = 0;
        const points = [];
        for(let leg = 0; leg < 40; leg++) {
            const dir = leg % 2 === 0 ? 1 : -1;
            for(let step = 0; step < 10; step++) {
                const stepMeters = Math.hypot(2.5, 6);
                lat += 2.5 / mPerDegLat;
                lon += dir * 6 / mPerDegLon;
                distance += stepMeters;
                altitude += grade * stepMeters;
                points.push({point: [lat, lon], altitude, distance});
            }
        }
        return points;
    };
    const climbs = detectClimbs(zigzag(0.05), 'cycling');
    expect(climbs.length).toBeGreaterThanOrEqual(1);
    expect(climbs[0].elevation.netGrade).toBeGreaterThanOrEqual(0.03);
    expect(climbs[0].geometry.directness).toBeLessThan(0.75);
    // Same zigzag at 1% net grade never starts a climb run.
    expect(detectClimbs(zigzag(0.01), 'cycling')).toEqual([]);
});

test('a mid-climb flat shelf and shallow dip do not fragment a mountain climb', () => {
    const mPerDegLat = 111320;
    let lat = 52, lon = 4, altitude = 100, distance = 0;
    const route = [];
    const add = (meters, grade) => {
        for(let step = 0; step < 10; step++) {
            const m = meters / 10;
            lat += m / mPerDegLat;
            distance += m;
            altitude += grade * m;
            route.push({point: [lat, lon], altitude, distance});
        }
    };
    add(800, 0.05);
    add(200, 0.0);    // flat shelf: below 1% for ~200 m, tolerated (old rule split here)
    add(200, 0.05);   // re-climb resets the low-grade stretch
    add(100, -0.015); // shallow dip, above the -2% descent cut
    add(850, 0.05);
    const climbs = detectClimbs(route, 'cycling');
    expect(climbs).toHaveLength(1);
    expect(climbs[0].geometry.distance).toBeGreaterThanOrEqual(1900);
});

test('missing altitude, direction reversal and short downhill breaks do not create a climb', () => {
    const missing = sampled(1000, Array.from({length: 51}, (_, index) => 100 + index));
    missing[20].altitude = null;
    expect(detectClimbs(missing, 'cycling')).toEqual([]);
    const reversed = sampled(1000, Array.from({length: 51}, (_, index) => 100 + index));
    const tail = reversed.slice(35).map(point => ({
        ...point,
        point: [...point.point],
        altitude: point.altitude - 80,
    }));
    const split = detectClimbs([...reversed.slice(0, 35), ...tail], 'cycling');
    expect(split).toHaveLength(2);
    expect(split[0].points.at(-1)[1]).toBeLessThan(tail[0].point[1]);
});

test('similar one-ride climbs merge while reverse geometry remains separate', () => {
    const one = detectClimbs(sampled(500, Array.from({length: 26}, (_, index) =>
        100 + index * 2.4)), 'cycling')[0];
    const two = structuredClone(one);
    two.points = two.points.map(([lat, lon]) => [lat + 0.000001, lon]);
    one.activityIds = ['one'];
    two.activityIds = ['two'];
    one.evidenceDays = 1;
    two.evidenceDays = 2;
    expect(mergeSimilarClimbs([one, two])).toHaveLength(1);

    const reverse = {...structuredClone(one), points: [...one.points].reverse(),
        altitude: [...one.altitude].reverse(), activityIds: ['reverse']};
    expect(mergeSimilarClimbs([one, reverse])).toHaveLength(2);
});

test('a shorter extent of the same climb merges even below the length-ratio gate', () => {
    // Same hill, one ride turned off before the top: 630 m vs 490 m (ratio 0.78)
    // with the same start point and the shorter route fully inside the longer one.
    const full = detectClimbs(sampled(630, Array.from({length: 32}, (_, index) =>
        100 + index * 3)), 'cycling')[0];
    const prefix = detectClimbs(sampled(490, Array.from({length: 25}, (_, index) =>
        100 + index * 3)), 'cycling')[0];
    full.activityIds = ['full-ride'];
    prefix.activityIds = ['prefix-ride'];
    const merged = mergeSimilarClimbs([full, prefix]);
    expect(merged).toHaveLength(1);
    expect(merged[0].activityIds).toEqual(['full-ride', 'prefix-ride']);

    // A different start remains a different climb even on the same road.
    const otherStart = detectClimbs(sampled(490, Array.from({length: 25}, (_, index) =>
        100 + index * 3)), 'cycling')[0];
    otherStart.points = otherStart.points.map(([lat, lon]) => [lat + 0.002, lon]);
    otherStart.activityIds = ['other-start'];
    expect(mergeSimilarClimbs([full, otherStart])).toHaveLength(2);
});

test('small GPS offset does not split the same climb into two detections', () => {
    const points = Array.from({length: 30}, (_, index) => [52 + index * 0.0001, 4]);
    const offsetPoints = points.map(([lat, lon]) => [lat + 0.000675, lon]);
    expect(sameClimb({
        sport: 'cycling',
        classification: 'climb',
        points,
    }, {
        sport: 'cycling',
        classification: 'climb',
        points: offsetPoints,
    })).toBe(true);
});

test('nested climb extents merge when GPS offsets shift the detected start', () => {
    const full = Array.from({length: 120}, (_, index) => [52 + index * 0.0001, 4]);
    const partial = Array.from({length: 60}, (_, index) =>
        [52.000675 + index * 0.0001, 4]);
    expect(sameClimb({
        sport: 'cycling',
        classification: 'climb',
        points: full,
    }, {
        sport: 'cycling',
        classification: 'climb',
        points: partial,
    })).toBe(true);
});

test('larger offsets do not merge clearly separate roads', () => {
    const points = Array.from({length: 30}, (_, index) => [52 + index * 0.0001, 4]);
    const separatePoints = points.map(([lat, lon]) => [lat + 0.001, lon]);
    expect(sameClimb({
        sport: 'cycling',
        classification: 'climb',
        points,
    }, {
        sport: 'cycling',
        classification: 'climb',
        points: separatePoints,
    })).toBe(false);
});

test('opposite-direction traces cannot merge even when they share activity evidence', () => {
    const points = Array.from({length: 30}, (_, index) => [52 + index * 0.0001, 4]);
    expect(sameClimb({
        sport: 'cycling', classification: 'climb', points, activityIds: ['ride'],
    }, {
        sport: 'cycling', classification: 'climb',
        points: [...points].reverse(), activityIds: ['ride'],
    })).toBe(false);
});

test('climb statistics keep net gain distinct from gain and exact-distance steepest windows', () => {
    const points = Array.from({length: 101}, (_, index) => [52 + index * 0.0001, 4]);
    const altitude = points.map((_, index) => 100 + index);
    const stats = activityClimbStats({points, altitude});
    expect(stats.netGainMeters).toBe(100);
    expect(stats.gainMeters).toBe(100);
    expect(stats.lossMeters).toBe(0);
    expect(stats.fiets).toBeCloseTo(10000 / (stats.distanceMeters * 10));
    expect(stats.windows[100].distanceMeters).toBe(100);
    expect(stats.windows[1000].endMeters - stats.windows[1000].startMeters).toBeCloseTo(1000);
    expect(validActivityClimbStats(stats)).toBe(true);
    expect(validActivityClimbStats({...stats, fiets: Infinity})).toBe(false);
    const short = activityClimbStats({points: points.slice(0, 20), altitude: altitude.slice(0, 20)});
    expect(short.windows[500]).toBeNull();
    expect(short.windows[1000]).toBeNull();
});
