/*
 * The Segments page (src/views/segments.js, ported from Dreeve's /segments): overview row model,
 * filters, sorting, the sortable table markup, the segment detail view and the async fill with
 * its loading/error states. Efforts come from the persisted effort ledger (mocked here); the
 * page itself never decodes activity routes. No real IndexedDB is touched.
 */

/** @jest-environment jsdom */

import { segmentMetrics } from '../../src/analysis/segments.js';
import { initialSegmentFilters, SEGMENT_SORTS, segmentRows,
    filterSegmentRows, sortSegmentRows,
    renderSegmentsPage, renderSegmentDetail, fillSegments } from '../../src/views/segments.js';
import { getAllSegments, getSegmentsRevision } from '../../src/storage/segments.js';
import { getAllSegmentEfforts, getSegmentEfforts, getSegmentEffortsRevision,
    refreshSegmentEfforts } from '../../src/storage/segment-efforts.js';

jest.mock('../../src/storage/segments.js', () => ({
    getAllSegments: jest.fn(),
    getSegmentsRevision: jest.fn(() => 0),
}));
jest.mock('../../src/storage/segment-efforts.js', () => ({
    getAllSegmentEfforts: jest.fn(),
    getSegmentEfforts: jest.fn(),
    getSegmentEffortsRevision: jest.fn(() => 0),
    refreshSegmentEfforts: jest.fn(() => Promise.resolve(false)),
}));

const segmentLatlngs = [];
for(let i = 0; i <= 20; i++) segmentLatlngs.push([52.000 + i * 0.0005, 4.000]); // ~1.11 km north

const mkSegment = (id, name, baseLat = 52.000) => ({
    id, name, createdAt: '2026-11-01T10:00:00Z',
    latlngs: Array.from({length: 21}, (_, i) => [baseLat + i * 0.0005, 4.000]),
});
const mkEffort = (activityId, day, duration, watts = 200) => ({
    activityId, day, start: `${day}T10:00:00Z`, duration, distance: 1000, averagePower: watts,
});
// Ledger entries are stored fastest-first (sortSegmentEfforts); the fixture mirrors that.
const s1Efforts = [mkEffort('a2', '2026-11-20', 290, 300), mkEffort('a1', '2026-11-01', 290, 200)];
// s2 has a ledger record with no efforts: a real zero. A missing record is "uncalculated".
const effortRecords = [{segmentId: 's1', efforts: s1Efforts}, {segmentId: 's2', efforts: []}];

// s2 lives far away from the recorded routes, so it has no efforts.
const segments = [mkSegment('s1', 'River loop'), mkSegment('s2', 'Hill climb', 53.0)];

// Unique revision per test: the fill caches painted rows per revision in the module under test.
let revisionSeq = 0;

beforeEach(() => {
    revisionSeq += 1;
    getAllSegments.mockReset();
    getAllSegmentEfforts.mockReset().mockResolvedValue(effortRecords);
    getSegmentEfforts.mockReset();
    getSegmentEffortsRevision.mockReset().mockReturnValue(revisionSeq);
    getSegmentsRevision.mockReset().mockReturnValue(revisionSeq);
    refreshSegmentEfforts.mockReset().mockResolvedValue(false);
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

test('segmentRows joins the ledger: count, best and last effort day', () => {
    const rows = segmentRows(segments, effortRecords);
    expect(rows).toHaveLength(2);
    expect(rows[0].count).toBe(2);
    expect(rows[0].best.activityId).toBe('a2'); // stored fastest-first with newest day first
    expect(rows[0].lastDay).toBe('2026-11-20');
    expect(rows[1].count).toBe(0);
    expect(rows[1].best).toBeNull();
    expect(rows[1].lastDay).toBeNull();
});

test('segmentRows keeps an uncalculated ledger entry unavailable and a disabled segment at zero', () => {
    const rows = segmentRows([
        mkSegment('s1', 'No ledger yet'),
        {...mkSegment('s2', 'Disabled'), enabled: false},
    ], [{segmentId: 's2', efforts: [mkEffort('a1', '2026-11-01', 300)]}]);
    // No ledger record: count stays unavailable (--), never a fabricated zero.
    expect(rows[0].count).toBeNull();
    expect(rows[0].efforts).toBeNull();
    // Disabled mirrors the live matcher: no reported efforts, stored history kept aside.
    expect(rows[1].count).toBe(0);
    expect(rows[1].efforts).toEqual([]);
});

test('filterSegmentRows applies search, distance, last-effort and efforts-only filters', () => {
    const rows = segmentRows(segments, effortRecords);
    expect(filterSegmentRows(rows, {...initialSegmentFilters(), search: 'hill'}).map(r => r.segment.id)).toEqual(['s2']);
    expect(filterSegmentRows(rows, {...initialSegmentFilters(), minDistanceKm: '2'}).map(r => r.segment.id)).toEqual([]);
    expect(filterSegmentRows(rows, {...initialSegmentFilters(), maxDistanceKm: '2'}).map(r => r.segment.id)).toEqual(['s1', 's2']);
    expect(filterSegmentRows(rows, {...initialSegmentFilters(), lastFrom: '2026-11-10'}).map(r => r.segment.id)).toEqual(['s1']);
    // s1's last effort (2026-11-20) is after the cutoff; s2 has no efforts at all
    expect(filterSegmentRows(rows, {...initialSegmentFilters(), lastTo: '2026-11-10'})).toEqual([]);
    expect(filterSegmentRows(rows, {...initialSegmentFilters(), lastTo: '2026-11-30'}).map(r => r.segment.id)).toEqual(['s1']);
    expect(filterSegmentRows(rows, {...initialSegmentFilters(), effortsOnly: true}).map(r => r.segment.id)).toEqual(['s1']);
    // an uncalculated ledger entry has no known efforts either
    expect(filterSegmentRows(segmentRows([mkSegment('s3', 'Pending')], []),
        {...initialSegmentFilters(), effortsOnly: true})).toEqual([]);
    // invalid numeric input is ignored, not treated as zero
    expect(filterSegmentRows(rows, {...initialSegmentFilters(), minDistanceKm: 'abc'})).toHaveLength(2);
});

test('sortSegmentRows orders by every column and keeps unavailable values last', () => {
    const rows = segmentRows(segments, effortRecords);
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
    const rows = segmentRows(segments, effortRecords);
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
    const rows = segmentRows(segments, effortRecords);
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
    host.innerHTML = renderSegmentsPage(segmentRows(segments, effortRecords),
        {...initialSegmentFilters(), search: 'zzz'});
    expect(host.textContent).toContain('No segments match your filters');
});

test('renderSegmentDetail renders stats, route sketch and the effort history', () => {
    const [row] = segmentRows(segments, effortRecords);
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

test('renderSegmentDetail keeps an uncalculated ledger entry explicitly unavailable', () => {
    const [row] = segmentRows([mkSegment('s9', 'Pending')], []);
    document.body.innerHTML = '<div id="host"></div>';
    const host = document.querySelector('#host');
    host.innerHTML = renderSegmentDetail(row, {});
    expect(host.textContent).toContain('being calculated');
    expect(host.textContent).toContain('Efforts (--)');
});

test('fillSegments renders the overview, detail or an explicit error from the ledger', async () => {
    document.body.innerHTML = '<div id="host"></div>';
    const host = document.querySelector('#host');
    getAllSegments.mockResolvedValue(segments);
    const data = {activities: []};

    await fillSegments(host, data, {filters: initialSegmentFilters()});
    expect(host.querySelectorAll('.segments-table tbody tr')).toHaveLength(2);
    expect(host.querySelector('tr[data-row-id="s1"] [data-cell="count"]').textContent).toBe('2');
    // s2 has a ledger record with no efforts: a real zero, not an uncalculated --.
    expect(host.querySelector('tr[data-row-id="s2"] [data-cell="count"]').textContent).toBe('0');

    getSegmentEfforts.mockResolvedValue(s1Efforts);
    await fillSegments(host, data, {selectedId: 's1', filters: initialSegmentFilters()});
    expect(host.textContent).toContain('Efforts (2)');

    await fillSegments(host, data, {selectedId: 'missing', filters: initialSegmentFilters()});
    expect(host.textContent).toContain('Segment not found');

    getAllSegments.mockRejectedValue(new Error('no segments store'));
    // A fresh revision busts the overview cache so the fill actually reads storage.
    getSegmentsRevision.mockReturnValue(++revisionSeq);
    getSegmentEffortsRevision.mockReturnValue(++revisionSeq);
    await fillSegments(host, data, {filters: initialSegmentFilters()});
    expect(host.querySelector('[role="alert"]').textContent).toContain('Segments could not be loaded');
});

test('fillSegments paints an uncalculated ledger as -- and repaints after the ledger refresh', async () => {
    document.body.innerHTML = '<div id="host"></div>';
    const host = document.querySelector('#host');
    getAllSegments.mockResolvedValue(segments);
    getAllSegmentEfforts.mockResolvedValue([]); // nothing calculated yet
    let resolveRefresh;
    refreshSegmentEfforts.mockImplementation(() => new Promise(resolve => { resolveRefresh = resolve; }));

    await fillSegments(host, {activities: []}, {filters: initialSegmentFilters()});
    expect(host.querySelector('tr[data-row-id="s1"] [data-cell="count"]').textContent).toBe('--');
    expect(refreshSegmentEfforts).toHaveBeenCalledTimes(1);

    // The ledger pass writes and bumps its revision; the page repaints from the fresh ledger.
    resolveRefresh(true);
    getSegmentEffortsRevision.mockReturnValue(7);
    getAllSegmentEfforts.mockResolvedValue(effortRecords);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(host.querySelector('tr[data-row-id="s1"] [data-cell="count"]').textContent).toBe('2');
});

test('overview reshow with unchanged revisions repaints from the cache without re-reading storage', async () => {
    document.body.innerHTML = '<div id="host"></div>';
    const host = document.querySelector('#host');
    getAllSegments.mockResolvedValue(segments);
    const data = {activities: []};

    await fillSegments(host, data, {filters: initialSegmentFilters()});
    expect(getAllSegments).toHaveBeenCalledTimes(1);
    expect(getAllSegmentEfforts).toHaveBeenCalledTimes(1);

    await fillSegments(host, data, {filters: initialSegmentFilters()});
    expect(getAllSegments).toHaveBeenCalledTimes(1);
    expect(getAllSegmentEfforts).toHaveBeenCalledTimes(1);
    expect(host.querySelector('tr[data-row-id="s1"] [data-cell="count"]').textContent).toBe('2');
});
