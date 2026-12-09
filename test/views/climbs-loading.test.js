/** @jest-environment jsdom */

jest.mock('../../src/storage/activity-data.js', () => ({
    getAllActivityDataKeys: jest.fn(),
    getActivityData: jest.fn(),
    decodeActivityData: jest.fn(),
}));
jest.mock('../../src/storage/segments.js', () => ({
    getAllSegments: jest.fn().mockResolvedValue([]),
}));
jest.mock('../../src/views/interactive-map.js', () => ({
    CLIMB_CATEGORY_MARKERS: {hc: {color: '#ff5555', label: 'HC', radius: 7}},
    initClimbMaps: jest.fn(),
    initInteractiveMaps: jest.fn(),
}));

import {fillClimbs} from '../../src/views/climbs.js';
import {decodeActivityData, getActivityData, getAllActivityDataKeys}
    from '../../src/storage/activity-data.js';
import {getAllSegments} from '../../src/storage/segments.js';
import {buildEuropeanClimbIndex} from '../../src/analysis/european-climbs.js';

test('climb page surfaces activity-data storage failures', async () => {
    getAllActivityDataKeys.mockRejectedValueOnce(new Error('Activity storage is blocked.'));
    const container = document.createElement('div');
    document.body.append(container);
    await fillClimbs(container, {activities: []});
    expect(container.querySelector('[role="alert"]').textContent)
        .toContain('Activity storage is blocked');
    container.remove();
});

test('fillClimbs names a climb that matches the European climbs dataset', async () => {
    const index = buildEuropeanClimbIndex();
    const side = index.sides.find(item =>
        item.slug === 'el-teide' && item.side === 'from Los Cristianos');
    getAllActivityDataKeys.mockResolvedValueOnce([]);
    getAllSegments.mockResolvedValueOnce([{
        id: 'climb-teide', name: 'Auto HC · 41.8 km · 5.5%', source: 'auto',
        sport: 'cycling', classification: 'climb', climbCategory: 'hc',
        climbCategoryVersion: 1, climbConfidence: 'automatic',
        latlngs: side.track, altitude: side.track.map((_, i) => 100 + i),
        directional: true, enabled: true,
    }]);
    const container = document.createElement('div');
    document.body.append(container);
    await fillClimbs(container, {activities: []});
    expect(container.textContent).toContain('El Teide');
    expect(container.textContent).toContain('from Los Cristianos');
    expect(container.textContent).toContain('CC BY 4.0');
    expect(container.textContent).not.toContain('Auto HC');
    container.remove();
});

test('fillClimbs decodes each activity once while matching multiple climbs', async () => {
    const keys = ['ride-1', 'ride-2', 'ride-3', 'ride-4', 'ride-5'];
    const points = [[52, 4], [52.001, 4], [52.002, 4]];
    getAllActivityDataKeys.mockResolvedValueOnce(keys);
    getActivityData.mockImplementation(async id => ({id}));
    decodeActivityData.mockImplementation(record => ({
        map: {latlngs: points, indexes: [0, 1, 2]},
        streams: {time: [0, 10, 20], watts: [100, 110, 120]},
    }));
    getAllSegments.mockResolvedValueOnce(['a', 'b'].map(id => ({
        id, name: `Climb ${id}`, source: 'auto', sport: 'cycling',
        classification: 'climb', climbCategory: 'hc', climbConfidence: 'provisional',
        latlngs: points, altitude: [100, 105, 110], directional: true, enabled: true,
    })));
    const container = document.createElement('div');
    document.body.append(container);
    await fillClimbs(container, {activities: keys.map(id => ({
        id, sport: 'cycling', day: '2026-01-01',
    }))});
    expect(getActivityData).toHaveBeenCalledTimes(keys.length);
    expect(decodeActivityData).toHaveBeenCalledTimes(keys.length);
    container.remove();
});
