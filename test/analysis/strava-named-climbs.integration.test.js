/** @jest-environment node */

import {open as openFile, stat} from 'node:fs/promises';
import {gunzipSync, inflateRawSync} from 'node:zlib';
import {detectClimbs} from '../../src/analysis/climbs.js';
import {buildEuropeanClimbIndex, matchEuropeanClimb}
    from '../../src/analysis/european-climbs.js';
import {sampleRouteForDiscovery} from '../../src/analysis/segment-discovery.js';
import {readStravaActivityFile} from '../../src/models/strava-file.js';
import {openZip} from '../../src/models/zip.js';

const archivePath = process.env.TMW_STRAVA_ARCHIVE;
const archiveSuite = archivePath ? describe : describe.skip;
// Opt-in because the source export is athlete data and roughly 230 MB:
// TMW_STRAVA_ARCHIVE=/path/to/export_908321.zip npm test -- --runInBand test/analysis/strava-named-climbs.integration.test.js
const expectedClimbs = {
    'mont-ventoux': {name: 'Mont Ventoux', side: 'from Malaucène'},
    'col-de-la-chaine': {name: 'Col de la Chaine', side: 'from Beaumes-de-Venise'},
};
const routePattern = /^activities\/\d{1,20}(?:[ _.-].*)?\.(fit|tcx|gpx)(?:\.gz)?$/i;

function sourceForFile(handle, size) {
    return {
        size,
        slice(start, end) {
            return {
                async arrayBuffer() {
                    const bytes = Buffer.alloc(end - start);
                    await handle.read(bytes, 0, bytes.length, start);
                    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
                },
            };
        },
        async arrayBuffer() {
            throw new Error('The archive must be read through bounded slices.');
        },
    };
}

function detectNamedClimbs(points, altitudes, index) {
    const sampled = sampleRouteForDiscovery(points, altitudes);
    if(!sampled) return [];
    return detectClimbs(sampled.points, 'cycling')
        .map(candidate => ({candidate, match: matchEuropeanClimb(index, candidate)}))
        .filter(result => result.match);
}

archiveSuite('named climbs from a real Strava archive', () => {
    let handle;
    let index;
    let named = new Map();

    beforeAll(async () => {
        const file = await stat(archivePath);
        handle = await openFile(archivePath, 'r');
        index = buildEuropeanClimbIndex();
        const zip = await openZip(sourceForFile(handle, file.size),
            {inflate: bytes => new Uint8Array(inflateRawSync(bytes))});
        const names = zip.names.filter(name => routePattern.test(name));
        for(const name of names) {
            if(named.size === Object.keys(expectedClimbs).length) break;
            let activity;
            try {
                activity = await readStravaActivityFile(name, zip.read,
                    {decompress: bytes => new Uint8Array(gunzipSync(bytes))});
            } catch {
                continue;
            }
            if(!activity.route) continue;
            for(const {candidate, match} of detectNamedClimbs(
                activity.route, activity.routeAltitudes, index)) {
                if(!expectedClimbs[match.slug] || named.has(match.slug)) continue;
                named.set(match.slug, {
                    candidate,
                    match,
                    source: name,
                });
            }
        }
    }, 120000);

    afterAll(async () => {
        await handle?.close();
    });

    test('finds the expected named climbs from actual imported FIT geometry', () => {
        expect(named.size).toBe(Object.keys(expectedClimbs).length);
        for(const [slug, expected] of Object.entries(expectedClimbs)) {
            expect(named.get(slug)?.match).toMatchObject(expected);
        }
    });

    test.each(['dense', 'sparse', 'summit-partial'])(
        '%s real-data variants retain their names',
        variant => {
            for(const [slug, expected] of Object.entries(expectedClimbs)) {
                const original = named.get(slug);
                expect(original).toBeDefined();
                const points = original.candidate.points;
                const altitudes = original.candidate.altitude;
                const stride = variant === 'sparse'
                    ? Math.max(2, Math.floor(points.length / 80)) : 1;
                const first = variant === 'summit-partial'
                    ? Math.floor(points.length * 0.2) : 0;
                const selectedPoints = points.filter((_, index) =>
                    index >= first && (index % stride === 0 || index === points.length - 1));
                const selectedAltitudes = altitudes.filter((_, index) =>
                    index >= first && (index % stride === 0 || index === points.length - 1));
                const detected = detectNamedClimbs(selectedPoints, selectedAltitudes, index);
                expect(detected.map(result => result.match.slug)).toContain(slug);
                expect(detected.find(result => result.match.slug === slug)?.match)
                    .toMatchObject(expected);
            }
        },
    );
});
