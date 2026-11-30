/*
 * PMC series: per-day CTL/ATL/TSB/AC from dated loads with the Coach EWMA model, the 28-day
 * projection and the rest-day count.
 */

import { pmcSeries, projectPmc, restDays } from '../../src/analysis/load-chart.js';
import { DEFAULTS, addDays } from '../../src/coaching/domain.js';

const daily = (day, load) => ({day, load});

test('pmcSeries zero-initializes and converges toward a constant load', () => {
    const rows = Array.from({length: 200}, (_, i) => daily(addDays('2026-05-01', i), 100));
    const series = pmcSeries(rows);
    expect(series).toHaveLength(200);
    expect(series[0].ctl).toBeCloseTo(100 * (1 - Math.exp(-1 / DEFAULTS.chronicDays)));
    expect(series.at(-1).ctl).toBeGreaterThan(99);
    expect(series.at(-1).tsb).toBeCloseTo(series.at(-1).ctl - series.at(-1).atl);
    expect(series.at(-1).ac).toBeCloseTo(series.at(-1).atl / series.at(-1).ctl);
});

test('unsorted and invalid rows are handled', () => {
    const series = pmcSeries([daily('2026-03-02', 50), {day: 'nope', load: 10}, daily('2026-03-01', 10), {day: '2026-03-03'}]);
    expect(series.map(s => s.day)).toEqual(['2026-03-01', '2026-03-02']);
    expect(pmcSeries(null)).toEqual([]);
});

test('projectPmc extends the series with the recent mean load', () => {
    const series = pmcSeries(Array.from({length: 120}, (_, i) => daily(addDays('2026-08-01', i), 80)));
    const projected = projectPmc(series, 28);
    expect(projected).toHaveLength(28);
    expect(projected[0].day).toBe(addDays(series.at(-1).day, 1));
    expect(projected[0].load).toBeNull();
    expect(projected[0].projected).toBe(true);
    // Constant load: CTL keeps rising toward 80 and TSB toward 0 from below.
    expect(projected.at(-1).ctl).toBeGreaterThan(series.at(-1).ctl);
    expect(projected.at(-1).ctl).toBeLessThan(80);
    expect(projected.at(-1).tsb).toBeLessThan(0);
    expect(projectPmc([], 28)).toEqual([]);
});

test('restDays counts days without load in the window', () => {
    const loads = [daily('2026-11-28', 100), daily('2026-11-30', 0), daily('2026-11-01', 50)];
    expect(restDays(loads, '2026-11-30', 28)).toBe(27); // window starts 11-03: only 11-28 has load > 0
    expect(restDays(loads, 'bad', 28)).toBeNull();
});
