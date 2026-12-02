// Perf probe: time the heavy pure computations with realistic mobile-scale data.
import { segmentEfforts, segmentMetrics, findSegmentWindow } from '/var/home/tom/Visual Studio/too-many-watts/too-many-watts/src/analysis/segments.js';
import { discoverSegmentsAsync, sampleRouteForDiscovery } from '/var/home/tom/Visual Studio/too-many-watts/too-many-watts/src/analysis/segment-discovery.js';
import { aggregateCells, heatmapView, summarizeCells } from '/var/home/tom/Visual Studio/too-many-watts/too-many-watts/src/analysis/heatmap.js';
import { cellsFor, densify, haversineDistance } from '/var/home/tom/Visual Studio/too-many-watts/too-many-watts/src/activity/route-signature.js';

const t = (label, fn) => {
    const start = performance.now();
    const result = fn();
    const ms = performance.now() - start;
    console.log(`${label}: ${ms.toFixed(1)} ms`);
    return result;
};

// --- synthetic data ---
const rnd = (() => { let s = 42; return () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff; })();
function makeRoute(points, startLat = 50.8, startLng = 4.4) {
    const out = [];
    let lat = startLat, lng = startLng;
    for (let i = 0; i < points; i++) {
        lat += (rnd() - 0.48) * 0.0008; lng += (rnd() - 0.5) * 0.0012;
        out.push([lat, lng]);
    }
    return out;
}
const N_ACTIVITIES = 400, ROUTE_POINTS = 2500, N_SEGMENTS = 15, SEG_POINTS = 300;
const activities = Array.from({length: N_ACTIVITIES}, (_, i) => ({
    id: `act-${i}`, day: `2026-${String(1 + (i % 12)).padStart(2, '0')}-15`, sport: i % 3 ? 'cycling' : 'running',
    latlngs: makeRoute(ROUTE_POINTS), streams: {power: Array.from({length: ROUTE_POINTS}, () => 200), time: Array.from({length: ROUTE_POINTS}, (_, j) => j)},
}));
const segments = Array.from({length: N_SEGMENTS}, (_, i) => ({
    id: `seg-${i}`, name: `Segment ${i}`, sport: 'cycling', latlngs: makeRoute(SEG_POINTS, 50.8 + i * 0.001, 4.4),
}));

console.log(`data: ${N_ACTIVITIES} activities x ${ROUTE_POINTS} pts, ${N_SEGMENTS} segments x ${SEG_POINTS} pts`);

// 1. segments page core: segmentRows == per-segment segmentEfforts over all activities
t('segmentMetrics x15', () => segments.forEach(s => segmentMetrics(s)));
const effortsTotal = t('segmentEfforts over ALL segments x ALL activities (segments page core)', () =>
    segments.map(s => segmentEfforts(s, activities).length));
console.log('  efforts found:', effortsTotal.reduce((a, b) => a + b, 0));

// 1b. single segmentEfforts to see per-segment cost
t('segmentEfforts single segment x all activities', () => segmentEfforts(segments[0], activities).length);

// 1c. densify share: findSegmentWindow densifies the segment per activity
const segDens = t('densify(segment) x (segments*activities) as done today inside findSegmentWindow', () => {
    let acc = 0;
    for (const s of segments) for (const a of activities) acc += densify(s.latlngs, 0.0005, 25000).length;
    return acc;
});

// 2. heatmap aggregation + view
const signatures = t('cellsFor x400 routes (signature build)', () => activities.map(a => ({cells: cellsFor(a.latlngs)})));
const counts = t('aggregateCells', () => aggregateCells(signatures));
console.log('  cells:', counts.size);
t('summarizeCells', () => summarizeCells(counts));
t('heatmapView', () => heatmapView(counts));

// 3. segment discovery (async, as used after sync)
const discoveryInput = activities.map(a => ({...a, streams: {...a.streams, altitude: Array.from({length: ROUTE_POINTS}, () => 10 + rnd() * 50)}}));
const disc = await (async () => {
    const start = performance.now();
    const result = await discoverSegmentsAsync(discoveryInput, {onProgress: () => {}});
    console.log(`discoverSegmentsAsync over ${N_ACTIVITIES} activities: ${(performance.now() - start).toFixed(1)} ms, ${result.length} candidates`);
    return result;
})();

// 4. sampleRouteForDiscovery alone (per-activity prep in discovery)
t('sampleRouteForDiscovery x400', () => discoveryInput.map(a => sampleRouteForDiscovery(a.latlngs, a.streams.altitude)));

// 5. full-store decode as activityRoutes() does today
import { encodeActivityData, decodeActivityData } from '/var/home/tom/Visual Studio/too-many-watts/too-many-watts/src/storage/activity-data.js';
const raw = activities.map(a => ({
    id: a.id, streams: {...a.streams, watts: a.streams.power, heartrate: a.streams.power, cadence: a.streams.power},
    route: {latlngs: a.latlngs}, signature: {checksum: 'x', cellCount: 100, cells: cellsFor(a.latlngs), waypoints: []},
}));
const records = t('encodeActivityData x400', () => raw.map(encodeActivityData));
const memBefore = process.memoryUsage().heapUsed;
t('decodeActivityData x400 (what activityRoutes does)', () => records.map(decodeActivityData));
console.log('  heap delta MB:', ((process.memoryUsage().heapUsed - memBefore) / 1048576).toFixed(1));
