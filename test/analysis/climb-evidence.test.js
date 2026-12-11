import {climbConfidenceFor, climbRideCount, uniqueClimbActivityIds}
    from '../../src/analysis/climb-evidence.js';

test('climb activity ids are unique and stable', () => {
    expect(uniqueClimbActivityIds(['ride-2', 'ride-1'], ['ride-2', '', null]))
        .toEqual(['ride-2', 'ride-1']);
});

test('climb confidence comes from unique ride and day evidence', () => {
    expect(climbConfidenceFor(1, 1)).toBe('provisional');
    expect(climbConfidenceFor(2, 1)).toBe('suggested');
    expect(climbConfidenceFor(3, 1)).toBe('suggested');
    expect(climbConfidenceFor(3, 2)).toBe('automatic');
});

test('discovery evidence is the authoritative climb count and efforts can only add rides', () => {
    const climb = {source: 'auto', enabled: true, evidenceCount: 2,
        activityIds: ['ride-a', 'ride-b']};
    expect(climbRideCount(climb, null)).toBe(2);
    expect(climbRideCount(climb, [
        {activityId: 'ride-a'}, {activityId: 'ride-c'}, {activityId: 'ride-c'},
    ])).toBe(3);
    expect(climbRideCount(climb, [])).toBe(2);
    expect(climbRideCount({...climb, evidenceCount: 9}, [])).toBe(2);
});

test('legacy evidence and manually created segments retain their missing-data semantics', () => {
    expect(climbRideCount({source: 'auto', evidenceCount: 1}, [])).toBe(1);
    expect(climbRideCount({source: 'manual'}, null)).toBeNull();
    expect(climbRideCount({source: 'manual'}, [{activityId: 'ride-a'}])).toBe(1);
    expect(climbRideCount({source: 'auto', evidenceCount: 4, enabled: false},
        [{activityId: 'ride-a'}])).toBe(0);
});
