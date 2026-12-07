/*
 * The Segments page (src/views/segments.js, ported from Dreeve's /segments): overview row model,
 * filters, sorting, the sortable table markup, the segment detail view and the async fill with
 * its loading/error states. Storage modules are mocked; no real IndexedDB is touched.
 */

/** @jest-environment jsdom */

import { segmentMetrics } from '../../src/analysis/segments.js';
import { initialSegmentFilters, SEGMENT_SORTS, segmentRows, lightSegmentRows, applyEffortCells,
    filterSegmentRows, sortSegmentRows,
    renderSegmentsPage, renderSegmentDetail, fillSegments } from '../../src/views/segments.js';
import { getAllSegments, getSegmentsRevision } from '../../src/storage/segments.js';
import { getActivityDataRevision, getAllActivityData } from '../../src/storage/activity-data.js';

jest.mock('../../src/storage/segments.js', () => ({
    getAllSegments: jest.fn(),
    getSegmentsRevision: jest.fn(() => 0),
}));
jest.mock('../../src/storage/activity-data.js', () => ({
    getActivityDataRevision: jest.fn(() => 0),
    getAllActivityData: jest.fn(),
    decodeActivityData: jest.fn(record => record),
}));

const segmentLatlngs = [];
for(let i = 0; i <= 20; i++) segmentLatlngs.push([52.000 + i * 0.0005, 4.000]); // ~1.11 km north

const mkSegment = (id, name, baseLat = 52.000) => ({
    id, name, createdAt: '2026-11-01T10:00:00Z',
    latlngs: Array.from({length: 21}, (_, i) => [baseLat + i * 0.0005, 4.000]),
});
const mkActivity = (id, day, watts, offset = 0) => ({
    id, day, start: `${day}T10:00:00Z`,
    latlngs: segmentLatlngs.map(([lat, lon]) => [lat + offset, lon]),
    streams: {time: Array.from({length: 21}, (_, i) => i), power: new Array(21).fill(watts)},
});

const activities = [mkActivity('a1', '2026-11-01', 200), mkActivity('a2', '2026-11-20', 300)];
// s2 lives far away from the recorded routes, so it has no efforts.
const segments = [mkSegment('s1', 'River loop'), mkSegment('s2', 'Hill climb', 53.0)];

beforeEach(() => {
    getAllSegments.mockReset();
    getAllActivityData.mockReset();
    getActivityDataRevision.mockReset().mockReturnValue(0);
    getSegmentsRevision.mockReset().mockReturnValue(0);
});

afterEach(() => {
    jest.useRealTimers();
});

test('segmentMetrics measures polyline distance and reports gradient as unavailable', () => {
    const metrics = segmentMetrics(mkSegment('s1', 'River loop'));
    expect(metrics.distanceMeters).toBeGreaterThan(1000);
    expect(metrics.distanceMeters).toBeLessThan(1200);
    // stored routes carry no elevation: gradient is null, never fabricated as 0
    expect(metrics.averageGradientPct).toBeNull();
    expect(metrics.maxGradientPct).toBeNull();
    expect(segmentMetrics({latlngs: []}).distanceMeters).toBe(0);
});

test('segmentMetrics calculates gradients from an aligned altitude stream', () => {
    const segment = mkSegment('s1', 'Climb');
    segment.altitude = segment.latlngs.map((_, index) => 100 + index * 2);
    const metrics = segmentMetrics(segment);
    expect(metrics.averageGradientPct).toBeGreaterThan(3);
    expect(metrics.averageGradientPct).toBeLessThan(4);
    expect(metrics.maxGradientPct).toBeCloseTo(metrics.averageGradientPct, 5);
    expect(segmentMetrics({...segment, altitude: [100]})).toMatchObject({
        averageGradientPct: null, maxGradientPct: null,
    });
});

test('segmentRows joins metrics with efforts, best and last effort day', () => {
    const rows = segmentRows(segments, activities);
    expect(rows).toHaveLength(2);
    expect(rows[0].count).toBe(2);
    expect(rows[0].best.activityId).toBe('a2'); // equal durations: newest day sorts first
    expect(rows[0].lastDay).toBe('2026-11-20');
    expect(rows[1].count).toBe(0);
    expect(rows[1].best).toBeNull();
    expect(rows[1].lastDay).toBeNull();
});

test('filterSegmentRows applies search, distance, last-effort and efforts-only filters', () => {
    const rows = segmentRows(segments, activities);
    expect(filterSegmentRows(rows, {...initialSegmentFilters(), search: 'hill'}).map(r => r.segment.id)).toEqual(['s2']);
    expect(filterSegmentRows(rows, {...initialSegmentFilters(), minDistanceKm: '2'}).map(r => r.segment.id)).toEqual([]);
    expect(filterSegmentRows(rows, {...initialSegmentFilters(), maxDistanceKm: '2'}).map(r => r.segment.id)).toEqual(['s1', 's2']);
    expect(filterSegmentRows(rows, {...initialSegmentFilters(), lastFrom: '2026-11-10'}).map(r => r.segment.id)).toEqual(['s1']);
    // s1's last effort (2026-11-20) is after the cutoff; s2 has no efforts at all
    expect(filterSegmentRows(rows, {...initialSegmentFilters(), lastTo: '2026-11-10'})).toEqual([]);
    expect(filterSegmentRows(rows, {...initialSegmentFilters(), lastTo: '2026-11-30'}).map(r => r.segment.id)).toEqual(['s1']);
    expect(filterSegmentRows(rows, {...initialSegmentFilters(), effortsOnly: true}).map(r => r.segment.id)).toEqual(['s1']);
    // invalid numeric input is ignored, not treated as zero
    expect(filterSegmentRows(rows, {...initialSegmentFilters(), minDistanceKm: 'abc'})).toHaveLength(2);
});

test('sortSegmentRows orders by every column and keeps unavailable values last', () => {
    const rows = segmentRows(segments, activities);
    expect(sortSegmentRows(rows, 'name', 'asc').map(r => r.segment.id)).toEqual(['s2', 's1']);
    expect(sortSegmentRows(rows, 'count', 'desc').map(r => r.segment.id)).toEqual(['s1', 's2']);
    expect(sortSegmentRows(rows, 'count', 'asc').map(r => r.segment.id)).toEqual(['s2', 's1']);
    expect(sortSegmentRows(rows, 'last', 'desc').map(r => r.segment.id)).toEqual(['s1', 's2']); // s2 has no effort: last
    expect(sortSegmentRows(rows, 'distance', 'asc')[0].metrics.distanceMeters)
        .toBeLessThanOrEqual(sortSegmentRows(rows, 'distance', 'desc')[0].metrics.distanceMeters);
    // unknown sort key falls back to name
    expect(sortSegmentRows(rows, 'nope', 'asc').map(r => r.segment.id)).toEqual(['s2', 's1']);
});

test('renderSegmentsPage renders the sortable table, links and delete actions', () => {
    const rows = segmentRows(segments, activities);
    const filters = {...initialSegmentFilters(), sort: 'count', sortDir: 'desc'};
    document.body.innerHTML = '<div id="host"></div>';
    const host = document.querySelector('#host');
    host.innerHTML = renderSegmentsPage(rows, filters);
    expect(host.querySelector('.library-count').textContent).toContain('Showing 2 of 2 segments');
    const headers = [...host.querySelectorAll('th[aria-sort]')];
    expect(headers.map(th => th.getAttribute('aria-sort'))).toEqual(['none', 'none', 'none', 'none', 'none', 'descending']);
    expect(headers.map(th => th.textContent.replace(/[▲▼↕]/g, '').trim())).toEqual(SEGMENT_SORTS.map(([, label]) => label));
    const links = [...host.querySelectorAll('.segments-table tbody a')].map(a => a.getAttribute('href'));
    expect(links).toEqual(['#/segments/s1', '#/segments/s2']); // count desc: s1 first
    expect(host.querySelectorAll('[data-action="segment-delete"]')).toHaveLength(2);
    expect(host.querySelector('[data-action="segment-discover"]')).not.toBeNull();
    expect(host.querySelectorAll('[data-action="segment-toggle"]')).toHaveLength(2);
    // gradient column shows -- because no elevation is stored
    expect(host.querySelector('.segments-table').textContent).toContain('--');
});

test('renderSegmentsPage shows automatic discovery progress and keeps the discover action', () => {
    const rows = segmentRows(segments, activities);
    document.body.innerHTML = '<div id="host"></div>';
    const host = document.querySelector('#host');
    host.innerHTML = renderSegmentsPage(rows, initialSegmentFilters(), {
        discovery: {running: true, progress: 25, message: 'Comparing 8 routes', suggestions: [{
            fingerprint: '1-a', sport: 'cycling', classification: 'flat',
            distance: 1500, evidenceCount: 2,
        }]},
    });
    expect(host.querySelector('[data-action="segment-discover"]').disabled).toBe(true);
    expect(host.querySelector('[data-action="segment-discover-cancel"]')).not.toBeNull();
    expect(host.textContent).toContain('Comparing 8 routes');
    const bar = host.querySelector('.segments-discovery [role="progressbar"]');
    expect(bar).not.toBeNull();
    expect(bar.getAttribute('aria-valuemin')).toBe('0');
    expect(bar.getAttribute('aria-valuemax')).toBe('100');
    expect(bar.getAttribute('aria-valuenow')).toBe('25');
    expect(bar.querySelector('i').style.width).toBe('25%');
    // The suggestions list is no longer rendered, even when suggestions exist.
    expect(host.querySelector('.segments-suggestions')).toBeNull();
    expect(host.querySelector('[data-segment-fingerprint="1-a"]')).toBeNull();
    expect(host.querySelector('.segments-discovery-head [data-action="segment-discover"]')).not.toBeNull();
    expect(host.textContent).toContain('A sprint is a flat, straight route class');
    // An idle discovery renders no progress bar.
    host.innerHTML = renderSegmentsPage(rows, initialSegmentFilters(),
        {discovery: {running: false, message: 'Automatic segments: 2 created'}});
    expect(host.querySelector('[role="progressbar"]')).toBeNull();
});

test('renderSegmentsPage shows distinct empty states for no segments and no matches', () => {
    document.body.innerHTML = '<div id="host"></div>';
    const host = document.querySelector('#host');
    host.innerHTML = renderSegmentsPage([], initialSegmentFilters());
    expect(host.textContent).toContain('No segments yet');
    host.innerHTML = renderSegmentsPage(segmentRows(segments, activities),
        {...initialSegmentFilters(), search: 'zzz'});
    expect(host.textContent).toContain('No segments match your filters');
});

test('renderSegmentDetail renders stats, route sketch and the effort history', () => {
    const [row] = segmentRows(segments, activities);
    document.body.innerHTML = '<div id="host"></div>';
    const host = document.querySelector('#host');
    host.innerHTML = renderSegmentDetail(row, {});
    expect(host.textContent).toContain('River loop');
    expect(host.textContent).toContain('Times completed');
    expect(host.querySelector('a[href="#/segments"]')).not.toBeNull();
    expect(host.querySelector('[data-action="segment-rename"]')).not.toBeNull();
    expect(host.querySelector('[data-action="segment-toggle"]')).not.toBeNull();
    expect(host.querySelectorAll('.segments-table tbody tr')).toHaveLength(2);
    expect(host.querySelector('svg[role="img"]')).not.toBeNull(); // offline SVG sketch
    expect(host.textContent).toContain('no aligned altitude profile');
});

test('fillSegments loads storage and renders the overview, detail or an explicit error', async () => {
    document.body.innerHTML = '<div id="host"></div>';
    const host = document.querySelector('#host');
    const mkRecord = (id, watts) => ({id, map: {latlngs: segmentLatlngs},
        streams: {time: Array.from({length: 21}, (_, i) => i), power: new Array(21).fill(watts)}});
    getAllActivityData.mockResolvedValue([mkRecord('a1', 200), mkRecord('a2', 300)]);
    getAllSegments.mockResolvedValue(segments);
    const data = {activities: [{id: 'a1', day: '2026-11-01'}, {id: 'a2', day: '2026-11-20'}]};

    await fillSegments(host, data, {filters: initialSegmentFilters()});
    expect(host.querySelectorAll('.segments-table tbody tr')).toHaveLength(2);

    await fillSegments(host, data, {selectedId: 's1', filters: initialSegmentFilters()});
    expect(host.textContent).toContain('Efforts (2)');

    await fillSegments(host, data, {selectedId: 'missing', filters: initialSegmentFilters()});
    expect(host.textContent).toContain('Segment not found');

    getAllSegments.mockRejectedValue(new Error('no segments store'));
    await fillSegments(host, data, {filters: initialSegmentFilters()});
    expect(host.querySelector('[role="alert"]').textContent).toContain('Segments could not be loaded');
});

test('fillSegments matches efforts over all stored route records, not only the Coach activity list', async () => {
    document.body.innerHTML = '<div id="host"></div>';
    const host = document.querySelector('#host');
    const mkRecord = id => ({id, day: '2026-12-01', sport: 'cycling', map: {latlngs: segmentLatlngs},
        streams: {time: Array.from({length: 21}, (_, i) => i), power: new Array(21).fill(250)}});
    // a3 exists only as a stored route record (e.g. a saved local ride rebuilt during
    // discovery); it is not part of data.activities but still backs the segment's evidence.
    getAllActivityData.mockResolvedValue([mkRecord('a1'), mkRecord('a2'), mkRecord('a3')]);
    getAllSegments.mockResolvedValue([{...mkSegment('s1', 'River loop'), source: 'auto',
        sport: 'cycling', classification: 'sprint', evidenceCount: 3}]);
    const data = {activities: [{id: 'a1', day: '2026-11-01'}, {id: 'a2', day: '2026-11-20'}]};

    await fillSegments(host, data, {selectedId: 's1', filters: initialSegmentFilters()});
    expect(host.textContent).toContain('discovered from 3 activities');
    expect(host.textContent).toContain('Efforts (3)');
    expect(host.querySelectorAll('.segments-table tbody tr')).toHaveLength(3);
});

test('overview paints immediately with placeholder effort cells, then fills them in place', async () => {
    jest.useFakeTimers();
    document.body.innerHTML = '<div id="host"></div>';
    const host = document.querySelector('#host');
    const mkRecord = id => ({id, map: {latlngs: segmentLatlngs},
        streams: {time: Array.from({length: 21}, (_, i) => i), power: new Array(21).fill(250)}});
    getAllActivityData.mockResolvedValue([mkRecord('a1'), mkRecord('a2')]);
    getAllSegments.mockResolvedValue(segments);
    const data = {activities: [{id: 'a1', day: '2026-11-01'}, {id: 'a2', day: '2026-11-20'}]};

    // lightSegmentRows carries metrics only: the list can render before any route matching.
    const light = lightSegmentRows(segments);
    expect(light).toHaveLength(2);
    expect(light[0].count).toBe(0);
    expect(light[0].metrics.distanceMeters).toBeGreaterThan(1000);

    await fillSegments(host, data, {filters: initialSegmentFilters()});
    const rows = [...host.querySelectorAll('.segments-table tbody tr')];
    expect(rows).toHaveLength(2);
    // Effort cells filled after the background pass resolves.
    await jest.runAllTimersAsync();
    const first = host.querySelector('tr[data-row-id="s1"]');
    expect(first.querySelector('[data-cell="count"]').textContent).toBe('2');
    expect(first.querySelector('[data-cell="last"]').textContent).not.toBe('--');
    expect(host.querySelector('tr[data-row-id="s2"] [data-cell="count"]').textContent).toBe('0');

    // applyEffortCells updates an already-rendered table without a full re-render.
    const full = segmentRows(segments, [
        {id: 'a1', day: '2026-11-01', latlngs: segmentLatlngs, streams: {time: [0], power: [100]}},
    ]);
    applyEffortCells(host, full);
    expect(host.querySelector('tr[data-row-id="s1"] [data-cell="count"]').textContent).toBe('1');
});

test('overview cache survives fresh storage clones with unchanged semantic revisions', async () => {
    jest.useFakeTimers();
    document.body.innerHTML = '<div id="host"></div>';
    const host = document.querySelector('#host');
    const mkRecord = id => ({id, map: {latlngs: segmentLatlngs},
        streams: {time: Array.from({length: 21}, (_, i) => i), power: new Array(21).fill(250)}});
    getActivityDataRevision.mockReturnValue(101);
    getSegmentsRevision.mockReturnValue(202);
    getAllSegments.mockImplementation(async () => structuredClone(segments));
    getAllActivityData.mockImplementation(async () => [mkRecord('cache-a1'), mkRecord('cache-a2')]);
    const data = {activities: [{id: 'cache-a1', day: '2026-11-01'}, {id: 'cache-a2', day: '2026-11-20'}]};

    await fillSegments(host, data, {filters: initialSegmentFilters()});
    await jest.runAllTimersAsync();
    expect(host.querySelector('tr[data-row-id="s1"] [data-cell="count"]').textContent).toBe('2');

    await fillSegments(host, structuredClone(data), {filters: initialSegmentFilters()});
    expect(host.querySelector('tr[data-row-id="s1"] [data-cell="count"]').textContent).toBe('2');
});
