/*
 * strava.js: offline import of the Strava bulk-export archive the rider downloads from their own
 * Strava account (Strava → Settings → "Download your data", the export_*.zip file). No Strava
 * account is connected and no network request is made: activity summaries come from the archive's
 * activities.csv, and the GPS route plus any recorded sensor samples from the per-activity GPX
 * file. Records flow through the same Coach normalizer and coaching service as Intervals.icu
 * imports, so they feed the calendar, analytics and Coach identically; routes and per-second
 * samples are cached in the local activity-data store for maps, segments, the heatmap and
 * similar efforts.
 *
 * Honesty rules: the archive has no time-zone column and no normalized power, so none are
 * invented — start timestamps are taken from the GPX (authoritative UTC) or read from the CSV as
 * UTC, and sensor samples are placed on a per-second elapsed timeline where missing seconds stay
 * null instead of being interpolated. Activities whose summary cannot be validated are skipped
 * with a readable reason, never silently turned into empty records.
 */

import { sportForType } from '../coaching/activity-types.js';
import { normalizeActivity } from '../coaching/normalizer.js';
import { parseXML } from '../html.js';
import { encodeActivityData, putActivityData, evictActivityData } from '../storage/activity-data.js';
import { signatureFor } from '../activity/route-signature.js';
import { compactProfile } from './intervals-data.js';
import { openZip } from './zip.js';

export const MAX_ARCHIVE_BYTES = 2 * 1024 * 1024 * 1024;
const MAX_CSV_BYTES = 64 * 1024 * 1024;
const MAX_GPX_BYTES = 32 * 1024 * 1024;
const MAX_GPX_POINTS = 200000;
const MAX_STREAM_SAMPLES = 200000;
const MAX_SKIPPED_REPORTED = 50;
const BATCH_ACTIVITIES = 50;
const CSV_NAME = 'activities.csv';

const decoder = new TextDecoder('utf-8');

/** Column names used by Strava bulk exports; missing columns simply stay unavailable. */
const csvColumns = {
    id: 'Activity ID', date: 'Activity Date', name: 'Activity Name', type: 'Activity Type',
    description: 'Activity Description', gear: 'Activity Gear', elapsed: 'Elapsed Time',
    moving: 'Moving Time', distance: 'Distance', elevation: 'Elevation Gain',
    avgHeartRate: 'Average Heart Rate', maxHeartRate: 'Max Heart Rate',
    avgCadence: 'Average Cadence', avgWatts: 'Average Watts', maxWatts: 'Max Watts',
    calories: 'Calories', filename: 'Filename', commute: 'Commute',
};

/** Parse RFC 4180 CSV (quoted fields, embedded commas and newlines, CR/LF, UTF-8 BOM). */
export function parseCsv(text) {
    if(typeof text !== 'string' || !text.trim()) return [];
    const source = text.startsWith('﻿') ? text.slice(1) : text;
    const rows = [];
    let row = [], field = '', quoted = false;
    for(let index = 0; index < source.length; index++) {
        const character = source[index];
        if(quoted) {
            if(character === '"') {
                if(source[index + 1] === '"') { field += '"'; index++; }
                else quoted = false;
            } else field += character;
        } else if(character === '"') quoted = true;
        else if(character === ',') { row.push(field); field = ''; }
        else if(character === '\n' || character === '\r') {
            if(character === '\r' && source[index + 1] === '\n') index++;
            row.push(field);
            if(row.some(value => value !== '')) rows.push(row);
            row = []; field = '';
        } else field += character;
    }
    row.push(field);
    if(row.some(value => value !== '')) rows.push(row);
    return rows;
}

const csvNumber = value => {
    if(typeof value !== 'string' || !value.trim()) return null;
    const parsed = Number(value.trim());
    return Number.isFinite(parsed) ? parsed : null;
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Read an activities.csv timestamp as UTC. Strava exports two shapes: ISO-like
 * "2024-02-18 14:32:11 UTC" and en-US "Feb 18, 2024, 2:32:11 PM". Explicit offsets are kept;
 * zone-less text is UTC, because the archive records dates that way. Unrecognized text returns
 * null so the caller can skip the activity with a reason instead of guessing.
 */
export function parseArchiveDate(value) {
    if(typeof value !== 'string') return null;
    const text = value.trim();
    const iso = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(\.\d+)?(Z| ?UTC|[+-]\d{2}:?\d{2})?$/i.exec(text);
    if(iso) {
        if(iso[8] && /^Z| ?UTC$/i.test(iso[8])) {
            return new Date(Date.UTC(+iso[1], +iso[2] - 1, +iso[3], +iso[4], +iso[5], +iso[6])).toISOString();
        }
        if(iso[8]) return new Date(text.replace(' ', 'T').replace(/([+-]\d{2})(\d{2})$/i, '$1:$2')).toISOString();
        return new Date(Date.UTC(+iso[1], +iso[2] - 1, +iso[3], +iso[4], +iso[5], +iso[6])).toISOString();
    }
    const us = /^([A-Za-z]{3}) (\d{1,2}), (\d{4}), (\d{1,2}):(\d{2}):(\d{2}) (AM|PM)$/i.exec(text);
    if(us) {
        const month = MONTHS.findIndex(name => name.toLowerCase() === us[1].toLowerCase());
        if(month === -1) return null;
        const hour = (us[7].toUpperCase() === 'PM' ? 12 : 0) + (+us[4] % 12);
        return new Date(Date.UTC(+us[3], month, +us[2], hour, +us[5], +us[6])).toISOString();
    }
    return null;
}

/** Resolve one logical field from a CSV row keyed by header name. */
const csvField = (row, key) => {
    const value = row?.[csvColumns[key]];
    return value == null ? '' : String(value);
};

/** Map one activities.csv row (keyed by header name) onto the shared activity vocabulary; null when the row has no identity. */
export function stravaActivity(row, syncedAt) {
    if(!row) return null;
    const id = /^\d{1,20}$/.test(csvField(row, 'id').trim()) ? csvField(row, 'id').trim() : null;
    const type = csvField(row, 'type').trim() || 'Other';
    const duration = csvNumber(csvField(row, 'moving')) ?? csvNumber(csvField(row, 'elapsed'));
    if(!id || !duration || duration < 1) return null;
    const details = {};
    const detailText = (key, value) => {
        if(typeof value === 'string' && value.trim()) details[key] = value.slice(0, 2000);
    };
    detailText('description', csvField(row, 'description'));
    detailText('gear', csvField(row, 'gear'));
    const commute = csvField(row, 'commute');
    if(commute === 'true' || commute === 'false') details.commute = commute === 'true';
    const calories = csvNumber(csvField(row, 'calories'));
    if(calories != null) details.calories = calories;
    details.type = type;
    details.source = 'strava-archive';
    const name = csvField(row, 'name').trim();
    return {
        id: `strava:${id}`, externalId: id, source: 'strava', providerIds: {strava: id},
        name: name || undefined,
        duration,
        movingTime: csvNumber(csvField(row, 'moving')), elapsedTime: csvNumber(csvField(row, 'elapsed')),
        distance: csvNumber(csvField(row, 'distance')), elevation: csvNumber(csvField(row, 'elevation')),
        averagePower: csvNumber(csvField(row, 'avgWatts')), maximumPower: csvNumber(csvField(row, 'maxWatts')),
        averageHeartRate: csvNumber(csvField(row, 'avgHeartRate')), maximumHeartRate: csvNumber(csvField(row, 'maxHeartRate')),
        averageCadence: csvNumber(csvField(row, 'avgCadence')),
        sport: sportForType(type), activityType: type,
        indoor: /^Virtual/i.test(type),
        hasIntervals: false, details, syncedAt, rawReference: id,
        filename: csvField(row, 'filename').trim() || null,
        archiveDate: csvField(row, 'date') || null,
    };
}

const validLatitude = value => Number.isFinite(value) && Math.abs(value) <= 90;
const validLongitude = value => Number.isFinite(value) && Math.abs(value) <= 180;
const validAltitude = value => Number.isFinite(value) && value >= -500 && value <= 10000;
const bounded = (value, min, max) => Number.isFinite(value) && value >= min && value <= max ? value : null;

/**
 * Parse one Strava archive GPX file into the route and per-second samples. Trackpoint times are
 * the timeline: samples land on their elapsed second and unrecorded seconds stay null, so
 * pauses never fabricate data. Extension names are matched by local name because Strava has
 * shipped both the gpxtpx:TrackPointExtension and the older gpxdata spellings.
 */
export function parseStravaGpx(xml) {
    if(typeof xml !== 'string' || !xml.trim()) throw new Error('The GPX file is empty.');
    if(xml.length > MAX_GPX_BYTES || /<!DOCTYPE|<!ENTITY/i.test(xml)) {
        throw new Error('The GPX file is unsafe or oversized.');
    }
    const document = parseXML(xml);
    if(document.querySelector('parsererror')) throw new Error('The GPX file is invalid.');
    const points = [...document.getElementsByTagName('trkpt')];
    if(points.length > MAX_GPX_POINTS) throw new Error('The GPX file has too many points.');
    const route = [];
    const times = [];
    const altitude = [];
    const watts = [];
    const heartrate = [];
    const cadence = [];
    for(const point of points) {
        const lat = Number(point.getAttribute('lat'));
        const lon = Number(point.getAttribute('lon'));
        route.push(validLatitude(lat) && validLongitude(lon) ? [lat, lon] : null);
        altitude.push(bounded(Number(point.getElementsByTagName('ele')[0]?.textContent), -500, 10000));
        const timeText = point.getElementsByTagName('time')[0]?.textContent;
        const time = timeText ? Date.parse(timeText) : NaN;
        times.push(Number.isFinite(time) ? time : null);
        let sample = null;
        for(const extension of point.getElementsByTagName('*')) {
            const value = Number(extension.textContent);
            switch(extension.localName) {
                case 'hr': case 'heart_rate': sample = {...sample, heartrate: bounded(value, 1, 255)}; break;
                case 'cad': case 'cadence': sample = {...sample, cadence: bounded(value, 0, 254)}; break;
                case 'watts': case 'power': sample = {...sample, watts: bounded(value, 0, 3000)}; break;
            }
        }
        heartrate.push(sample?.heartrate ?? null);
        cadence.push(sample?.cadence ?? null);
        watts.push(sample?.watts ?? null);
    }
    const timed = times.filter(time => time != null);
    const start = timed.length ? new Date(timed[0]).toISOString() : null;
    let streams = null;
    if(timed.length >= 2 && timed.length >= times.length * 0.8) {
        const first = timed[0];
        const seconds = Math.round((timed[timed.length - 1] - first) / 1000) + 1;
        if(seconds > 0 && seconds <= MAX_STREAM_SAMPLES) {
            streams = {time: Array.from({length: seconds}, (_, index) => index),
                altitude: new Array(seconds).fill(null),
                heartrate: new Array(seconds).fill(null),
                cadence: new Array(seconds).fill(null),
                watts: new Array(seconds).fill(null)};
            for(let index = 0; index < times.length; index++) {
                if(times[index] == null) continue;
                const second = Math.round((times[index] - first) / 1000);
                if(second < 0 || second >= seconds) continue;
                streams.altitude[second] = altitude[index];
                streams.heartrate[second] = heartrate[index];
                streams.cadence[second] = cadence[index];
                streams.watts[second] = watts[index];
            }
        }
    }
    const latlngs = route.filter(point => point !== null);
    return {start, elapsedSeconds: streams ? streams.time.length : null,
        route: latlngs.length >= 2 ? latlngs : null, streams};
}

/** The activity-id prefix of an archive file name, e.g. "123456" from "123456 Morning Ride.gpx". */
const activityIdOfFilename = name => {
    const base = name.split('/').pop();
    const match = /^(\d{1,20})[ _.-]/.exec(base);
    return match ? match[1] : null;
};

let importing = false;

/**
 * Import a Strava bulk-export ZIP into the coaching service and the local activity-data store.
 * The whole batch is validated first (invalid rows are skipped with reasons), coaching state is
 * committed in batches so progress stays visible, and the result reports what happened — never a
 * bare success when activities were skipped or dropped by the history limit.
 */
export async function importArchive(service, file, onProgress = () => {}) {
    if(importing) throw new Error('A Strava archive import is already running.');
    if(typeof file?.arrayBuffer !== 'function' || !Number.isFinite(file.size)) {
        throw new Error('Choose the Strava export ZIP file first.');
    }
    if(file.size > MAX_ARCHIVE_BYTES) {
        throw new Error(`This archive is too large to import. Choose a file under ` +
            `${Math.floor(MAX_ARCHIVE_BYTES / (1024 * 1024 * 1024))} GB.`);
    }
    importing = true;
    const skipped = [];
    const result = {activitiesFound: 0, imported: 0, updated: 0, routesStored: 0,
        streamsStored: 0, skipped, truncated: 0};
    let storedActivityData = false;
    try {
        const zip = await openZip(file);
        const csv = zip.entry(CSV_NAME);
        if(!csv) {
            throw new Error('This archive has no activities.csv. Download the complete Strava export ZIP and retry.');
        }
        if(csv.size > MAX_CSV_BYTES) throw new Error('The activities.csv in this archive is too large to import.');
        const rows = parseCsv(await zip.readText(CSV_NAME));
        if(rows.length < 2) return {...result, activitiesFound: 0};
        const headers = rows[0];
        const activities = rows.slice(1).map(row => Object.fromEntries(
            headers.map((header, index) => [header, row[index] ?? ''])));
        const filesByActivity = new Map();
        for(const name of zip.names) {
            if(!name.startsWith('activities/') || !/\.gpx$/i.test(name)) continue;
            const id = activityIdOfFilename(name);
            if(id && !filesByActivity.has(id)) filesByActivity.set(id, name);
        }
        result.activitiesFound = activities.length;
        const preExisting = service?.data?.activities?.length ?? 0;
        const syncedAt = new Date().toISOString();
        const label = row => `${csvField(row, 'date') || 'undated'} ${csvField(row, 'name') || csvField(row, 'id') || 'activity'}`;
        const skip = (row, reason) => {
            skipped.push(`${label(row)} (${reason})`);
            if(skipped.length > MAX_SKIPPED_REPORTED) skipped.length = MAX_SKIPPED_REPORTED;
        };
        let batch = [];
        let processed = 0;
        const flush = async () => {
            if(!batch.length) return;
            await service.importActivities(batch);
            batch = [];
        };
        for(const row of activities) {
            const activity = stravaActivity(row, syncedAt);
            if(!activity) { skip(row, 'missing activity id or duration'); processed++; continue; }
            // Intervals.icu keeps Strava-origin activities out of its API but records their Strava
            // id; an activity already in the history through Intervals.icu is not imported twice.
            if(service.data.activities.some(entry => String(entry.details?.stravaId ?? '') === activity.externalId)) {
                skip(row, 'already in the history from an Intervals.icu import');
                processed++;
                continue;
            }
            let start = null;
            let fullData = null;
            const gpxName = zip.entry(activity.filename || '') ? activity.filename : filesByActivity.get(activity.externalId);
            const gpx = gpxName ? zip.entry(gpxName) : null;
            if(gpx && gpx.size > MAX_GPX_BYTES) skip(row, `GPX file too large (${Math.round(gpx.size / (1024 * 1024))} MB)`);
            else if(gpx) {
                try {
                    const parsed = parseStravaGpx(await zip.readText(gpxName));
                    start = parsed.start;
                    if(parsed.route || parsed.streams) {
                        fullData = {parsed, filename: gpxName};
                    }
                } catch(error) {
                    skip(row, `route and samples unavailable: ${error.message}`);
                }
            }
            if(!start) start = parseArchiveDate(activity.archiveDate);
            if(!start) { skip(row, 'unreadable activity date'); processed++; continue; }
            activity.start = start;
            activity.powerProfile = fullData?.parsed.streams?.watts
                ? compactProfile(fullData.parsed.streams.watts) ?? undefined : undefined;
            activity.heartRateProfile = fullData?.parsed.streams?.heartrate
                ? compactProfile(fullData.parsed.streams.heartrate) ?? undefined : undefined;
            try {
                normalizeActivity(activity, service.data.profile || undefined);
            } catch(error) {
                skip(row, error.message);
                processed++;
                continue;
            }
            const exists = service.data.activities.some(entry => entry.id === activity.id);
            if(fullData) {
                try {
                    await putActivityData(encodeActivityData({
                        id: activity.id, externalId: activity.externalId, analyzed: null,
                        start, streams: fullData.parsed.streams,
                        advertisedStreamTypes: Object.keys(fullData.parsed.streams),
                        altitudeSource: fullData.parsed.streams?.altitude?.some(value => value != null)
                            ? 'gpx-altitude' : null,
                        unavailableResources: [],
                        route: fullData.parsed.route ? {latlngs: fullData.parsed.route} : undefined,
                        signature: fullData.parsed.route ? signatureFor(fullData.parsed.route) : undefined,
                    }), {evict: false});
                    storedActivityData = true;
                    if(fullData.parsed.route) result.routesStored++;
                    if(fullData.parsed.streams) result.streamsStored++;
                } catch(error) {
                    skip(row, `route and samples could not be cached: ${error.message}`);
                }
            }
            if(exists) result.updated++;
            else result.imported++;
            batch.push(activity);
            processed++;
            if(processed % 10 === 0) onProgress({processed, total: activities.length});
            if(batch.length >= BATCH_ACTIVITIES) await flush();
        }
        await flush();
        onProgress({processed, total: activities.length});
        result.truncated = Math.max(0, preExisting + result.imported - (service.data.activities?.length ?? 0));
        await service.advance();
        return result;
    } finally {
        if(storedActivityData) {
            try {
                await evictActivityData();
            } catch(error) {
                console.warn('Activity data budget cleanup failed:', error.message);
            }
        }
        importing = false;
    }
}

export default {importArchive, MAX_ARCHIVE_BYTES};
