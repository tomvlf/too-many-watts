import {buildEuropeanClimbIndex, matchEuropeanClimb, EUROPEAN_CLIMBS_ATTRIBUTION}
    from '../../src/analysis/european-climbs.js';

const index = buildEuropeanClimbIndex();
const teide = index.sides.find(side => side.slug === 'el-teide');
const ventouxBedoin = index.sides.find(side =>
    side.slug === 'mont-ventoux' && side.side === 'from Bédoin');

test('the vendored dataset decodes into named sides with reconstructed links', () => {
    expect(index.sides).toHaveLength(3992);
    expect(new Set(index.sides.map(side => side.slug)).size).toBe(2759);
    expect(teide).toMatchObject({name: 'El Teide', country: 'ES', region: 'Canary Islands',
        side: 'from Los Cristianos', category: 'HC', lengthKm: 41.8, gainM: 2301,
        avgGradePct: 5.5, maxGradePct: 17.1, summitElevationM: 2311, wikidataId: null,
        url: 'https://cycletrip.pro/climbs/el-teide'});
    expect(teide.track.length).toBeGreaterThan(50);
    expect(teide.track[0][0]).toBeCloseTo(teide.start[0], 3);
    expect(teide.track.at(-1)[0]).toBeCloseTo(teide.summit[0], 3);
    expect(EUROPEAN_CLIMBS_ATTRIBUTION).toContain('CycleTrip');
    expect(EUROPEAN_CLIMBS_ATTRIBUTION).toContain('CC BY 4.0');
});

test('the manually added Berendries side decodes and matches a ride over its track', () => {
    const berendries = index.sides.find(side => side.slug === 'berendries');
    expect(berendries).toMatchObject({name: 'Berendries', country: 'BE',
        region: 'Flanders', side: 'from Berendries', category: '4',
        lengthKm: 0.9, gainM: 65, avgGradePct: 6.9, maxGradePct: 14,
        summitElevationM: 98, wikidataId: 'Q2897008'});
    expect(berendries.track.length).toBeGreaterThan(2);
    expect(berendries.track[0][0]).toBeCloseTo(berendries.start[0], 3);
    expect(berendries.track.at(-1)[0]).toBeCloseTo(berendries.summit[0], 3);
    // A densified ride over the side's road must name the climb despite the
    // sparse 300 m track subsampling.
    const dense = [];
    for(let point = 1; point < berendries.track.length; point++) {
        const [fromLat, fromLon] = berendries.track[point - 1];
        const [toLat, toLon] = berendries.track[point];
        for(let step = 0; step < 6; step++) {
            dense.push([fromLat + (toLat - fromLat) * step / 6,
                fromLon + (toLon - fromLon) * step / 6]);
        }
    }
    dense.push(berendries.track.at(-1));
    const match = matchEuropeanClimb(index, {latlngs: dense});
    expect(match).toMatchObject({name: 'Berendries', slug: 'berendries',
        side: 'from Berendries', matchAnchor: 'summit'});
});

test('a sample of the manually added French sides matches rides over their own roads', () => {
    // Sides appended after the pinned dataset (1291 sides) are the manual additions.
    const french = index.sides.filter(side => side.id >= 1291 && side.country === 'FR');
    expect(french.length).toBeGreaterThan(1800);
    for(const side of french.filter((_, i) => i % 5 === 0)) {
        const dense = [];
        for(let point = 1; point < side.track.length; point++) {
            const [fromLat, fromLon] = side.track[point - 1];
            const [toLat, toLon] = side.track[point];
            for(let step = 0; step < 6; step++) {
                dense.push([fromLat + (toLat - fromLat) * step / 6,
                    fromLon + (toLon - fromLon) * step / 6]);
            }
        }
        dense.push(side.track.at(-1));
        const match = matchEuropeanClimb(index, {latlngs: dense});
        expect(match?.slug).toBe(side.slug);
    }
});

test('a sample of the manually added Italian, Swiss and Spanish sides matches rides over their own roads', () => {
    const alpine = index.sides.filter(side => side.id >= 1291
        && ['IT', 'CH', 'ES'].includes(side.country));
    expect(alpine.length).toBeGreaterThan(700);
    for(const side of alpine.filter((_, i) => i % 5 === 0)) {
        const dense = [];
        for(let point = 1; point < side.track.length; point++) {
            const [fromLat, fromLon] = side.track[point - 1];
            const [toLat, toLon] = side.track[point];
            for(let step = 0; step < 6; step++) {
                dense.push([fromLat + (toLat - fromLat) * step / 6,
                    fromLon + (toLon - fromLon) * step / 6]);
            }
        }
        dense.push(side.track.at(-1));
        const match = matchEuropeanClimb(index, {latlngs: dense});
        expect(match?.slug).toBe(side.slug);
    }
});

test('the manually added Belgian climbs form a complete 64-side batch', () => {
    const belgian = index.sides.filter(side => side.country === 'BE');
    expect(belgian.length).toBe(64);
    expect(new Set(belgian.map(side => side.slug)).size).toBe(63);
});

test('every Belgian side matches a ride that follows its own road', () => {
    const belgian = index.sides.filter(side => side.country === 'BE');
    for(const side of belgian) {
        const dense = [];
        for(let point = 1; point < side.track.length; point++) {
            const [fromLat, fromLon] = side.track[point - 1];
            const [toLat, toLon] = side.track[point];
            for(let step = 0; step < 6; step++) {
                dense.push([fromLat + (toLat - fromLat) * step / 6,
                    fromLon + (toLon - fromLon) * step / 6]);
            }
        }
        dense.push(side.track.at(-1));
        const match = matchEuropeanClimb(index, {latlngs: dense});
        expect(match?.slug).toBe(side.slug);
        expect(match?.side).toBe(side.side);
    }
});

test('a climb that follows a dataset side matches it by name and anchor', () => {
    const match = matchEuropeanClimb(index, {latlngs: teide.track});
    expect(match).toMatchObject({name: 'El Teide', slug: 'el-teide',
        side: 'from Los Cristianos', matchAnchor: 'summit'});
    expect(match.matchCoverage).toBeGreaterThanOrEqual(0.9);
    expect(match.url).toBe('https://cycletrip.pro/climbs/el-teide');
});

test('a ride between sparse dataset track points still follows the side road', () => {
    // Densify the side track so most ride points sit between, not on, track points;
    // corridor coverage is measured against the track line, not just its points.
    const dense = [];
    for(let index = 1; index < teide.track.length; index++) {
        const [fromLat, fromLon] = teide.track[index - 1];
        const [toLat, toLon] = teide.track[index];
        for(let step = 0; step < 4; step++) {
            dense.push([fromLat + (toLat - fromLat) * step / 4,
                fromLon + (toLon - fromLon) * step / 4]);
        }
    }
    dense.push(teide.track.at(-1));
    const match = matchEuropeanClimb(index, {latlngs: dense});
    expect(match).toMatchObject({name: 'El Teide', slug: 'el-teide', matchAnchor: 'summit'});
    expect(match.matchCoverage).toBeGreaterThanOrEqual(0.99);
});

test('a partial ascent that still finishes at the summit matches', () => {
    const partial = teide.track.slice(-25);
    const match = matchEuropeanClimb(index, {latlngs: partial});
    expect(match?.name).toBe('El Teide');
    expect(match?.matchAnchor).toBe('summit');
});

test('a climb that stops short matches through the side start anchor', () => {
    const shortened = teide.track.slice(0, Math.ceil(teide.track.length * 0.8));
    const match = matchEuropeanClimb(index, {latlngs: shortened});
    expect(match?.name).toBe('El Teide');
    expect(match?.matchAnchor).toBe('start');
});

test('among sides sharing a summit the followed road wins', () => {
    const match = matchEuropeanClimb(index, {latlngs: ventouxBedoin.track});
    expect(match).toMatchObject({name: 'Mont Ventoux', side: 'from Bédoin'});
});

test('a mid-section without anchors is not attributed to the climb', () => {
    const middle = teide.track.slice(30, 60);
    expect(matchEuropeanClimb(index, {latlngs: middle})).toBeNull();
});

test('a mid-road ride covering most of the side matches without endpoint anchors', () => {
    // Points 10-79 of 87: neither end is near the side's start or summit, but the
    // ride follows ~80% of the side's road, so the road-following rule names it.
    const middle = teide.track.slice(10, 80);
    const match = matchEuropeanClimb(index, {latlngs: middle});
    expect(match).toMatchObject({name: 'El Teide', slug: 'el-teide', matchAnchor: 'road'});
    expect(match.matchCoverage).toBeGreaterThanOrEqual(0.9);
});

test('a climb far from every dataset side does not match', () => {
    const route = Array.from({length: 40}, (_, i) => [52 + i * 0.0002, 4]);
    expect(matchEuropeanClimb(index, {latlngs: route})).toBeNull();
});

test('a named climb with ordinary cross-track GPS offset still matches', () => {
    const offset = teide.track.map(([lat, lon]) => [lat, lon + 0.002]);
    expect(matchEuropeanClimb(index, {latlngs: offset})?.slug).toBe('el-teide');
});

test('a route that anchors but does not follow the side road does not match', () => {
    // Same start and summit as the side, but the points in between sit 10 km away.
    const detour = [teide.track[0],
        ...Array.from({length: 20}, (_, i) => [teide.track[0][0] + 0.05, teide.track[0][1] + i * 0.002]),
        teide.track.at(-1)];
    expect(matchEuropeanClimb(index, {latlngs: detour})).toBeNull();
});

test('a climb far longer than the side is rejected by the length guard', () => {
    const lengthened = [...teide.track];
    // Insert an out-and-back detour around the midpoint, keeping both anchors intact.
    const mid = teide.track[Math.floor(teide.track.length / 2)];
    const spikes = Array.from({length: 30}, (_, i) => [mid[0] + 0.01, mid[1] + i * 0.01]);
    lengthened.splice(Math.floor(teide.track.length / 2), 0, ...spikes, ...[...spikes].reverse());
    expect(matchEuropeanClimb(index, {latlngs: lengthened})).toBeNull();
});

test('matching needs a usable route and index', () => {
    expect(matchEuropeanClimb(index, {latlngs: [[52, 4]]})).toBeNull();
    expect(matchEuropeanClimb(index, {})).toBeNull();
    expect(matchEuropeanClimb(null, {latlngs: teide.track})).toBeNull();
});
