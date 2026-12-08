/*
 * strava-file.js: reads one activity file out of a Strava archive — FIT, TCX or GPX, each
 * optionally gzip-compressed — into one shared {start, route, streams, sport} shape. FIT and
 * TCX are machine formats, so their timestamps, per-second samples and sport classification are
 * identical in every export language: they are the authority, and the localized activities.csv
 * is only a fallback. Samples land on a per-second elapsed timeline where unrecorded seconds
 * stay null instead of being interpolated.
 */

import { fit } from '../fit/fit.js';
import { parseXML } from '../html.js';
import { gunzip } from './zip.js';

const MAX_FILE_BYTES = 32 * 1024 * 1024;
const MAX_POINTS = 200000;
const MAX_STREAM_SAMPLES = 200000;
const MAX_TEXT_CHARACTERS = 32 * 1024 * 1024;

const decoder = new TextDecoder('utf-8');

/** Activity file names inside a Strava archive: activities/<id>[ name].fit|.tcx|.gpx[.gz]. */
export const ACTIVITY_FILE_PATTERN = /^activities\/\d{1,20}(?:[ _.-].*)?\.(fit|tcx|gpx)(?:\.gz)?$/i;

const validAltitude = value => Number.isFinite(value) && value >= -500 && value <= 10000 ? value : null;
const bounded = (value, min, max) => Number.isFinite(value) && value >= min && value <= max ? value : null;
const validLatitude = value => Number.isFinite(value) && Math.abs(value) <= 90 ? value : null;
const validLongitude = value => Number.isFinite(value) && Math.abs(value) <= 180 ? value : null;

/** Semicircles (FIT's GPS storage) to degrees. */
const semicirclesToDegrees = value => Number.isFinite(value) ? value * 180 / 2 ** 31 : null;

/**
 * Shared result shape. Points are {time, latlng, altitude, heartrate, cadence, watts} where time
 * is JavaScript milliseconds and missing values are null. The route keeps valid locations only;
 * streams exist only when enough timed points place every sample honestly on the timeline.
 */
function buildSampleData(points) {
    const timed = points.filter(point => point.time != null);
    const start = timed.length ? new Date(timed[0].time).toISOString() : null;
    let streams = null;
    if(timed.length >= 2 && timed.length >= points.length * 0.8) {
        const first = timed[0].time;
        const seconds = Math.round((timed[timed.length - 1].time - first) / 1000) + 1;
        if(seconds > 0 && seconds <= MAX_STREAM_SAMPLES) {
            streams = {time: Array.from({length: seconds}, (_, index) => index),
                altitude: new Array(seconds).fill(null),
                heartrate: new Array(seconds).fill(null),
                cadence: new Array(seconds).fill(null),
                watts: new Array(seconds).fill(null)};
            for(const point of timed) {
                const second = Math.round((point.time - first) / 1000);
                if(second < 0 || second >= seconds) continue;
                if(streams.altitude[second] == null) streams.altitude[second] = point.altitude;
                if(streams.heartrate[second] == null) streams.heartrate[second] = point.heartrate;
                if(streams.cadence[second] == null) streams.cadence[second] = point.cadence;
                if(streams.watts[second] == null) streams.watts[second] = point.watts;
            }
        }
    }
    const positioned = points.flatMap(point => point.latlng
        ? [{point: point.latlng, altitude: point.altitude}] : []);
    const latlngs = positioned.map(entry => entry.point);
    // One altitude per route point (null where the file records none): the only altitude
    // form climb detection consumes, so GPS dropouts and pauses never desynchronize it.
    const routeAltitudes = positioned.map(entry => entry.altitude);
    return {start, route: latlngs.length >= 2 ? latlngs : null,
        routeAltitudes: latlngs.length >= 2 ? routeAltitudes : null, streams};
}

/** FIT session sport enum to a Strava type name; null for anything unclassifiable. */
const FIT_SPORTS = {1: 'Run', 2: 'Ride', 5: 'Swim', 11: 'Walk'};

/**
 * Parse a FIT activity (the original device file Strava ships in newer archives) through the
 * shared FIT decoder. Record messages carry timestamp, position, altitude, heart rate, cadence
 * and power; the session message carries the sport classification. Compressed or missing fields
 * stay null rather than being invented.
 */
export function parseStravaFit(data) {
    if(!(data?.buffer instanceof ArrayBuffer) || data.byteLength < 12) throw new Error('The FIT file is empty.');
    if(data.byteLength > MAX_FILE_BYTES) throw new Error('The FIT file is too large.');
    let records;
    try {
        records = fit.FITjs.decode(data instanceof DataView
            ? data : new DataView(data.buffer, data.byteOffset, data.byteLength));
    } catch(error) {
        throw new Error('The FIT file is invalid.');
    }
    if(!Array.isArray(records) || !records.some(record => record?.type === 'data')) {
        throw new Error('The FIT file contains no activity data.');
    }
    const points = [];
    let sport = null;
    for(const record of records) {
        if(record?.type !== 'data' || !record.fields) continue;
        if(record.name === 'record') {
            if(points.length >= MAX_POINTS) throw new Error('The FIT file has too many samples.');
            const latitude = validLatitude(semicirclesToDegrees(record.fields.position_lat));
            const longitude = validLongitude(semicirclesToDegrees(record.fields.position_long));
            points.push({
                time: Number.isFinite(record.fields.timestamp) ? record.fields.timestamp : null,
                latlng: latitude != null && longitude != null ? [latitude, longitude] : null,
                altitude: validAltitude(record.fields.altitude),
                heartrate: bounded(record.fields.heart_rate, 1, 255),
                cadence: bounded(record.fields.cadence, 0, 254),
                watts: bounded(record.fields.power, 0, 3000),
            });
        } else if(record.name === 'session' && sport == null) {
            sport = FIT_SPORTS[record.fields.sport] ?? null;
        }
    }
    return {...buildSampleData(points), sport};
}

/** TCX Sport attribute values (fixed English vocabulary) to Strava type names. */
const TCX_SPORTS = {riding: 'Ride', biking: 'Ride', mountainbiking: 'MountainBikeRide',
    running: 'Run', walking: 'Walk', hiking: 'Hike', swimming: 'Swim'};

/**
 * Parse a TCX activity, the format Strava archives for pre-FIT uploads. Trackpoints carry time,
 * position, altitude, heart rate and cadence; power comes from the TPX extension. The Activity
 * element's Sport attribute is a fixed English vocabulary, so the classification is
 * language-independent here too.
 */
export function parseStravaTcx(xml) {
    const guard = (text) => {
        if(typeof text !== 'string' || !text.trim()) throw new Error('The TCX file is empty.');
        if(text.length > MAX_TEXT_CHARACTERS || /<!DOCTYPE|<!ENTITY/i.test(text)) {
            throw new Error('The TCX file is unsafe or oversized.');
        }
    };
    guard(xml);
    const document = parseXML(xml);
    if(document.querySelector('parsererror')) throw new Error('The TCX file is invalid.');
    const activity = document.getElementsByTagName('Activity')[0];
    const sport = activity ? TCX_SPORTS[String(activity.getAttribute('Sport') || '').toLowerCase()] ?? null : null;
    const points = [...document.getElementsByTagName('Trackpoint')];
    if(points.length > MAX_POINTS) throw new Error('The TCX file has too many points.');
    const parsed = points.map(point => {
        const timeText = point.getElementsByTagName('Time')[0]?.textContent;
        const time = timeText ? Date.parse(timeText) : NaN;
        const latitude = validLatitude(Number(point.getElementsByTagName('LatitudeDegrees')[0]?.textContent));
        const longitude = validLongitude(Number(point.getElementsByTagName('LongitudeDegrees')[0]?.textContent));
        const watts = [...point.getElementsByTagName('*')]
            .find(element => element.localName?.toLowerCase() === 'watts');
        return {
            time: Number.isFinite(time) ? time : null,
            latlng: latitude != null && longitude != null ? [latitude, longitude] : null,
            altitude: validAltitude(Number(point.getElementsByTagName('AltitudeMeters')[0]?.textContent)),
            heartrate: bounded(Number(point.getElementsByTagName('Value')[0]?.textContent), 1, 255),
            cadence: bounded(Number(point.getElementsByTagName('Cadence')[0]?.textContent), 0, 254),
            watts: bounded(Number(watts?.textContent), 0, 3000),
        };
    });
    return {...buildSampleData(parsed), sport};
}

/**
 * Parse one Strava archive GPX file into the route and per-second samples. Trackpoint times are
 * the timeline: samples land on their elapsed second and unrecorded seconds stay null, so
 * pauses never fabricate data. Extension names are matched by local name because Strava has
 * shipped both the gpxtpx:TrackPointExtension and the older gpxdata spellings.
 */
export function parseStravaGpx(xml) {
    if(typeof xml !== 'string' || !xml.trim()) throw new Error('The GPX file is empty.');
    if(xml.length > MAX_TEXT_CHARACTERS || /<!DOCTYPE|<!ENTITY/i.test(xml)) {
        throw new Error('The GPX file is unsafe or oversized.');
    }
    const document = parseXML(xml);
    if(document.querySelector('parsererror')) throw new Error('The GPX file is invalid.');
    const points = [...document.getElementsByTagName('trkpt')];
    if(points.length > MAX_POINTS) throw new Error('The GPX file has too many points.');
    const parsed = points.map(point => {
        const latitude = validLatitude(Number(point.getAttribute('lat')));
        const longitude = validLongitude(Number(point.getAttribute('lon')));
        const timeText = point.getElementsByTagName('time')[0]?.textContent;
        const time = timeText ? Date.parse(timeText) : NaN;
        let sample = null;
        for(const extension of point.getElementsByTagName('*')) {
            const value = Number(extension.textContent);
            switch(extension.localName) {
                case 'hr': case 'heart_rate': sample = {...sample, heartrate: bounded(value, 1, 255)}; break;
                case 'cad': case 'cadence': sample = {...sample, cadence: bounded(value, 0, 254)}; break;
                case 'watts': case 'power': sample = {...sample, watts: bounded(value, 0, 3000)}; break;
            }
        }
        return {
            time: Number.isFinite(time) ? time : null,
            latlng: latitude != null && longitude != null ? [latitude, longitude] : null,
            altitude: validAltitude(Number(point.getElementsByTagName('ele')[0]?.textContent)),
            heartrate: sample?.heartrate ?? null,
            cadence: sample?.cadence ?? null,
            watts: sample?.watts ?? null,
        };
    });
    return {...buildSampleData(parsed), sport: null};
}

/**
 * Read and decode one activity file from an open archive. `read` is the archive's entry reader;
 * gzip members are decompressed first. The result carries the authoritative UTC start, the GPS
 * route, per-second streams and (for FIT/TCX) the file's own sport classification.
 */
export async function readStravaActivityFile(name, read, {decompress} = {}) {
    if(!ACTIVITY_FILE_PATTERN.test(name)) throw new Error('Not a Strava activity file.');
    const bytes = await read(name);
    const data = /\.gz$/i.test(name) ? await gunzip(bytes, decompress ? {decompress} : {}) : bytes;
    if(data.length > MAX_FILE_BYTES) throw new Error('The activity file is too large.');
    if(/\.fit(?:\.gz)?$/i.test(name)) return parseStravaFit(data);
    const text = decoder.decode(data);
    if(/\.tcx(?:\.gz)?$/i.test(name)) return parseStravaTcx(text);
    return parseStravaGpx(text);
}
