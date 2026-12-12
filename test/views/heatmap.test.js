/*
 * The Route heatmap page (src/views/heatmap.js): model aggregation with the sport filter,
 * legend/stats/select rendering, the track-line budget, the Leaflet mount (with a fake vendored
 * Leaflet: thin heat-colored polylines for cached routes, block rectangles for lineless ones)
 * and the SVG fallback used when interactive maps are off or the map chunk fails.
 */

/** @jest-environment jsdom */

import { heatColor, heatOpacity, heatmapModel, heatmapEntries, heatmapLines, heatmapSportSelect, heatmapLegend,
    heatmapFilterControls, renderHeatmap, renderHeatmapFallback, mountHeatmapMap, fillHeatmap } from '../../src/views/heatmap.js';
import { aggregateCells, heatRampColor, HEAT_STEPS } from '../../src/analysis/heatmap.js';
import { cellsFor } from '../../src/activity/route-signature.js';
import { routeHeatmapRecords } from '../../src/storage/heatmap-cache.js';

jest.mock('../../src/storage/heatmap-cache.js', () => ({
    routeHeatmapRecords: jest.fn(),
}));
jest.mock('../../src/storage/segments.js', () => ({getAllSegments: jest.fn()}));

// Fake the vendored Leaflet chunk: enough surface for mountHeatmapMap (map, polyline,
// rectangle, tileLayer, latLngBounds, zoom handling) plus a switch to simulate the offline
// chunk-load failure.
const drawnRectangles = [];
const drawnPolylines = [];
const tileLayers = [];
const zoomHandlers = {};
let mockZoom = 14; // zoom 14 keeps the native cells; lower zooms exercise block merging
let mockMapThrows = false;
jest.mock('../../src/vendor/leaflet-src.js', () => ({
    __esModule: true,
    default: {
        map: jest.fn(() => {
            if(mockMapThrows) throw new Error('chunk unavailable');
            return {
                fitBounds: jest.fn(),
                zoomIn: jest.fn(),
                zoomOut: jest.fn(),
                getZoom: () => mockZoom,
                on: (event, handler) => { zoomHandlers[event] = handler; },
            };
        }),
        polyline: jest.fn((points, options) => {
            const line = {
                points,
                options,
                addTo() { drawnPolylines.push(line); return line; },
                remove() {
                    const index = drawnPolylines.indexOf(line);
                    if(index >= 0) drawnPolylines.splice(index, 1);
                },
            };
            return line;
        }),
        rectangle: jest.fn((bounds, options) => {
            const rect = {
                bounds,
                options,
                addTo() { drawnRectangles.push(rect); return rect; },
                remove() {
                    const index = drawnRectangles.indexOf(rect);
                    if(index >= 0) drawnRectangles.splice(index, 1);
                },
            };
            return rect;
        }),
        tileLayer: jest.fn((url, options) => ({
            addTo() { tileLayers.push({url, options}); return this; },
        })),
        latLngBounds: jest.fn(bounds => bounds),
    },
}));

const element = fragment => {
    const el = document.createElement('div');
    el.innerHTML = fragment;
    return el;
};

const routeA = [[52.37, 4.89], [52.38, 4.90]];
const routeB = [[52.37, 4.89], [52.375, 4.895]];
const lineA = [[52.37, 4.89], [52.375, 4.895], [52.38, 4.90]];
const lineB = [[52.37, 4.89], [52.375, 4.895]];
const lineless = {id: 'd', signature: {cellCount: 2, cells: cellsFor([[52.40, 4.95], [52.41, 4.96]])}};
const records = [
    {id: 'a', signature: {cellCount: 2, cells: cellsFor(routeA)}, line: lineA},
    {id: 'b', signature: {cellCount: 2, cells: cellsFor(routeB)}, line: lineB},
    {id: 'c', signature: null},
];
const activities = [{id: 'a', sport: 'Ride'}, {id: 'b', sport: 'Run'}, {id: 'd', sport: 'Ride'}];

beforeEach(() => {
    drawnRectangles.length = 0;
    drawnPolylines.length = 0;
    tileLayers.length = 0;
    for(const event of Object.keys(zoomHandlers)) delete zoomHandlers[event];
    mockZoom = 14;
    mockMapThrows = false;
    jest.clearAllMocks();
});

test('heatOpacity runs the shared log-scaled 0.4..1 ramp and never fabricates intensity', () => {
    expect(heatOpacity(10, 10)).toBe(1); // most-ridden cell is exactly opaque
    expect(heatOpacity(0, 10)).toBeCloseTo(0.4, 5); // visible floor instead of near-invisible
    expect(heatOpacity(5, 10)).toBeCloseTo(0.8483, 3); // log scale keeps mid-traffic cells visible
    expect(heatOpacity(3, 0)).toBeCloseTo(0.4, 5);
    expect(heatOpacity(1.5, 10)).toBeCloseTo(0.4, 5);
});

test('heatColor walks the amber→orange→red ramp with the same log scale', () => {
    expect(heatColor(0, 10)).toBe('rgb(255, 210, 58)');
    expect(heatColor(10, 10)).toBe('rgb(224, 30, 27)');
    expect(heatColor(1.5, 10)).toBe('rgb(255, 210, 58)'); // non-integer count maps to the cold end
    const mid = heatColor(5, 10);
    expect(mid).toMatch(/^rgb\(\d+, \d+, \d+\)$/);
    // higher counts never go back towards the cold end
    const parse = c => c.match(/\d+/g).map(Number);
    const [r5, r10] = [parse(mid), parse(heatColor(10, 10))];
    expect(r10[0]).toBeLessThanOrEqual(r5[0]); // red channel drops as it gets hotter
});

test('heatRampColor clamps out-of-range input and interpolates between stops', () => {
    expect(heatRampColor(0)).toBe('rgb(255, 210, 58)');
    expect(heatRampColor(1)).toBe('rgb(224, 30, 27)');
    expect(heatRampColor(0.55)).toBe('rgb(252, 103, 25)'); // exactly on the middle stop
    expect(heatRampColor(NaN)).toBe('rgb(255, 210, 58)'); // non-finite input clamps to the cold end
    expect(heatRampColor(-0.5)).toBe('rgb(255, 210, 58)');
    expect(heatRampColor(2)).toBe('rgb(224, 30, 27)');
    expect(heatRampColor(0.275)).toBe('rgb(254, 157, 42)'); // halfway between amber and orange
});

test('heatmapModel aggregates signatures, lists sports and applies the sport filter', () => {
    const all = heatmapModel(records, activities);
    expect(all.routes).toBe(2); // record c has no signature
    const counts = aggregateCells(records.slice(0, 2).map(r => r.signature));
    expect(all.stats.cells).toBe(counts.size);
    expect(all.stats.max).toBe(Math.max(...counts.values())); // routeA and routeB share cells
    expect(all.sports).toEqual(['Ride', 'Run']);
    expect(all.lines).toEqual([lineA, lineB]); // cached track lines follow the same filter
    expect(all.linelessCounts.size).toBe(0); // every route has a cached line
    const rides = heatmapModel(records, activities, 'Ride');
    expect(rides.routes).toBe(1);
    expect(rides.stats.cells).toBe(cellsFor(routeA).length);
    expect(rides.lines).toEqual([lineA]);
    // a record without Coach history is kept for "all" but dropped by a sport filter
    const orphan = heatmapModel([{id: 'x', signature: {cells: [1]}}], activities, 'Ride');
    expect(orphan.routes).toBe(0);
    expect(heatmapModel(null, null).stats).toEqual({cells: 0, visits: 0, max: 0});
    expect(heatmapModel(null, null).lines).toEqual([]);
});

test('heatmapModel applies date and distance filters without inventing missing evidence', () => {
    const datedActivities = [
        {id: 'a', sport: 'Ride', start: '2026-12-01T12:00:00Z', distance: 60_000},
        {id: 'b', sport: 'Run', start: '2026-03-01T12:00:00Z', distance: 10_000},
        {id: 'd', sport: 'Ride', start: '2025-12-01T12:00:00Z', distance: null},
    ];
    const datedRecords = [
        {id: 'a', signature: {cells: [11, 12]}, line: lineA},
        {id: 'b', signature: {cells: [12, 13]}, line: lineB},
        {id: 'd', signature: {cells: [14, 15]}, line: null},
    ];
    const all = heatmapModel(datedRecords, datedActivities, 'all',
        {dateRange: 'all', distanceRange: 'all'}, new Date('2026-12-12T12:00:00Z'));
    expect(all.routes).toBe(3);

    const last90 = heatmapModel(datedRecords, datedActivities, 'all',
        {dateRange: '90d', distanceRange: 'all'}, new Date('2026-12-12T12:00:00Z'));
    expect(last90.routes).toBe(1);
    expect(last90.lines).toEqual([lineA]);

    const long = heatmapModel(datedRecords, datedActivities, 'all',
        {dateRange: 'all', distanceRange: '50km'}, new Date('2026-12-12T12:00:00Z'));
    expect(long.routes).toBe(1);
    expect(long.lines).toEqual([lineA]);
});

test('heatmapModel keeps lineless records as cells instead of dropping them', () => {
    const model = heatmapModel([lineless, ...records], activities);
    expect(model.routes).toBe(3);
    expect(model.lines).toEqual([lineA, lineB]); // only the records with a cached line
    expect([...model.linelessCounts.keys()]).toEqual(cellsFor([[52.40, 4.95], [52.41, 4.96]]));
});

test('heatmapLines keeps the longest routes first and respects the point budget', () => {
    const long = Array.from({length: 30}, (_, i) => [52 + i * 0.001, 4.9]);
    const short = Array.from({length: 10}, (_, i) => [51 + i * 0.001, 4.8]);
    const kept = heatmapLines([short, long, [[NaN, 4.9], [52, 4.9]]], 35);
    expect(kept).toEqual([long]); // invalid lines drop out, the budget stops before the short route
    expect(heatmapLines([short, long], 45)).toEqual([long, short]); // both fit a larger budget
    expect(heatmapLines([], 10)).toEqual([]);
    expect(heatmapLines(null)).toEqual([]);
});

test('heatmapEntries keeps integer pairs, sorts by visits and caps the list', () => {
    const counts = new Map([[5, 1], [2, 9], [8, 4], ['x', 3], [7, 0]]);
    const entries = heatmapEntries(counts);
    expect(entries).toEqual([[2, 9], [8, 4], [5, 1]]);
    const capped = heatmapEntries(new Map(Array.from({length: 10}, (_, i) => [i, 10 - i])), 3);
    expect(capped).toEqual([[0, 10], [1, 9], [2, 8]]);
    expect(heatmapEntries(null)).toEqual([]);
});

test('renderHeatmap shows an explicit empty state when no GPS routes exist', () => {
    const el = element(renderHeatmap(heatmapModel([], []), {interactive: false}));
    expect(el.querySelector('[data-heatmap-map]')).toBeNull();
    expect(el.textContent).toContain('No recorded GPS routes yet');
});

test('renderHeatmap renders toolbar, stats, legend and map host; hint only when maps are off', () => {
    const model = heatmapModel(records, activities);
    const off = element(renderHeatmap(model, {interactive: false}));
    expect(off.querySelector('[data-heatmap-map]')).not.toBeNull();
    expect(off.querySelector('[data-action="heatmap-sport"]')).not.toBeNull();
    expect(off.textContent).toContain('Interactive maps');
    expect(off.querySelectorAll('.stat')).toHaveLength(3);
    const on = element(renderHeatmap(model, {interactive: true, tileLayerUrl: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'}));
    expect(on.textContent).not.toContain('Enable "Interactive maps"');
});

test('heatmapSportSelect marks the active sport and heatmapLegend announces the max', () => {
    const select = element(heatmapSportSelect(heatmapModel(records, activities, 'Run')));
    const options = [...select.querySelectorAll('option')].map(o => [o.value, o.selected]);
    expect(options).toEqual([['all', false], ['Ride', false], ['Run', true]]);
    const legend = element(heatmapLegend(7));
    expect(legend.querySelectorAll('.heatmap-swatch')).toHaveLength(5);
    expect(legend.querySelector('[role="img"]').getAttribute('aria-label')).toContain('7 times');
});

test('heatmapFilterControls exposes date, sport and distance controls', () => {
    const model = heatmapModel(records, activities, 'Run',
        {dateRange: '90d', distanceRange: '50km'});
    const el = element(heatmapFilterControls(model));
    expect(el.querySelector('[data-action="heatmap-date"]').value).toBe('90d');
    expect(el.querySelector('[data-action="heatmap-sport"]').value).toBe('Run');
    expect(el.querySelector('[data-action="heatmap-distance"]').value).toBe('50km');
});

test('mountHeatmapMap draws merged heat-colored chained road lines and only a valid tile layer', async () => {
    const container = document.createElement('div');
    document.body.append(container);
    mockZoom = 12;
    const model = heatmapModel(records, activities);
    const map = await mountHeatmapMap(container, model, 'https://tile.openstreetmap.org/{z}/{x}/{y}.png');
    expect(map).toBeTruthy();
    expect(drawnPolylines.length).toBeGreaterThan(0);
    expect(drawnPolylines.length).toBeLessThanOrEqual(17); // one multipolyline per heat bucket
    expect(drawnRectangles).toHaveLength(0); // every route has a cached line: no cell rectangles
    let chains = 0;
    let vertices = 0;
    for(const line of drawnPolylines) {
        chains += line.points.length;
        for(const chain of line.points) {
            expect(chain.length).toBeGreaterThanOrEqual(2); // every run is a drawable line
            vertices += chain.length;
            for(const [lat, lng] of chain) {
                expect(Number.isFinite(lat)).toBe(true);
                expect(Number.isFinite(lng)).toBe(true);
            }
        }
        expect(line.options.weight).toBe(3.5); // crisp, Strava/Komoot-style screen pixels
        expect(line.options.opacity).toBeGreaterThanOrEqual(0.72);
        expect(line.options.opacity).toBeLessThanOrEqual(1);
        expect(/^rgb\(/.test(line.options.color)).toBe(true); // ramp color per heat bucket
    }
    // routeA and routeB run along one straight road: cells chain into a small number of heat
    // runs, never parallel per-route strokes.
    expect(chains).toBeLessThanOrEqual(HEAT_STEPS);
    expect(vertices).toBeGreaterThan(chains); // the chains span many cells, unbroken
    expect(drawnPolylines.some(line => line.options.opacity === 1)).toBe(true); // hottest bucket
    expect(new Set(drawnPolylines.map(line => line.options.color)).size).toBe(drawnPolylines.length);
    expect(tileLayers).toHaveLength(1);
    expect(tileLayers[0].url).toContain('openstreetmap.org');
    expect(tileLayers[0].options.referrerPolicy).toBe('origin');
    // a hostile tile URL never becomes a layer
    tileLayers.length = 0;
    await mountHeatmapMap(container, model, 'https://evil.example/{z}/{x}/{y}.png');
    expect(tileLayers).toHaveLength(0);
    await expect(mountHeatmapMap(container, heatmapModel([], []), '')).rejects.toThrow('No heatmap cells');
    container.remove();
});

test('mountHeatmapMap keeps crisp consensus route lines at close zoom', async () => {
    const container = document.createElement('div');
    document.body.append(container);
    mockZoom = 14;
    await mountHeatmapMap(container, heatmapModel(records, activities), '');
    expect(drawnPolylines.length).toBeGreaterThan(0);
    expect(drawnRectangles).toHaveLength(0);
    const initialLines = [...drawnPolylines];

    mockZoom = 15;
    zoomHandlers.zoomend();
    expect(drawnPolylines.length).toBeGreaterThan(0);
    expect(drawnPolylines).toEqual(initialLines);

    mockZoom = 16.5;
    zoomHandlers.zoomend();
    expect(drawnPolylines.length).toBeGreaterThan(0);

    mockZoom = 17;
    zoomHandlers.zoomend();
    expect(drawnPolylines.length).toBeGreaterThan(0);
    expect(drawnRectangles).toHaveLength(0);
    container.remove();
});

test('mountHeatmapMap merges lineless records into screen-sized blocks when zoomed out', async () => {
    const container = document.createElement('div');
    document.body.append(container);
    const model = heatmapModel([lineless], activities);
    const cells = cellsFor([[52.40, 4.95], [52.41, 4.96]]);
    mockZoom = 8; // one cell is ~0.18px on screen: 32-cell blocks stay ~5.8px wide
    await mountHeatmapMap(container, model, '');
    expect(typeof zoomHandlers.zoomend).toBe('function');
    expect(drawnPolylines).toHaveLength(0); // no cached lines: nothing to draw as a track
    expect(drawnRectangles.length).toBeGreaterThan(0);
    expect(drawnRectangles.length).toBeLessThan(cells.length); // zoomed-out blocks replace cells
    for(const rect of drawnRectangles) {
        const [[south, west], [north, east]] = rect.bounds;
        expect(north - south).toBeCloseTo(0.032, 6); // 32 cells wide, not sub-pixel dots
        expect(east - west).toBeCloseTo(0.032, 6);
        expect(rect.options.fillOpacity).toBeGreaterThanOrEqual(0.4);
        expect(rect.options.fillOpacity).toBeLessThanOrEqual(1);
    }
    // Zooming back in redraws smaller aligned blocks; zoom steps that keep the block size
    // reuse them instead of rebuilding the layer.
    const zoomedOut = [...drawnRectangles];
    mockZoom = 12;
    zoomHandlers.zoomend();
    expect(drawnRectangles.length).toBeLessThan(cells.length);
    expect(drawnRectangles.length).toBeGreaterThan(0);
    for(const rect of drawnRectangles) {
        const [[south, west], [north, east]] = rect.bounds;
        expect(north - south).toBeCloseTo(0.002, 6);
        expect(east - west).toBeCloseTo(0.002, 6);
        expect(zoomedOut).not.toContain(rect);
    }
    const zoomedIn = [...drawnRectangles];
    mockZoom = 13;
    zoomHandlers.zoomend();
    expect(drawnRectangles[0]).not.toBe(zoomedIn[0]); // close zoom enters the coarse block tier
    container.remove();
});

test('mountHeatmapMap draws lines and lineless cell blocks side by side for mixed records', async () => {
    const container = document.createElement('div');
    document.body.append(container);
    const model = heatmapModel([lineless, ...records], activities);
    mockZoom = 8;
    await mountHeatmapMap(container, model, '');
    expect(drawnPolylines.length).toBeGreaterThan(0); // cached routes keep their fine-grained lines
    expect(drawnRectangles.length).toBeGreaterThan(0); // the lineless record still shows its cells
    for(const line of drawnPolylines) {
        expect(line.options.opacity).toBeGreaterThanOrEqual(0.4); // ramp-consistent even mixed
    }
    container.remove();
});

test('fillHeatmap renders the SVG fallback directly when interactive maps are off', async () => {
    routeHeatmapRecords.mockResolvedValue(records);
    const container = document.createElement('div');
    document.body.append(container);
    await fillHeatmap(container, {activities}, {interactive: false});
    expect(container.querySelector('[data-heatmap-map] svg path')).not.toBeNull();
    expect(container.querySelector('[data-heatmap-map] svg rect')).toBeNull(); // lines, not cell blocks
    expect(container.textContent).toContain('Routes with GPS');
    container.remove();
});

test('fillHeatmap falls back to the SVG sketch when the Leaflet mount fails', async () => {
    routeHeatmapRecords.mockResolvedValue(records);
    mockMapThrows = true;
    const container = document.createElement('div');
    document.body.append(container);
    await fillHeatmap(container, {activities}, {interactive: true, tileLayerUrl: ''});
    await new Promise(resolve => setTimeout(resolve, 20)); // let the rejected mount settle
    expect(container.querySelector('[data-heatmap-map] svg path')).not.toBeNull();
    container.remove();
});

test('fillHeatmap shows the empty state and an error state without inventing data', async () => {
    routeHeatmapRecords.mockResolvedValue([]);
    const empty = document.createElement('div');
    document.body.append(empty);
    await fillHeatmap(empty, {activities: []}, {interactive: false});
    expect(empty.textContent).toContain('No recorded GPS routes yet');
    empty.remove();
    routeHeatmapRecords.mockRejectedValue(new Error('db gone'));
    const failing = document.createElement('div');
    document.body.append(failing);
    await fillHeatmap(failing, {activities: []}, {interactive: false});
    expect(failing.querySelector('[role="alert"]').textContent).toContain('db gone');
    failing.remove();
});

test('renderHeatmapFallback paints merged track lines when available and cell rects otherwise', () => {
    const withLines = document.createElement('div');
    renderHeatmapFallback(withLines, heatmapModel(records, activities));
    const paths = withLines.querySelectorAll('svg path');
    expect(paths.length).toBeGreaterThan(0);
    expect(withLines.querySelectorAll('svg rect')).toHaveLength(0);
    for(const path of paths) {
        expect(path.getAttribute('d')).toMatch(/^M/);
        expect(Number(path.getAttribute('opacity'))).toBeGreaterThanOrEqual(0.4);
        expect(Number(path.getAttribute('opacity'))).toBeLessThanOrEqual(1);
    }
    // A record without a cached line still gets its aggregated cells as rects.
    const linelessModel = heatmapModel([{id: 'd', signature: {cells: cellsFor(routeA)}}], []);
    const container = document.createElement('div');
    renderHeatmapFallback(container, linelessModel);
    const rects = container.querySelectorAll('svg rect');
    expect(rects.length).toBe(cellsFor(routeA).length);
    expect(Math.max(...[...rects].map(r => Number(r.getAttribute('opacity'))))).toBe(1);
});
