/*
 * The Progress-page analysis model: assembly of curve, Eddington, PMC, rolling totals, FTP,
 * rewind and milestones from Coach history plus stored records. Fixture dates are relative to
 * today so the test stays date-independent.
 */

import { progressAnalysisModel, distancePerDay, fillProgressAnalysis, withPowerStreams } from '../../src/platform/progress-analysis.js';
import { getAllActivityData } from '../../src/storage/activity-data.js';

jest.mock('../../src/storage/activity-data.js', () => ({
    getAllActivityData: jest.fn(),
    decodeActivityData: jest.fn(record => record),
}));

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

// Decoded records carry the one-second power stream under `watts`, not `power`.
const records = [
    {id: 'a', streams: {watts: new Array(1201).fill(300), time: Array.from({length: 1201}, (_, i) => i)}},
    {id: 'b', streams: {watts: new Array(1201).fill(280), time: Array.from({length: 1201}, (_, i) => i)}},
];

test('distancePerDay sums metres per day and skips missing distances', () => {
    const rows = distancePerDay([...activities, {id: 'x', day: day2, distance: null}]);
    expect(rows).toEqual([{day: day1, meters: 30_000}, {day: day2, meters: 45_000}]);
});

test('progressAnalysisModel assembles every section', () => {
    const model = progressAnalysisModel({activities, profile}, state, {periodKey: 'allTime', records});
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
    // milestones include E2 and the session count, but not 100 km (75 km total)
    expect(model.milestoneList.some(m => m.id === 'eddington')).toBe(true);
    expect(model.milestoneList.some(m => m.id === 'count-1')).toBe(true);
    expect(model.milestoneList.some(m => m.id === 'distance-100')).toBe(false);
    expect(model.polarisation).toEqual([100, 50, 10]);
});

test('power curve and FTP estimate fall back to decoded record streams (watts key)', () => {
    // Coach history without stored streams or best-effort summaries: the curve and the FTP
    // estimate must still come from the decoded one-second watts in the activity-data store.
    const bare = activities.map(({streams, ...rest}) => ({...rest, bestEfforts: []}));
    expect(bare.every(a => a.streams == null)).toBe(true);
    const model = progressAnalysisModel({activities: bare, profile}, state, {periodKey: 'allTime', records});
    expect(model.curve.find(e => e.seconds === 1200).watts).toBeCloseTo(300);
    expect(model.curve.find(e => e.seconds === 60).watts).toBeCloseTo(300);
    expect(model.ftpEstimate.watts).toBeCloseTo(285);
    expect(model.history.length).toBeGreaterThan(0);
});

test('withPowerStreams keeps an activity-owned power stream and joins by string id', () => {
    const own = [{id: 7, streams: {power: [1, 2, 3]}}];
    const merged = withPowerStreams(own, [{id: '7', streams: {watts: [9, 9, 9]}}]);
    expect(merged[0].streams.power).toEqual([1, 2, 3]);
    const joined = withPowerStreams([{id: '8'}], [{id: 8, streams: {watts: [5, 5]}}]);
    expect(joined[0].streams.power).toEqual([5, 5]);
    expect(withPowerStreams(null, null)).toEqual([]);
});

test('progressAnalysisModel tolerates empty input', () => {
    const model = progressAnalysisModel(null, null, {});
    expect(model.curve.every(e => e.watts == null)).toBe(true);
    expect(model.eddy.number).toBe(0);
    expect(model.series).toEqual([]);
    expect(model.rolling.map(r => r.count)).toEqual([0, 0]);
    expect(model.ftpEstimate).toBeNull();
    expect(model.milestoneList).toEqual([]);
});

test('period filtering restricts the power curve window', () => {
    const model = progressAnalysisModel({activities, profile}, null,
        {periodKey: 'fourWeeks', records});
    expect(model.period[0]).toBe('fourWeeks');
    expect(model.curve).toHaveLength(11);
    // both rides are within 28 days, so the all-time best is still visible
    expect(model.curve.find(e => e.seconds === 1200).watts).toBeCloseTo(300);
});

test('fillProgressAnalysis renders the redesigned grid without segments or heatmap cards', async () => {
    getAllActivityData.mockResolvedValue(records);
    const container = document.createElement('div');
    document.body.append(container);
    await fillProgressAnalysis(container, {activities, profile}, state, 'allTime');
    expect(container.querySelector('.progress-grid')).not.toBeNull();
    // The power curve is the wide feature card and draws its chart.
    expect(container.querySelector('.analysis-power.panel--wide')).not.toBeNull();
    expect(container.querySelector('.analysis-power svg')).not.toBeNull();
    expect(container.textContent).toContain('Power curve');
    expect(container.textContent).toContain('FTP estimate');
    expect(container.textContent).not.toContain('Route heatmap');
    expect(container.textContent).not.toContain('Segments');
    expect(container.querySelector('[data-action="segment-delete"]')).toBeNull();
    container.remove();
});

test('fillProgressAnalysis shows an empty-curve note instead of a blank chart without power data', async () => {
    getAllActivityData.mockResolvedValue([]);
    const container = document.createElement('div');
    document.body.append(container);
    await fillProgressAnalysis(container, {activities: [], profile: {}}, null, 'allTime');
    expect(container.querySelector('.analysis-power svg')).toBeNull();
    expect(container.textContent).toContain('No recorded power yet');
    container.remove();
});

test('fillProgressAnalysis renders an explicit error state when record storage fails', async () => {
    getAllActivityData.mockRejectedValue(new Error('store blocked'));
    const container = document.createElement('div');
    document.body.append(container);
    await fillProgressAnalysis(container, {activities: [], profile: {}}, null, 'allTime');
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    expect(container.textContent).toContain('Analysis could not be loaded');
    container.remove();
});

test('fillProgressAnalysis shows a loading state and drops stale fills', async () => {
    let resolveFirst;
    getAllActivityData
        .mockReturnValueOnce(new Promise(resolve => { resolveFirst = resolve; }))
        .mockResolvedValueOnce([]);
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
