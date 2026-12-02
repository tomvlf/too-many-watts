import { sampleRouteForDiscovery } from '/var/home/tom/Visual Studio/too-many-watts/too-many-watts/src/analysis/segment-discovery.js';
const rnd = (() => { let s = 7; return () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff; })();
function makeRoute(points, startLat = 50.8, startLng = 4.4) {
    const out = []; let lat = startLat, lng = startLng;
    for (let i = 0; i < points; i++) { lat += (rnd() - 0.48) * 0.0008; lng += (rnd() - 0.5) * 0.0012; out.push([lat, lng]); }
    return out;
}
const N = 400, P = 2500;
const acts = Array.from({length: N}, (_, i) => ({
    id: `a${i}`, day: '2026-06-15', sport: 'cycling',
    latlngs: makeRoute(P), streams: {altitude: Array.from({length: P}, () => 10 + rnd() * 50)},
}));
const t = (l, f) => { const s = performance.now(); const r = f(); console.log(`${l}: ${(performance.now()-s).toFixed(1)} ms`); return r; };
const prepared = t('prepareActivity x400 (sample)', () => acts.map(a => {
    const sampled = sampleRouteForDiscovery(a.latlngs, a.streams.altitude);
    if(!sampled) return null;
    const cellFor = p => `${Math.floor(p[0]*100000/50)}:${Math.floor(p[1]*100000/50)}`;
    const cells = sampled.points.reduce((r, s, i) => { const k = cellFor(s.point); if(!r.length || r.at(-1).key !== k) r.push({key: k, index: i}); return r; }, []);
    return {...a, sampled, cells};
}).filter(Boolean));
console.log('prepared:', prepared.length, 'cells/activity ~', prepared[0]?.cells.length);
const seeds = t('addSeeds', () => {
    const seeds = new Map();
    for(const a of prepared) for(let i = 0; i <= a.cells.length - 5; i++) {
        const key = a.cells.slice(i, i+5).map(c => c.key).join('|');
        const occ = seeds.get(key) ?? [];
        if(!occ.some(e => e.activity.id === a.id) && occ.length < 50) { occ.push({activity: a, index: i}); seeds.set(key, occ); }
    }
    return seeds;
});
let pairs = 0, occs = 0;
for(const occ of seeds.values()) { occs += occ.length; pairs += occ.length * (occ.length - 1) / 2; }
console.log(`seeds: ${seeds.size}, occurrences: ${occs}, pair evaluations: ${pairs}`);
