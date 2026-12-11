/*
 * Heatmap cell aggregation/projection, the fine-grained track lines and the milestones timeline.
 */

import { aggregateBlocks, aggregateCells, blockBounds, blockFactor, cellBounds, cellCenter,
    cellPixelSize, decodeRouteLine, encodeRouteLine, heatmapLineFactor, heatmapLinesView,
    heatmapView, mergedHeatEdges, simplifyRouteLine, summarizeCells } from '../../src/analysis/heatmap.js';
import { milestones } from '../../src/analysis/milestones.js';
import { cellsFor } from '../../src/activity/route-signature.js';

test('aggregateCells counts visits per cell across signatures', () => {
    const counts = aggregateCells([{cells: [1, 2, 3]}, {cells: [2, 3, 4]}, {cells: null}, {}]);
    expect(Object.fromEntries(counts)).toEqual({1: 1, 2: 2, 3: 2, 4: 1});
    expect(aggregateCells(null).size).toBe(0);
});

test('cellCenter inverts the grid key to degrees', () => {
    const route = [[52.37, 4.89], [52.38, 4.90]];
    const cell = cellsFor(route)[0];
    const [lat, lng] = cellCenter(cell);
    expect(lat).toBeCloseTo(52.37, 2);
    expect(lng).toBeCloseTo(4.89, 2);
});

test('heatmapView projects cells into rects scaled by visit count', () => {
    const cells = aggregateCells([{cells: cellsFor([[52.37, 4.89], [52.38, 4.90]])},
        {cells: cellsFor([[52.37, 4.89], [52.375, 4.895]])}]);
    const view = heatmapView(cells, 320, 220);
    expect(view.rects.length).toBe(cells.size);
    expect(view.max).toBe(2);
    for(const r of view.rects) {
        expect(r.x).toBeGreaterThanOrEqual(0);
        expect(r.y).toBeGreaterThanOrEqual(0);
        expect(r.size).toBeGreaterThan(0);
    }
    expect(heatmapView(new Map())).toEqual({rects: [], max: 0, width: 320, height: 220});
});

test('cellPixelSize measures one cell on screen and blockFactor keeps blocks visible', () => {
    // A Web Mercator zoom level fits 360° into 256·2^z pixels: one 0.001° cell is 11.65px at zoom 14.
    expect(cellPixelSize(14)).toBeCloseTo(11.65, 2);
    expect(cellPixelSize(13)).toBeCloseTo(5.83, 2);
    expect(cellPixelSize('13')).toBe(0);
    // Street-level zoom keeps the native cells; zooming out doubles the merging factor.
    expect(blockFactor(14)).toBe(1);
    expect(blockFactor(13)).toBe(1);          // 5.83px cells stay native above the 4px minimum
    expect(blockFactor(12)).toBe(2);          // 2.91px cells need 2-cell blocks
    expect(blockFactor(8)).toBe(32);          // 0.18px cells need 32-cell blocks
    expect(blockFactor(Number.NaN)).toBe(1);  // a broken zoom never merges or loops
    let previous = 1;
    for(let zoom = 19; zoom >= 2; zoom -= 1) {
        const factor = blockFactor(zoom);
        expect(Number.isInteger(factor) && factor > 0 && (factor & (factor - 1)) === 0).toBe(true);
        expect(factor).toBeGreaterThanOrEqual(previous); // zooming out never un-merges blocks
        previous = factor;
    }
});

test('heatmapLineFactor only coarsens the consensus grid at close zoom tiers', () => {
    expect(heatmapLineFactor(12)).toBe(1);
    expect(heatmapLineFactor(13)).toBe(4);
    expect(heatmapLineFactor(14.5)).toBe(4);
    expect(heatmapLineFactor(15)).toBe(8);
    expect(heatmapLineFactor(16.5)).toBe(8);
    expect(heatmapLineFactor(17)).toBe(16);
    expect(heatmapLineFactor(NaN)).toBe(1);
});

test('aggregateBlocks merges aligned blocks, sums visits and round-trips through blockBounds', () => {
    const counts = aggregateCells([
        {cells: cellsFor([[52.37, 4.89], [52.38, 4.90]])},
        {cells: cellsFor([[52.37, 4.89], [52.375, 4.895]])},
    ]);
    const visits = [...counts.values()].reduce((a, b) => a + b, 0);
    const blocks = aggregateBlocks(counts, 4);
    // Merging never invents or loses traffic.
    expect([...blocks.values()].reduce((a, b) => a + b, 0)).toBe(visits);
    for(const [key, count] of blocks) {
        const [[south, west], [north, east]] = blockBounds(key, 4);
        expect(north - south).toBeCloseTo(0.004, 6); // a 4x4 block spans 0.004°
        expect(east - west).toBeCloseTo(0.004, 6);
        expect(count).toBeGreaterThan(0);
        // Every merged cell's center lies inside its block: no traffic drifts between blocks.
        expect([...counts].some(([cell, visitsInCell]) => {
            const [lat, lng] = cellCenter(cell);
            return lat >= south && lat < north && lng >= west && lng < east && visitsInCell > 0;
        })).toBe(true);
    }
    // Factor 1 re-keys the cells but keeps the exact per-cell bounds and counts.
    const native = aggregateBlocks(counts, 1);
    expect(native.size).toBe(counts.size);
    const cellBoundList = [...counts.keys()].map(cell => cellBounds(cell));
    for(const [key] of native) {
        expect(cellBoundList).toContainEqual(blockBounds(key, 1));
    }
    // Malformed input never produces blocks: non-integer cells and non-positive counts drop out.
    const filtered = aggregateBlocks(new Map([['x', 1], [5, 0], [7, 2]]), 4);
    expect(filtered.size).toBe(1);
    expect([...filtered.values()]).toEqual([2]);
    expect(aggregateBlocks(counts, 0).size).toBe(0);
    expect(aggregateBlocks(null, 4).size).toBe(0);
});

test('cellBounds returns the cell\'s [[south, west], [north, east]] in degrees', () => {
    const route = [[52.37, 4.89], [52.38, 4.90]];
    const cell = cellsFor(route)[0];
    const [[south, west], [north, east]] = cellBounds(cell);
    expect(north - south).toBeCloseTo(0.001, 6);
    expect(east - west).toBeCloseTo(0.001, 6);
    expect(south).toBeLessThanOrEqual(52.37);
    expect(north).toBeGreaterThan(52.37);
    expect(west).toBeLessThanOrEqual(4.89);
    expect(east).toBeGreaterThan(4.89);
    // cellCenter is the south-west corner of the same cell
    expect(cellCenter(cell)).toEqual([south, west]);
});

test('summarizeCells counts covered cells, total visits and the max', () => {
    const counts = aggregateCells([{cells: [1, 2, 3]}, {cells: [2, 3]}, {cells: [3]}]);
    expect(summarizeCells(counts)).toEqual({cells: 3, visits: 6, max: 3});
    expect(summarizeCells(new Map())).toEqual({cells: 0, visits: 0, max: 0});
    expect(summarizeCells(new Map([[1, 0], [2, -1], [3, 2]]))).toEqual({cells: 1, visits: 2, max: 2});
    expect(summarizeCells(null)).toEqual({cells: 0, visits: 0, max: 0});
});

test('simplifyRouteLine drops invalid points, caps the count, keeps the finish and quantizes to E5', () => {
    const route = Array.from({length: 500}, (_, i) => [(5_237_000 + i * 10) / 100_000, (489_000 + i * 10) / 100_000]);
    const line = simplifyRouteLine(route, 50);
    expect(line.length).toBeLessThanOrEqual(51); // stride keeps the count under the cap...
    expect(line.at(-1)).toEqual([5_241_990 / 100_000, 493_990 / 100_000]); // ...and the finish
    for(const [lat, lng] of line) {
        expect(Math.round(lat * 100_000) / 100_000).toBe(lat); // E5-exact
        expect(Math.round(lng * 100_000) / 100_000).toBe(lng);
    }
    // Invalid points never enter the line; duplicated vertices collapse.
    expect(simplifyRouteLine([[52.37, 4.89], [NaN, 4.9], [52.37, 4.89], [52.38, 4.9], [91, 0]]))
        .toEqual([[52.37, 4.89], [52.38, 4.9]]);
    expect(simplifyRouteLine([[52.37, 4.89]])).toEqual([]); // a single point is no route
    expect(simplifyRouteLine(null)).toEqual([]);
    const longRoute = Array.from({length: 5000}, (_, i) => [52.37 + i * 0.00001, 4.89 + i * 0.00001]);
    expect(simplifyRouteLine(longRoute, 50).length).toBeLessThanOrEqual(51);
});

test('simplifyRouteLine removes GPS spikes and straight-line jitter', () => {
    const closeSpike = simplifyRouteLine([
        [52.3700, 4.8900],
        [52.3750, 4.8950],
        [52.3701, 4.8901],
    ]);
    expect(closeSpike).not.toContainEqual([52.375, 4.895]);

    const spike = simplifyRouteLine([
        [52.3700, 4.8900],
        [52.5000, 4.5000],
        [52.3701, 4.8901],
        [52.3702, 4.8902],
    ]);
    expect(spike).not.toContainEqual([52.5, 4.5]);
    expect(spike[0]).toEqual([52.37, 4.89]);
    expect(spike.at(-1)[0]).toBeGreaterThan(52.37);
    expect(spike.at(-1)[1]).toBeGreaterThan(4.89);

    const jitter = simplifyRouteLine(Array.from({length: 21}, (_, i) => [
        52.37 + i * 0.0001 + (i % 2 ? 0.000025 : -0.000025),
        4.89 + i * 0.0001,
    ]));
    expect(jitter.length).toBeLessThan(21);
    expect(jitter[0]).toEqual([52.36998, 4.89]);
    expect(jitter.at(-1)).toEqual([52.37198, 4.892]);

    const turn = simplifyRouteLine([
        [52.37, 4.89],
        [52.375, 4.895],
        [52.38, 4.89],
    ]);
    expect(turn).toEqual([[52.37, 4.89], [52.375, 4.895], [52.38, 4.89]]);
});

test('simplifyRouteLine keeps the real route segment and drops disjoint GPS jumps', () => {
    const line = simplifyRouteLine([
        [52.3700, 4.8900],
        [52.3750, 4.8950],
        [52.3800, 4.9000],
        [35.0000, -5.0000],
        [34.9995, -5.0005],
        [34.9990, -5.0010],
        [0, 0],
    ]);
    expect(line.every(([lat]) => lat > 40)).toBe(true);
    expect(line.at(-1)).toEqual([52.38, 4.9]);
});

test('encodeRouteLine and decodeRouteLine round-trip the delta encoding and reject malformed input', () => {
    const line = simplifyRouteLine([[52.37, 4.89], [52.375, 4.895], [52.38, 4.90]]);
    expect(decodeRouteLine(encodeRouteLine(line))).toEqual(line);
    // The stored form is flat ints with small deltas after the absolute first point.
    const flat = encodeRouteLine(line);
    expect(flat.every(Number.isInteger)).toBe(true);
    expect(flat[0]).toBe(5_237_000);
    expect(flat.slice(2).every(delta => Math.abs(delta) < 2000)).toBe(true);
    expect(encodeRouteLine([[52.37, 4.89]])).toBeNull(); // a single point cannot encode
    expect(encodeRouteLine([[52.37, NaN]])).toBeNull();
    expect(encodeRouteLine(null)).toBeNull();
    expect(decodeRouteLine([1, 2, 3])).toBeNull(); // odd length
    expect(decodeRouteLine([1.5, 2])).toBeNull();   // non-integer
    expect(decodeRouteLine([9_200_000, 0])).toBeNull(); // outside the grid
    expect(decodeRouteLine(null)).toBeNull();
});

// Deterministic fixtures inside one known grid cell: `west` is the cell containing (52.37, 4.89)
// and (south, westCorner) its south-west corner, so every constructed midpoint lands inside a
// chosen cell without depending on the densified route cells.
const cellFixtures = () => {
    const west = cellsFor([[52.37, 4.89]])[0];
    const [south, westCorner] = cellCenter(west);
    const lat = south + 0.0005, lng = westCorner + 0.0005; // the west cell's center
    return {
        west,
        east: west + 1,
        south,
        westCorner,
        lat,
        lng,
        // one horizontal segment through the west cell's center, pointing east
        horizontal: (atLat = lat) => [[atLat, lng - 0.0001], [atLat, lng + 0.0001]],
        // one vertical segment through the same cell's center, pointing north
        vertical: [[lat - 0.0001, lng], [lat + 0.0001, lng]],
        // a road piece inside the west cell, then a continuation piece inside the east cell
        westPiece: [[lat, westCorner + 0.0002], [lat, westCorner + 0.0008]],
        eastPiece: (atLat = lat + 0.0002) => [[atLat, westCorner + 0.0012], [atLat, westCorner + 0.0018]],
    };
};

test('mergedHeatEdges collapses the same road across routes and directions into one consensus edge', () => {
    const {west, south, westCorner, lat, lng, horizontal} = cellFixtures();
    const counts = new Map([[west, 2]]);
    // Two rides down the same road — one offset ~22 m in latitude, one reversed.
    const groups = mergedHeatEdges([horizontal(), horizontal(lat + 0.0002).reverse()], counts, 2);
    expect(groups).toHaveLength(1); // one heat group...
    expect(groups[0].t).toBe(1); // ...at full heat (both rides visited the cell)
    expect(groups[0].paths).toHaveLength(1); // ...with one merged line, not two parallel strokes
    const [start, end] = groups[0].paths[0];
    // The consensus line is the average of both traces, a single crisp line down the middle.
    expect(start[0]).toBeCloseTo(lat + 0.0001, 10);
    expect(end[0]).toBeCloseTo(lat + 0.0001, 10);
    expect(start[1]).toBeCloseTo(lng - 0.0001, 10);
    expect(end[1]).toBeCloseTo(lng + 0.0001, 10);
    expect(south).toBeLessThan(start[0]);
    expect(westCorner).toBeLessThan(start[1]);
});

test('mergedHeatEdges keeps roads that cross one cell as separate lines', () => {
    const {west, horizontal, vertical} = cellFixtures();
    const groups = mergedHeatEdges([horizontal(), vertical], new Map([[west, 10]]), 10);
    expect(groups).toHaveLength(1);
    expect(groups[0].paths).toHaveLength(2); // east and north bearings never merge
    expect(groups[0].t).toBe(1);
});

test('mergedHeatEdges merges GPS traces offset by a wider lateral tolerance', () => {
    const {west, horizontal, lat, lng} = cellFixtures();
    const offsetTrace = [[lat + 0.00035, lng - 0.0001], [lat + 0.00035, lng + 0.0001]];
    const groups = mergedHeatEdges([horizontal(), offsetTrace], new Map([[west, 2]]), 2);
    expect(groups).toHaveLength(1);
    expect(groups[0].paths).toHaveLength(1); // nearby parallel GPS noise becomes one consensus road
});

test('mergedHeatEdges uses larger close-up cells to collapse parallel GPS traces', () => {
    const {west} = cellFixtures();
    const [block] = aggregateBlocks(new Map([[west, 1]]), 4).keys();
    const [[south, westCorner], [north, east]] = blockBounds(block, 4);
    const lat = (south + north) / 2, lng = (westCorner + east) / 2;
    const lower = [[lat - 0.0006, lng - 0.0003], [lat - 0.0006, lng + 0.0003]];
    const upper = [[lat + 0.0006, lng - 0.0003], [lat + 0.0006, lng + 0.0003]];
    const counts = new Map();
    for(const line of [lower, upper]) {
        for(const cell of cellsFor(line)) counts.set(cell, 1);
    }
    const native = mergedHeatEdges([lower, upper], counts, 1);
    const coarse = mergedHeatEdges([lower, upper], counts, 1, 16, 4);
    expect(native.reduce((total, group) => total + group.paths.length, 0)).toBeGreaterThan(1);
    expect(coarse.reduce((total, group) => total + group.paths.length, 0)).toBe(1);

    const farLower = [[lat - 0.0011, lng - 0.0003], [lat - 0.0011, lng + 0.0003]];
    const farUpper = [[lat + 0.0011, lng - 0.0003], [lat + 0.0011, lng + 0.0003]];
    const separated = mergedHeatEdges([farLower, farUpper], counts, 1, 16, 4);
    expect(separated.reduce((total, group) => total + group.paths.length, 0)).toBe(2);
});

test('mergedHeatEdges chains the consensus edges of adjacent cells into one continuous line', () => {
    const {west, east, westPiece, eastPiece, lat} = cellFixtures();
    const counts = new Map([[west, 1], [east, 1]]);
    const groups = mergedHeatEdges([westPiece, eastPiece()], counts, 1);
    expect(groups).toHaveLength(1); // same heat on both cells: one group...
    expect(groups[0].paths).toHaveLength(1); // ...with one chained line bridging the cell boundary
    const path = groups[0].paths[0];
    expect(path).toHaveLength(3); // west end, west joint, east end — one unbroken polyline
    // The line is continuous and monotonic: no dash where the cells meet.
    for(const point of path) for(const value of point) expect(Number.isFinite(value)).toBe(true);
    expect(path[0][0]).toBeCloseTo(lat, 10);
    expect(path[1][0]).toBeCloseTo(lat, 10); // the west edge ends inside its own cell
    expect(path[2][0]).toBeCloseTo(lat + 0.0002, 10); // the east edge reaches its finish
    expect(path[0][1]).toBeLessThan(path[1][1]);
    expect(path[1][1]).toBeLessThan(path[2][1]);
});

test('mergedHeatEdges splits a chained line into heat runs where the traffic changes', () => {
    const {west, east, westPiece, eastPiece} = cellFixtures();
    const counts = new Map([[west, 1], [east, 10]]);
    const groups = mergedHeatEdges([westPiece, eastPiece()], counts, 10);
    expect(groups).toHaveLength(2);
    expect(groups[0].t).toBeLessThan(1); // the once-ridden western cell lands below the top
    expect(groups.at(-1).t).toBe(1); // the ten-times eastern cell reaches the top of the ramp
    // The runs share the joint, so the color changes without a gap in the line.
    const coldRun = groups[0].paths[0], hotRun = groups.at(-1).paths[0];
    expect(coldRun.at(-1)[0]).toBeCloseTo(hotRun[0][0], 10);
    expect(coldRun.at(-1)[1]).toBeCloseTo(hotRun[0][1], 10);
    // Missing counts map to the cold end.
    const cold = mergedHeatEdges([westPiece], new Map(), 10);
    expect(cold).toHaveLength(1);
    expect(cold[0].t).toBe(0);
});

test('mergedHeatEdges rasterizes a long chord so every cell along the road is covered', () => {
    const route = [[[52.37, 4.89], [52.375, 4.895]]]; // one chord crossing several cells
    const groups = mergedHeatEdges(route, new Map(), 10);
    expect(groups).toHaveLength(1); // cold counts: a single heat group
    expect(groups[0].paths).toHaveLength(1); // ...chained into one unbroken line
    const path = groups[0].paths[0];
    expect(path.length).toBeGreaterThanOrEqual(5); // one vertex per crossed cell, not one dash
    expect(path[0]).toEqual([52.37, 4.89]);
    expect(path.at(-1)[0]).toBeCloseTo(52.375, 10);
    expect(path.at(-1)[1]).toBeCloseTo(4.895, 10);
    // The chained vertices walk the road without turning back: no dashes.
    for(let i = 1; i < path.length; i++) {
        expect(path[i][0]).toBeGreaterThan(path[i - 1][0]);
        expect(path[i][1]).toBeGreaterThan(path[i - 1][1]);
    }
});

test('mergedHeatEdges skips malformed vertices and zero-length segments', () => {
    const {horizontal} = cellFixtures();
    expect(mergedHeatEdges([], new Map(), 10)).toEqual([]);
    expect(mergedHeatEdges(null, new Map(), 10)).toEqual([]);
    expect(mergedHeatEdges([[[52.37, 4.89], [52.37, 4.89]]], new Map(), 10)).toEqual([]); // no direction
    expect(mergedHeatEdges([[[NaN, 4.89], [52.38, 4.90]]], new Map(), 10)).toEqual([]);
});

test('mergedHeatEdges walks a chain backwards to its first edge', () => {
    const {west, east, westPiece, eastPiece} = cellFixtures();
    const counts = new Map([[west, 1], [east, 1]]);
    // The pieces arrive east-first; the chain walk must still render one west-to-east line.
    const groups = mergedHeatEdges([eastPiece(), westPiece], counts, 1);
    expect(groups).toHaveLength(1);
    expect(groups[0].paths).toHaveLength(1);
    const path = groups[0].paths[0];
    expect(path).toHaveLength(3);
    expect(path[0][1]).toBeLessThan(path[1][1]);
    expect(path[1][1]).toBeLessThan(path[2][1]);
});

test('mergedHeatEdges degrades a hostile globe-spanning chord to one piece', () => {
    const groups = mergedHeatEdges([[[50, 4.9], [-50, 4.9]]], new Map(), 10);
    // A 100-degree chord crosses more cells than the raster cap: one piece, no explosion.
    // Directions normalize to the upper half-plane, so the line runs south-to-north.
    expect(groups).toHaveLength(1);
    expect(groups[0].paths).toHaveLength(1);
    expect(groups[0].paths[0]).toHaveLength(2);
    expect(groups[0].paths[0][0]).toEqual([-50, 4.9]);
    expect(groups[0].paths[0][1]).toEqual([50, 4.9]);
});

test('heatmapLinesView projects chained heat runs into SVG subpaths', () => {
    const {west, east, westPiece, eastPiece} = cellFixtures();
    const view = heatmapLinesView([westPiece, eastPiece()],
        new Map([[west, 4], [east, 4]]), 4, 320, 220);
    expect(view.max).toBe(4);
    expect(view.paths).toHaveLength(1); // one heat group...
    expect(view.paths[0].d).toMatch(/^M[\d.]+,[\d.]+(L[\d.]+,[\d.]+)+$/); // ...one continuous subpath
    for(const pair of view.paths[0].d.matchAll(/[\d.]+,[\d.]+/g)) {
        const [x, y] = pair[0].split(',').map(Number);
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(320);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(220);
    }
    expect(heatmapLinesView([], new Map(), 4)).toEqual({paths: [], max: 0, width: 320, height: 220});
    expect(heatmapLinesView([[[NaN, NaN]]], new Map(), 4).paths).toEqual([]);
});

const rides = [
    {id: 'a', day: '2026-01-01', duration: 3600, distance: 60_000, elevation: 500},
    {id: 'b', day: '2026-01-02', duration: 7200, distance: 50_000, elevation: 600},
    {id: 'c', day: '2026-01-03', duration: 1800, distance: 10_000, elevation: 100},
];

test('milestones reports distance/count thresholds with the day they were crossed', () => {
    const list = milestones(rides, {eddingtonNumber: 2});
    const distance100 = list.find(m => m.id === 'distance-100');
    expect(distance100).toMatchObject({display: '100 km', date: '2026-01-02'}); // 60 + 50 km
    const count1 = list.find(m => m.id === 'count-1');
    expect(count1.date).toBe('2026-01-01');
    expect(list.some(m => m.id === 'count-10')).toBe(false); // only 3 sessions
    const longest = list.find(m => m.id === 'longest-ride');
    expect(longest).toMatchObject({display: '60 km', date: '2026-01-01'});
    expect(list.find(m => m.id === 'eddington').display).toBe('E2');
    // dated milestones are sorted newest first (the Eddington entry has no date)
    const dated = list.filter(m => m.date);
    expect(dated[0].date >= dated[dated.length - 1].date).toBe(true);
});

test('milestones attaches a fun comparison only to the top distance milestone', () => {
    const big = Array.from({length: 12}, (_, i) =>
        ({id: `r${i}`, day: `2026-02-${String(i + 1).padStart(2, '0')}`, duration: 3600, distance: 10_000_000}));
    const list = milestones(big, {});
    const top = list.find(m => m.id === 'distance-100000');
    expect(top.comparison).toBe(`${Math.floor(12 * 10_000_000 / 42_195)} × a marathon`);
    const mid = list.find(m => m.id === 'distance-1000');
    expect(mid.comparison).toBeUndefined();
    expect(milestones([], {})).toEqual([]);
});
