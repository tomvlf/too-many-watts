import { haversineDistance } from '../activity/route-signature.js';
import { parseXML } from '../html.js';

const MAX_GPX_CHARACTERS = 20 * 1024 * 1024;
const MAX_GPX_POINTS = 200000;

const validAltitude = value => typeof value === 'number' && Number.isFinite(value) &&
    value >= -500 && value <= 10000;

function parseGpxPoints(xml) {
    if(typeof xml !== 'string' || !xml.trim()) throw new Error('Intervals.icu returned an empty GPX file.');
    if(xml.length > MAX_GPX_CHARACTERS || /<!DOCTYPE|<!ENTITY/i.test(xml)) {
        throw new Error('Intervals.icu returned unsafe or oversized GPX data.');
    }
    const document = parseXML(xml);
    if(document.querySelector('parsererror')) throw new Error('Intervals.icu returned invalid GPX data.');
    const points = [...document.getElementsByTagName('trkpt')];
    if(points.length > MAX_GPX_POINTS) throw new Error('Intervals.icu GPX file has too many route points.');
    const parsed = points.map(point => {
        const latitude = Number(point.getAttribute('lat'));
        const longitude = Number(point.getAttribute('lon'));
        const elevation = Number(point.getElementsByTagName('ele')[0]?.textContent);
        if(!Number.isFinite(latitude) || !Number.isFinite(longitude) ||
            Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
        return {latlng: [latitude, longitude], altitude: validAltitude(elevation) ? elevation : null};
    }).filter(Boolean);
    if(parsed.length < 2) throw new Error('Intervals.icu GPX file has too few route points.');
    const withAltitude = parsed.filter(point => point.altitude != null).length;
    if(withAltitude / parsed.length < 0.95) {
        throw new Error('Intervals.icu GPX altitude is incomplete.');
    }
    return parsed;
}

function cumulativeDistance(points) {
    const distance = [0];
    for(let index = 1; index < points.length; index++) {
        const previous = points[index - 1];
        const current = points[index];
        distance.push(distance[index - 1] + haversineDistance(
            previous[0], previous[1], current[0], current[1]));
    }
    return distance;
}

function interpolateAt(distance, points, target) {
    let right = 1;
    while(right < distance.length && distance[right] < target) right++;
    if(right >= distance.length) return points.at(-1).altitude;
    const left = right - 1;
    const span = distance[right] - distance[left];
    const ratio = span > 0 ? (target - distance[left]) / span : 0;
    const a = points[left].altitude;
    const b = points[right].altitude;
    if(a == null || b == null) return null;
    return a + (b - a) * ratio;
}

/**
 * Parse a provider GPX file and resample its altitude to one value per route point by cumulative
 * distance. Coordinates and the route-length ratio must agree so unrelated or truncated GPX data
 * is never attached to an activity route.
 */
export function alignGpxAltitude(xml, routeLatlngs) {
    const gpx = parseGpxPoints(xml);
    const route = Array.isArray(routeLatlngs) ? routeLatlngs.filter(point =>
        Array.isArray(point) && point.length >= 2 && Number.isFinite(point[0]) && Number.isFinite(point[1])) : [];
    if(route.length < 2) throw new Error('The activity route is too short for GPX altitude alignment.');
    const routePoints = gpx.map(point => point.latlng);
    const gpxDistance = cumulativeDistance(routePoints);
    const routeDistance = cumulativeDistance(route);
    const gpxLength = gpxDistance.at(-1);
    const routeLength = routeDistance.at(-1);
    if(!(gpxLength > 0) || !(routeLength > 0)) {
        throw new Error('The activity route has no measurable GPX distance.');
    }
    const lengthRatio = gpxLength / routeLength;
    if(lengthRatio < 0.8 || lengthRatio > 1.2 ||
        haversineDistance(route[0][0], route[0][1], routePoints[0][0], routePoints[0][1]) > 200 ||
        haversineDistance(route.at(-1)[0], route.at(-1)[1], routePoints.at(-1)[0], routePoints.at(-1)[1]) > 200) {
        throw new Error('Intervals.icu GPX route does not align with the activity map.');
    }
    const altitude = routeDistance.map(distance =>
        interpolateAt(gpxDistance, gpx, distance / routeLength * gpxLength));
    if(altitude.filter(value => Number.isFinite(value)).length / altitude.length < 0.95) {
        throw new Error('Intervals.icu GPX altitude could not be aligned to the route.');
    }
    return {altitude, pointCount: gpx.length};
}
