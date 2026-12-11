/** @jest-environment jsdom */

jest.mock('../../src/storage/segments.js', () => ({
    getAllSegments: jest.fn().mockResolvedValue([]),
    getSegmentsRevision: jest.fn(() => 0),
}));
jest.mock('../../src/storage/segment-efforts.js', () => ({
    getAllSegmentEfforts: jest.fn().mockResolvedValue([]),
    getSegmentEfforts: jest.fn().mockResolvedValue(null),
    getSegmentEffortsRevision: jest.fn(() => 0),
    refreshSegmentEfforts: jest.fn(() => Promise.resolve(false)),
}));
jest.mock('../../src/views/interactive-map.js', () => ({
    CLIMB_CATEGORY_MARKERS: {hc: {color: '#ff5555', label: 'HC', radius: 7},
        'cat-4': {color: '#fc6719', label: '4', radius: 6}},
    initClimbMaps: jest.fn(),
    initInteractiveMaps: jest.fn(),
}));

import {fillClimbs} from '../../src/views/climbs.js';
import {getAllSegments} from '../../src/storage/segments.js';
import {getAllSegmentEfforts, getSegmentEfforts, refreshSegmentEfforts}
    from '../../src/storage/segment-efforts.js';
import {buildEuropeanClimbIndex} from '../../src/analysis/european-climbs.js';

const climb = {
    id: 'climb-teide', name: 'Auto HC · 41.8 km · 5.5%', source: 'auto',
    sport: 'cycling', classification: 'climb', climbCategory: 'hc',
    climbCategoryVersion: 1, climbConfidence: 'automatic',
    latlngs: [[28.1, -16.7], [28.101, -16.701], [28.102, -16.702]],
    altitude: [100, 130, 160],
    directional: true, enabled: true,
};

test('climb page surfaces storage failures', async () => {
    getAllSegments.mockRejectedValueOnce(new Error('Segments store is blocked.'));
    const container = document.createElement('div');
    document.body.append(container);
    await fillClimbs(container, {activities: []});
    expect(container.querySelector('[role="alert"]').textContent)
        .toContain('Segments store is blocked');
    container.remove();
});

test('fillClimbs names a climb that matches the European climbs dataset', async () => {
    const index = buildEuropeanClimbIndex();
    const side = index.sides.find(item =>
        item.slug === 'el-teide' && item.side === 'from Los Cristianos');
    getAllSegments.mockResolvedValueOnce([{...climb, latlngs: side.track,
        altitude: side.track.map((_, i) => 100 + i)}]);
    const container = document.createElement('div');
    document.body.append(container);
    await fillClimbs(container, {activities: []});
    expect(container.textContent).toContain('El Teide');
    expect(container.textContent).toContain('from Los Cristianos');
    expect(container.textContent).toContain('CC BY 4.0');
    expect(container.textContent).not.toContain('Auto HC');
    container.remove();
});

test('fillClimbs paints known rides and effort details without decoding activity routes', async () => {
    getAllSegments.mockResolvedValue([climb]);
    getAllSegmentEfforts.mockResolvedValue([{segmentId: climb.id, efforts: [{
        activityId: 'ride-1', day: '2026-01-01', start: null, duration: 900,
        distance: 41000, averagePower: 260,
    }]}]);
    const container = document.createElement('div');
    document.body.append(container);
    await fillClimbs(container, {activities: []});
    expect(container.querySelector('[data-cell="climb-count"]').textContent).toBe('1');
    expect(container.querySelector('[data-cell="climb-best"]').textContent).toBe('15:00');
    // The overview hands the ledger its matching hit; the page fill itself does no route work.
    expect(refreshSegmentEfforts).toHaveBeenCalled();
    container.remove();
});

test('an uncalculated ledger entry paints as -- and repaints after the ledger refresh', async () => {
    getAllSegments.mockResolvedValue([climb]);
    getAllSegmentEfforts.mockResolvedValue([]); // nothing calculated yet
    let resolveRefresh;
    refreshSegmentEfforts.mockImplementation(() => new Promise(resolve => { resolveRefresh = resolve; }));
    const container = document.createElement('div');
    document.body.append(container);
    await fillClimbs(container, {activities: []});
    expect(container.querySelector('[data-cell="climb-count"]').textContent).toBe('--');
    expect(container.querySelector('[data-cell="climb-best"]').textContent).toBe('--');

    resolveRefresh(true);
    getAllSegmentEfforts.mockResolvedValue([{segmentId: climb.id, efforts: [{
        activityId: 'ride-1', day: '2026-01-01', start: null, duration: 900,
        distance: 41000, averagePower: 260,
    }]}]);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(container.querySelector('[data-cell="climb-count"]').textContent).toBe('1');
    container.remove();
});

test('a calculated empty ledger keeps automatic discovery evidence visible', async () => {
    getAllSegments.mockResolvedValue([{...climb, climbConfidence: 'provisional',
        evidenceCount: 1}]);
    getAllSegmentEfforts.mockResolvedValue([{segmentId: climb.id, efforts: []}]);
    refreshSegmentEfforts.mockResolvedValue(false);
    const container = document.createElement('div');
    document.body.append(container);
    await fillClimbs(container, {activities: []});
    expect(container.textContent).toContain('Seen once');
    expect(container.querySelector('[data-cell="climb-count"]').textContent).toBe('1');
    expect(container.querySelector('[data-cell="climb-best"]').textContent).toBe('--');
    container.remove();
});

test('climb detail reads its effort history from the ledger', async () => {
    getAllSegments.mockResolvedValue([climb]);
    getSegmentEfforts.mockResolvedValue([{
        activityId: 'ride-1', day: '2026-01-01', start: null, duration: 900,
        distance: 41000, averagePower: 260,
    }]);
    const container = document.createElement('div');
    document.body.append(container);
    await fillClimbs(container, {activities: []}, {selectedId: climb.id});
    expect(container.textContent).toContain('Efforts (1)');
    expect(container.textContent).toContain('2026-01-01');
    expect(getSegmentEfforts).toHaveBeenCalledWith(climb.id);
    container.remove();
});
