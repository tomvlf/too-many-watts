/*
 * Heatmap cell aggregation/projection and the milestones timeline.
 */

import { aggregateCells, cellBounds, cellCenter, heatmapView, summarizeCells } from '../../src/analysis/heatmap.js';
import { milestones } from '../../src/analysis/milestones.js';
import { cellsFor } from '../../src/activity/route-signature.js';

test('aggregateCells counts visits per cell across signatures', () => {
    const counts = aggregateCells([{cells: [1, 2, 3]}, {cells: [2, 3, 4]}, {cells: null}, {}]);
    expect(Object.fromEntries(counts)).toEqual({1: 1, 2: 2, 3: 2, 4: 1});
    expect(aggregateCells(null).size).toBe(0);
});

test('cellCenter inverts the grid key to degrees', () => {
    const route = [[52.37, 4.89], [52.38, 4.90]];
    const cell = cellsFor(route)[0];
    const [lat, lng] = cellCenter(cell);
    expect(lat).toBeCloseTo(52.37, 2);
    expect(lng).toBeCloseTo(4.89, 2);
});

test('heatmapView projects cells into rects scaled by visit count', () => {
    const cells = aggregateCells([{cells: cellsFor([[52.37, 4.89], [52.38, 4.90]])},
        {cells: cellsFor([[52.37, 4.89], [52.375, 4.895]])}]);
    const view = heatmapView(cells, 320, 220);
    expect(view.rects.length).toBe(cells.size);
    expect(view.max).toBe(2);
    for(const r of view.rects) {
        expect(r.x).toBeGreaterThanOrEqual(0);
        expect(r.y).toBeGreaterThanOrEqual(0);
        expect(r.size).toBeGreaterThan(0);
    }
    expect(heatmapView(new Map())).toEqual({rects: [], max: 0, width: 320, height: 220});
});

test('cellBounds returns the cell\'s [[south, west], [north, east]] in degrees', () => {
    const route = [[52.37, 4.89], [52.38, 4.90]];
    const cell = cellsFor(route)[0];
    const [[south, west], [north, east]] = cellBounds(cell);
    expect(north - south).toBeCloseTo(0.001, 6);
    expect(east - west).toBeCloseTo(0.001, 6);
    expect(south).toBeLessThanOrEqual(52.37);
    expect(north).toBeGreaterThan(52.37);
    expect(west).toBeLessThanOrEqual(4.89);
    expect(east).toBeGreaterThan(4.89);
    // cellCenter is the south-west corner of the same cell
    expect(cellCenter(cell)).toEqual([south, west]);
});

test('summarizeCells counts covered cells, total visits and the max', () => {
    const counts = aggregateCells([{cells: [1, 2, 3]}, {cells: [2, 3]}, {cells: [3]}]);
    expect(summarizeCells(counts)).toEqual({cells: 3, visits: 6, max: 3});
    expect(summarizeCells(new Map())).toEqual({cells: 0, visits: 0, max: 0});
    expect(summarizeCells(new Map([[1, 0], [2, -1], [3, 2]]))).toEqual({cells: 1, visits: 2, max: 2});
    expect(summarizeCells(null)).toEqual({cells: 0, visits: 0, max: 0});
});

const rides = [
    {id: 'a', day: '2026-01-01', duration: 3600, distance: 60_000, elevation: 500},
    {id: 'b', day: '2026-01-02', duration: 7200, distance: 50_000, elevation: 600},
    {id: 'c', day: '2026-01-03', duration: 1800, distance: 10_000, elevation: 100},
];

test('milestones reports distance/count thresholds with the day they were crossed', () => {
    const list = milestones(rides, {eddingtonNumber: 2});
    const distance100 = list.find(m => m.id === 'distance-100');
    expect(distance100).toMatchObject({display: '100 km', date: '2026-01-02'}); // 60 + 50 km
    const count1 = list.find(m => m.id === 'count-1');
    expect(count1.date).toBe('2026-01-01');
    expect(list.some(m => m.id === 'count-10')).toBe(false); // only 3 sessions
    const longest = list.find(m => m.id === 'longest-ride');
    expect(longest).toMatchObject({display: '60 km', date: '2026-01-01'});
    expect(list.find(m => m.id === 'eddington').display).toBe('E2');
    // dated milestones are sorted newest first (the Eddington entry has no date)
    const dated = list.filter(m => m.date);
    expect(dated[0].date >= dated[dated.length - 1].date).toBe(true);
});

test('milestones attaches a fun comparison only to the top distance milestone', () => {
    const big = Array.from({length: 12}, (_, i) =>
        ({id: `r${i}`, day: `2026-02-${String(i + 1).padStart(2, '0')}`, duration: 3600, distance: 10_000_000}));
    const list = milestones(big, {});
    const top = list.find(m => m.id === 'distance-100000');
    expect(top.comparison).toBe(`${Math.floor(12 * 10_000_000 / 42_195)} × a marathon`);
    const mid = list.find(m => m.id === 'distance-1000');
    expect(mid.comparison).toBeUndefined();
    expect(milestones([], {})).toEqual([]);
});
