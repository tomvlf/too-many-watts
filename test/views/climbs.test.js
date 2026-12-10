/** @jest-environment jsdom */

import {climbRows, renderClimbDetail, renderClimbsPage, filterClimbRows, sortClimbRows,
    initialClimbFilters} from '../../src/views/climbs.js';

const route = Array.from({length: 41}, (_, index) => [52 + index * 0.0002, 4]);
const segments = [{
    id: 'climb-cat4', name: 'Auto Category 4 · 0.9 km · 5.5%', source: 'auto',
    sport: 'cycling', classification: 'climb', climbCategory: 'cat-4',
    climbCategoryVersion: 1, climbConfidence: 'provisional',
    latlngs: route.slice(5, 36), altitude: route.slice(5, 36).map((_, index) => 100 + index * 2),
    directional: true, enabled: true,
}];
// Efforts come precalculated from the persisted effort ledger (fastest first).
const effortRecords = [{segmentId: 'climb-cat4', efforts: [{
    activityId: 'ride', day: '2026-12-01', start: null, duration: 120,
    distance: 500, averagePower: null,
}]}];

const ventoux = {
    slug: 'mont-ventoux', name: 'Mont Ventoux', country: 'FR', region: 'Provence',
    side: 'from Bédoin', category: 'HC', lengthKm: 21.5, gainM: 1635, avgGradePct: 7.6,
    maxGradePct: 10.5, summitElevationM: 1909, summit: [44.17, 5.28], start: [44.12, 5.33],
    wikidataId: 'Q182574', url: 'https://cycletrip.pro/climbs/mont-ventoux',
    matchCoverage: 0.95, matchAnchor: 'summit',
};

test('climb rows carry the ledger effort count, best time and unavailable power', () => {
    const [row] = climbRows(segments, effortRecords);
    expect(row.count).toBe(1);
    expect(row.best.duration).toBe(120);
    expect(row.best.averagePower).toBeNull();
    expect(row.gainMeters).toBeGreaterThan(50);
    expect(row.last).toBe('2026-12-01');
    expect(row.segment.climbConfidence).toBe('provisional');
    // A climb without a ledger entry yet stays unavailable instead of counting zero.
    const [unmatched] = climbRows([{...segments[0], id: 'pending'}], effortRecords);
    expect(unmatched.count).toBeNull();
    expect(unmatched.efforts).toBeNull();
});

test('climbs overview renders category map, confidence and count', () => {
    const host = document.createElement('div');
    host.innerHTML = renderClimbsPage(climbRows(segments, effortRecords), {
        maps: {interactive: true, tileLayerUrl: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'},
    });
    expect(host.textContent).toContain('Category 4');
    expect(host.textContent).toContain('Seen once');
    expect(host.querySelector('[data-climb-map]')).not.toBeNull();
    expect(host.querySelector('.climb-map-legend').textContent).toContain('Category 4');
    expect(host.querySelector('[data-cell="climb-count"]').textContent).toBe('1');
    expect(host.querySelector('[data-cell="climb-best"]').textContent).not.toBe('--');
});

test('climb detail shows category, completion count and effort history', () => {
    const host = document.createElement('div');
    host.innerHTML = renderClimbDetail(climbRows(segments, effortRecords)[0], {maps: null});
    expect(host.textContent).toContain('Auto Category 4');
    expect(host.textContent).toContain('Times climbed');
    expect(host.textContent).toContain('Efforts (1)');
    expect(host.textContent).toContain('2026-12-01');
});

test('a running climb discovery shows an accessible progress bar and no bar when idle', () => {
    const host = document.createElement('div');
    host.innerHTML = renderClimbsPage(climbRows(segments, effortRecords), {
        discovery: {running: true, progress: 58, message: 'Splitting and classifying terrain 3 of 5…'},
    });
    const bar = host.querySelector('.climbs-intro [role="progressbar"]');
    expect(bar).not.toBeNull();
    expect(bar.getAttribute('aria-valuemin')).toBe('0');
    expect(bar.getAttribute('aria-valuemax')).toBe('100');
    expect(bar.getAttribute('aria-valuenow')).toBe('58');
    expect(bar.querySelector('i').style.width).toBe('58%');
    expect(host.querySelector('[data-action="segment-discover"]').disabled).toBe(true);
    expect(host.textContent).toContain('Splitting and classifying terrain 3 of 5…');

    // Without a running discovery there is no progress bar, only the discover button.
    host.innerHTML = renderClimbsPage(climbRows(segments, effortRecords), {
        discovery: {running: false, message: 'Automatic segments: 2 created'},
    });
    expect(host.querySelector('[role="progressbar"]')).toBeNull();
    expect(host.querySelector('[data-action="segment-discover"]').disabled).toBe(false);
});

test('empty climbs state explains the required route data', () => {
    const host = document.createElement('div');
    host.innerHTML = renderClimbsPage([]);
    expect(host.textContent).toContain('GPS and altitude');
    expect(host.querySelector('[data-climb-map]')).toBeNull();
    host.innerHTML = renderClimbsPage(climbRows(segments, effortRecords), {maps: {interactive: false}});
    expect(host.querySelector('.climbs-map-static')).not.toBeNull();
});

test('a climb matched to the European climbs dataset shows its side and the attribution', () => {
    const host = document.createElement('div');
    host.innerHTML = renderClimbsPage(climbRows([
        {...segments[0], name: ventoux.name, europeanClimb: ventoux},
    ], effortRecords));
    expect(host.textContent).toContain('Mont Ventoux');
    expect(host.textContent).toContain('from Bédoin');
    expect(host.textContent).toContain('CC BY 4.0');
    expect(host.querySelector('a[href="https://cycletrip.pro"]')).not.toBeNull();
    // Unmatched climbs never display the dataset attribution.
    host.innerHTML = renderClimbsPage(climbRows(segments, effortRecords));
    expect(host.textContent).not.toContain('CC BY 4.0');
});

test('named European climbs sort before anonymous climbs', () => {
    const unnamed = {...segments[0], id: 'anonymous'};
    const named = {...segments[0], id: 'named', name: ventoux.name, europeanClimb: ventoux};
    expect(climbRows([unnamed, named], effortRecords).map(row => row.segment.id))
        .toEqual(['named', 'anonymous']);
});

test('climb detail with a dataset match shows every available reference field', () => {
    const host = document.createElement('div');
    host.innerHTML = renderClimbDetail(climbRows([
        {...segments[0], name: ventoux.name, europeanClimb: ventoux},
    ], effortRecords)[0], {maps: null});
    expect(host.textContent).toContain('Mont Ventoux');
    expect(host.textContent).toContain('European climbs dataset');
    expect(host.textContent).toContain('from Bédoin');
    expect(host.textContent).toContain('Country: FR');
    expect(host.textContent).toContain('Region: Provence');
    expect(host.textContent).toContain('Summit elevation');
    expect(host.textContent).toContain('Reference maximum grade');
    expect(host.querySelector('a[href="https://cycletrip.pro/climbs/mont-ventoux"]')).not.toBeNull();
    expect(host.querySelector('a[href="https://www.wikidata.org/wiki/Q182574"]')).not.toBeNull();
    expect(host.textContent).toContain('CC BY 4.0');
});

const roughRow = (id, over = {}) => ({
    segment: {id, name: `Climb ${id}`, climbCategory: 'cat-4', ...over.segment},
    metrics: {distanceMeters: 1000, averageGradientPct: 5, ...over.metrics},
    gainMeters: 100, efforts: [], count: 0, best: null, ...over.row,
});

test('climb rows filter by name, category and distance range', () => {
    const rows = [
        roughRow('small', {segment: {name: 'Keizersberg', climbCategory: 'cat-4'}}),
        roughRow('big', {segment: {name: 'Alpe', climbCategory: 'hc'},
            metrics: {distanceMeters: 13000, averageGradientPct: 8}, gainMeters: 1000}),
    ];
    const all = initialClimbFilters();
    expect(filterClimbRows(rows, all)).toHaveLength(2);
    expect(filterClimbRows(rows, {...all, search: 'alp'})).toEqual([rows[1]]);
    expect(filterClimbRows(rows, {...all, category: 'hc'})).toEqual([rows[1]]);
    expect(filterClimbRows(rows, {...all, category: 'cat-4'})).toEqual([rows[0]]);
    expect(filterClimbRows(rows, {...all, minDistanceKm: '5'})).toEqual([rows[1]]);
    expect(filterClimbRows(rows, {...all, maxDistanceKm: '5'})).toEqual([rows[0]]);
    expect(filterClimbRows(rows, {...all, minDistanceKm: '2', maxDistanceKm: '9'})).toEqual([]);
});

test('climb rows sort by column, keeping unavailable values last in both directions', () => {
    const withoutGain = roughRow('no-gain', {row: {gainMeters: null, best: null}});
    const rows = [
        roughRow('mid', {row: {gainMeters: 300, count: 2, best: {duration: 200}}}),
        roughRow('steep', {metrics: {distanceMeters: 500, averageGradientPct: 12}}),
        withoutGain,
    ];
    expect(sortClimbRows(rows, 'gain', 'asc').map(row => row.segment.id))
        .toEqual(['steep', 'mid', 'no-gain']);
    expect(sortClimbRows(rows, 'gain', 'desc').map(row => row.segment.id))
        .toEqual(['mid', 'steep', 'no-gain']);
    expect(sortClimbRows(rows, 'distance', 'asc').map(row => row.segment.id))
        .toEqual(['steep', 'mid', 'no-gain']);
    expect(sortClimbRows(rows, 'grade', 'desc').map(row => row.segment.id)[0]).toBe('steep');
    expect(sortClimbRows(rows, 'count', 'asc').map(row => row.segment.id))
        .toEqual(['steep', 'no-gain', 'mid']);
    expect(sortClimbRows(rows, 'best', 'asc').map(row => row.segment.id))
        .toEqual(['mid', 'steep', 'no-gain']);
    expect(sortClimbRows(rows, 'name', 'desc').map(row => row.segment.id))
        .toEqual(['steep', 'no-gain', 'mid']);
    // The empty default sort keeps the incoming (store) order untouched.
    expect(sortClimbRows(rows, '', 'asc')).toEqual(rows);
});

test('climbs table renders sortable headers and map marker colors on category badges', () => {
    const host = document.createElement('div');
    host.innerHTML = renderClimbsPage(climbRows(segments, effortRecords), {filters: initialClimbFilters()});
    expect(host.querySelector('[data-climb-sort="name"]')).not.toBeNull();
    expect(host.querySelector('[data-climb-sort="best"]')).not.toBeNull();
    expect(host.querySelector('th[aria-sort]')).not.toBeNull();
    expect(host.textContent).toContain('Showing 1 of 1 climb');
    const badge = host.querySelector('.climb-category-badge');
    expect(badge.textContent).toContain('Category 4');
    expect(badge.querySelector('.climb-category-marker')).toBeNull();
    expect(badge.getAttribute('style')).toContain('--climb-marker:#fc6719');
    expect(host.querySelector('#climb-category')).not.toBeNull();
    expect(host.querySelector('#climb-search')).not.toBeNull();

    host.innerHTML = renderClimbsPage(climbRows(segments, effortRecords), {
        filters: {...initialClimbFilters(), search: 'nothing-matches'},
    });
    expect(host.textContent).toContain('No climbs match your filters');

    host.innerHTML = renderClimbsPage([
        roughRow('b'), roughRow('a'),
    ], {filters: {...initialClimbFilters(), sort: 'name', sortDir: 'asc'}});
    expect([...host.querySelectorAll('tbody a')].map(a => a.textContent.trim()))
        .toEqual(['Climb a', 'Climb b']);
    expect(host.querySelector('[data-climb-sort="name"]').closest('th')
        .getAttribute('aria-sort')).toBe('ascending');
});
