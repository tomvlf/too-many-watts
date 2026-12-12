import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
const reference = process.env.GPX_CLIMB_REFERENCE
    ? path.resolve(process.env.GPX_CLIMB_REFERENCE)
    : path.resolve(root, '../gpx-climb-analyzer');
const sample = path.join(
    reference,
    'samples/55km-prenn-trail-summit-2026.gpx');

if(!fs.existsSync(sample)) {
    throw new Error(
        `Reference sample not found. Clone https://github.com/aihtn2708/gpx-climb-analyzer ` +
        `and set GPX_CLIMB_REFERENCE to the clone directory.`);
}

const external = await import(pathToFileURL(path.join(reference, 'src/core/index.js')).href);
const tmwClimbs = await import(pathToFileURL(path.join(
    root, 'src/analysis/climbs.js')).href);
const tmwSampling = await import(pathToFileURL(path.join(
    root, 'src/analysis/segment-discovery.js')).href);
const tmwGeo = await import(pathToFileURL(path.join(
    root, 'src/activity/route-signature.js')).href);

const text = fs.readFileSync(sample, 'utf8');
const gpx = external.parseGPX(text);
const latlngs = gpx.points.map(point => [point.lat, point.lon]);
const altitudes = gpx.points.map(point => point.ele);
const sampled = tmwSampling.sampleRouteForDiscovery(latlngs, altitudes);
const tmwCandidates = tmwClimbs.detectClimbs(sampled.points, 'cycling');

function nearestIndex(point) {
    let bestIndex = 0;
    let bestDistance = Infinity;
    for(let index = 0; index < sampled.points.length; index++) {
        const candidate = sampled.points[index].point;
        const distance = tmwGeo.haversineDistance(
            point[0], point[1], candidate[0], candidate[1]);
        if(distance < bestDistance) {
            bestDistance = distance;
            bestIndex = index;
        }
    }
    return bestIndex;
}

const analysis = external.analyze(gpx);
const externalClimbs = analysis.climbs.map(climb => ({
    startKm: Number(climb.startKm.toFixed(2)),
    endKm: Number(climb.endKm.toFixed(2)),
    lengthKm: Number(climb.lengthKm.toFixed(2)),
    gainMeters: Number(climb.gainAbs.toFixed(0)),
    averageGradePct: Number(climb.avgGrade.toFixed(1)),
    max1KmPct: climb.max1k
        ? Number(climb.max1k.grade.toFixed(1))
        : null,
    fiets: Number(climb.fiets.toFixed(2)),
    category: climb.category,
}));

const tmwDirectClimbs = tmwCandidates.map(climb => {
    const startIndex = nearestIndex(climb.points[0]);
    const endIndex = nearestIndex(climb.points.at(-1));
    return {
        startKm: Number((sampled.points[startIndex].distance / 1000).toFixed(2)),
        endKm: Number((sampled.points[endIndex].distance / 1000).toFixed(2)),
        lengthKm: Number((climb.geometry.distance / 1000).toFixed(2)),
        gainMeters: Number(climb.elevation.gain.toFixed(0)),
        averageGradePct: Number((climb.elevation.netGrade * 100).toFixed(1)),
        category: climb.category,
    };
}).sort((left, right) => left.startKm - right.startKm);

console.log(JSON.stringify({
    referenceCommit: process.env.GPX_CLIMB_REFERENCE_COMMIT ?? 'set externally',
    rawPoints: gpx.points.length,
    tmwSampledPoints: sampled.points.length,
    externalClimbs,
    tmwDirectClimbs,
}, null, 2));
