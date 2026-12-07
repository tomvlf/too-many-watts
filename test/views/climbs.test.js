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
