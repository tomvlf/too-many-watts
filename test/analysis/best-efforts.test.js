/*
 * Best-efforts power curve: sliding-window bests over one-second streams, provider summaries,
 * rolling periods and the per-month history used for FTP estimates.
 */

import { slidingBest, bestEffortForDuration, bestEfforts, bestEffortsByMonth,
    periodSince, BEST_EFFORT_PERIODS } from '../../src/analysis/best-efforts.js';
import { POWER_DURATIONS } from '../../src/coaching/state.js';

const activity = (over = {}) => ({
    id: 'a1', day: '2026-11-20', duration: 3600, sport: 'cycling',
    streams: {power: [200, 210, 220, 230, 240, 250]}, bestEfforts: [], ...over,
});

test('slidingBest finds the max mean over any full window', () => {
    expect(slidingBest([100, 100, 300, 300, 100], 2)).toBe(300);
    expect(slidingBest([100, 100], 3)).toBeNull();
    expect(slidingBest([100, NaN, 100], 2)).toBeNull();
    expect(slidingBest([], 5)).toBeNull();
});

test('bestEffortForDuration prefers the better of stream window and summary', () => {
    const streamBest = bestEffortForDuration([activity()], 3);
    expect(streamBest.watts).toBeCloseTo((230 + 240 + 250) / 3);
    expect(streamBest.source).toBe('stream');
    const withSummary = activity({bestEfforts: [{seconds: 3, watts: 400, maximal: true}]});
    const merged = bestEffortForDuration([withSummary], 3, 80);
    expect(merged.watts).toBe(400);
    expect(merged.source).toBe('summary');
    expect(merged.wKg).toBeCloseTo(5);
    expect(bestEffortForDuration([activity()], 3600).watts).toBeNull();
});

test('bestEfforts filters by since and covers all power durations', () => {
    const old = activity({id: 'old', day: '2026-01-01', streams: {power: [999, 999, 999, 999, 999, 999]}});
    const recent = activity({id: 'new', day: '2026-11-25'});
    const since = periodSince(28, '2026-11-30');
    const curve = bestEfforts([old, recent], {since, weight: 75});
    expect(curve).toHaveLength(POWER_DURATIONS.length);
    // 5s best comes from the recent activity only; the 999 W old ride is out of period.
    const five = curve.find(e => e.seconds === 5);
    expect(five.watts).toBeCloseTo((210 + 220 + 230 + 240 + 250) / 5);
    expect(five.activityId).toBe('new');
    expect(five.wKg).toBeCloseTo(five.watts / 75);
    const all = bestEfforts([old, recent], {since: null});
    expect(all.find(e => e.seconds === 5).watts).toBeCloseTo(999);
});

test('bestEffortsByMonth keeps the best effort per calendar month', () => {
    const jan = activity({id: 'j', day: '2026-01-10', streams: {power: new Array(1201).fill(300)}});
    const feb = activity({id: 'f', day: '2026-02-10', streams: {power: new Array(1201).fill(280)}});
    const history = bestEffortsByMonth([jan, feb], 1200);
    expect(history).toEqual([{month: '2026-01', watts: 300, date: '2026-01-10'},
        {month: '2026-02', watts: 280, date: '2026-02-10'}]);
    expect(BEST_EFFORT_PERIODS.map(([key]) => key)).toEqual(['allTime', 'fourWeeks', 'twelveWeeks', 'sixMonths', 'year']);
});
