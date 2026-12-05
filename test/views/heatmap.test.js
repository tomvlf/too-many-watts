/*
 * The Route heatmap page (src/views/heatmap.js): model aggregation with the sport filter,
 * legend/stats/select rendering, the Leaflet mount (with a fake vendored Leaflet) and the
 * SVG fallback used when interactive maps are off or the map chunk fails.
 */

/** @jest-environment jsdom */

import { heatColor, heatOpacity, heatmapModel, heatmapEntries, heatmapSportSelect, heatmapLegend,
    renderHeatmap, renderHeatmapFallback, mountHeatmapMap, fillHeatmap } from '../../src/views/heatmap.js';
import { aggregateCells, heatRampColor } from '../../src/analysis/heatmap.js';
import { cellsFor } from '../../src/activity/route-signature.js';
import { routeHeatmapRecords } from '../../src/storage/heatmap-cache.js';

jest.mock('../../src/storage/heatmap-cache.js', () => ({
    routeHeatmapRecords: jest.fn(),
}));
jest.mock('../../src/storage/segments.js', () => ({getAllSegments: jest.fn()}));

// Fake the vendored Leaflet chunk: enough surface for mountHeatmapMap (map, rectangle,
// tileLayer, latLngBounds, zoom handling) plus a switch to simulate the offline chunk-load failure.
const drawnRectangles = [];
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
const records = [
    {id: 'a', signature: {cellCount: 2, cells: cellsFor(routeA)}},
    {id: 'b', signature: {cellCount: 2, cells: cellsFor(routeB)}},
    {id: 'c', signature: null},
];
const activities = [{id: 'a', sport: 'Ride'}, {id: 'b', sport: 'Run'}];

beforeEach(() => {
    drawnRectangles.length = 0;
    tileLayers.length = 0;
    for(const event of Object.keys(zoomHandlers)) delete zoomHandlers[event];
    mockZoom = 14;
    mockMapThrows = false;
    jest.clearAllMocks();
});

test('heatOpacity runs the shared log+gamma 0.2..1 ramp and never fabricates intensity', () => {
    expect(heatOpacity(10, 10)).toBe(1); // most-ridden cell is exactly opaque
    expect(heatOpacity(0, 10)).toBeCloseTo(0.2, 5); // low but visible floor instead of near-invisible
    expect(heatOpacity(5, 10)).toBeCloseTo(0.7168, 3); // gamma keeps mid-traffic cells clearly above the floor
    expect(heatOpacity(3, 0)).toBeCloseTo(0.2, 5);
    expect(heatOpacity(1.5, 10)).toBeCloseTo(0.2, 5);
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
    const rides = heatmapModel(records, activities, 'Ride');
    expect(rides.routes).toBe(1);
    expect(rides.stats.cells).toBe(cellsFor(routeA).length);
    // a record without Coach history is kept for "all" but dropped by a sport filter
    const orphan = heatmapModel([{id: 'x', signature: {cells: [1]}}], activities, 'Ride');
    expect(orphan.routes).toBe(0);
    expect(heatmapModel(null, null).stats).toEqual({cells: 0, visits: 0, max: 0});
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

test('mountHeatmapMap draws one rectangle per cell and adds only a valid tile layer', async () => {
    const container = document.createElement('div');
    document.body.append(container);
    const counts = aggregateCells(records.slice(0, 2).map(r => r.signature));
    const map = await mountHeatmapMap(container, counts, 'https://tile.openstreetmap.org/{z}/{x}/{y}.png');
    expect(map).toBeTruthy();
    expect(drawnRectangles).toHaveLength(counts.size);
    expect(drawnRectangles[0].options.fillOpacity).toBeLessThanOrEqual(1);
    expect(drawnRectangles.some(r => r.options.fillOpacity === 1)).toBe(true); // most-ridden cell
    expect(drawnRectangles.every(r => /^rgb\(/.test(r.options.fillColor))).toBe(true); // ramp color per cell
    expect(new Set(drawnRectangles.map(r => r.options.fillColor)).size).toBeGreaterThan(1); // not one flat hue
    expect(tileLayers).toHaveLength(1);
    expect(tileLayers[0].url).toContain('openstreetmap.org');
    expect(tileLayers[0].options.referrerPolicy).toBe('origin');
    // a hostile tile URL never becomes a layer
    tileLayers.length = 0;
    await mountHeatmapMap(container, counts, 'https://evil.example/{z}/{x}/{y}.png');
    expect(tileLayers).toHaveLength(0);
    await expect(mountHeatmapMap(container, new Map(), '')).rejects.toThrow('No heatmap cells');
    container.remove();
});

test('mountHeatmapMap merges cells into screen-sized blocks when zoomed out', async () => {
    const container = document.createElement('div');
    document.body.append(container);
    const counts = aggregateCells(records.slice(0, 2).map(r => r.signature));
    mockZoom = 8; // one cell is ~0.18px on screen: 32-cell blocks stay ~5.8px wide
    await mountHeatmapMap(container, counts, '');
    expect(typeof zoomHandlers.zoomend).toBe('function');
    expect(drawnRectangles.length).toBeGreaterThan(0);
    expect(drawnRectangles.length).toBeLessThan(counts.size); // zoomed-out blocks replace cells
    for(const rect of drawnRectangles) {
        const [[south, west], [north, east]] = rect.bounds;
        expect(north - south).toBeCloseTo(0.032, 6); // 32 cells wide, not sub-pixel dots
        expect(east - west).toBeCloseTo(0.032, 6);
        expect(rect.options.fillOpacity).toBeGreaterThanOrEqual(0.2);
        expect(rect.options.fillOpacity).toBeLessThanOrEqual(1);
    }
    // Zooming back in redraws the native per-cell rectangles; zoom steps that keep the block
    // size reuse them instead of rebuilding the layer.
    const zoomedOut = [...drawnRectangles];
    mockZoom = 16;
    zoomHandlers.zoomend();
    expect(drawnRectangles).toHaveLength(counts.size);
    for(const rect of drawnRectangles) {
        const [[south, west], [north, east]] = rect.bounds;
        expect(north - south).toBeCloseTo(0.001, 6);
        expect(east - west).toBeCloseTo(0.001, 6);
        expect(zoomedOut).not.toContain(rect);
    }
    const zoomedIn = [...drawnRectangles];
    mockZoom = 17;
    zoomHandlers.zoomend();
    expect(drawnRectangles[0]).toBe(zoomedIn[0]); // same block size, no redraw
    container.remove();
});

test('fillHeatmap renders the SVG fallback directly when interactive maps are off', async () => {
    routeHeatmapRecords.mockResolvedValue(records);
    const container = document.createElement('div');
    document.body.append(container);
    await fillHeatmap(container, {activities}, {interactive: false});
    expect(container.querySelector('[data-heatmap-map] svg')).not.toBeNull();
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
    expect(container.querySelector('[data-heatmap-map] svg')).not.toBeNull();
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

test('renderHeatmapFallback paints the aggregated cells as SVG rects', () => {
    const container = document.createElement('div');
    renderHeatmapFallback(container, aggregateCells([{cells: cellsFor(routeA)}, {cells: cellsFor(routeA)}]));
    const rects = container.querySelectorAll('svg rect');
    expect(rects.length).toBe(cellsFor(routeA).length);
    expect(Math.max(...[...rects].map(r => Number(r.getAttribute('opacity'))))).toBe(1);
});
