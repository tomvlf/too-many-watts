/*
 * heatmap.js: aggregates the route-grid cells of all recorded GPS routes into a visit-count
 * heatmap, like Dreeve's heatmap (Geography/Grid + Leaflet). The cell keys come from
 * src/activity/route-signature.js (the RouteGrid port), so a heatmap is just a count per cell
 * rendered as SVG rectangles — no map tiles or new dependency. Pure functions.
 */

// Must mirror the offsets in src/activity/route-signature.js.
const LAT_OFFSET = 9_000_000;
const LNG_OFFSET = 18_000_000;
const LNG_CELL_COUNT = Math.floor(36_000_000 / 100) + 1;
const CELL_SIZE = 100; // E5 units per cell side

// Heat ramp, shared by the Leaflet map, the SVG fallback and the legend. Like Strava's heatmap,
// counts are normalized non-linearly (log) so mid-traffic cells stay visible next to the single
// most-ridden cell, and intensity is encoded as a warm color ramp (amber → route orange → red)
// on top of an opacity floor, not as opacity alone on one hue.
const HEAT_STOPS = [
    {t: 0, rgb: [255, 210, 58]},   // amber
    {t: 0.55, rgb: [252, 103, 25]}, // route orange
    {t: 1, rgb: [224, 30, 27]},     // hot red
];
const HEAT_MIN_OPACITY = 0.4;

/**
 * Normalized 0..1 intensity of one cell: log-scaled so a cell ridden a fraction of the max is
 * still clearly above the floor. Non-integer counts or a non-positive max map to 0.
 */
export function heatScale(count, max) {
    if(!Number.isInteger(count) || !(max > 0)) return 0;
    if(count >= max) return 1;
    if(count <= 0) return 0;
    return Math.log1p(count) / Math.log1p(max);
}

/** Fill opacity for one cell: 0.4 at the cold end, exactly 1 for the most-ridden cell. */
export function heatOpacity(count, max) {
    return HEAT_MIN_OPACITY + (1 - HEAT_MIN_OPACITY) * heatScale(count, max);
}

/** Ramp color for normalized intensity t in 0..1, interpolated between the heat stops. */
export function heatRampColor(t) {
    const x = Math.max(0, Math.min(1, Number.isFinite(t) ? t : 0));
    let i = 1;
    while(i < HEAT_STOPS.length - 1 && x > HEAT_STOPS[i].t) i++;
    const a = HEAT_STOPS[i - 1], b = HEAT_STOPS[i];
    const f = (x - a.t) / Math.max(b.t - a.t, 1e-9);
    const rgb = a.rgb.map((c, j) => Math.round(c + (b.rgb[j] - c) * f));
    return `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
}

/** Ramp color for one cell's visit count, like heatOpacity but as a color. */
export function heatColor(count, max) {
    return heatRampColor(heatScale(count, max));
}

/** Count visits per cell across route signatures. Input: [{cells: number[]}]. */
export function aggregateCells(signatures) {
    const counts = new Map();
    for(const signature of Array.isArray(signatures) ? signatures : []) {
        for(const cell of signature?.cells || []) {
            if(Number.isInteger(cell)) counts.set(cell, (counts.get(cell) ?? 0) + 1);
        }
    }
    return counts;
}

/** [lat, lng] center of one cell key, in degrees. */
export function cellCenter(cell) {
    const latIndex = Math.floor(cell / LNG_CELL_COUNT);
    const lngIndex = cell % LNG_CELL_COUNT;
    return [(latIndex * CELL_SIZE - LAT_OFFSET) / 100_000, (lngIndex * CELL_SIZE - LNG_OFFSET) / 100_000];
}

/** Geographic bounds [[south, west], [north, east]] of one cell key, in degrees. */
export function cellBounds(cell) {
    const [lat, lng] = cellCenter(cell);
    const size = CELL_SIZE / 100_000;
    return [[lat, lng], [lat + size, lng + size]];
}

/** Summary of a cell-count map: covered cells, total visits and the most-ridden cell's count. */
export function summarizeCells(counts) {
    let cells = 0, visits = 0, max = 0;
    for(const count of counts?.values?.() ?? []) {
        if(!Number.isInteger(count) || count <= 0) continue;
        cells += 1;
        visits += count;
        if(count > max) max = count;
    }
    return {cells, visits, max};
}

/**
 * Project cell centers into an SVG viewBox, preserving aspect via a simple equirectangular
 * projection scaled to fit. Returns {rects: [{x, y, size, count}], max, width, height}.
 */
export function heatmapView(counts, width = 320, height = 220) {
    const entries = [...(counts?.entries?.() ?? [])];
    if(!entries.length) return {rects: [], max: 0, width, height};
    const centers = entries.map(([cell, count]) => ({cell, count, center: cellCenter(cell)}));
    // Min/max in a loop: spreading 100k+ cells into Math.min/max overflows the call stack.
    let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity, max = 0;
    for(const c of centers) {
        const [lat, lng] = c.center;
        if(lat < minLat) minLat = lat;
        if(lat > maxLat) maxLat = lat;
        if(lng < minLng) minLng = lng;
        if(lng > maxLng) maxLng = lng;
        if(c.count > max) max = c.count;
    }
    const latSpan = Math.max(maxLat - minLat, 1e-6);
    const lngSpan = Math.max(maxLng - minLng, 1e-6);
    // Scale degrees by cos(meanLat) so the x axis is not stretched at higher latitudes.
    const xScale = Math.cos((minLat + maxLat) / 2 * Math.PI / 180);
    const pad = 6;
    const scale = Math.min((width - 2 * pad) / (lngSpan * xScale), (height - 2 * pad) / latSpan);
    const size = Math.min(Math.max(2, CELL_SIZE / 100_000 * scale), (width - 2 * pad) / 4, (height - 2 * pad) / 4);
    const rects = centers.map(({count, center}) => {
        const x = pad + (center[1] - minLng) * xScale * scale - size / 2 + (width - 2 * pad - lngSpan * xScale * scale) / 2;
        const y = pad + (maxLat - center[0]) * scale - size / 2 + (height - 2 * pad - latSpan * scale) / 2;
        return {x: Math.max(0, Math.min(width - size, x)), y: Math.max(0, Math.min(height - size, y)), size, count};
    });
    return {rects, max, width, height};
}
