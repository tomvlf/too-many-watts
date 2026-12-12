/**
 * Exercises the offline Strava archive import with fictional archives assembled in the test
 * (real Strava data is never used). Covers both known export generations — the English bulk
 * export and the newer localized GDPR-style export (the Dutch column layout a real archive
 * contributed) — plus language-independence: values carry decimal commas and localized month
 * names, FIT/TCX/GPX activity files provide authoritative UTC starts, routes and samples, and
 * a fully unknown header language still resolves through structural probing. The coaching
 * service runs on memory storage and the activity-data store on fake-indexeddb; gzip members
 * are decompressed through injected Node zlib.
 */

/** @jest-environment jsdom */

import indexedDB from 'fake-indexeddb';
import { serialize, deserialize } from 'node:v8';
import { gunzipSync, gzipSync } from 'node:zlib';
import { CoachingService } from '../../src/coaching/service.js';
import { memoryStorage } from '../coaching/fixtures.js';
import { idb } from '../../src/storage/idb.js';
import { getActivityData, decodeActivityData } from '../../src/storage/activity-data.js';
import {getActivityClimbs} from '../../src/storage/activity-climbs.js';
import {scanImportedClimbRoutes} from '../../src/storage/segment-discovery.js';
import strava, { parseCsv, parseArchiveDate, csvNumber, resolveColumns, stravaActivity }
    from '../../src/models/strava.js';
import { parseStravaGpx, parseStravaTcx, parseStravaFit } from '../../src/models/strava-file.js';
import { scanClimbsBatch } from '../../src/analysis/climb-scan.js';
import { fit } from '../../src/fit/fit.js';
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

/** Assemble a stored-method ZIP from {name → bytes or string}. */
function buildZip(files) {
    const locals = [];
    const centrals = [];
    let offset = 0;
    for(const [name, value] of Object.entries(files)) {
        const raw = typeof value === 'string' ? encoder.encode(value) : value;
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
const decompress = async bytes => new Uint8Array(gunzipSync(Buffer.from(bytes)));

// ---------------------------------------------------------------------------------------------
// The English "bulk export" generation: friendly headers, GPX files.
// ---------------------------------------------------------------------------------------------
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

const EN_HEADERS = 'Activity ID,Activity Date,Activity Name,Activity Type,Activity Description,Activity Gear,Elapsed Time,Moving Time,Distance,Average Heart Rate,Max Heart Rate,Elevation Gain,Average Cadence,Average Watts,Max Watts,Calories,Commute,Filename';
const enRideRow = id => `700000${id},2024-02-18 14:32:11 UTC,Morning Ride,Ride,Zone 2,Canyon,3720,3600,25347.5,152,178,254.3,88,210,450,620,false,activities/700000${id}_Morning_Ride.gpx`;

// ---------------------------------------------------------------------------------------------
// The localized GDPR-generation: the real 104-column Dutch layout of a bulk archive, decimal
// commas in the display columns, and .fit.gz/.tcx.gz activity files.
// ---------------------------------------------------------------------------------------------
const NL_HEADERS = ['Activiteits-ID', 'Datum van activiteit', 'Naam activiteit', 'Activiteitstype',
    'Beschrijving van activiteit', 'Verstreken tijd', 'Afstand', 'Max. hartslag', 'Vergelijkbare poging',
    'Woon-werkverkeer', 'Privénotitie activiteit', 'Uitrusting voor activiteit', 'Bestandsnaam',
    'Gewicht sporter', 'Gewicht fiets', 'Verstreken tijd', 'Beweegtijd', 'Afstand', 'Max. snelheid',
    'Gemiddelde snelheid', 'Totale stijging', 'Totale daling', 'Kleinste hoogte', 'Grootste hoogte',
    'Max. stijgingspercentage', 'Gemiddeld stijgingspercentage', 'Gemiddeld positief stijgingspercentage',
    'Gemiddeld negatief stijgingspercentage', 'Max. cadans', 'Gemiddelde cadans', 'Max. hartslag',
    'Gemiddelde hartslag', 'Maximaal wattage', 'Gemiddeld wattage', 'Calorieën', 'Maximale temperatuur',
    'Gemiddelde temperatuur', 'Vergelijkbare poging', 'Totale arbeid', 'Aantal hardloopsessies',
    'Tijd bergop', 'Tijd bergaf', 'Andere tijd', 'Ervaren inspanning', 'Type', 'Starttijd',
    'Gewogen gemiddeld vermogen', 'Aantal vermogensgegevens', 'Voorkeur voor ervaren inspanning',
    'Ervaren vergelijkbare poging', 'Woon-werkverkeer', 'Totaal geheven gewicht', 'Van upload',
    'Aan stijgingspercentage aangepaste afstand', 'Tijd weerbeeld', 'Weersomstandigheden',
    'Buitentemperatuur', 'Gevoelstemperatuur', 'Dauwpunt', 'Vochtigheid', 'Luchtdruk', 'Windsnelheid',
    'Windstoot', 'Windrichting', 'Neerslagintensiteit', 'Tijd zonsopgang', 'Tijd zonsondergang',
    'Maanstand', 'Fiets', 'Uitrusting', 'Kans op neerslag', 'Type neerslag', 'Bewolking', 'Zicht',
    'UV-index', 'Ozonwaarde', 'Aantal jumps', 'Totale grit', 'Gemiddelde flow', 'Gemeld',
    'Gemiddelde snelheid (op basis van verstreken tijd)', 'Afstand (onverharde wegen)',
    'Afstand nieuw ontdekte wegen', 'Afstand op nieuw ontdekte wegen (onverhard)', 'Aantal activiteiten',
    'Totaal aantal stappen', 'CO2-besparing', 'Lengte van zwembad', 'Trainingsbelasting', 'Intensiteit',
    'Gemiddelde vergelijkbare tempo op vlak terrein', 'Tijd op de timer', 'Totaalaantal cycli',
    'Herstel', 'Met huisdier', 'Wedstrijd', 'Lange loop', 'Voor een doel', 'Met kind', 'Afstand bergaf',
    'Totaal aantal sets', 'Totaal aantal herhalingen', 'Media', 'Tag'];

/** One GDPR-generation row; only the columns the importer uses are filled. */
function nlRow(id, overrides = {}) {
    const row = new Array(NL_HEADERS.length).fill('');
    Object.assign(row, {
        0: id, 1: `"22 nov 2026, 07:00:09"`.slice(1, -1), 2: 'Ochtendrit op mountainbike',
        3: 'Fietsrit', 5: '18201', 6: '87,62', 9: 'false', 11: 'xc fully',
        12: `activities/${id}.fit.gz`, 13: '70.0', 15: '18201.0', 16: '15262.0', 17: '87628.0',
        20: '109.0', 29: '88.0', 31: '161.0', 32: '450.0', 33: '163.0', 34: '3065.0',
        46: '187.0', 50: '0.0',
    });
    return {...row, ...overrides};
}

const csvLine = (headers, rows) => `${headers.join(',')}\n` +
    rows.map(row => row.map(value => /[",]/.test(String(value)) ? `"${String(value).replace(/"/g, '""')}"` : value)
        .join(',')).join('\n') + '\n';

/** A small FIT activity through the app's own encoder: four one-second samples with position. */
function fitBytes({latitudes = [52.0901, 52.0902, 52.0903, 52.0904], sport = 'cycling'} = {}) {
    const start = Date.UTC(2026, 10, 22, 7, 0, 9);
    const records = latitudes.map((latitude, index) => ({
        timestamp: start + index * 1000,
        position_lat: Math.round(latitude / 180 * 2 ** 31),
        position_long: Math.round((5.121 + index / 10000) / 180 * 2 ** 31),
        altitude: 10 + index, heart_rate: 150 + index, cadence: 88 + index,
        power: 210 + index * 10, distance: 5.7 * (index + 1),
    }));
    return fit.localActivity.encode({records, laps: [], events: [], ftp: 250, sport});
}

const tcx = `<?xml version="1.0" encoding="UTF-8"?>
<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2"><Activities>
<Activity Sport="Riding"><Id>2012-07-18T16:04:01Z</Id><Lap StartTime="2012-07-18T16:04:01Z"><Track>
<Trackpoint><Time>2012-07-18T16:04:01Z</Time><Position><LatitudeDegrees>52.0901</LatitudeDegrees><LongitudeDegrees>5.1211</LongitudeDegrees></Position><AltitudeMeters>10</AltitudeMeters><HeartRateBpm><Value>150</Value></HeartRateBpm><Cadence>88</Cadence><Extensions><TPX xmlns="http://www.garmin.com/xmlschemas/ActivityExtension/v2"><Watts>210</Watts></TPX></Extensions></Trackpoint>
<Trackpoint><Time>2012-07-18T16:04:02Z</Time><Position><LatitudeDegrees>52.0902</LatitudeDegrees><LongitudeDegrees>5.1212</LongitudeDegrees></Position><AltitudeMeters>12</AltitudeMeters><HeartRateBpm><Value>155</Value></HeartRateBpm><Cadence>90</Cadence><Extensions><TPX xmlns="http://www.garmin.com/xmlschemas/ActivityExtension/v2"><Watts>220</Watts></TPX></Extensions></Trackpoint>
</Track></Lap></Activity></Activities></TrainingCenterDatabase>`;

const service = () => new CoachingService(memoryStorage(), () => '2026-11-23T10:00:00Z');

beforeAll(async () => {
    await idb.start('strava-import-test', 8, ['session', 'workouts', 'activity']);
});

beforeEach(async () => {
    const records = await idb.getAllChecked?.('activity-data').catch?.(() => []) ?? [];
    for(const record of records) await idb.removeChecked('activity-data', record.id);
});

test('parseCsv handles quotes, embedded commas, CRLF and a UTF-8 BOM', () => {
    const text = '﻿"Activity ID","Activity Date"\r\n7000001,"22 nov 2026, 07:00:09"\r\n\r\n7000002,"He said ""fast"" and slow"\n';
    expect(parseCsv(text)).toEqual([['Activity ID', 'Activity Date'],
        ['7000001', '22 nov 2026, 07:00:09'], ['7000002', 'He said "fast" and slow']]);
});

test('csvNumber reads localized decimals and thousands separators, refusing the rest', () => {
    expect(csvNumber('87,62')).toBe(87.62);
    expect(csvNumber('18201')).toBe(18201);
    expect(csvNumber('18201.0')).toBe(18201);
    expect(csvNumber('1.234,56')).toBe(1234.56);
    expect(csvNumber('1,234.56')).toBe(1234.56);
    expect(csvNumber('12.345.678')).toBe(12345678);
    expect(csvNumber('1,234')).toBe(1234);
    expect(csvNumber('')).toBeNull();
    expect(csvNumber('n.v.t.')).toBeNull();
});

test('parseArchiveDate reads ISO, localized month names and en-US shapes as UTC', () => {
    expect(parseArchiveDate('2024-02-18 14:32:11 UTC')).toBe('2024-02-18T14:32:11.000Z');
    expect(parseArchiveDate('22 nov 2026, 07:00:09')).toBe('2026-11-22T07:00:09.000Z');
    expect(parseArchiveDate('18 feb. 2024, 14:32:11')).toBe('2024-02-18T14:32:11.000Z');
    expect(parseArchiveDate('18 févr. 2024, 14:32:11')).toBe('2024-02-18T14:32:11.000Z');
    expect(parseArchiveDate('9 apr 2016, 11:18:24')).toBe('2016-04-09T11:18:24.000Z');
    expect(parseArchiveDate('18 mrt 2016, 15:39:23')).toBe('2016-03-18T15:39:23.000Z');
    expect(parseArchiveDate('Feb 18, 2024, 2:32:11 PM')).toBe('2024-02-18T14:32:11.000Z');
    expect(parseArchiveDate('2024-02-18 16:32:11+02:00')).toBe('2024-02-18T14:32:11.000Z');
    expect(parseArchiveDate('wanneer dan ook')).toBeNull();
    expect(parseArchiveDate('18 xyz 2024, 14:32:11')).toBeNull();
});

test('resolveColumns maps the Dutch GDPR headers, the English bulk headers and unknown languages', () => {
    const dutch = resolveColumns(NL_HEADERS, []);
    expect(dutch).toEqual(expect.objectContaining({id: 0, date: 1, name: 2, type: 3, commute: 50,
        gear: 11, filename: 12, elapsed: 15, moving: 16, distance: 17, elevation: 20,
        averageCadence: 29, maximumHeartRate: 30, averageHeartRate: 31, maximumPower: 32,
        averagePower: 33, calories: 34, normalizedPower: 46}));
    const english = resolveColumns(EN_HEADERS.split(','), [enRideRow(1).split(',')]);
    expect(english).toEqual(expect.objectContaining({id: 0, date: 1, name: 2, type: 3, elapsed: 6,
        moving: 7, distance: 8, averageHeartRate: 9, maximumHeartRate: 10, elevation: 11}));
    // A completely unknown header language still resolves through value probing and the fixed
    // GDPR column order.
    const alien = resolveColumns(NL_HEADERS.map((header, index) => `Colonne ${index}`),
        [Object.values(nlRow('21082733336'))]);
    expect(alien).toEqual(expect.objectContaining({id: 0, date: 1, filename: 12, elapsed: 15,
        moving: 16, distance: 17, averagePower: 33}));
});

test('stravaActivity maps a GDPR row with localized values onto the shared vocabulary', () => {
    const values = Object.values(nlRow('21082733336'));
    const columns = resolveColumns(NL_HEADERS, [values]);
    const activity = stravaActivity(values, columns, '2026-11-23T10:00:00.000Z');
    expect(activity).toEqual(expect.objectContaining({id: 'strava:21082733336', source: 'strava',
        externalId: '21082733336', duration: 15262, elapsedTime: 18201, distance: 87628,
        elevation: 109, averagePower: 163, maximumPower: 450, normalizedPower: 187,
        averageHeartRate: 161, averageCadence: 88, sport: 'cycling', activityType: 'Ride',
        indoor: false, filename: 'activities/21082733336.fit.gz',
        archiveDate: '22 nov 2026, 07:00:09'}));
    expect(activity.details).toEqual(expect.objectContaining({type: 'Ride', gear: 'xc fully',
        commute: false, calories: 3065, source: 'strava-archive'}));
    // Display columns with a decimal comma resolve to the same number as the raw column.
    expect(csvNumber(values[columns.distance])).toBe(87628);
    expect(stravaActivity(['', ''], columns)).toBeNull();
});

test('stravaActivity translates localized type names for the sport classification', () => {
    const columns = resolveColumns(NL_HEADERS, [Object.values(nlRow('1'))]);
    const run = stravaActivity(Object.values(nlRow('2', {3: 'Hardlopen', 0: '2'})), columns, 'now');
    expect(run).toEqual(expect.objectContaining({sport: 'running', activityType: 'Run'}));
});

test('parseStravaGpx returns the route, the UTC start and per-second samples with honest gaps', () => {
    const gpx = parseStravaGpx(rideGpx);
    expect(gpx.start).toBe('2024-02-18T14:32:11.000Z');
    expect(gpx.route).toEqual([[52.0901, 5.1211], [52.0902, 5.1212], [52.0903, 5.1213], [52.0904, 5.1214]]);
    expect(gpx.routeAltitudes).toEqual([11, 12, 13, 14]);
    expect(gpx.streams.watts).toEqual([210, 220, 230, 240]);
    expect(gpx.streams.heartrate).toEqual([150, 155, 160, 165]);
    expect(gpx.streams.cadence).toEqual([88, 90, 92, 91]);
    expect(gpx.streams.altitude).toEqual([11, 12, 13, 14]);
    expect(() => parseStravaGpx('<!DOCTYPE gpx><!ENTITY x SYSTEM "file:">' + rideGpx)).toThrow('unsafe or oversized');
});

test('parseStravaFit reads samples, route and sport from the machine format', () => {
    const parsed = parseStravaFit(fitBytes());
    expect(parsed.start).toBe('2026-11-22T07:00:09.000Z');
    expect(parsed.sport).toBe('Ride');
    // Semicircle round-trips carry float error; locations agree to GPS precision.
    expect(parsed.route.map(([lat, lon]) => [+lat.toFixed(6), +lon.toFixed(6)]))
        .toEqual([[52.0901, 5.121], [52.0902, 5.1211], [52.0903, 5.1212], [52.0904, 5.1213]]);
    expect(parsed.routeAltitudes).toEqual([10, 11, 12, 13]);
    expect(parsed.streams.watts).toEqual([210, 220, 230, 240]);
    expect(parsed.streams.heartrate).toEqual([150, 151, 152, 153]);
    expect(parsed.streams.cadence).toEqual([88, 89, 90, 91]);
    expect(parsed.streams.altitude).toEqual([10, 11, 12, 13]);
    expect(() => parseStravaFit(new Uint8Array(4))).toThrow('empty');
});

test('parseStravaTcx reads samples, route and the English Sport attribute', () => {
    const parsed = parseStravaTcx(tcx);
    expect(parsed.start).toBe('2012-07-18T16:04:01.000Z');
    expect(parsed.sport).toBe('Ride');
    expect(parsed.route).toEqual([[52.0901, 5.1211], [52.0902, 5.1212]]);
    expect(parsed.streams.watts).toEqual([210, 220]);
    expect(parsed.streams.heartrate).toEqual([150, 155]);
});

test('importArchive imports the English bulk generation: summaries, routes and samples', async () => {
    const coaching = service();
    const result = await strava.importArchive(coaching, archiveFile({
        'activities.csv': `${EN_HEADERS}\n${enRideRow(1)}\n`,
        'activities/7000001_Morning_Ride.gpx': rideGpx,
    }));
    expect(result.imported).toBe(1);
    expect(result.routesStored).toBe(1);
    expect(result.streamsStored).toBe(1);
    const ride = coaching.data.activities.find(activity => activity.id === 'strava:7000001');
    expect(ride).toEqual(expect.objectContaining({source: 'strava', sport: 'cycling',
        averagePower: 210, maximumPower: 450, distance: 25347.5, day: '2024-02-18',
        start: '2024-02-18T14:32:11.000Z', hasPower: true, hasHeartRate: true}));
    const stored = decodeActivityData(await getActivityData('strava:7000001'));
    expect(stored.sport).toBe('cycling');
    expect(stored.map.latlngs).toHaveLength(4);
    expect(stored.map.altitudes).toEqual([11, 12, 13, 14]);
    expect(stored.streams.watts).toEqual([210, 220, 230, 240]);
});

test('incremental archive discovery runs before the activity-data budget evicts routes', async () => {
    const coaching = service();
    const beforeEviction = jest.fn(async () => {
        expect(await getActivityData('strava:7000001')).toBeNull();
    });
    const onRouteBatch = jest.fn(async ({activities: [activity]}) => {
        expect(activity).toMatchObject({id: 'strava:7000001', sport: 'cycling'});
        expect(activity.day).toBe('2024-02-18');
        expect(activity.routeAltitudes).toHaveLength(activity.latlngs.length);
        expect(await getActivityData(activity.id)).not.toBeNull();
        const cached = await getActivityClimbs(activity.id);
        expect(activity.inputFingerprint).toBe(cached.inputFingerprint);
        await scanImportedClimbRoutes([activity]);
        expect(await getActivityClimbs(activity.id)).toEqual(cached);
    });
    const result = await strava.importArchive(coaching, archiveFile({
        'activities.csv': `${EN_HEADERS}\n${enRideRow(1)}\n`,
        'activities/7000001_Morning_Ride.gpx': rideGpx,
    }), () => {}, {onRouteBatch, beforeEviction, budgetBytes: 1});
    expect(onRouteBatch).toHaveBeenCalledTimes(1);
    expect(beforeEviction).toHaveBeenCalledWith({
        activities: coaching.data.activities,
        result: expect.objectContaining({routesStored: 1, streamsStored: 1}),
    });
    expect(await getActivityData('strava:7000001')).toBeNull();
    expect(result).toEqual(expect.objectContaining({
        routesStored: 1, routesRetained: 0, streamsStored: 1, streamsRetained: 0,
        activityDataEvicted: 1,
    }));
});

test('large route batches are scanned and evicted incrementally during import', async () => {
    const coaching = service();
    const files = {'activities.csv': `${EN_HEADERS}\n`};
    for(let index = 1; index <= 4; index++) {
        files['activities.csv'] += `${enRideRow(index)}\n`;
        files[`activities/700000${index}_Morning_Ride.gpx`] = rideGpx;
    }
    const onRouteBatch = jest.fn(async ({activities}) => {
        expect(activities.length).toBeLessThanOrEqual(4);
        expect(await getActivityData(activities[0].id)).not.toBeNull();
    });
    const result = await strava.importArchive(
        coaching, archiveFile(files), () => {}, {onRouteBatch, budgetBytes: 1});
    expect(onRouteBatch).toHaveBeenCalledTimes(4);
    expect(result).toEqual(expect.objectContaining({
        routesStored: 4, routesRetained: 0, activityDataEvicted: 4,
    }));
    expect(await getActivityData('strava:7000001')).toBeNull();
});

test('importArchive imports the localized GDPR generation with .fit.gz files', async () => {
    const coaching = service();
    const fitEntry = gzipSync(fitBytes());
    const result = await strava.importArchive(coaching, archiveFile({
        'activities.csv': csvLine(NL_HEADERS, [Object.values(nlRow('21082733336'))]),
        'activities/21082733336.fit.gz': fitEntry,
    }), () => {}, {decompress});
    expect(result.activitiesFound).toBe(1);
    expect(result.imported).toBe(1);
    expect(result.routesStored).toBe(1);
    expect(result.streamsStored).toBe(1);
    expect(result.skippedTotal).toBe(0);
    const ride = coaching.data.activities.find(activity => activity.id === 'strava:21082733336');
    // The FIT file is the authority: its start time and samples win over the localized CSV.
    expect(ride).toEqual(expect.objectContaining({sport: 'cycling', activityType: 'Ride',
        start: '2026-11-22T07:00:09.000Z', day: '2026-11-22', averagePower: 163,
        normalizedPower: 187, distance: 87628, hasPower: true, hasHeartRate: true}));
    expect(ride.powerProfile.length).toBeGreaterThan(1);
    const stored = decodeActivityData(await getActivityData('strava:21082733336'));
    expect(stored.streams.watts).toEqual([210, 220, 230, 240]);
    expect(stored.map.latlngs).toHaveLength(4);
    expect(stored.map.altitudes).toEqual([10, 11, 12, 13]);
});

test('a ride with paused recording still stores climb-ready altitude per route point', async () => {
    // A real Strava GPX thins paused seconds: 77 trackpoints spread across 80 elapsed
    // seconds, so the per-second altitude stream has 80 samples while the route has 77
    // points — no stream alignment can reconcile that. The stored per-point route altitude
    // must still be exactly what the climb scan consumes.
    const start = Date.UTC(2024, 1, 18, 14, 32, 11);
    const points = Array.from({length: 80}, (_, index) => {
        if([9, 31, 57].includes(index)) return '';
        return `<trkpt lat="52.09" lon="${(5.121 + index * 0.0004).toFixed(4)}">` +
            `<ele>${(100 + index * 1.5).toFixed(1)}</ele>` +
            `<time>${new Date(start + index * 1000).toISOString()}</time></trkpt>`;
    }).filter(Boolean).join('\n');
    const thinnedGpx = `<?xml version="1.0" encoding="UTF-8"?>\n` +
        `<gpx xmlns="http://www.topografix.com/GPX/1/1" creator="StravaGPX" version="1.1">` +
        `<trk><name>Hill Repeats</name><trkseg>\n${points}\n</trkseg></trk></gpx>`;
    const coaching = service();
    const result = await strava.importArchive(coaching, archiveFile({
        'activities.csv': `${EN_HEADERS}\n${enRideRow(1)}\n`,
        'activities/7000001_Morning_Ride.gpx': thinnedGpx,
    }));
    expect(result.routesStored).toBe(1);
    const stored = decodeActivityData(await getActivityData('strava:7000001'));
    expect(stored.map.latlngs).toHaveLength(77);
    expect(stored.map.altitudes).toHaveLength(77);
    expect(stored.streams.altitude).toHaveLength(80);
    const candidates = scanClimbsBatch([{id: 'strava:7000001', day: '2024-02-18',
        sport: 'cycling', latlngs: stored.map.latlngs, routeAltitudes: stored.map.altitudes}]);
    expect(candidates).toHaveLength(1);
    expect(candidates[0]).toMatchObject({classification: 'climb', activityId: 'strava:7000001'});
});

test('importArchive reads .tcx.gz files for the pre-FIT era and takes the sport from the file', async () => {
    const coaching = service();
    const row = nlRow('19153957');
    Object.assign(row, {[12]: 'activities/19153957.tcx.gz', [3]: ''});
    const result = await strava.importArchive(coaching, archiveFile({
        'activities.csv': csvLine(NL_HEADERS, [Object.values(row)]),
        'activities/19153957.tcx.gz': gzipSync(encoder.encode(tcx)),
    }), () => {}, {decompress});
    expect(result.imported).toBe(1);
    const activity = coaching.data.activities.find(item => item.id === 'strava:19153957');
    expect(activity).toEqual(expect.objectContaining({sport: 'cycling', activityType: 'Ride',
        start: '2012-07-18T16:04:01.000Z'}));
});

test('an unrecognized CSV layout fails loudly instead of importing nothing silently', async () => {
    const coaching = service();
    const archive = archiveFile({'activities.csv': 'un,related,headers\nabc,def,ghi\n'});
    await expect(strava.importArchive(coaching, archive)).rejects.toThrow('unrecognized column layout');
});

test('invalid rows are skipped with readable reasons and counted truthfully', async () => {
    const coaching = service();
    const badId = new Array(NL_HEADERS.length).fill('');
    Object.assign(badId, {1: '22 nov 2026, 07:00:09', 2: 'No id', 5: '600', 15: '600.0'});
    const badDate = new Array(NL_HEADERS.length).fill('');
    Object.assign(badDate, {0: '7000003', 2: 'No file ride', 15: '3600.0', 16: '3000.0', 17: '10000.0', 1: 'onleesbaar'});
    const good = nlRow('21082733336');
    const result = await strava.importArchive(coaching, archiveFile({
        'activities.csv': csvLine(NL_HEADERS, [Object.values(badId), Object.values(badDate), Object.values(good)]),
    }), () => {}, {decompress});
    expect(result.activitiesFound).toBe(3);
    expect(result.imported).toBe(1);
    expect(result.skippedTotal).toBe(2);
    expect(result.skipped).toEqual(expect.arrayContaining([
        expect.stringContaining('missing activity id or duration'),
        expect.stringContaining('unreadable activity date')]));
});

test('re-importing an archive refreshes the same activities instead of duplicating them', async () => {
    const coaching = service();
    const file = archiveFile({
        'activities.csv': `${EN_HEADERS}\n${enRideRow(1)}\n`,
        'activities/7000001_Morning_Ride.gpx': rideGpx});
    await strava.importArchive(coaching, file);
    const second = await strava.importArchive(coaching, file);
    expect(second.imported).toBe(0);
    expect(second.updated).toBe(1);
    expect(coaching.data.activities).toHaveLength(1);
});

test('an activity already in the history from Intervals.icu is skipped, not double-counted', async () => {
    const coaching = service();
    await coaching.importActivities([{id: 'intervals:42', source: 'intervals', externalId: '42',
        start: '2024-02-18T14:32:11Z', duration: 3600, details: {stravaId: '7000001'}}]);
    const result = await strava.importArchive(coaching, archiveFile({
        'activities.csv': `${EN_HEADERS}\n${enRideRow(1)}\n`}));
    expect(result.imported).toBe(0);
    expect(result.skippedTotal).toBe(1);
    expect(result.skipped[0]).toContain('already in the history from an Intervals.icu import');
    expect(coaching.data.activities).toHaveLength(1);
});

test('a GPX file with hostile markup keeps its summary but reports the route as unavailable', async () => {
    const coaching = service();
    const result = await strava.importArchive(coaching, archiveFile({
        'activities.csv': `${EN_HEADERS}\n${enRideRow(1)}\n`,
        'activities/7000001_Morning_Ride.gpx': `<!DOCTYPE gpx><!ENTITY x SYSTEM "file:">${rideGpx}`}));
    expect(result.imported).toBe(1);
    expect(result.skippedTotal).toBe(1);
    expect(result.skipped[0]).toContain('route and samples unavailable');
    expect(coaching.data.activities.find(activity => activity.id === 'strava:7000001')
        .averagePower).toBe(210);
});

test('archives without activities.csv, empty exports and oversized files fail loudly', async () => {
    const coaching = service();
    await expect(strava.importArchive(coaching, archiveFile({'profile.csv': 'id,name\n1,athlete'})))
        .rejects.toThrow('no activities.csv');
    const result = await strava.importArchive(coaching, archiveFile({'activities.csv': EN_HEADERS + '\n'}));
    expect(result).toEqual(expect.objectContaining({activitiesFound: 0, imported: 0}));
    const huge = {size: 3 * 1024 * 1024 * 1024, arrayBuffer: async () => { throw new Error('not read'); }};
    await expect(strava.importArchive(coaching, huge)).rejects.toThrow('too large to import');
    await expect(strava.importArchive(coaching, null)).rejects.toThrow('Choose the Strava export ZIP file');
});
