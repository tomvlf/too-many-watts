import {classifyClimb, detectClimbs, mergeSimilarClimbs} from '../../src/analysis/climbs.js';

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
