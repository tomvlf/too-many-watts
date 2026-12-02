import { segmentEfforts, segmentMetrics, findSegmentWindow, pointToSegmentDistanceMeters } from '/var/home/tom/Visual Studio/too-many-watts/too-many-watts/src/analysis/segments.js';
const rnd = (() => { let s = 42; return () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff; })();
function makeRoute(points, startLat = 50.8, startLng = 4.4) {
    const out = []; let lat = startLat, lng = startLng;
    for (let i = 0; i < points; i++) { lat += (rnd() - 0.48) * 0.0008; lng += (rnd() - 0.5) * 0.0012; out.push([lat, lng]); }
    return out;
}
const t = (l, f) => { const s = performance.now(); const r = f(); console.log(`${l}: ${(performance.now()-s).toFixed(1)} ms`); return r; };
const N_ACTIVITIES = 400, ROUTE_POINTS = 2500, N_SEGMENTS = 15, SEG_POINTS = 300;
const activities = Array.from({length: N_ACTIVITIES}, (_, i) => ({
    id: `act-${i}`, day: `2026-06-15`, sport: 'cycling',
    latlngs: makeRoute(ROUTE_POINTS), streams: {power: Array.from({length: ROUTE_POINTS}, () => 200), time: Array.from({length: ROUTE_POINTS}, (_, j) => j)},
}));
const segments = Array.from({length: N_SEGMENTS}, (_, i) => ({
    id: `seg-${i}`, name: `Segment ${i}`, sport: 'cycling', latlngs: makeRoute(SEG_POINTS, 50.8 + i * 0.001, 4.4),
}));
// correctness cross-check: old semantics via exported findSegmentWindow vs new path inside segmentEfforts
const w = findSegmentWindow(segments[0].latlngs, activities[0].latlngs);
console.log('window sample:', JSON.stringify(w && {s: w.startIndex, e: w.endIndex, cov: Math.round(w.coveredMeters)}));
t('segmentEfforts ALL segments x ALL activities (new)', () => segments.map(s => segmentEfforts(s, activities).length));
// pointToSegmentDistanceMeters still exported & used? verify equality on random points vs manual formula
let maxDiff = 0;
for (let k = 0; k < 2000; k++) {
    const p = [50.8 + rnd()*0.01, 4.4 + rnd()*0.01], a = [50.8 + rnd()*0.01, 4.4 + rnd()*0.01], b = [50.8 + rnd()*0.01, 4.4 + rnd()*0.01];
    const d = pointToSegmentDistanceMeters(p, a, b);
    const lat0 = ((a[0]+b[0])/2)*Math.PI/180;
    const toXY = ([lat, lon]) => [(lon - p[1])*Math.PI/180*Math.cos(lat0), (lat - p[0])*Math.PI/180];
    const aXY = toXY(a), bXY = toXY(b);
    const ab = [bXY[0]-aXY[0], bXY[1]-aXY[1]]; const abLen2 = ab[0]**2 + ab[1]**2;
    let tt = abLen2 > 0 ? ((0-aXY[0])*ab[0] + (0-aXY[1])*ab[1])/abLen2 : 0;
    tt = Math.max(0, Math.min(1, tt));
    const c = [aXY[0]+ab[0]*tt, aXY[1]+ab[1]*tt];
    maxDiff = Math.max(maxDiff, Math.abs(d - Math.hypot(c[0], c[1])*6371000));
}
console.log('pointToSegmentDistanceMeters unchanged, maxDiff:', maxDiff);
