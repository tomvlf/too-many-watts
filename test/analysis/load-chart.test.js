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

test('pmcSeries bridges calendar gaps with zero load so the model decays through breaks', () => {
    const series = pmcSeries([daily('2026-01-01', 100), daily('2026-01-02', 100), daily('2026-01-08', 100)]);

    // The six missing days between the rides appear as zero-load rest days.
    expect(series.map(s => s.day)).toEqual([
        '2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04',
        '2026-01-05', '2026-01-06', '2026-01-07', '2026-01-08',
    ]);
    expect(series.filter(s => s.load === 0).map(s => s.day)).toEqual([
        '2026-01-03', '2026-01-04', '2026-01-05', '2026-01-06', '2026-01-07',
    ]);

    // The Coach load model steps every calendar day, so a gappy input must give the same
    // CTL: hand-step the same EWMA including the zero days and compare the final values.
    let ctl = 0;
    let atl = 0;
    const loads = [100, 100, 0, 0, 0, 0, 0, 100];
    for(const load of loads) {
        ctl = ctl + (load - ctl) * (1 - Math.exp(-1 / DEFAULTS.chronicDays));
        atl = atl + (load - atl) * (1 - Math.exp(-1 / DEFAULTS.acuteDays));
    }
    const last = series[series.length - 1];
    expect(last.ctl).toBeCloseTo(ctl);
    expect(last.atl).toBeCloseTo(atl);
    expect(last.tsb).toBeCloseTo(ctl - atl);
});

test('pmcSeries leaves no row before the first dated entry', () => {
    const series = pmcSeries([daily('2026-05-10', 50)]);
    expect(series.map(s => s.day)).toEqual(['2026-05-10']);
});
