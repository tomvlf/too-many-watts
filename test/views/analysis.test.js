/*
 * Renderers for the Progress analysis sections: SVG charts, tables, period select, zone bars.
 * Values come from the pure analysis modules; assertions check structure and placeholders.
 */

import { powerCurveSvg, pmcSvg, heatmapSvg, hrZoneBars, monthBarsSvg, ftpHistorySvg,
    powerCurvePeriodSelect, powerCurveTable } from '../../src/views/analysis.js';
import { renderActivityDetails } from '../../src/views/activity-details.js';

const element = fragment => {
    const el = document.createElement('div');
    el.innerHTML = fragment;
    return el;
};

test('powerCurveSvg draws a polyline with one point per finite effort', () => {
    const el = element(powerCurveSvg([{seconds: 5, watts: 900}, {seconds: 60, watts: 400}, {seconds: 1200, watts: null}]));
    expect(el.querySelectorAll('circle')).toHaveLength(2);
    expect(el.querySelector('polyline')).not.toBeNull();
    expect(element(powerCurveSvg([{seconds: 5, watts: 900}])).querySelector('svg')).toBeNull();
    expect(element(powerCurveSvg([])).querySelector('svg')).toBeNull();
});

test('powerCurveTable renders placeholders for missing efforts', () => {
    const el = element(powerCurveTable([{seconds: 60, watts: 300, wKg: 4.2, date: '2026-11-01'},
        {seconds: 1200, watts: null, wKg: null, date: null}]));
    const rows = el.querySelectorAll('tbody tr');
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('300');
    expect(rows[1].textContent).toContain('--');
});

test('powerCurvePeriodSelect marks the selected period', () => {
    const el = element(powerCurvePeriodSelect('twelveWeeks'));
    expect(el.querySelector('select[data-action="power-curve-period"]')).not.toBeNull();
    expect(el.querySelector('option[value="twelveWeeks"]').selected).toBe(true);
    expect(el.querySelectorAll('option')).toHaveLength(5);
});

test('pmcSvg draws ctl and tsb lines plus a dashed projection', () => {
    const series = Array.from({length: 30}, (_, i) => ({day: `2026-11-${String(i + 1).padStart(2, '0')}`, load: 100, ctl: 90 + i * 0.2, atl: 100, tsb: -10 + i * 0.2, ac: 1.1}));
    const projected = [{day: '2026-12-01', ctl: 95, atl: 99, tsb: -4, ac: 1.04, projected: true}];
    const el = element(pmcSvg(series, projected));
    const polylines = el.querySelectorAll('polyline');
    expect(polylines.length).toBeGreaterThanOrEqual(3);
    expect([...polylines].some(p => p.getAttribute('stroke-dasharray'))).toBe(true);
    expect(element(pmcSvg([])).querySelector('svg')).toBeNull();
});

test('heatmapSvg renders one rect per cell', () => {
    const el = element(heatmapSvg({rects: [{x: 5, y: 6, size: 3, count: 1}, {x: 9, y: 9, size: 3, count: 4}], max: 4, width: 320, height: 220}));
    expect(el.querySelectorAll('rect')).toHaveLength(2);
    expect(element(heatmapSvg({rects: []})).querySelector('svg')).toBeNull();
});

test('hrZoneBars renders a stacked bar and legend, empty when unavailable', () => {
    const dist = {available: true, reference: 180, basis: 'maxHeartRate', cuts: [0.6, 0.7, 0.8, 0.9],
        seconds: [60, 60, 120, 60, 0], threeZoneSeconds: [120, 120, 60]};
    const el = element(hrZoneBars(dist));
    expect(el.querySelectorAll('.zone-segment')).toHaveLength(5);
    expect(el.querySelector('.zone-legend').textContent).toContain('Z1');
    expect(element(hrZoneBars({available: false, seconds: []})).querySelector('.zone-bar')).toBeNull();
});

test('monthBarsSvg and ftpHistorySvg render bars/points', () => {
    const review = {months: Array.from({length: 12}, (_, i) => ({month: `2026-${String(i + 1).padStart(2, '0')}`, count: i < 3 ? 2 : 0, distance: i * 1000, duration: 3600}))};
    expect(element(monthBarsSvg(review)).querySelectorAll('rect')).toHaveLength(12);
    const history = [{month: '2026-10', ftp: 280}, {month: '2026-11', ftp: 290}];
    expect(element(ftpHistorySvg(history)).querySelectorAll('circle')).toHaveLength(2);
    expect(element(ftpHistorySvg([{month: '2026-10', ftp: 280}])).querySelector('svg')).toBeNull();
});

test('renderActivityDetails shows HR zones and the segment creator', () => {
    const profile = {sport: 'cycling', maxHeartRate: 180, ftp: 250, timeZone: 'UTC'};
    const activity = {id: 'ride-1', duration: 3600, streams: {heartRate: [100, 120, 150, 170]}};
    const el = element(renderActivityDetails(activity, profile));
    expect(el.querySelector('.activity-hr-zones .zone-bar')).not.toBeNull();
    const button = el.querySelector('[data-action="segment-create"]');
    expect(button?.dataset.activityId).toBe('ride-1');
    // without profile or rows the section is empty
    expect(element(renderActivityDetails({id: 'x'})).querySelector('section')).toBeNull();
});

test('renderActivityDetails escapes the activity id in the data attribute', () => {
    const el = element(renderActivityDetails({id: '"><img src=x>', duration: 60, streams: {heartRate: [120]}}, {maxHeartRate: 180}));
    expect(el.querySelector('img')).toBeNull();
    expect(el.querySelector('[data-action="segment-create"]').dataset.activityId).toBe('"><img src=x>');
});
