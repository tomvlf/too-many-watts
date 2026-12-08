/** @jest-environment jsdom */

jest.mock('../../src/storage/activity-data.js', () => ({
    getAllActivityDataChecked: jest.fn(),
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
import {getAllActivityDataChecked} from '../../src/storage/activity-data.js';
import {getAllSegments} from '../../src/storage/segments.js';
import {buildEuropeanClimbIndex} from '../../src/analysis/european-climbs.js';

test('climb page surfaces activity-data storage failures', async () => {
    getAllActivityDataChecked.mockRejectedValueOnce(new Error('Activity storage is blocked.'));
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
    getAllActivityDataChecked.mockResolvedValueOnce([]);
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
