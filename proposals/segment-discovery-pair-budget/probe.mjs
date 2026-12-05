// Probe for proposals/segment-discovery-pair-budget/README.md
// Re-runnable from the repo root:  node proposals/segment-discovery-pair-budget/probe.mjs
//
// Simulates the user report: ~200 rides over one area with several distinct repeated roads
// (flat, climb, rolling), realistic GPS jitter and barometric noise, and varying ride start/
// end offsets. Measures how many segments the current discoverSegments() finds, how many pair
// comparisons the seed windows demand, and where the maxPairEvaluations budget cuts the work.

import { discoverSegments, sampleRouteForDiscovery, DISCOVERY_LIMITS }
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

// Road library: straight east lines at different lat offsets, ~6 km each.
const PROFILES = {
    flatA: () => 10,
    flatB: () => 12,
    flatC: () => 8,
    climbA: d => 10 + d * 0.045,
    climbB: d => 20 + d * 0.06,
    rollingA: d => 10 + 8 * Math.sin(d / 400),
};
const ROADS = Object.keys(PROFILES);

// One ride over one road: random start/end offsets so the shared corridor is the overlap,
// 5 m GPS jitter, 1 m barometric noise.
function ride({road, index, day}) {
    const lat = 52 + ROADS.indexOf(road) * 0.02;
    const startM = Math.floor(rng() * 1200);
    const endM = 6000 - Math.floor(rng() * 1200);
    const latlngs = [];
    const altitude = [];
    for(let d = startM; d <= endM; d += 20) {
        latlngs.push([lat + jitterDeg(5), 4 + d / METERS_PER_DEG_LON + jitterDeg(5)]);
        altitude.push(PROFILES[road](d) + gauss());
    }
    return {id: `r${index}`, day, start: `${day}T08:00:00Z`, sport: 'cycling', indoor: false,
        latlngs, streams: {altitude}};
}

// 200 rides, ~33 per road, spread over 2025.
const rides = [];
for(let index = 0; index < 200; index++) {
    const road = ROADS[index % ROADS.length];
    const day = `2025-${String((index % 12) + 1).padStart(2, '0')}-${String((index % 27) + 1).padStart(2, '0')}`;
    rides.push(ride({road, index, day}));
}

// --- Replicate the seed pipeline (cells -> seed keys -> occurrence lists) to measure demand ---
const cellFor = point => `${Math.floor(point[0] * 100000 / DISCOVERY_LIMITS.cellMeters)}` +
    `:${Math.floor(point[1] * 100000 / DISCOVERY_LIMITS.cellMeters)}`;
const seeds = new Map();
for(const activity of rides) {
    const sampled = sampleRouteForDiscovery(activity.latlngs, activity.streams.altitude);
    if(!sampled) continue;
    const cells = sampled.points.reduce((result, sample) => {
        const key = cellFor(sample.point);
        if(!result.length || result.at(-1) !== key) result.push(key);
        return result;
    }, []);
    for(let i = 0; i <= cells.length - DISCOVERY_LIMITS.seedCells; i++) {
        const key = cells.slice(i, i + DISCOVERY_LIMITS.seedCells).join('|');
        const occ = seeds.get(key) ?? [];
        if(!occ.includes(activity.id) && occ.length < DISCOVERY_LIMITS.maxSeedOccurrences) {
            occ.push(activity.id);
            seeds.set(key, occ);
        }
    }
}
let demand = 0;
let keysShared = 0;
let keysSaturated = 0;
for(const occ of seeds.values()) {
    if(occ.length >= 2) {
        keysShared++;
        demand += occ.length * (occ.length - 1) / 2;
    }
    if(occ.length >= DISCOVERY_LIMITS.maxSeedOccurrences) keysSaturated++;
}
console.log('=== Seed demand (200 rides, 6 roads, jitter 5 m) ===');
console.log('distinct seed keys:', seeds.size,
    'shared (>=2 activities):', keysShared,
    'saturated (at 25-occurrence cap):', keysSaturated);
console.log('pair comparisons demanded by shared keys:', demand,
    'vs budget maxPairEvaluations =', DISCOVERY_LIMITS.maxPairEvaluations);
console.log('=> budget exhausted after ~', Math.round(DISCOVERY_LIMITS.maxPairEvaluations /
    Math.max(1, demand / Math.max(1, keysShared))), 'of', keysShared, 'shared keys');

console.log('\n=== 1. Current discoverSegments() on the 200-ride set ===');
const started = Date.now();
const found = discoverSegments(rides);
console.log(`candidates found: ${found.length} in ${Date.now() - started} ms`);
for(const candidate of found) {
    console.log(`  ${candidate.classification} ${(candidate.geometry.distance / 1000)
        .toFixed(1)} km  evidence=${candidate.evidenceCount} days=${candidate.evidenceDays} `
        + `confidence=${candidate.confidence}`);
}

console.log('\n=== 2. Pairing demand this dataset generates ===');
// The pre-fix algorithm paired every occurrence with every other per seed key (C(n,2));
// the fixed algorithm pairs each occurrence with the key's anchor only (star pairing) and
// skips pairs whose corridor around a window was already walked (covered-range memo).
let starDemand = 0;
for(const occ of seeds.values()) if(occ.length >= 2) starDemand += occ.length - 1;
console.log('full C(n,2) pairing demanded:', demand, '(pre-fix budget was 6000 walks)');
console.log('star pairing iterates over:', starDemand, 'pairs; the covered-range memo walks each');
console.log('activity pair once per shared corridor, so actual pairCandidate calls stay far below that.');
console.log('post-fix budget: maxPairEvaluations =', DISCOVERY_LIMITS.maxPairEvaluations, 'corridor walks');

console.log('\n=== 3. Climb road in isolation: 20 noisy rides over one 4.5% climb ===');
const climbRides = [];
for(let index = 0; index < 20; index++) {
    const startM = Math.floor(rng() * 600);
    const endM = 3000 - Math.floor(rng() * 600);
    const latlngs = [];
    const altitude = [];
    for(let d = startM; d <= endM; d += 20) {
        latlngs.push([52 + jitterDeg(5), 4 + d / METERS_PER_DEG_LON + jitterDeg(5)]);
        altitude.push(10 + d * 0.045 + gauss());
    }
    climbRides.push({id: `c${index}`, day: `2025-0${(index % 9) + 1}-1${index % 9}`,
        sport: 'cycling', indoor: false, latlngs, streams: {altitude}});
}
const climbFound = discoverSegments(climbRides);
console.log('candidates:', climbFound.length,
    climbFound.map(c => `${c.classification} ${(c.geometry.distance / 1000).toFixed(1)}km ev=${c.evidenceCount}`).join(', '));

console.log('\n=== 4. Common home exit: every ride shares the first 2 km, then diverges ===');
// Mirrors the real-world complaint shape: one popular corridor near home shared by all 200
// rides (occurrence lists saturate at the 25-activity cap), plus 4 distinct roads after it.
const homeRides = [];
for(let index = 0; index < 200; index++) {
    const roadIndex = index % 4;
    const latlngs = [];
    const altitude = [];
    for(let d = 0; d <= 2000; d += 20) {          // shared 2 km home exit, flat
        latlngs.push([52 + jitterDeg(5), 4 + d / METERS_PER_DEG_LON + jitterDeg(5)]);
        altitude.push(10 + gauss());
    }
    const turnLat = 52.01 + roadIndex * 0.02;      // diverge north onto road-specific climbs
    const lon = 4 + 2000 / METERS_PER_DEG_LON;
    for(let d = 0; d < 4000; d += 20) {
        latlngs.push([turnLat + jitterDeg(5), lon + d / METERS_PER_DEG_LON + jitterDeg(5)]);
        altitude.push(10 + d * 0.05 + gauss());
    }
    homeRides.push({id: `h${index}`, day: `2025-${String((index % 12) + 1).padStart(2, '0')}-${String((index % 27) + 1).padStart(2, '0')}`,
        sport: 'cycling', indoor: false, latlngs, streams: {altitude}});
}
const homeStarted = Date.now();
const homeFound = discoverSegments(homeRides);
console.log(`candidates: ${homeFound.length} in ${Date.now() - homeStarted} ms`);
console.log('flat (home exit) candidates:',
    homeFound.filter(c => c.classification === 'flat').length,
    'max evidence:', Math.max(0, ...homeFound.filter(c => c.classification === 'flat')
        .map(c => c.evidenceCount)));
console.log('climb candidates:', homeFound.filter(c => c.classification === 'climb').length,
    'max evidence:', Math.max(0, ...homeFound.filter(c => c.classification === 'climb')
        .map(c => c.evidenceCount)));
