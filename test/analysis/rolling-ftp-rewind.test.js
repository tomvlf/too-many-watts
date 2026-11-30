/*
 * Rolling totals, FTP estimate/history and the year-in-review summary.
 */

import { rollingTotals } from '../../src/analysis/rolling.js';
import { estimateFtp, ftpHistory, FTP_TEST_SECONDS } from '../../src/analysis/ftp.js';
import { yearReview } from '../../src/analysis/rewind.js';

const ride = (over = {}) => ({
    id: 'r', day: '2026-11-20', start: '2026-11-20T10:00:00Z', duration: 3600,
    distance: 30_000, sport: 'cycling', loadMetrics: {power: {value: 100}},
    streams: {power: new Array(1201).fill(200)}, ...over,
});

test('rollingTotals sums count, distance, time and load per window with completeness flags', () => {
    const rides = [
        ride({id: 'a', day: '2026-11-29'}),
        ride({id: 'b', day: '2026-11-05', distance: undefined, loadMetrics: {}}),
        ride({id: 'c', day: '2026-08-01'}), // outside both windows
    ];
    const rows = rollingTotals(rides, '2026-11-30', [28, 84], 'power');
    expect(rows).toHaveLength(2);
    const [w28, w84] = rows;
    expect(w28.days).toBe(28);
    expect(w28.count).toBe(2);
    expect(w28.distance).toEqual({value: 30_000, complete: false}); // one ride lacks distance
    expect(w28.duration.value).toBe(7200);
    expect(w28.load).toEqual({value: 100, complete: false});
    expect(w84.count).toBe(2); // 2026-11-01 is inside 84 days, 2026-08-01 is not
    expect(rollingTotals(rides, 'nope')).toEqual([]);
});

test('estimateFtp is 95% of the best 20-minute effort', () => {
    const strong = ride({streams: {power: new Array(1201).fill(400)}});
    expect(estimateFtp([strong]).watts).toBeCloseTo(380);
    expect(estimateFtp([strong]).testSeconds).toBe(FTP_TEST_SECONDS);
    expect(estimateFtp([ride({streams: {power: new Array(10).fill(100)}})])).toBeNull();
});

test('ftpHistory returns per-month estimates, newest last, capped', () => {
    const jan = ride({id: 'j', day: '2026-01-05', streams: {power: new Array(1201).fill(300)}});
    const feb = ride({id: 'f', day: '2026-02-05', streams: {power: new Array(1201).fill(320)}});
    const history = ftpHistory([jan, feb], 12);
    expect(history).toEqual([{month: '2026-01', ftp: 285, date: '2026-01-05'},
        {month: '2026-02', ftp: 304, date: '2026-02-05'}]);
    expect(ftpHistory([jan, feb], 1)).toHaveLength(1);
});

test('yearReview aggregates months, streaks and start times for one year', () => {
    const rides = [
        ride({id: 'a', day: '2026-03-01', start: '2026-03-01T07:30:00Z', distance: 40_000}),
        ride({id: 'b', day: '2026-03-02', start: '2026-03-02T07:45:00Z'}),
        ride({id: 'c', day: '2026-03-02', start: '2026-03-02T18:00:00Z', distance: 10_000}),
        ride({id: 'old', day: '2025-12-31', start: '2025-12-31T10:00:00Z'}),
    ];
    const review = yearReview(rides, 2026);
    expect(review.count).toBe(3);
    expect(review.distance).toBe(80_000);
    expect(review.activeDays).toBe(2);
    expect(review.longestRun).toBe(2);
    expect(review.months.find(m => m.month === '2026-03')).toEqual({month: '2026-03', count: 3, distance: 80_000, duration: 10_800});
    expect(review.months.find(m => m.month === '2026-01').count).toBe(0);
    expect(review.longestRide).toEqual({day: '2026-03-01', distance: 40_000, duration: 3600});
    expect(review.startTimes).toContainEqual({hour: 7, count: 2});
    expect(review.startTimes).toContainEqual({hour: 18, count: 1});
    expect(yearReview(rides, '20x6')).toBeNull();
});
