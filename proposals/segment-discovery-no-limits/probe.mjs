// Probe for proposals/segment-discovery-no-limits/README.md
// Re-runnable from the repo root:  node proposals/segment-discovery-no-limits/probe.mjs
//
// Simulates the reported history shape (~330 rides, a handful of heavily repeated roads plus
// one-off routes) and measures, after the work budgets were removed:
//   1. the full unbounded discoverSegments() run (candidates, wall time);
//   2. the matching demand: seed keys and corridor walks with star pairing + covered-range
//      memo (mirrored from src/analysis/segment-discovery.js), so the old-phone cost of
//      matching the whole history stays visible;
//   3. the resident memory of prepared routes, per ride and for the whole history.
//
// The demand counter mirrors pairingSteps() (star pairing, seedsCompatible, covered memo) and
// a minimal corridor walk; it is an estimate of the real walk count, not a reimplementation
// of candidate building.

import { discoverSegments, prepareRouteForDiscovery, DISCOVERY_LIMITS }
    from '../../src/analysis/segment-discovery.js';

// Deterministic PRNG (mulberry32) so the probe is re-runnable with identical numbers.
const rng = (seed => () => {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
})(42);
const gauss = () => (rng() + rng() + rng() + rng() - 2) * 2; // approx N(0,1)

const METERS_PER_DEG_LON = 111320 * Math.cos(52 * Math.PI / 180);
const jitterDeg = meters => gauss() * meters / METERS_PER_DEG_LON;

const PROFILES = {
    flatA: () => 10,
    flatB: () => 12,
    flatC: () => 8,
    climbA: d => 10 + d * 0.045,
    climbB: d => 20 + d * 0.06,
    rollingA: d => 10 + 8 * Math.sin(d / 400),
    rollingB: d => 15 + 6 * Math.cos(d / 350),
    climbC: d => 12 + d * 0.05,
};
const ROADS = Object.keys(PROFILES);

function rideOnRoad(road, index, day) {
    const lat = 52 + ROADS.indexOf(road) * 0.02;
    const startM = Math.floor(rng() * 1200);
    const endM = 6000 - Math.floor(rng() * 1200);
    const points = [];
    const altitudes = [];
    for(let d = startM; d <= endM; d += 20) {
        points.push([lat + jitterDeg(5), 4 + d / METERS_PER_DEG_LON + jitterDeg(5)]);
        altitudes.push(PROFILES[road](d) + gauss());
    }
    return {id: `r${index}`, day, start: `${day}T08:00:00Z`, sport: 'cycling',
        indoor: false, latlngs: points, streams: {altitude: altitudes}};
}

// One-off route: unique meandering path, never repeated.
function oneOffRide(index, day) {
    const lat = 53.5 + (index % 40) * 0.01;
    const lon = 4 + (index % 17) * 0.012;
    const points = [];
    const altitudes = [];
    for(let d = 0; d <= 5000; d += 20) {
        points.push([lat + Math.sin(d / 900) * 0.004 + jitterDeg(5),
            lon + d / METERS_PER_DEG_LON + jitterDeg(5)]);
        altitudes.push(10 + 5 * Math.sin(d / 600) + gauss());
    }
    return {id: `oneoff-${index}`, day, start: `${day}T08:00:00Z`, sport: 'cycling',
        indoor: false, latlngs: points, streams: {altitude: altitudes}};
}

function buildHistory() {
    // 330 rides: 38 rides per repeated road (8 roads, interleaved), rest one-offs.
    const activities = [];
    let index = 0;
    for(const road of ROADS) {
        for(let n = 0; n < 38; n++) {
            activities.push(rideOnRoad(road, index++,
                `2026-${String((index % 12) + 1).padStart(2, '0')}-${String((n % 27) + 1).padStart(2, '0')}`));
        }
    }
    for(let n = 0; n < 330 - index; n++) {
        activities.push(oneOffRide(n, `2026-12-${String((n % 27) + 1).padStart(2, '0')}`));
    }
    return activities;
}

// --- Mirrored matching demand (star pairing + covered memo, no budget) ---

const haversine = (aLat, aLon, bLat, bLon) => {
    const rad = Math.PI / 180;
    const dLat = (bLat - aLat) * rad, dLon = (bLon - aLon) * rad;
    const a = Math.sin(dLat / 2) ** 2 +
        Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLon / 2) ** 2;
    return 2 * 6371000 * Math.asin(Math.sqrt(a));
};
const cellFor = point => `${Math.round(point[0] * 1000)}:${Math.round(point[1] * 1000)}`;

function corridorWalk(activityA, indexA, activityB, indexB) {
    let startA = activityA.cells[indexA].index, startB = activityB.cells[indexB].index;
    let endA = startA, endB = startB;
    const pointsA = activityA.sampled.points, pointsB = activityB.sampled.points;
    const compatible = (p, q) =>
        haversine(p[0], p[1], q[0], q[1]) <= DISCOVERY_LIMITS.corridorMeters;
    while(startA > 0 && startB > 0 &&
        compatible(pointsA[startA - 1], pointsB[startB - 1])) { startA--; startB--; }
    while(endA < pointsA.length - 1 && endB < pointsB.length - 1 &&
        compatible(pointsA[endA + 1], pointsB[endB + 1])) { endA++; endB++; }
    return {aStart: startA, aEnd: endA, bStart: startB, bEnd: endB};
}

function demandWithoutBudget(prepared) {
    // Seed windows, uncapped occurrences.
    const seeds = new Map();
    for(const activity of prepared) {
        for(let index = 0; index <= activity.cells.length - DISCOVERY_LIMITS.seedCells;
            index++) {
            const key = activity.cells.slice(index, index + DISCOVERY_LIMITS.seedCells)
                .map(cell => cell.key).join('|');
            const occurrences = seeds.get(key) ?? [];
            if(!occurrences.some(entry => entry.activity.id === activity.id)) {
                occurrences.push({activity, index});
                seeds.set(key, occurrences);
            }
        }
    }
    const covered = new Map();
    const pairKey = (a, b) => {
        const first = a.id, second = b.id;
        return first < second ? `${first}|${second}` : `${second}|${first}`;
    };
    let walks = 0;
    const keys = [...seeds.keys()].sort();
    let skippedByMemo = 0;
    for(const key of keys) {
        const occurrences = seeds.get(key);
        const anchor = occurrences[0];
        for(let b = 1; b < occurrences.length; b++) {
            const left = anchor.activity, right = occurrences[b].activity;
            const leftIndex = anchor.index, rightIndex = occurrences[b].index;
            if(left.id === right.id) continue;
            const aPoint = left.sampled.points[left.cells[leftIndex].index];
            const bPoint = right.sampled.points[right.cells[rightIndex].index];
            if(haversine(aPoint[0], aPoint[1], bPoint[0], bPoint[1]) >
                DISCOVERY_LIMITS.cellMeters + DISCOVERY_LIMITS.corridorMeters) continue;
            const keyPair = pairKey(left, right);
            const ranges = covered.get(keyPair) ?? [];
            const first = left.id < right.id ? left : right;
            const firstIndex = first === left ? leftIndex : rightIndex;
            const secondIndex = first === left ? rightIndex : leftIndex;
            const inside = ranges.some(range => firstIndex >= range.aStart &&
                firstIndex <= range.aEnd && secondIndex >= range.bStart &&
                secondIndex <= range.bEnd);
            if(inside) { skippedByMemo++; continue; }
            walks++;
            const firstLeft = left.id < right.id ? left : right;
            const walk = firstLeft === left
                ? corridorWalk(left, leftIndex, right, rightIndex)
                : corridorWalk(right, rightIndex, left, leftIndex);
            ranges.push(walk);
            covered.set(keyPair, ranges);
        }
    }
    return {seedKeys: keys.length, walks, skippedByMemo};
}

function memoryOfPrepared(prepared) {
    // Approximate resident size of sampled points: [lat, lon, altitude, distance] numbers.
    let bytes = 0;
    for(const activity of prepared) {
        bytes += activity.sampled.points.length * 4 * 8 + activity.cells.length * 48;
    }
    return bytes;
}

// --- Run ---

const activities = buildHistory();
console.log(`History: ${activities.length} rides ` +
    `(${activities.length - 30} over ${ROADS.length} repeated roads, 30 one-off routes)`);

const t0 = performance.now();
const result = discoverSegments(activities);
const elapsed = performance.now() - t0;
console.log('\nUnbounded run (real discoverSegments, no work budget):');
console.log(`  candidates: ${result.length}`);
console.log(`  wall time: ${Math.round(elapsed)} ms (desktop-class CPU)`);

const prepared = activities
    .map(prepareRouteForDiscovery)
    .filter(activity => activity?.sampled?.points?.length);
const t1 = performance.now();
const demand = demandWithoutBudget(prepared);
const demandElapsed = performance.now() - t1;
console.log('\nMatching demand (mirrored star pairing + covered memo):');
console.log(`  seed keys: ${demand.seedKeys}`);
console.log(`  corridor walks demanded: ${demand.walks} ` +
    `(${demand.skippedByMemo} skipped by the covered memo)`);
console.log(`  demand-scan wall time: ${Math.round(demandElapsed)} ms (includes the mirrored walk itself)`);

const memoryBytes = memoryOfPrepared(prepared);
console.log('\nPrepared-route memory (approx, packed Float64):');
console.log(`  per ride: ~${Math.round(memoryBytes / prepared.length / 1024)} KB; ` +
    `whole history: ~${Math.round(memoryBytes / 1024 / 1024)} MB`);
console.log('  packed Float32 + typed arrays would roughly halve this.');
