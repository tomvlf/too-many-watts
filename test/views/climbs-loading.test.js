/** @jest-environment jsdom */

jest.mock('../../src/storage/activity-data.js', () => ({
    getAllActivityDataChecked: jest.fn().mockRejectedValue(new Error('Activity storage is blocked.')),
    decodeActivityData: jest.fn(),
}));
jest.mock('../../src/storage/segments.js', () => ({
    getAllSegments: jest.fn().mockResolvedValue([]),
}));
jest.mock('../../src/views/interactive-map.js', () => ({
    CLIMB_CATEGORY_MARKERS: {},
    initClimbMaps: jest.fn(),
    initInteractiveMaps: jest.fn(),
}));

import {fillClimbs} from '../../src/views/climbs.js';

test('climb page surfaces activity-data storage failures', async () => {
    const container = document.createElement('div');
    document.body.append(container);
    await fillClimbs(container, {activities: []});
    expect(container.querySelector('[role="alert"]').textContent)
        .toContain('Activity storage is blocked');
});
