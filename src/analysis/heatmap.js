/*
 * heatmap.js: aggregates the route-grid cells of all recorded GPS routes into a visit-count
 * heatmap, like Dreeve's heatmap (Geography/Grid + Leaflet). The cell keys come from
 * src/activity/route-signature.js (the RouteGrid port). On top of the per-cell counts this
 * module also carries the fine-grained track lines (simplified GPS routes, Strava/Komoot-style
 * thin heat-colored polylines) with their compact encoding, heat-bucket splitting and SVG
 * projection. Pure functions.
 */
import { sanitizeRoute } from '../activity/route-signature.js';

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
 * (mergedHeatEdges) — drawn as thin heat-colored lines below close-zoom levels. At close zoom
 * the interactive map replaces those lines with increasingly coarse aggregate heat blocks, so
 * GPS wobble and nearby parallel traces do not resolve into a fan of "spaghetti" strokes.
 */
export const MAX_ROUTE_LINE_POINTS = 2000;
const MAX_ROUTE_RDP_INPUT_POINTS = 4000;

const ROUTE_LINE_MAX_JUMP_METRES = 250;
const ROUTE_LINE_SMOOTH_TOLERANCE_METRES = 35;

function pointDistanceMetres(a, b) {
    const meanLat = (a[0] + b[0]) / 2 * Math.PI / 180;
    const latMetres = (b[0] - a[0]) * 111_320;
    const lngMetres = (b[1] - a[1]) * 111_320 * Math.cos(meanLat);
    return Math.hypot(latMetres, lngMetres);
}

/** Drop a point that jumps away and back between two otherwise nearby neighbours. */
function removeGpsSpikes(points) {
    if(points.length < 3) return points;
    const kept = [points[0]];
    for(let i = 1; i < points.length - 1; i++) {
        const previous = kept[kept.length - 1];
        const point = points[i];
        const next = points[i + 1];
        const previousDistance = pointDistanceMetres(previous, point);
        const nextDistance = pointDistanceMetres(point, next);
        const neighbourDistance = pointDistanceMetres(previous, next);
        if(previousDistance > ROUTE_LINE_MAX_JUMP_METRES &&
            nextDistance > ROUTE_LINE_MAX_JUMP_METRES &&
            neighbourDistance < ROUTE_LINE_MAX_JUMP_METRES) continue;
        kept.push(point);
    }
    kept.push(points[points.length - 1]);
    return kept;
}

function pointToSegmentDistanceMetres(point, start, end) {
    const meanLat = (start[0] + end[0]) / 2 * Math.PI / 180;
    const toPlane = ([lat, lng]) => [
        lat * 111_320,
        lng * 111_320 * Math.cos(meanLat),
    ];
    const p = toPlane(point), a = toPlane(start), b = toPlane(end);
    const dx = b[0] - a[0], dy = b[1] - a[1];
    if(dx === 0 && dy === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
    const t = Math.max(0, Math.min(1,
        ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** Ramer-Douglas-Peucker simplification in a local metre plane. */
function simplifyInMetres(points, tolerance) {
    if(points.length < 3) return points;
    const keep = new Array(points.length).fill(false);
    keep[0] = keep[points.length - 1] = true;
    const stack = [[0, points.length - 1]];
    while(stack.length) {
        const [startIndex, endIndex] = stack.pop();
        let maxDistance = 0, splitIndex = -1;
        for(let i = startIndex + 1; i < endIndex; i++) {
            const distance = pointToSegmentDistanceMetres(points[i], points[startIndex], points[endIndex]);
            if(distance > maxDistance) {
                maxDistance = distance;
                splitIndex = i;
            }
        }
        if(maxDistance > tolerance && splitIndex >= 0) {
            keep[splitIndex] = true;
            stack.push([startIndex, splitIndex], [splitIndex, endIndex]);
        }
    }
    return points.filter((_, index) => keep[index]);
}

/**
 * Simplify a raw GPS route into a heatmap track line: drop invalid points and GPS spikes,
 * reduce straight-line and small GPS jitter with Ramer-Douglas-Peucker, stride down to
 * maxPoints (keeping the last point so the route always reaches its finish), quantize to E5
 * and collapse consecutive duplicates. Returns [] for routes that do not span two distinct
 * points; the output is exactly representable in the E5 line encoding.
 */
export function simplifyRouteLine(latlngs, maxPoints = MAX_ROUTE_LINE_POINTS) {
    let points = [];
    for(const [lat, lng] of sanitizeRoute(latlngs)) {
        if(!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;
        points.push([lat, lng]);
    }
    if(points.length < 2) return [];
    const rdpInputLimit = Math.max(1000, Math.min(MAX_ROUTE_RDP_INPUT_POINTS,
        Math.max(1, maxPoints) * 4));
    if(points.length > rdpInputLimit) {
        const last = points.at(-1);
        const stride = Math.max(1, Math.ceil(points.length / rdpInputLimit));
        points = points.filter((_, index) => index % stride === 0);
        if(points.at(-1) !== last) points.push(last);
    }
    points = removeGpsSpikes(points);
    points = simplifyInMetres(points, ROUTE_LINE_SMOOTH_TOLERANCE_METRES);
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

/** Heat ramp steps: how many distinct colors the merged edges are grouped into. */
export const HEAT_STEPS = 16;

/**
 * Larger consensus-grid factors for close-up views. A native cell is ~111 m: street-level
 * zoom uses the native grid, then combines 2×2 and 4×4 cells as GPS jitter becomes more
 * visible. The power-of-two tiers also avoid rerendering on fractional zoom steps.
 */
export function heatmapLineFactor(zoom) {
    if(!Number.isFinite(zoom)) return 1;
    if(zoom >= 17) return 16;
    if(zoom >= 15) return 8;
    if(zoom >= 13) return 4;
    return 1;
}

// Segment-merge tolerances, in scaled E5 plane units (~meters) and radians.
export const MERGE_ANGLE = Math.PI / 6;   // curve chords of one road merge, crossings stay apart
export const MERGE_LATERAL = 40;         // same road across rides and directions; parallel roads stay apart
export const CHAIN_GAP = 50;             // bridges the fit gap between consensus edges of adjacent cells
export const CHAIN_ANGLE = Math.PI / 6;  // chained edges keep the road's direction

/** Native signature-cell key, or the aligned aggregateBlocks key for a coarser grid tier. */
function cellKeyOfE5(latE5, lngE5, factor = 1) {
    const latIndex = Math.floor((latE5 + LAT_OFFSET) / CELL_SIZE);
    const lngIndex = Math.floor((lngE5 + LNG_OFFSET) / CELL_SIZE);
    if(factor === 1) return latIndex * LNG_CELL_COUNT + lngIndex;
    return Math.floor(latIndex / factor) * 1_000_000 + Math.floor(lngIndex / factor);
}

/**
 * Split one route chord at every grid line it crosses, so each cell the chord passes through
 * receives the piece covering it (midpoint inside that cell). Without this, a chord longer
 * than one cell would light only its midpoint's cell and the merged road would be dashed.
 * The cut points are the chord's endpoints plus every grid line strictly between them, so
 * consecutive pieces share their exact endpoints and the walk cannot drift past the end.
 */
function rasterChord(aLatE5, aLngE5, bLatE5, bLngE5, emit, factor = 1) {
    const dLat = bLatE5 - aLatE5, dLng = bLngE5 - aLngE5;
    const gridSize = CELL_SIZE * factor;
    const cutParams = (from, to) => {
        const cuts = [];
        if(from === to) return cuts;
        const step = to > from ? gridSize : -gridSize;
        let line = step > 0 ? (Math.floor(from / gridSize) + 1) * gridSize
            : Math.floor(from / gridSize) * gridSize;
        while(step > 0 ? line < to : line > to) {
            cuts.push((line - from) / (to - from));
            line += step;
        }
        return cuts;
    };
    const cuts = [0, ...cutParams(aLatE5, bLatE5), ...cutParams(aLngE5, bLngE5), 1]
        .sort((a, b) => a - b);
    // A chord spanning a hostile number of cells degrades to one piece instead of exploding.
    if(cuts.length > 100_000) {
        emit(aLatE5, aLngE5, bLatE5, bLngE5);
        return;
    }
    const points = cuts.map(cut => [Math.round(aLatE5 + dLat * cut), Math.round(aLngE5 + dLng * cut)]);
    for(let i = 1; i < points.length; i++) {
        emit(points[i - 1][0], points[i - 1][1], points[i][0], points[i][1]);
    }
}

/**
 * Merge the track segments of all rendered routes into consensus road edges and chain them,
 * like Strava's heatmap. Tracing each recorded activity separately fans a repeatedly-ridden
 * road out into a bundle of jittered strokes, and fixed bearing buckets redraw the same road
 * whenever a ride's GPS noise crosses a sector line. Instead:
 * 1. every route chord is rastered into pieces for the selected grid tier (rasterChord), so
 *    each cell or coarse block along a ridden road holds its own samples;
 * 2. within a cell/block, pieces cluster by similarity — bearing within MERGE_ANGLE of the seed and
 *    midpoint within MERGE_LATERAL of the seed's line — merging both directions of the same
 *    road while crossing roads stay separate;
 * 3. each cluster collapses into one consensus edge: the mean direction through the averaged
 *    endpoints, spanning the union of its samples;
 * 4. edges whose endpoints meet within CHAIN_GAP with matching direction (CHAIN_ANGLE, and the
 *    joint may not run backwards along the road) chain into continuous polylines, so the
 *    merged road is one unbroken line instead of per-cell dashes.
 * An edge's heat is the visit count of its cell/block on the shared log-scaled ramp. Chains split
 * into runs wherever the heat bucket changes. Returns the runs grouped by heat bucket as
 * [{t, paths: [[[lat, lng], ...], ...]}], cold bucket first; each paths array maps straight
 * onto one Leaflet multipolyline or one SVG subpath set.
 */
export function mergedHeatEdges(lines, counts, max, steps = HEAT_STEPS, factor = 1) {
    const gridFactor = [2, 4, 8, 16].includes(factor) ? factor : 1;
    const heatCounts = gridFactor === 1 ? counts : aggregateBlocks(counts, gridFactor);
    let heatMax = max;
    if(gridFactor > 1) {
        heatMax = 0;
        for(const count of heatCounts?.values?.() ?? []) {
            if(count > heatMax) heatMax = count;
        }
    }
    // 1. Raster every chord into per-cell pieces, kept as scaled-plane vectors: y is lat E5,
    //    x is lng E5 scaled by cos(lat) so both axes are ~meters. Directions are normalized to
    //    the upper half-plane, so opposite directions of the same road land in one cluster.
    const cells = new Map();
    const emit = (aLatE5, aLngE5, bLatE5, bLngE5) => {
        if(aLatE5 === bLatE5 && aLngE5 === bLngE5) return;
        const cell = cellKeyOfE5(
            Math.round((aLatE5 + bLatE5) / 2),
            Math.round((aLngE5 + bLngE5) / 2),
            gridFactor,
        );
        let entry = cells.get(cell);
        if(!entry) {
            const latIndex = gridFactor === 1
                ? Math.floor(cell / LNG_CELL_COUNT)
                : Math.floor(cell / 1_000_000);
            entry = {
                cos: Math.cos((latIndex * CELL_SIZE * gridFactor +
                    CELL_SIZE * gridFactor / 2 - LAT_OFFSET) / 100_000 * Math.PI / 180),
                pieces: [],
            };
            cells.set(cell, entry);
        }
        let ax = aLngE5 * entry.cos, ay = aLatE5, bx = bLngE5 * entry.cos, by = bLatE5;
        let ux = bx - ax, uy = by - ay;
        if(uy < 0 || (uy === 0 && ux < 0)) {
            ux = -ux;
            uy = -uy;
            const swapX = ax, swapY = ay;
            ax = bx; ay = by; bx = swapX; by = swapY;
        }
        const length = Math.hypot(ux, uy);
        entry.pieces.push({ax, ay, bx, by, ux: ux / length, uy: uy / length, angle: Math.atan2(ux, uy)});
    };
    for(const line of Array.isArray(lines) ? lines : []) {
        if(!Array.isArray(line)) continue;
        for(let i = 1; i < line.length; i++) {
            const [aLat, aLng] = line[i - 1], [bLat, bLng] = line[i];
            if(![aLat, aLng, bLat, bLng].every(Number.isFinite)) continue;
            const aLatE5 = Math.round(aLat * 100_000), aLngE5 = Math.round(aLng * 100_000);
            const bLatE5 = Math.round(bLat * 100_000), bLngE5 = Math.round(bLng * 100_000);
            if(aLatE5 === bLatE5 && aLngE5 === bLngE5) continue;
            rasterChord(aLatE5, aLngE5, bLatE5, bLngE5, emit, gridFactor);
        }
    }
    // 2. + 3. Per-cell similarity clusters, each collapsing into one consensus edge.
    const edges = [];
    for(const [cell, {cos, pieces}] of cells) {
        pieces.sort((a, b) => a.angle - b.angle);
        const used = new Array(pieces.length).fill(false);
        for(let i = 0; i < pieces.length; i++) {
            if(used[i]) continue;
            const seed = pieces[i];
            used[i] = true;
            const members = [seed];
            for(let j = i + 1; j < pieces.length && pieces[j].angle - seed.angle <= MERGE_ANGLE; j++) {
                if(used[j]) continue;
                const piece = pieces[j];
                // Lateral distance of the piece's midpoint from the seed's line.
                const midX = (piece.ax + piece.bx) / 2 - (seed.ax + seed.bx) / 2;
                const midY = (piece.ay + piece.by) / 2 - (seed.ay + seed.by) / 2;
                if(Math.abs(midX * seed.uy - midY * seed.ux) >
                    MERGE_LATERAL * gridFactor) continue;
                used[j] = true;
                members.push(piece);
            }
            // Consensus: mean direction through the averaged endpoints, spanning the samples.
            let dx = 0, dy = 0, cx = 0, cy = 0;
            for(const member of members) {
                dx += member.ux;
                dy += member.uy;
                cx += member.ax + member.bx;
                cy += member.ay + member.by;
            }
            const length = Math.hypot(dx, dy) || 1;
            dx /= length;
            dy /= length;
            cx /= members.length * 2;
            cy /= members.length * 2;
            let tMin = Infinity, tMax = -Infinity;
            for(const member of members) {
                for(const [px, py] of [[member.ax, member.ay], [member.bx, member.by]]) {
                    const t = (px - cx) * dx + (py - cy) * dy;
                    if(t < tMin) tMin = t;
                    if(t > tMax) tMax = t;
                }
            }
            const count = heatCounts?.get?.(cell) ?? 0;
            edges.push({
                ax: cx + dx * tMin, ay: cy + dy * tMin,
                bx: cx + dx * tMax, by: cy + dy * tMax,
                dx, dy, cos, cell,
                bucket: Math.max(0, Math.min(steps, Math.round(heatScale(count, heatMax) * steps))),
            });
        }
    }
    if(!edges.length) return [];
    // 4. Chain edges whose endpoints meet with matching direction: the nearest joint wins,
    //    each endpoint links at most once, and a joint may not run backwards along the road
    //    (that is what keeps the two carriageways of a dual carriageway from zig-zagging).
    const edgesByCell = new Map();
    edges.forEach((edge, index) => {
        const list = edgesByCell.get(edge.cell) ?? [];
        list.push(index);
        edgesByCell.set(edge.cell, list);
    });
    const angleBetween = (a, b) =>
        Math.acos(Math.max(0, Math.min(1, Math.abs(a.dx * b.dx + a.dy * b.dy))));
    const links = [];
    for(let i = 0; i < edges.length; i++) {
        const edge = edges[i];
        const cellColumnCount = gridFactor === 1 ? LNG_CELL_COUNT : 1_000_000;
        const latIndex = Math.floor(edge.cell / cellColumnCount);
        const lngIndex = edge.cell % cellColumnCount;
        for(let dLat = -1; dLat <= 1; dLat++) for(let dLng = -1; dLng <= 1; dLng++) {
            const neighbor = edgesByCell.get((latIndex + dLat) * cellColumnCount + lngIndex + dLng);
            if(!neighbor) continue;
            for(const j of neighbor) {
                if(j <= i) continue;
                if(angleBetween(edge, edges[j]) > CHAIN_ANGLE) continue;
                for(const ei of [0, 1]) for(const ej of [0, 1]) {
                    const ex = ei ? edge.bx : edge.ax, ey = ei ? edge.by : edge.ay;
                    const jx = ej ? edges[j].bx : edges[j].ax, jy = ej ? edges[j].by : edges[j].ay;
                    const gapX = jx - ex, gapY = jy - ey;
                    if(Math.hypot(gapX, gapY) > CHAIN_GAP * gridFactor) continue;
                    // The joint must not run backwards along either edge's direction.
                    if(gapX * edge.dx + gapY * edge.dy < -MERGE_LATERAL * gridFactor) continue;
                    if(-gapX * edges[j].dx - gapY * edges[j].dy < -MERGE_LATERAL * gridFactor) continue;
                    links.push({gap: Math.hypot(gapX, gapY), i, j, ei, ej});
                }
            }
        }
    }
    links.sort((a, b) => a.gap - b.gap || a.i - b.i || a.j - b.j || a.ei - b.ei || a.ej - b.ej);
    const linkOf = edges.map(() => [null, null]); // per edge: the link at its a-end and b-end
    for(const link of links) {
        if(linkOf[link.i][link.ei] || linkOf[link.j][link.ej]) continue;
        linkOf[link.i][link.ei] = {j: link.j, end: link.ej};
        linkOf[link.j][link.ej] = {j: link.i, end: link.ei};
    }
    // Walk the links into ordered chains, splitting runs wherever the heat bucket changes.
    const visited = new Array(edges.length).fill(false);
    const groups = new Map();
    const toDegrees = (x, y, cos) => [y / 100_000, x / (cos * 100_000)];
    for(let i = 0; i < edges.length; i++) {
        if(visited[i]) continue;
        // Follow the chain backwards to its first edge (stop at a free end, a visited edge or
        // a closed loop).
        let first = i, firstEntry = 0;
        for(let guard = 0; guard <= edges.length; guard++) {
            const link = linkOf[first][firstEntry];
            if(!link || visited[link.j] || link.j === i) break;
            first = link.j;
            firstEntry = 1 - link.end;
        }
        let current = first, entry = firstEntry;
        let run = null;
        let joint = null; // midpoint shared with the previous edge of the same run
        while(current != null && !visited[current]) {
            visited[current] = true;
            const edge = edges[current];
            const exit = 1 - entry;
            const start = toDegrees(entry ? edge.bx : edge.ax, entry ? edge.by : edge.ay, edge.cos);
            const end = toDegrees(exit ? edge.bx : edge.ax, exit ? edge.by : edge.ay, edge.cos);
            const start0 = joint == null ? start : joint;
            if(!run || run.bucket !== edge.bucket) {
                if(run) {
                    run.points.push(start0);
                    addRun(groups, run);
                }
                run = {bucket: edge.bucket, points: [start0]};
            }
            run.points.push(end);
            const link = linkOf[current][exit];
            if(!link || visited[link.j]) break;
            const next = edges[link.j];
            const nextStart = toDegrees(link.end ? next.bx : next.ax, link.end ? next.by : next.ay, next.cos);
            joint = [(end[0] + nextStart[0]) / 2, (end[1] + nextStart[1]) / 2];
            current = link.j;
            entry = link.end; // the chain enters the next edge through the linked end
        }
        if(run) addRun(groups, run);
    }
    return [...groups.entries()].sort((a, b) => a[0] - b[0])
        .map(([bucket, paths]) => ({t: bucket / steps, paths}));
}

/** Append one chain run, in degrees, to its heat-bucket group. */
function addRun(groups, run) {
    const paths = groups.get(run.bucket) ?? [];
    paths.push(run.points);
    groups.set(run.bucket, paths);
}

/**
 * Project the merged, chained heat edges into an SVG viewBox, the line counterpart of
 * heatmapView: an equirectangular projection scaled to fit, x scaled by cos(meanLat). Every
 * heat group becomes one multi-subpath path, one subpath per chained road run. Returns
 * {paths: [{d, t}], max, width, height}.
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
        const d = group.paths.map(chain => chain.map((point, index) => {
            const [x, y] = project(point);
            return `${index === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
        }).join('')).join('');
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
