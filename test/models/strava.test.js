/**
 * Exercises the offline Strava archive import with a fictional bulk-export ZIP assembled in the
 * test (real Strava data is never used): CSV summary mapping, GPX routes and per-second samples,
 * date handling, deduplication, skip reasons and failure messages. The coaching service runs on
 * memory storage and the activity-data store on fake-indexeddb, so no real browser storage or
 * network is touched.
 */

/** @jest-environment jsdom */

import indexedDB from 'fake-indexeddb';
import { serialize, deserialize } from 'node:v8';
import { CoachingService } from '../../src/coaching/service.js';
import { memoryStorage } from '../coaching/fixtures.js';
import { idb } from '../../src/storage/idb.js';
import { getActivityData, decodeActivityData } from '../../src/storage/activity-data.js';
import strava, { parseCsv, parseArchiveDate, parseStravaGpx, stravaActivity } from '../../src/models/strava.js';
import { crc32 } from '../../src/models/zip.js';

window.indexedDB = indexedDB;
if(!globalThis.structuredClone) {
    globalThis.structuredClone = value => deserialize(serialize(value));
}

const encoder = new TextEncoder();
const put16 = (bytes, offset, value) => {
    bytes[offset] = value & 0xFF;
    bytes[offset + 1] = (value >>> 8) & 0xFF;
};
const put32 = (bytes, offset, value) => {
    value = value >>> 0;
    bytes[offset] = value & 0xFF;
    bytes[offset + 1] = (value >>> 8) & 0xFF;
    bytes[offset + 2] = (value >>> 16) & 0xFF;
    bytes[offset + 3] = (value >>> 24) & 0xFF;
};

/** Assemble a stored-method ZIP from {name → text}, exactly like the zip reader expects. */
function buildZip(files) {
    const locals = [];
    const centrals = [];
    let offset = 0;
    for(const [name, text] of Object.entries(files)) {
        const raw = encoder.encode(text);
        const crc = crc32(raw);
        const nameBytes = encoder.encode(name);
        const local = new Uint8Array(30 + nameBytes.length + raw.length);
        put32(local, 0, 0x04034b50);
        put32(local, 14, crc);
        put32(local, 18, raw.length);
        put32(local, 22, raw.length);
        put16(local, 26, nameBytes.length);
        local.set(nameBytes, 30);
        local.set(raw, 30 + nameBytes.length);
        const central = new Uint8Array(46 + nameBytes.length);
        put32(central, 0, 0x02014b50);
        put32(central, 16, crc);
        put32(central, 20, raw.length);
        put32(central, 24, raw.length);
        put16(central, 28, nameBytes.length);
        put32(central, 42, offset);
        central.set(nameBytes, 46);
        locals.push(local);
        centrals.push(central);
        offset += local.length;
    }
    const eocd = new Uint8Array(22);
    put32(eocd, 0, 0x06054b50);
    put16(eocd, 10, Object.keys(files).length);
    put32(eocd, 12, centrals.reduce((sum, central) => sum + central.length, 0));
    put32(eocd, 16, offset);
    const parts = [...locals, ...centrals, eocd];
    const archive = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
    let position = 0;
    for(const part of parts) { archive.set(part, position); position += part.length; }
    return archive;
}

/**
 * Minimal File stand-in: jsdom's File has slice() but no arrayBuffer(), so tests provide the
 * lazy-slice contract the reader actually uses. Real browser File objects satisfy it unchanged.
 */
class ArchiveFile {
    constructor(bytes, name = 'export_12345.zip') {
        this.bytes = bytes;
        this.name = name;
        this.size = bytes.length;
    }
    slice(start, end) {
        const part = this.bytes.slice(start, end);
        return {arrayBuffer: async () => part.buffer};
    }
    arrayBuffer() {
        return Promise.resolve(this.bytes.buffer);
    }
}

const archiveFile = (files, name = 'export_12345.zip') => new ArchiveFile(buildZip(files), name);

/** One trackpoint with the gpxtpx extension spelling Strava ships. */
const trkpt = (index, {hr, cad, watts} = {}) => `
    <trkpt lat="52.090${index}" lon="5.121${index}"><ele>${10 + index}</ele>
    <time>2024-02-18T14:32:1${index}Z</time>
    <extensions><gpxtpx:TrackPointExtension>${hr != null ? `<gpxtpx:hr>${hr}</gpxtpx:hr>` : ''}${cad != null ? `<gpxtpx:cad>${cad}</gpxtpx:cad>` : ''}${watts != null ? `<gpxtpx:watts>${watts}</gpxtpx:watts>` : ''}</gpxtpx:TrackPointExtension></extensions>
    </trkpt>`;

const rideGpx = `<?xml version="1.0" encoding="UTF-8"?>
<gpx xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1" creator="StravaGPX" version="1.1"><trk><name>Morning Ride</name><trkseg>
${trkpt(1, {hr: 150, cad: 88, watts: 210})}${trkpt(2, {hr: 155, cad: 90, watts: 220})}
${trkpt(3, {hr: 160, cad: 92, watts: 230})}${trkpt(4, {hr: 165, cad: 91, watts: 240})}
</trkseg></trk></gpx>`;

/** Sparse route: a two-second gap, so the middle second must stay null, never interpolated. */
const sparseGpx = `<?xml version="1.0" encoding="UTF-8"?>
<gpx xmlns="http://www.topografix.com/GPX/1/1" creator="StravaGPX" version="1.1"><trk><trkseg>
<trkpt lat="52.0901" lon="5.1211"><ele>10</ele><time>2024-02-19T08:00:00Z</time></trkpt>
<trkpt lat="52.0902" lon="5.1212"><ele>12</ele><time>2024-02-19T08:00:02Z</time></trkpt>
</trkseg></trk></gpx>`;

const CSV_HEADERS = 'Activity ID,Activity Date,Activity Name,Activity Type,Activity Description,Activity Gear,Elapsed Time,Moving Time,Distance,Average Heart Rate,Max Heart Rate,Elevation Gain,Average Cadence,Average Watts,Max Watts,Calories,Commute,Filename';
const rideRow = '7000001,2024-02-18 14:32:11 UTC,Morning Ride,Ride,Zone 2,Canyon,3720,3600,25347.5,152,178,254.3,88,210,450,620,false,activities/7000001_Morning_Ride.gpx';
const runRow = '7000002,"Feb 19, 2024, 8:00:00 AM",Trail Run,Run,,Trail shoes,5400,5100,12000,155,171,320.5,0,,,500,false,activities/7000002_Trail_Run.gpx';
const csv = (rows = [rideRow, runRow]) => `${CSV_HEADERS}\n${rows.join('\n')}\n`;

const service = () => new CoachingService(memoryStorage(), () => '2024-02-20T10:00:00Z');

beforeAll(async () => {
    await idb.start('strava-import-test', 4, ['session', 'workouts', 'activity']);
});

beforeEach(async () => {
    const records = await idb.getAllChecked?.('activity-data').catch?.(() => []) ?? [];
    for(const record of records) await idb.removeChecked('activity-data', record.id);
});

test('parseCsv handles quotes, embedded commas, CRLF and a UTF-8 BOM', () => {
    const text = '﻿"Activity ID","Activity Date"\r\n7000001,"Feb 19, 2024, 8:00:00 AM"\r\n\r\n7000002,"He said ""fast"" and slow"\n';
    expect(parseCsv(text)).toEqual([['Activity ID', 'Activity Date'],
        ['7000001', 'Feb 19, 2024, 8:00:00 AM'], ['7000002', 'He said "fast" and slow']]);
});

test('parseArchiveDate reads both Strava CSV date shapes as UTC and rejects unknown text', () => {
    expect(parseArchiveDate('2024-02-18 14:32:11 UTC')).toBe('2024-02-18T14:32:11.000Z');
    expect(parseArchiveDate('2024-02-18 14:32:11')).toBe('2024-02-18T14:32:11.000Z');
    expect(parseArchiveDate('Feb 19, 2024, 8:00:00 AM')).toBe('2024-02-19T08:00:00.000Z');
    expect(parseArchiveDate('Feb 19, 2024, 2:00:00 PM')).toBe('2024-02-19T14:00:00.000Z');
    expect(parseArchiveDate('2024-02-18 16:32:11+02:00')).toBe('2024-02-18T14:32:11.000Z');
    expect(parseArchiveDate('whenever')).toBeNull();
});

test('stravaActivity maps a CSV row onto the shared vocabulary and refuses rows without identity', () => {
    const row = Object.fromEntries(parseCsv(`${CSV_HEADERS}\n${rideRow}\n`)[1]
        .map((value, index) => [parseCsv(CSV_HEADERS)[0][index], value]));
    const activity = stravaActivity(row, '2024-02-20T10:00:00.000Z');
    expect(activity).toEqual(expect.objectContaining({id: 'strava:7000001', source: 'strava',
        externalId: '7000001', duration: 3600, elapsedTime: 3720, movingTime: 3600,
        distance: 25347.5, elevation: 254.3, averagePower: 210, maximumPower: 450,
        averageHeartRate: 152, maximumHeartRate: 178, averageCadence: 88,
        sport: 'cycling', activityType: 'Ride', indoor: false,
        providerIds: {strava: '7000001'}, filename: 'activities/7000001_Morning_Ride.gpx'}));
    expect(activity.details).toEqual(expect.objectContaining({type: 'Ride', gear: 'Canyon',
        commute: false, calories: 620, source: 'strava-archive'}));
    expect(stravaActivity({...row, 'Activity ID': ''})).toBeNull();
    expect(stravaActivity({...row, 'Moving Time': '0', 'Elapsed Time': ''})).toBeNull();
});

test('parseStravaGpx returns the route, the UTC start and per-second samples with honest gaps', () => {
    const gpx = parseStravaGpx(rideGpx);
    expect(gpx.start).toBe('2024-02-18T14:32:11.000Z');
    expect(gpx.route).toEqual([[52.0901, 5.1211], [52.0902, 5.1212], [52.0903, 5.1213], [52.0904, 5.1214]]);
    expect(gpx.streams.watts).toEqual([210, 220, 230, 240]);
    expect(gpx.streams.heartrate).toEqual([150, 155, 160, 165]);
    expect(gpx.streams.cadence).toEqual([88, 90, 92, 91]);
    expect(gpx.streams.altitude).toEqual([11, 12, 13, 14]);
    const sparse = parseStravaGpx(sparseGpx);
    expect(sparse.streams.time).toEqual([0, 1, 2]);
    expect(sparse.streams.altitude).toEqual([10, null, 12]);
    expect(sparse.streams.watts.every(value => value === null)).toBe(true);
    expect(() => parseStravaGpx('<!DOCTYPE gpx><!ENTITY x SYSTEM "file:">' + rideGpx)).toThrow('unsafe or oversized');
});

test('importArchive imports summaries, routes and samples through the coaching service', async () => {
    const coaching = service();
    const progress = jest.fn();
    const result = await strava.importArchive(coaching, archiveFile({
        'activities.csv': csv(),
        'activities/7000001_Morning_Ride.gpx': rideGpx,
        'activities/7000002_Trail_Run.gpx': sparseGpx,
    }), progress);
    expect(result.activitiesFound).toBe(2);
    expect(result.imported).toBe(2);
    expect(result.routesStored).toBe(2);
    expect(result.streamsStored).toBe(2);
    expect(result.skipped).toEqual([]);
    expect(progress).toHaveBeenCalled();
    const ride = coaching.data.activities.find(activity => activity.id === 'strava:7000001');
    expect(ride).toEqual(expect.objectContaining({source: 'strava', sport: 'cycling',
        averagePower: 210, maximumPower: 450, distance: 25347.5, day: '2024-02-18',
        start: '2024-02-18T14:32:11.000Z', hasPower: true, hasHeartRate: true}));
    expect(ride.powerProfile.length).toBeGreaterThan(1);
    const run = coaching.data.activities.find(activity => activity.id === 'strava:7000002');
    expect(run).toEqual(expect.objectContaining({source: 'strava', sport: 'running', day: '2024-02-19'}));
    const stored = decodeActivityData(await getActivityData('strava:7000001'));
    expect(stored.map.latlngs).toHaveLength(4);
    expect(stored.streams.watts).toEqual([210, 220, 230, 240]);
    expect(stored.streams.heartrate).toEqual([150, 155, 160, 165]);
    const storedRun = decodeActivityData(await getActivityData('strava:7000002'));
    expect(storedRun.streams.time).toEqual([0, 1, 2]);
    expect(storedRun.streams.altitude).toEqual([10, null, 12]);
});

test('importArchive works without GPX files and falls back to the CSV date', async () => {
    const coaching = service();
    const result = await strava.importArchive(coaching, archiveFile({'activities.csv': csv()}));
    expect(result.imported).toBe(2);
    expect(result.routesStored).toBe(0);
    const run = coaching.data.activities.find(activity => activity.id === 'strava:7000002');
    expect(run.start).toBe('2024-02-19T08:00:00.000Z');
    expect(run.day).toBe('2024-02-19');
});

test('re-importing an archive refreshes the same activities instead of duplicating them', async () => {
    const coaching = service();
    const file = archiveFile({'activities.csv': csv(),
        'activities/7000001_Morning_Ride.gpx': rideGpx,
        'activities/7000002_Trail_Run.gpx': sparseGpx});
    await strava.importArchive(coaching, file);
    const second = await strava.importArchive(coaching, file);
    expect(second.imported).toBe(0);
    expect(second.updated).toBe(2);
    expect(coaching.data.activities).toHaveLength(2);
});

test('an activity already in the history from Intervals.icu is skipped, not double-counted', async () => {
    const coaching = service();
    await coaching.importActivities([{id: 'intervals:42', source: 'intervals', externalId: '42',
        start: '2024-02-18T14:32:11Z', duration: 3600, details: {stravaId: '7000001'}}]);
    const result = await strava.importArchive(coaching, archiveFile({'activities.csv': csv()}));
    expect(result.imported).toBe(1);
    expect(result.skipped[0]).toContain('already in the history from an Intervals.icu import');
    expect(coaching.data.activities).toHaveLength(2);
});

test('invalid rows are skipped with readable reasons and never become empty records', async () => {
    const coaching = service();
    const result = await strava.importArchive(coaching, archiveFile({'activities.csv': csv([
        'no-valid-id,2024-02-18 14:32:11 UTC,Nameless,Ride,,Gear,3600,3600,10000,,,,,,,0,,',
        '7000003,unparseable date,No GPX ride,Ride,,Gear,3600,3600,10000,,,,,,,0,,',
        rideRow])}));
    expect(result.activitiesFound).toBe(3);
    expect(result.imported).toBe(1);
    expect(result.skipped).toEqual(expect.arrayContaining([
        expect.stringContaining('missing activity id or duration'),
        expect.stringContaining('unreadable activity date')]));
});

test('a GPX file with hostile markup keeps its summary but reports the route as unavailable', async () => {
    const coaching = service();
    const result = await strava.importArchive(coaching, archiveFile({'activities.csv': csv(),
        'activities/7000001_Morning_Ride.gpx': `<!DOCTYPE gpx><!ENTITY x SYSTEM "file:">${rideGpx}`,
        'activities/7000002_Trail_Run.gpx': sparseGpx}));
    expect(result.imported).toBe(2);
    expect(result.skipped[0]).toContain('route and samples unavailable');
    expect(coaching.data.activities.find(activity => activity.id === 'strava:7000001')
        .averagePower).toBe(210);
});

test('archives without activities.csv, empty exports and oversized files fail loudly', async () => {
    const coaching = service();
    await expect(strava.importArchive(coaching, archiveFile({'profile.csv': 'id,name\n1,rider'})))
        .rejects.toThrow('no activities.csv');
    const result = await strava.importArchive(coaching, archiveFile({'activities.csv': CSV_HEADERS + '\n'}));
    expect(result).toEqual(expect.objectContaining({activitiesFound: 0, imported: 0}));
    const huge = {size: 3 * 1024 * 1024 * 1024, arrayBuffer: async () => { throw new Error('not read'); }};
    await expect(strava.importArchive(coaching, huge)).rejects.toThrow('too large to import');
    await expect(strava.importArchive(coaching, null)).rejects.toThrow('Choose the Strava export ZIP file');
});
