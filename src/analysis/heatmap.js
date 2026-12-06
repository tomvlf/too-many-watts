/*
 * heatmap.js: aggregates the route-grid cells of all recorded GPS routes into a visit-count
 * heatmap, like Dreeve's heatmap (Geography/Grid + Leaflet). The cell keys come from
 * src/activity/route-signature.js (the RouteGrid port). On top of the per-cell counts this
 * module also carries the fine-grained track lines (simplified GPS routes, Strava/Komoot-style
 * thin heat-colored polylines) with their compact encoding, heat-bucket splitting and SVG
 * projection. Pure functions.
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
// The floor is high enough that a once-ridden cell stays clearly visible against the map tiles
// at street-level zoom, where the native ~111 m cells are drawn at full ramp intensity.
export const HEAT_MIN_OPACITY = 0.4;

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

/**
 * Zoomed-out visibility: one 0.001° cell is only a couple of screen pixels on a 256-px-tile
 * Web Mercator map below ~zoom 13, so a zoomed-out heatmap would fade to nothing. Like
 * Strava's heatmap tiles (four child tiles merge into their parent per zoom step) and Google's
 * HeatmapLayer with `dissipating: false` (a pixel radius that survives zooming out), cells are
 * merged into aligned power-of-two blocks so every rendered block stays at least MIN_BLOCK_PX
 * on screen. Block counts are the summed visits, so busier blocks stay hotter.
 */
export const MIN_BLOCK_PX = 4;

/** On-screen width of one grid cell at a Web Mercator zoom (256-px tiles, fractional zoom ok). */
export function cellPixelSize(zoom) {
    if(!Number.isFinite(zoom)) return 0;
    return 256 * 2 ** zoom * (CELL_SIZE / 100_000) / 360;
}

/**
 * Power-of-two cell-merging factor for a zoom level: the smallest factor whose blocks keep at
 * least minPx on screen. Factor 1 keeps the native cells (street-level zoom and above).
 */
export function blockFactor(zoom, minPx = MIN_BLOCK_PX) {
    const cellPx = cellPixelSize(zoom);
    if(!(cellPx > 0)) return 1;
    let factor = 1;
    while(cellPx * factor < minPx) factor *= 2;
    return factor;
}

/**
 * Merge cell counts into aligned factor×factor blocks, summing the visits per block. Every
 * block key round-trips through blockBounds(key, factor); factor 1 re-keys cells into the
 * block space but keeps every count. Non-integer or non-positive cells and counts are dropped,
 * like heatmapEntries.
 */
export function aggregateBlocks(counts, factor = 1) {
    const blocks = new Map();
    if(!(factor >= 1)) return blocks;
    for(const [cell, count] of counts?.entries?.() ?? []) {
        if(!Number.isInteger(cell) || !Number.isInteger(count) || count <= 0) continue;
        const latIndex = Math.floor(cell / LNG_CELL_COUNT);
        const lngIndex = cell % LNG_CELL_COUNT;
        const key = Math.floor(latIndex / factor) * 1_000_000 + Math.floor(lngIndex / factor);
        blocks.set(key, (blocks.get(key) ?? 0) + count);
    }
    return blocks;
}

/**
 * Geographic bounds [[south, west], [north, east]] of a block key produced by aggregateBlocks,
 * covering factor×factor grid cells. For factor 1 the bounds are exactly the original cell's.
 */
export function blockBounds(key, factor = 1) {
    const latIndex = Math.floor(key / 1_000_000);
    const lngIndex = key % 1_000_000;
    const size = factor * CELL_SIZE / 100_000;
    const south = (latIndex * factor * CELL_SIZE - LAT_OFFSET) / 100_000;
    const west = (lngIndex * factor * CELL_SIZE - LNG_OFFSET) / 100_000;
    return [[south, west], [south + size, west + size]];
}

/**
 * Fine-grained track lines, like Strava's and Komoot's activity heatmaps: the cells above are
 * ~111 m squares, which read as blocky blobs on a big course, especially zoomed out where
 * blockFactor merges them into fat blocks. Each recorded GPS route is therefore also kept as a
 * simplified polyline (E5-quantized, capped to MAX_ROUTE_LINE_POINTS), and at render time the
 * segments of all routes merge into one consensus edge per stretch of road
 * (mergedHeatEdges) — drawn as thin heat-colored lines at every zoom level. Line width is in
 * screen pixels, so lines never need the zoom-dependent merging the cells use.
 */
export const MAX_ROUTE_LINE_POINTS = 2000;

/**
 * Simplify a raw GPS route into a heatmap track line: drop invalid points, stride down to
 * maxPoints (keeping the last point so the route always reaches its finish), quantize to E5
 * and collapse consecutive duplicates. Returns [] for routes that do not span two distinct
 * points; the output is exactly representable in the E5 line encoding.
 */
export function simplifyRouteLine(latlngs, maxPoints = MAX_ROUTE_LINE_POINTS) {
    const points = [];
    for(const [lat, lng] of Array.isArray(latlngs) ? latlngs : []) {
        if(!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;
        points.push([lat, lng]);
    }
    if(points.length < 2) return [];
    const stride = Math.max(1, Math.ceil(points.length / Math.max(1, maxPoints)));
    const kept = points.filter((_, index) => index % stride === 0);
    if(kept[kept.length - 1] !== points[points.length - 1]) kept.push(points[points.length - 1]);
    const line = [];
    for(const [lat, lng] of kept) {
        const latE5 = Math.round(lat * 100_000), lngE5 = Math.round(lng * 100_000);
        const last = line[line.length - 1];
        if(!last || last[0] !== latE5 || last[1] !== lngE5) line.push([latE5, lngE5]);
    }
    return line.length >= 2 ? line.map(([latE5, lngE5]) => [latE5 / 100_000, lngE5 / 100_000]) : [];
}

/**
 * Encode a track line as flat delta-encoded E5 integers [lat0, lng0, dLat1, dLng1, ...]: the
 * deltas are small numbers, so the JSON cache document stays compact. Returns null when a
 * point is invalid; the first point is absolute, every later one is relative to its predecessor.
 */
export function encodeRouteLine(points) {
    const flat = [];
    let prevLat = null, prevLng = null;
    for(const [lat, lng] of Array.isArray(points) ? points : []) {
        if(!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
        const latE5 = Math.round(lat * 100_000), lngE5 = Math.round(lng * 100_000);
        flat.push(prevLat == null ? latE5 : latE5 - prevLat, prevLng == null ? lngE5 : lngE5 - prevLng);
        prevLat = latE5;
        prevLng = lngE5;
    }
    return flat.length >= 4 && flat.every(Number.isInteger) ? flat : null;
}

/** Decode the flat delta form back into [[lat, lng], ...] degrees; null when malformed. */
export function decodeRouteLine(flat) {
    if(!Array.isArray(flat) || flat.length < 4 || flat.length % 2 || !flat.every(Number.isInteger)) return null;
    const points = [];
    let lat = 0, lng = 0;
    for(let i = 0; i < flat.length; i += 2) {
        lat += flat[i];
        lng += flat[i + 1];
        if(Math.abs(lat) > 9_100_000 || Math.abs(lng) > 18_100_000) return null; // outside the grid
        points.push([lat / 100_000, lng / 100_000]);
    }
    return points;
}

/** Grid cell key of a [lat, lng] point, using the same key space as the signature cells. */
function cellKeyOf(lat, lng) {
    return Math.floor((Math.round(lat * 100_000) + LAT_OFFSET) / CELL_SIZE) * LNG_CELL_COUNT +
        Math.floor((Math.round(lng * 100_000) + LNG_OFFSET) / CELL_SIZE);
}

/** Heat ramp steps: how many distinct colors the merged edges are grouped into. */
export const HEAT_STEPS = 16;

/** Bearing sectors for segment merging: two roads cross one cell without merging. */
export const MERGE_SECTORS = 16;

/**
 * Merge the track segments of all rendered routes into consensus edges, like Strava's
 * heatmap: instead of tracing every recorded activity separately (GPS jitter fans the same
 * road out into a blurry bundle of strokes), each segment falls into a bucket keyed by the
 * grid cell of its midpoint and its quantized bearing, and all segments in a bucket collapse
 * into one edge with averaged endpoints — the consensus line of that stretch of road. Two
 * roads crossing the same cell keep separate bearings and therefore separate edges; the same
 * road in opposite directions forms two buckets whose edges overlap on screen. The edge's
 * heat is the visit count of its cell, so shared roads keep their full traffic color.
 * Returns the edges grouped by heat bucket as [{t, segments: [[a, b], ...]}] with a, b as
 * [lat, lng] pairs, cold first; the groups map straight onto one colored layer per bucket.
 */
export function mergedHeatEdges(lines, counts, max, steps = HEAT_STEPS, sectors = MERGE_SECTORS) {
    const buckets = new Map(); // merge key -> summed endpoints, sample count, cell
    for(const line of Array.isArray(lines) ? lines : []) {
        if(!Array.isArray(line)) continue;
        for(let i = 1; i < line.length; i++) {
            const [aLat, aLng] = line[i - 1], [bLat, bLng] = line[i];
            if(![aLat, aLng, bLat, bLng].every(Number.isFinite)) continue;
            const dLat = bLat - aLat, dLng = bLng - aLng;
            if(dLat === 0 && dLng === 0) continue; // a zero-length segment traces nothing
            const midLat = (aLat + bLat) / 2, midLng = (aLng + bLng) / 2;
            const cell = cellKeyOf(midLat, midLng);
            const sector = Math.floor((Math.atan2(dLng, dLat) + Math.PI) / (2 * Math.PI) * sectors) % sectors;
            const key = cell * sectors + sector;
            const bucket = buckets.get(key) ?? {aLat: 0, aLng: 0, bLat: 0, bLng: 0, samples: 0, cell};
            bucket.aLat += aLat;
            bucket.aLng += aLng;
            bucket.bLat += bLat;
            bucket.bLng += bLng;
            bucket.samples += 1;
            buckets.set(key, bucket);
        }
    }
    const groups = new Map(); // heat bucket -> consensus edges
    for(const bucket of buckets.values()) {
        const count = counts?.get?.(bucket.cell) ?? 0;
        const heatBucket = Math.max(0, Math.min(steps, Math.round(heatScale(count, max) * steps)));
        const segments = groups.get(heatBucket) ?? [];
        segments.push([
            [bucket.aLat / bucket.samples, bucket.aLng / bucket.samples],
            [bucket.bLat / bucket.samples, bucket.bLng / bucket.samples],
        ]);
        groups.set(heatBucket, segments);
    }
    return [...groups.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([heatBucket, segments]) => ({t: heatBucket / steps, segments}));
}

/**
 * Project the merged heat edges into an SVG viewBox, the line counterpart of heatmapView: an
 * equirectangular projection scaled to fit, x scaled by cos(meanLat). Every heat group becomes
 * one multi-subpath path ('M..L.. M..L..'), so a group's edges never connect with stray lines.
 * Returns {paths: [{d, t}], max, width, height}.
 */
export function heatmapLinesView(lines, counts, max, width = 320, height = 220) {
    const all = (Array.isArray(lines) ? lines : []).flat();
    if(!all.length) return {paths: [], max: 0, width, height};
    let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
    for(const [lat, lng] of all) {
        if(!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
        if(lat < minLat) minLat = lat;
        if(lat > maxLat) maxLat = lat;
        if(lng < minLng) minLng = lng;
        if(lng > maxLng) maxLng = lng;
    }
    if(!Number.isFinite(minLat)) return {paths: [], max: 0, width, height};
    const latSpan = Math.max(maxLat - minLat, 1e-6);
    const lngSpan = Math.max(maxLng - minLng, 1e-6);
    const xScale = Math.cos((minLat + maxLat) / 2 * Math.PI / 180);
    const pad = 6;
    const scale = Math.min((width - 2 * pad) / (lngSpan * xScale), (height - 2 * pad) / latSpan);
    const project = ([lat, lng]) => [
        pad + (lng - minLng) * xScale * scale + (width - 2 * pad - lngSpan * xScale * scale) / 2,
        pad + (maxLat - lat) * scale + (height - 2 * pad - latSpan * scale) / 2,
    ];
    const paths = [];
    for(const group of mergedHeatEdges(lines, counts, max)) {
        const d = group.segments.map(([a, b]) => {
            const [ax, ay] = project(a), [bx, by] = project(b);
            return `M${ax.toFixed(1)},${ay.toFixed(1)}L${bx.toFixed(1)},${by.toFixed(1)}`;
        }).join('');
        paths.push({d, t: group.t});
    }
    return {paths, max, width, height};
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
