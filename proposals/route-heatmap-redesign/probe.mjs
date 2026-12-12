// Re-runnable proposal probe:
//   node proposals/route-heatmap-redesign/probe.mjs

import { performance } from 'node:perf_hooks';
import {
    aggregateCells,
    aggregateBlocks,
    heatmapLineFactor,
    mergedHeatEdges,
    simplifyRouteLine,
    MAX_ROUTE_LINE_POINTS,
} from '../../src/analysis/heatmap.js';
import { signatureFor } from '../../src/activity/route-signature.js';

const rng = (seed => () => {
    seed |= 0;
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
})(42);

const metersToLongitude = meters =>
    meters / (111320 * Math.cos(52.35 * Math.PI / 180));
const metersToLatitude = meters => meters / 111320;

function syntheticRoad(rideIndex, pointCount) {
    const points = [];
    const roadIndex = rideIndex % 8;
    const latBase = 52.35 + roadIndex * 0.012;
    const lonBase = 4.82;
    const jitterLat = meters => (rng() + rng() + rng() - 1.5) * metersToLatitude(meters);
    const jitterLon = meters => (rng() + rng() + rng() - 1.5) *
        metersToLongitude(meters);

    for(let index = 0; index < pointCount; index++) {
        const fraction = index / Math.max(1, pointCount - 1);
        const distance = fraction * 9000;
        const curve = Math.sin(fraction * Math.PI * 2) * 0.0018 +
            Math.sin(fraction * Math.PI * 6) * 0.0004;
        points.push([
            latBase + distance * 0.000003 + curve + jitterLat(rideIndex % 3 === 0 ? 25 : 8),
            lonBase + distance * metersToLongitude(1) + jitterLon(rideIndex % 3 === 0 ? 25 : 8),
        ]);
    }
    return points;
}

function summarizeEdges(groups) {
    let paths = 0;
    let vertices = 0;
    for(const group of groups) {
        for(const path of group.paths) {
            paths++;
            vertices += path.length;
        }
    }
    return {groups: groups.length, paths, vertices};
}

const rideCounts = [100, 1000, 10000];
const pointCounts = [100, 1000, 10000];
console.log('Route heatmap redesign probe');
console.log('Synthetic data only: no application data or network requests.');

for(const pointCount of pointCounts) {
    const lines = [];
    const signatures = [];
    const started = performance.now();
    for(let rideIndex = 0; rideIndex < Math.min(120, Math.ceil(rideCounts[0] * pointCount / 100)); rideIndex++) {
        const route = syntheticRoad(rideIndex, pointCount);
        const line = simplifyRouteLine(route, MAX_ROUTE_LINE_POINTS);
        lines.push(line);
        const cells = signatureFor(route).cells;
        if(cells.length) signatures.push({cells});
    }
    const elapsed = performance.now() - started;
    const counts = aggregateCells(signatures);
    const max = Math.max(0, ...counts.values());
    const edgeGroups = [];
    for(const zoom of [12, 13, 15, 17]) {
        const factor = heatmapLineFactor(zoom);
        const groups = mergedHeatEdges(lines, counts, max, 16, factor);
        edgeGroups.push({zoom, factor, ...summarizeEdges(groups)});
    }
    console.log(JSON.stringify({
        routePointCount: pointCount,
        syntheticRides: lines.length,
        simplifiedPointCount: lines.reduce((sum, line) => sum + line.length, 0),
        nativeCells: counts.size,
        elapsedMilliseconds: Math.round(elapsed),
        zooms: edgeGroups,
    }));
}

const fullBudgetRoute = Array.from({length: 60_001}, (_, index) => {
    const fraction = index / 60_000;
    return [
        52.35 + fraction * 0.025 + Math.sin(fraction * 24) * 0.0003,
        4.82 + fraction * 0.018 + Math.cos(fraction * 18) * 0.00025,
    ];
});
const fullBudgetLine = simplifyRouteLine(fullBudgetRoute, MAX_ROUTE_LINE_POINTS);
console.log(JSON.stringify({
    budgetProbe: '60,001 source points',
    simplifiedPointCount: fullBudgetLine.length,
    maxRouteLinePoints: MAX_ROUTE_LINE_POINTS,
    withinBudget: fullBudgetLine.length <= MAX_ROUTE_LINE_POINTS,
}));

const repeatedRoute = syntheticRoad(0, 300);
const signatures = [];
for(let rideIndex = 0; rideIndex < 40; rideIndex++) {
    const route = syntheticRoad(rideIndex, 300);
    signatures.push({cells: signatureFor(route).cells});
}
const counts = aggregateCells(signatures);
console.log(JSON.stringify({
    repeatedRoad: {
        rides: 40,
        nativeCells: counts.size,
        coarseFactor4: aggregateBlocks(counts, 4).size,
        coarseFactor8: aggregateBlocks(counts, 8).size,
        coarseFactor16: aggregateBlocks(counts, 16).size,
    },
    repeatedRoutePreview: repeatedRoute.length,
}));
