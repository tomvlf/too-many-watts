/*
 * The Progress-page analysis model: assembly of curve, Eddington, PMC, rolling totals, FTP,
 * rewind, heatmap, segments and milestones from Coach history plus stored records.
 * Fixture dates are relative to today so the test stays date-independent.
 */

import { progressAnalysisModel, distancePerDay, fillProgressAnalysis } from '../../src/platform/progress-analysis.js';
import { getAllActivityData } from '../../src/storage/activity-data.js';
import { getAllSegments } from '../../src/storage/segments.js';

jest.mock('../../src/storage/activity-data.js', () => ({
    getAllActivityData: jest.fn(),
    decodeActivityData: jest.fn(record => record),
}));
jest.mock('../../src/storage/segments.js', () => ({getAllSegments: jest.fn()}));

const daysAgo = n => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);

const profile = {ftp: 250, weight: 75, sport: 'cycling', timeZone: 'UTC'};

const day1 = daysAgo(10);
const day2 = daysAgo(1);

const activities = [
    {id: 'a', day: day1, start: `${day1}T08:00:00Z`, duration: 3600, distance: 30_000, elevation: 200,
        sport: 'cycling', loadMetrics: {power: {value: 90}}, streams: {power: new Array(1201).fill(300)}, bestEfforts: []},
    {id: 'b', day: day2, start: `${day2}T08:00:00Z`, duration: 5400, distance: 45_000, elevation: 400,
        sport: 'cycling', loadMetrics: {power: {value: 140}}, streams: {power: new Array(1201).fill(280)}, bestEfforts: []},
];

const state = {
    loadSource: 'power',
    dailyLoad: [
        {day: daysAgo(3), load: 80}, {day: daysAgo(2), load: 140}, {day: daysAgo(1), load: 0},
    ],
    intensityDistribution: {power: {threeZoneSeconds: [100, 50, 10]}},
};

const records = [
    {id: 'a', streams: {power: new Array(10).fill(300), time: Array.from({length: 10}, (_, i) => i)},
        map: {latlngs: [[52.0, 4.0], [52.01, 4.0]]}, signature: {cells: [11, 12, 13], cellCount: 3, checksum: 'x', waypoints: []}},
    {id: 'b', streams: {}, map: {latlngs: [[52.0, 4.0], [52.01, 4.0]]}, signature: {cells: [11, 12], cellCount: 2, checksum: 'y', waypoints: []}},
];

const segments = [{id: 'seg-1', name: 'Loop', latlngs: [[52.0, 4.0], [52.01, 4.0]], createdAt: '2026-11-30T00:00:00Z'}];

test('distancePerDay sums metres per day and skips missing distances', () => {
    const rows = distancePerDay([...activities, {id: 'x', day: day2, distance: null}]);
    expect(rows).toEqual([{day: day1, meters: 30_000}, {day: day2, meters: 45_000}]);
});

test('progressAnalysisModel assembles every section', () => {
    const model = progressAnalysisModel({activities, profile}, state, {periodKey: 'allTime', records, segments});
    expect(model.day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // power curve: 20-min best is 300 W from ride a
    expect(model.curve.find(e => e.seconds === 1200).watts).toBeCloseTo(300);
    expect(model.curve.find(e => e.seconds === 1200).wKg).toBeCloseTo(4);
    // eddington over a 30 km and a 45 km day -> E2
    expect(model.eddy.number).toBe(2);
    // PMC series from dailyLoad
    expect(model.series).toHaveLength(3);
    expect(model.projected).toHaveLength(28);
    expect(model.rest28).toBe(26); // 28-day window, 2 active days
    // rolling totals: both rides inside 28 and 84 days
    expect(model.rolling.map(r => r.count)).toEqual([2, 2]);
    // ftp estimate = 95% of 300
    expect(model.ftpEstimate.watts).toBeCloseTo(285);
    expect(model.currentFtp).toBe(250);
    // rewind covers the current year
    expect(model.review.year).toBe(String(new Date().getUTCFullYear()));
    expect(model.review.months).toHaveLength(12);
    expect(model.review.count).toBe(2);
    // heatmap aggregated the two signatures
    expect(model.cellCount).toBe(3);
    expect(model.heat.rects.length).toBe(3);
    // segments got efforts from both routed activities
    expect(model.segmentRows).toHaveLength(1);
    expect(model.segmentRows[0].best).not.toBeNull();
    expect(model.segmentRows[0].efforts.length).toBe(2);
    // milestones include E2 and the session count, but not 100 km (75 km total)
    expect(model.milestoneList.some(m => m.id === 'eddington')).toBe(true);
    expect(model.milestoneList.some(m => m.id === 'count-1')).toBe(true);
    expect(model.milestoneList.some(m => m.id === 'distance-100')).toBe(false);
    expect(model.polarisation).toEqual([100, 50, 10]);
});

test('progressAnalysisModel tolerates empty input', () => {
    const model = progressAnalysisModel(null, null, {});
    expect(model.curve.every(e => e.watts == null)).toBe(true);
    expect(model.eddy.number).toBe(0);
    expect(model.series).toEqual([]);
    expect(model.rolling.map(r => r.count)).toEqual([0, 0]);
    expect(model.ftpEstimate).toBeNull();
    expect(model.heat.rects).toEqual([]);
    expect(model.segmentRows).toEqual([]);
    expect(model.milestoneList).toEqual([]);
});

test('period filtering restricts the power curve window', () => {
    const model = progressAnalysisModel({activities, profile}, null,
        {periodKey: 'fourWeeks', records: [], segments: []});
    expect(model.period[0]).toBe('fourWeeks');
    expect(model.curve).toHaveLength(11);
    // both rides are within 28 days, so the all-time best is still visible
    expect(model.curve.find(e => e.seconds === 1200).watts).toBeCloseTo(300);
});

test('fillProgressAnalysis renders an explicit error state when record storage fails', async () => {
    getAllActivityData.mockRejectedValue(new Error('store blocked'));
    getAllSegments.mockResolvedValue([]);
    const container = document.createElement('div');
    document.body.append(container);
    await fillProgressAnalysis(container, {activities: [], profile: {}}, null, 'allTime');
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    expect(container.textContent).toContain('Analysis could not be loaded');
    container.remove();
});

test('fillProgressAnalysis flags only the segments card when the segment read fails', async () => {
    getAllActivityData.mockResolvedValue([]);
    getAllSegments.mockRejectedValue(new Error('segments store missing'));
    const container = document.createElement('div');
    document.body.append(container);
    await fillProgressAnalysis(container, {activities: [], profile: {}}, null, 'allTime');
    expect(container.textContent).toContain('Segments could not be loaded');
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    // The rest of the analysis still renders.
    expect(container.textContent).toContain('Power curve');
    container.remove();
});

test('fillProgressAnalysis shows a loading state and drops stale fills', async () => {
    let resolveFirst;
    getAllActivityData
        .mockReturnValueOnce(new Promise(resolve => { resolveFirst = resolve; }))
        .mockResolvedValueOnce([]);
    getAllSegments.mockResolvedValue([]);
    const container = document.createElement('div');
    document.body.append(container);
    const first = fillProgressAnalysis(container, {activities: [], profile: {}}, null, 'allTime');
    // The loading state is rendered synchronously, before any storage read resolves.
    expect(container.textContent).toContain('Loading analysis');
    const second = fillProgressAnalysis(container, {activities: [], profile: {}}, null, 'fourWeeks');
    resolveFirst([]);
    await Promise.all([first, second]);
    // The stale first fill must not paint over the newer one: the period select shows the second.
    expect(container.textContent).not.toContain('Loading analysis');
    expect(container.querySelector('[data-action="power-curve-period"]').value).toBe('fourWeeks');
    container.remove();
});

test('fillProgressAnalysis paints before segment matching and fills segment rows cooperatively', async () => {
    getAllActivityData.mockResolvedValue(records);
    getAllSegments.mockResolvedValue(segments);
    const container = document.createElement('div');
    document.body.append(container);
    await fillProgressAnalysis(container, {activities, profile}, state, 'allTime');
    expect(container.textContent).toContain('Calculating efforts');
    expect(container.querySelector('[data-progress-segment-id="seg-1"]')).not.toBeNull();
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(container.querySelector('[data-progress-segment-effort]').textContent)
        .toContain('Best:');
    container.remove();
});
