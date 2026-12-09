/** @jest-environment jsdom */

import {climbRows, renderClimbDetail, renderClimbsPage} from '../../src/views/climbs.js';

const route = Array.from({length: 41}, (_, index) => [52 + index * 0.0002, 4]);
const segments = [{
    id: 'climb-cat4', name: 'Auto Category 4 · 0.9 km · 5.5%', source: 'auto',
    sport: 'cycling', classification: 'climb', climbCategory: 'cat-4',
    climbCategoryVersion: 1, climbConfidence: 'provisional',
    latlngs: route.slice(5, 36), altitude: route.slice(5, 36).map((_, index) => 100 + index * 2),
    directional: true, enabled: true,
}];
const activities = [{
    id: 'ride', day: '2026-12-01', sport: 'cycling', latlngs: route,
    streams: {time: Array.from({length: route.length}, (_, index) => index * 3)},
}];

const ventoux = {
    slug: 'mont-ventoux', name: 'Mont Ventoux', country: 'FR', region: 'Provence',
    side: 'from Bédoin', category: 'HC', lengthKm: 21.5, gainM: 1635, avgGradePct: 7.6,
    maxGradePct: 10.5, summitElevationM: 1909, summit: [44.17, 5.28], start: [44.12, 5.33],
    wikidataId: 'Q182574', url: 'https://cycletrip.pro/climbs/mont-ventoux',
    matchCoverage: 0.95, matchAnchor: 'summit',
};

test('climb rows show one effort and real elapsed time without power', () => {
    const [row] = climbRows(segments, activities);
    expect(row.count).toBe(1);
    expect(row.best.duration).toBeGreaterThan(80);
    expect(row.gainMeters).toBeGreaterThan(50);
    expect(row.segment.climbConfidence).toBe('provisional');
});

test('climbs overview renders category map, confidence and count', () => {
    const host = document.createElement('div');
    host.innerHTML = renderClimbsPage(climbRows(segments, activities), {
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
    host.innerHTML = renderClimbDetail(climbRows(segments, activities)[0], {maps: null});
    expect(host.textContent).toContain('Auto Category 4');
    expect(host.textContent).toContain('Times climbed');
    expect(host.textContent).toContain('Efforts (1)');
    expect(host.textContent).toContain('2026-12-01');
});

test('a running climb discovery shows an accessible progress bar and no bar when idle', () => {
    const host = document.createElement('div');
    host.innerHTML = renderClimbsPage(climbRows(segments, activities), {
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
    host.innerHTML = renderClimbsPage(climbRows(segments, activities), {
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
    host.innerHTML = renderClimbsPage(climbRows(segments, activities), {maps: {interactive: false}});
    expect(host.querySelector('.climbs-map-static')).not.toBeNull();
});

test('a climb matched to the European climbs dataset shows its side and the attribution', () => {
    const host = document.createElement('div');
    host.innerHTML = renderClimbsPage(climbRows([
        {...segments[0], name: ventoux.name, europeanClimb: ventoux},
    ], activities));
    expect(host.textContent).toContain('Mont Ventoux');
    expect(host.textContent).toContain('from Bédoin');
    expect(host.textContent).toContain('CC BY 4.0');
    expect(host.querySelector('a[href="https://cycletrip.pro"]')).not.toBeNull();
    // Unmatched climbs never display the dataset attribution.
    host.innerHTML = renderClimbsPage(climbRows(segments, activities));
    expect(host.textContent).not.toContain('CC BY 4.0');
});

test('named European climbs sort before anonymous climbs', () => {
    const unnamed = {...segments[0], id: 'anonymous'};
    const named = {...segments[0], id: 'named', name: ventoux.name, europeanClimb: ventoux};
    expect(climbRows([unnamed, named], activities).map(row => row.segment.id))
        .toEqual(['named', 'anonymous']);
});

test('climb detail with a dataset match shows every available reference field', () => {
    const host = document.createElement('div');
    host.innerHTML = renderClimbDetail(climbRows([
        {...segments[0], name: ventoux.name, europeanClimb: ventoux},
    ], activities)[0], {maps: null});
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
