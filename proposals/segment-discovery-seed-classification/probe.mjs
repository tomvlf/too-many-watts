// Probe for proposals/segment-discovery-seed-classification/README.md
// Re-runnable from the repo root:  node proposals/segment-discovery-seed-classification/probe.mjs
//
// Simulates 50 rides over the same ~6 km route with realistic GPS jitter and a rolling
// altitude profile, then measures:
//   1. how many candidate segments the current discoverSegments() finds;
//   2. how many ride pairs share an exact 5-cell 50 m seed vs. coarser/tolerant seeding;
//   3. how the current strict classification treats flat / rolling / climb profiles.

import { discoverSegments, sampleRouteForDiscovery, classifyCandidate, DISCOVERY_LIMITS }
    from '../../src/analysis/segment-discovery.js';
import { haversineDistance } from '../../src/activity/route-signature.js';

// Deterministic PRNG (mulberry32) so the probe is re-runnable with identical numbers.
const rng = (seed => () => {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
})(42);
const gauss = () => (rng() + rng() + rng() + rng() - 2) * 2; // approx N(0,1), sigma ~1.15

const METERS_PER_DEG_LON = 111320 * Math.cos(52 * Math.PI / 180); // at lat 52
const jitter = meters => gauss() * meters / METERS_PER_DEG_LON;

// One 6 km route heading east from lon 4, sampled every ~20 m like discovery does.
function ride({id, day, altitudeProfile, jitterMeters = 5, reverse = false}) {
    const latlngs = [];
    const altitude = [];
    for(let i = 0; i <= 300; i++) {
        const lon = 4 + (i * 20) / METERS_PER_DEG_LON;
        latlngs.push([52 + jitter(jitterMeters), lon + jitter(jitterMeters)]);
        altitude.push(altitudeProfile(i * 20));
    }
    if(reverse) { latlngs.reverse(); altitude.reverse(); }
    return {id, day, start: `${day}T08:00:00Z`, sport: 'cycling', indoor: false,
        latlngs, streams: {altitude}};
}

const flatProfile = () => 10;
const rollingProfile = distance => 10 + 8 * Math.sin(distance / 400) + 0.01 * distance;
const climbProfile = distance => 10 + distance * 0.045;

const rides = count => profile => Array.from({length: count}, (_, i) =>
    ride({id: `r${i}`, day: `2026-0${(i % 9) + 1}-1${i % 9}`, altitudeProfile: profile}));

const cellFor = (point, size) =>
    `${Math.floor(point[0] * 100000 / size)}:${Math.floor(point[1] * 100000 / size)}`;

function seedStats(prepared, cellSize, seedCells) {
    const seeds = new Map();
    for(const activity of prepared) {
        const cells = activity.sampled.points.map(p => cellFor(p.point, cellSize));
        for(let i = 0; i <= cells.length - seedCells; i++) {
            const key = cells.slice(i, i + seedCells).join('|');
            const occ = seeds.get(key) ?? new Set();
            occ.add(activity.id);
            seeds.set(key, occ);
        }
    }
    let sharedSeeds = 0, pairs = 0;
    for(const occ of seeds.values()) {
        if(occ.size >= 2) { sharedSeeds++; pairs += occ.size * (occ.size - 1) / 2; }
    }
    return {sharedSeeds, pairs};
}

const prepared = rides(50)(rollingProfile).map(a => ({
    ...a, sampled: sampleRouteForDiscovery(a.latlngs, a.streams.altitude),
})).filter(a => a.sampled);

console.log('=== 1. Current discovery on 50 jittered rides over one rolling route ===');
const found = discoverSegments(rides(50)(rollingProfile), {now: new Date('2026-12-01T00:00:00Z')});
console.log('candidates found:', found.length,
    found.map(c => `${c.classification ?? 'null'} conf=${c.confidence} ev=${c.evidenceCount}`).join(', ') || '(none)');

console.log('\n=== 2. Seed matching: exact 5x50m vs tolerant variants (50 rides, sigma=5m) ===');
console.log('current 5 cells x 50 m :', JSON.stringify(seedStats(prepared, 50, DISCOVERY_LIMITS.seedCells)));
console.log('variant 3 cells x 50 m :', JSON.stringify(seedStats(prepared, 50, 3)));
console.log('variant 3 cells x 100 m:', JSON.stringify(seedStats(prepared, 100, 3)));
console.log('variant 2 cells x 150 m:', JSON.stringify(seedStats(prepared, 150, 2)));

console.log('\n=== 3. Classification of the true shared route (no jitter) ===');
for(const [name, profile] of [['flat', flatProfile], ['rolling', rollingProfile], ['climb', climbProfile]]) {
    const sampled = sampleRouteForDiscovery(
        Array.from({length: 301}, (_, i) => [52, 4 + (i * 20) / METERS_PER_DEG_LON]),
        Array.from({length: 301}, (_, i) => profile(i * 20)), 20);
    const cls = classifyCandidate(sampled.points, 'cycling');
    console.log(`${name.padEnd(8)} -> ${cls ? cls.classification : 'null (discarded)'}` +
        (cls ? `  directness=${cls.geometry.directness.toFixed(3)} netGrade=${(cls.elevation.netGrade * 100).toFixed(2)}%` : ''));
}

console.log('\n=== 4. Effect of altitude noise on classification of a true flat route ===');
const smooth = (values, window) => values.map((_, i) => {
    const slice = values.slice(Math.max(0, i - window), i + window + 1);
    return slice.reduce((a, b) => a + b, 0) / slice.length;
});
for(const sigma of [0, 2, 5, 10]) {
    const raw = Array.from({length: 301}, () => 10 + gauss() * sigma * 0.5);
    const latlngs = Array.from({length: 301}, (_, i) =>
        [52 + jitter(sigma), 4 + (i * 20) / METERS_PER_DEG_LON + jitter(sigma)]);
    const plain = sampleRouteForDiscovery(latlngs, raw, 20);
    const smoothed = sampleRouteForDiscovery(latlngs, smooth(raw, 5), 20); // ~100 m window
    const cls = s => { const c = s ? classifyCandidate(s.points, 'cycling') : null;
        return c ? c.classification : 'null'; };
    console.log(`altitude sigma=${String(sigma).padStart(2)} m -> raw: ${cls(plain).padEnd(4)}  smoothed(100m): ${cls(smoothed)}`);
}
