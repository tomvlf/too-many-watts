/*
 * strava.js: offline import of the Strava archive the athlete downloads from their own Strava
 * account ("Download your data", the export_*.zip file). No Strava account is connected and no
 * network request is made: activity summaries come from the archive's activities.csv, and the
 * GPS route, per-second sensor samples and (for FIT/TCX archives) the authoritative start time
 * and sport from the per-activity files. Records flow through the same Coach normalizer and
 * coaching service as Intervals.icu imports, so they feed the calendar, analytics and Coach
 * identically; routes and samples are cached in the local activity-data store for maps,
 * segments, the heatmap and similar efforts.
 *
 * Strava localizes the archive by athlete locale: both the CSV header names and the date,
 * number and activity-type values are translated, and two export generations ship with
 * different column sets. The import therefore resolves columns structurally — known header
 * names first, then language-independent value probing against the fixed GDPR-generation
 * layout — and reads values through locale-tolerant number, date and type mapping. FIT and TCX
 * activity files are machine formats, so their timestamps and sport classifications are the
 * authority wherever present.
 *
 * Honesty rules: the CSV has no time-zone column, so none is invented — start timestamps come
 * from the activity file (authoritative UTC) or are read from the CSV as UTC; sensor samples
 * land on a per-second elapsed timeline where missing seconds stay null instead of being
 * interpolated; activities whose summary cannot be validated are skipped with a readable
 * reason, and an unrecognized CSV layout fails loudly instead of silently importing nothing.
 */

import { sportForType } from '../coaching/activity-types.js';
import { normalizeActivity } from '../coaching/normalizer.js';
import { encodeActivityData, putActivityData, evictActivityData,
    getAllActivityDataKeys, TOTAL_BUDGET_BYTES } from '../storage/activity-data.js';
import {storedClimbInputFingerprint} from '../storage/activity-climbs.js';
import { signatureFor } from '../activity/route-signature.js';
import { compactProfile } from './intervals-data.js';
import { openZip } from './zip.js';
import { ACTIVITY_FILE_PATTERN, readStravaActivityFile } from './strava-file.js';

export const MAX_ARCHIVE_BYTES = 2 * 1024 * 1024 * 1024;
const MAX_CSV_BYTES = 64 * 1024 * 1024;
const MAX_SKIPPED_REPORTED = 50;
const BATCH_ACTIVITIES = 50;
const IMPORT_EVICTION_CHUNK_BYTES = 8 * 1024 * 1024;
const CSV_NAME = 'activities.csv';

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

/**
 * Read a localized number. Strava's display columns use the athlete's locale ("87,62", "1,234"),
 * while the raw metric columns use plain decimals; both resolve here. Ambiguous three-digit
 * groups after a lone separator read as thousands, the common convention; anything unrecognized
 * returns null rather than a guessed value.
 */
export function csvNumber(value) {
    if(typeof value === 'number') return Number.isFinite(value) ? value : null;
    if(typeof value !== 'string') return null;
    let text = value.trim().replace(/[\s\u00A0\u202F]/g, '');
    if(!text) return null;
    const lastComma = text.lastIndexOf(',');
    const lastDot = text.lastIndexOf('.');
    if(lastComma >= 0 && lastDot >= 0) {
        // Both separators appear: the later one is the decimal separator, the other thousands.
        text = lastComma > lastDot ? text.replace(/\./g, '').replace(',', '.') : text.replace(/,/g, '');
    } else if(lastComma >= 0) {
        const groups = text.split(',');
        text = groups.length > 2 || groups[groups.length - 1].length === 3
            ? text.replace(/,/g, '') : text.replace(',', '.');
    } else if(text.split('.').length > 2) {
        text = text.replace(/\./g, '');
    }
    if(!/^-?\d+(\.\d+)?$/.test(text)) return null;
    const parsed = Number(text);
    return Number.isFinite(parsed) ? parsed : null;
}

/** Lowercase, diacritics-stripped, letters-and-digits-only form of a header or type name. */
const normalizeLabel = value => String(value ?? '').normalize('NFD')
    .replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9\u0430-\u044f]/g, '');

/**
 * Month tokens for every language Strava's interface ships (abbreviations and short forms),
 * normalized like the headers. All tokens for one month agree across languages, so one table
 * covers every documented locale; an unknown token fails to parse instead of being guessed.
 */
const MONTHS = {
    jan: 0, janv: 0, ene: 0, gen: 0, ian: 0, sty: 0, led: 0, oca: 0, tam: 0,
    feb: 1, fevr: 1, sub: 1, lut: 1, uno: 1, hel: 1, febr: 1,
    mar: 2, mrt: 2, mrz: 2, mars: 2, maa: 2, bre: 2, marc: 2, mart: 2, abralt: 2,
    apr: 3, avr: 3, abr: 3, kwi: 3, dub: 3, nis: 3, huh: 3,
    may: 4, mei: 4, mai: 4, maj: 4, mag: 4, tou: 4,
    jun: 5, juni: 5, juin: 5, iun: 5, cen: 5, haz: 5, kes: 5, kve: 5,
    jul: 6, juli: 6, juil: 6, iul: 6, cec: 6, tem: 6, hei: 6, lip: 6,
    aug: 7, ago: 7, aout: 7, sie: 7, srp: 7, elo: 7, agu: 7,
    sep: 8, sept: 8, szept: 8, syy: 8, wrz: 8, zar: 8, eyl: 8, set: 8,
    oct: 9, okt: 9, ott: 9, out: 9, eki: 9, lok: 9, rij: 9, paz: 9,
    nov: 10, kas: 10, lis: 10,
    dec: 11, dez: 11, des: 11, dic: 11, gru: 11, jou: 11, pro: 11, ara: 11,
};

/**
 * Read an activities.csv timestamp as UTC. Strava localizes the date column, so the shapes are:
 * ISO-like "2024-02-18 14:32:11 UTC", localized "18 feb. 2024, 14:32" / "22 nov 2026, 07:00:09",
 * and en-US "Feb 18, 2024, 2:32:11 PM". Explicit offsets are kept; zone-less text is UTC, because
 * the archive records dates that way. Unrecognized text returns null so the caller can skip the
 * activity with a reason instead of guessing.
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
    const localized = /^(\d{1,2})\s*\.?\s*([A-Za-zÀ-ɏЀ-ӿ]+)\.?\s+(\d{4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?$/u.exec(text);
    if(localized) {
        const month = MONTHS[normalizeLabel(localized[2])];
        if(month === undefined) return null;
        return new Date(Date.UTC(+localized[3], month, +localized[1], +localized[4], +localized[5],
            localized[6] ? +localized[6] : 0)).toISOString();
    }
    const us = /^([A-Za-z]{3,})\.? (\d{1,2}), (\d{4}), (\d{1,2}):(\d{2}):(\d{2}) (AM|PM)$/i.exec(text);
    if(us) {
        const month = MONTHS[normalizeLabel(us[1])];
        if(month === undefined) return null;
        const hour = (us[7].toUpperCase() === 'PM' ? 12 : 0) + (+us[4] % 12);
        return new Date(Date.UTC(+us[3], month, +us[2], hour, +us[5], +us[6])).toISOString();
    }
    return null;
}

/**
 * Localized activity-type names (normalized) to the English Strava types the sport mapping
 * understands. English values pass through unchanged; unknown localized types stay themselves
 * and fall back to 'other' rather than being guessed.
 */
const typeAliases = {
    fietsrit: 'Ride', virtuelefietsrit: 'VirtualRide', mountainbikerit: 'MountainBikeRide',
    gravelrit: 'GravelRide', hardlopen: 'Run', virtueelhardlopen: 'VirtualRun', trailrun: 'TrailRun',
    wandelen: 'Walk', bergwandelen: 'Hike', zwemmen: 'Swim', gewichtheffen: 'WeightTraining',
    yoga: 'Yoga', roeien: 'Rowing',
    radfahren: 'Ride', virtuellesradfahren: 'VirtualRide', mountainbikeritde: 'MountainBikeRide',
    lauf: 'Run', virtuell: 'VirtualRun', wandern: 'Walk', schwimmen: 'Swim',
    velosorteie: 'Ride', sortievelo: 'Ride', course: 'Run', marche: 'Walk', natation: 'Swim',
    paseoenbicicleta: 'Ride', correr: 'Run', caminata: 'Walk', natacion: 'Swim',
    uscita: 'Ride', corsa: 'Run', camminata: 'Walk', nuotata: 'Swim',
};

const typeFor = value => {
    const text = typeof value === 'string' ? value.trim() : '';
    if(!text) return 'Other';
    return typeAliases[normalizeLabel(text)] ?? text;
};

/** Header names (normalized) for each logical field, across the known export generations. */
const columnAliases = {
    id: ['activityid', 'activiteitsid', 'id'],
    date: ['activitydate', 'datumvanactiviteit', 'startdatelocal', 'startdate'],
    name: ['activityname', 'naamactiviteit'],
    type: ['activitytype', 'activiteitstype'],
    description: ['activitydescription', 'beschrijvingvanactiviteit'],
    gear: ['activitygear', 'uitrustingvooractiviteit'],
    commute: ['commute', 'woonwerkverkeer'],
    filename: ['filename', 'bestandsnaam', 'activityfilename'],
    elapsed: ['elapsedtime', 'verstrektijd'],
    moving: ['movingtime', 'beweegtijd'],
    distance: ['distance', 'afstand'],
    elevation: ['elevationgain', 'totalestijging', 'totalelevationgain'],
    maximumHeartRate: ['maxheartrate', 'maxhartslag'],
    averageHeartRate: ['averageheartrate', 'gemiddeldehartslag'],
    averageCadence: ['averagecadence', 'gemiddeldecadans'],
    maximumPower: ['maxwatts', 'maximaalwattage'],
    averagePower: ['averagewatts', 'gemiddeldwattage'],
    calories: ['calories', 'calorieen'],
    normalizedPower: ['weightedaveragepower', 'gewogengemiddeldvermogen'],
};

/**
 * Resolve which CSV column carries each logical field, by header name first and then — for
 * locales whose header names are not in the alias table — by language-independent probing:
 * the id and file-name columns are recognized by their value shapes, and the newer GDPR-style
 * export (104 columns, file name at index 12) has the same column order in every language, so
 * its fixed layout resolves the rest. The last matching header wins, because that generation
 * repeats display columns (localized units) before raw metric columns (plain seconds, metres,
 * watts). Returns a {field → column index} map; unresolved fields stay missing.
 */
export function resolveColumns(headers, rows) {
    const normalized = headers.map(normalizeLabel);
    const columns = {};
    for(const [field, aliases] of Object.entries(columnAliases)) {
        for(let index = 0; index < normalized.length; index++) {
            if(aliases.includes(normalized[index])) columns[field] = index;
        }
    }
    if(columns.id != null && columns.elapsed != null) return columns;

    // Structural probing for unknown locales: value shapes never localize.
    const isDigits = /^[0-9]+$/;
    const share = (index, test) => rows.length
        ? rows.filter(row => {
            const value = String(row[index] ?? '').trim();
            return value !== '' && test(value);
        }).length / rows.length : 0;
    if(columns.id == null) {
        const idIndex = headers.findIndex((header, index) => share(index, value => isDigits.test(value)) >= 0.9);
        if(idIndex >= 0) columns.id = idIndex;
    }
    if(columns.filename == null) {
        const fileIndex = headers.findIndex((header, index) =>
            share(index, value => /^activities\/\d+\./i.test(value)) >= 0.9);
        if(fileIndex >= 0) columns.filename = fileIndex;
    }
    if(columns.date == null) {
        const dateIndex = headers.findIndex((header, index) =>
            share(index, value => /(^|[^0-9])\d{4}[^0-9]/.test(value) && /\d{1,2}:\d{2}/.test(value)) >= 0.8);
        if(dateIndex >= 0) columns.date = dateIndex;
    }
    // The GDPR generation repeats localized display columns before raw metrics; its layout is
    // fixed across languages, so validate the anchors and resolve the rest positionally.
    if(headers.length >= 60 && columns.id === 0 && columns.filename === 12) {
        const layout = {name: 2, type: 3, description: 4, commute: 9, gear: 11,
            elapsed: 15, moving: 16, distance: 17, elevation: 20, averageCadence: 29,
            maximumHeartRate: 30, averageHeartRate: 31, maximumPower: 32, averagePower: 33,
            calories: 34, normalizedPower: 46, date: 1};
        // Positions are trusted only when the elapsed column really dominates its moving column.
        const elapsedAt = layout.elapsed, movingAt = layout.moving;
        const plausible = rows.filter(row => {
            const elapsed = csvNumber(row[elapsedAt]), moving = csvNumber(row[movingAt]);
            return elapsed != null && moving != null && elapsed >= moving;
        }).length;
        if(plausible >= rows.length * 0.5 || !rows.length) {
            for(const [field, index] of Object.entries(layout)) {
                if(columns[field] == null) columns[field] = index;
            }
        }
    }
    return columns;
}

/** Boolean columns localize as true/false and as 1.0/0.0 in the raw group; both resolve here. */
const commuteFlag = value => {
    const text = String(value ?? '').trim().toLowerCase();
    if(['true', '1', '1.0'].includes(text)) return true;
    if(['false', '0', '0.0'].includes(text)) return false;
    return null;
};

/**
 * Map one activities.csv row (an array of values plus the resolved column map) onto the shared
 * activity vocabulary; null when the row has no identity or duration. The file-derived sport
 * classification (FIT/TCX) wins over the localized CSV type when the caller has one.
 */
export function stravaActivity(values, columns, syncedAt, fileSport = null) {
    if(!Array.isArray(values) || !columns) return null;
    const at = field => columns[field] != null ? String(values[columns[field]] ?? '') : '';
    const id = /^\d{1,20}$/.test(at('id').trim()) ? at('id').trim() : null;
    const duration = csvNumber(at('moving')) ?? csvNumber(at('elapsed'));
    if(!id || !duration || duration < 1) return null;
    const type = fileSport || typeFor(at('type')) || 'Other';
    const details = {};
    const detailText = (key, value) => {
        if(typeof value === 'string' && value.trim()) details[key] = value.slice(0, 2000);
    };
    detailText('description', at('description'));
    detailText('gear', at('gear'));
    const commute = commuteFlag(at('commute'));
    if(commute != null) details.commute = commute;
    const calories = csvNumber(at('calories'));
    if(calories != null) details.calories = calories;
    details.type = type;
    details.source = 'strava-archive';
    const name = at('name').trim();
    return {
        id: `strava:${id}`, externalId: id, source: 'strava', providerIds: {strava: id},
        name: name || undefined,
        duration,
        movingTime: csvNumber(at('moving')), elapsedTime: csvNumber(at('elapsed')),
        distance: csvNumber(at('distance')), elevation: csvNumber(at('elevation')),
        averagePower: csvNumber(at('averagePower')), maximumPower: csvNumber(at('maximumPower')),
        normalizedPower: csvNumber(at('normalizedPower')),
        averageHeartRate: csvNumber(at('averageHeartRate')), maximumHeartRate: csvNumber(at('maximumHeartRate')),
        averageCadence: csvNumber(at('averageCadence')),
        sport: sportForType(type), activityType: type,
        indoor: /^Virtual/i.test(type),
        hasIntervals: false, details, syncedAt, rawReference: id,
        filename: at('filename').trim() || null,
        archiveDate: at('date') || null,
    };
}

let importing = false;

/**
 * Import a Strava archive ZIP into the coaching service and the local activity-data store.
 * The whole batch is validated first (invalid rows are skipped with reasons), coaching state is
 * committed in batches so progress stays visible, and the result reports what happened — never a
 * bare success when activities were skipped or dropped by the history limit.
 */
export async function importArchive(service, file, onProgress = () => {}, {
    decompress, onRouteBatch = null, beforeEviction = null, budgetBytes,
} = {}) {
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
        streamsStored: 0, skipped, skippedTotal: 0, truncated: 0};
    let storedActivityData = false;
    let importCompleted = false;
    const routeIds = new Set();
    const streamIds = new Set();
    const routeBatch = [];
    let bytesSinceEviction = 0;
    const evictionThreshold = Math.min(IMPORT_EVICTION_CHUNK_BYTES,
        Math.max(1, (budgetBytes ?? TOTAL_BUDGET_BYTES) / 10));
    const evictImportedData = async () => {
        const count = await evictActivityData(budgetBytes);
        result.activityDataEvicted = (result.activityDataEvicted ?? 0) + count;
        bytesSinceEviction = 0;
    };
    const flushRouteBatch = async () => {
        if(!routeBatch.length) return;
        const pending = routeBatch.splice(0);
        if(typeof onRouteBatch === 'function') await onRouteBatch({activities: pending, result});
    };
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
        const valueRows = rows.slice(1);
        const columns = resolveColumns(headers, valueRows);
        if(columns.id == null) {
            throw new Error(`This archive's activities.csv has an unrecognized column layout. ` +
                `Please report the first line of the file. Detected columns: ` +
                `${headers.slice(0, 6).join(', ') || 'none'}`);
        }
        result.activitiesFound = valueRows.length;
        const filesByActivity = new Map();
        for(const name of zip.names) {
            if(!ACTIVITY_FILE_PATTERN.test(name)) continue;
            const id = /^activities\/(\d{1,20})/.exec(name)?.[1];
            if(id && !filesByActivity.has(id)) filesByActivity.set(id, name);
        }
        const preExisting = service?.data?.activities?.length ?? 0;
        const syncedAt = new Date().toISOString();
        const field = (values, name) => columns[name] != null ? String(values[columns[name]] ?? '').trim() : '';
        const label = values => `${field(values, 'date') || 'undated'} ${field(values, 'name') || field(values, 'id') || 'activity'}`;
        const skip = (values, reason) => {
            result.skippedTotal++;
            if(skipped.length < MAX_SKIPPED_REPORTED) skipped.push(`${label(values)} (${reason})`);
        };
        let batch = [];
        let processed = 0;
        const flush = async () => {
            if(!batch.length) return;
            await service.importActivities(batch);
            batch = [];
        };
        for(const values of valueRows) {
            const activity = stravaActivity(values, columns, syncedAt);
            if(!activity) { skip(values, 'missing activity id or duration'); processed++; continue; }
            // Intervals.icu keeps Strava-origin activities out of its API but records their Strava
            // id; an activity already in the history through Intervals.icu is not imported twice.
            if(service.data.activities.some(entry => String(entry.details?.stravaId ?? '') === activity.externalId)) {
                skip(values, 'already in the history from an Intervals.icu import');
                processed++;
                continue;
            }
            let start = null;
            let fileData = null;
            const namedFile = activity.filename && zip.entry(activity.filename) ? activity.filename : null;
            const fileName = namedFile || filesByActivity.get(activity.externalId);
            const entry = fileName ? zip.entry(fileName) : null;
            if(entry && entry.size > 32 * 1024 * 1024) {
                skip(values, `activity file too large (${Math.round(entry.size / (1024 * 1024))} MB)`);
            } else if(fileName) {
                try {
                    const parsed = await readStravaActivityFile(fileName, zip.read, decompress ? {decompress} : {});
                    start = parsed.start;
                    if(parsed.sport) activity.sport = sportForType(parsed.sport);
                    activity.activityType = parsed.sport || activity.activityType;
                    if(parsed.route || parsed.streams) fileData = parsed;
                } catch(error) {
                    skip(values, `route and samples unavailable: ${error.message}`);
                }
            }
            if(!start) start = parseArchiveDate(activity.archiveDate);
            if(!start) { skip(values, 'unreadable activity date'); processed++; continue; }
            activity.start = start;
            activity.powerProfile = fileData?.streams?.watts
                ? compactProfile(fileData.streams.watts) ?? undefined : undefined;
            activity.heartRateProfile = fileData?.streams?.heartrate
                ? compactProfile(fileData.streams.heartrate) ?? undefined : undefined;
            let normalizedActivity;
            try {
                normalizedActivity = normalizeActivity(activity, service.data.profile || undefined);
            } catch(error) {
                skip(values, error.message);
                processed++;
                continue;
            }
            const exists = service.data.activities.some(entry => entry.id === activity.id);
            if(fileData) {
                try {
                    const packed = encodeActivityData({
                        id: activity.id, externalId: activity.externalId, analyzed: null,
                        start, day: normalizedActivity.day, sport: activity.sport,
                        indoor: activity.indoor === true, streams: fileData.streams,
                        advertisedStreamTypes: Object.keys(fileData.streams ?? {}),
                        altitudeSource: fileData.streams?.altitude?.some(value => value != null)
                            ? 'gpx-altitude' : null,
                        unavailableResources: [],
                        route: fileData.route
                            ? {latlngs: fileData.route, altitudes: fileData.routeAltitudes} : undefined,
                        signature: fileData.route ? signatureFor(fileData.route) : undefined,
                    });
                    await putActivityData(packed, {evict: false});
                    bytesSinceEviction += packed.bytes || 0;
                    storedActivityData = true;
                    if(fileData.route) {
                        routeIds.add(activity.id);
                        result.routesStored++;
                        routeBatch.push({
                            id: activity.id,
                            inputFingerprint: storedClimbInputFingerprint(packed),
                            day: normalizedActivity.day,
                            sport: activity.sport,
                            indoor: activity.indoor === true,
                            latlngs: fileData.route,
                            routeAltitudes: fileData.routeAltitudes,
                            altitudeSource: fileData.streams?.altitude?.some(value => value != null)
                                ? 'gpx-altitude' : null,
                        });
                    }
                    if(fileData.streams) {
                        streamIds.add(activity.id);
                        result.streamsStored++;
                    }
                } catch(error) {
                    skip(values, `route and samples could not be cached: ${error.message}`);
                }
            }
            if(routeBatch.length >= 4) await flushRouteBatch();
            if(bytesSinceEviction >= evictionThreshold) {
                await flushRouteBatch();
                await evictImportedData();
            }
            if(exists) result.updated++;
            else result.imported++;
            batch.push(normalizedActivity);
            processed++;
            if(processed % 10 === 0) onProgress({processed, total: valueRows.length});
            if(batch.length >= BATCH_ACTIVITIES) await flush();
        }
        await flushRouteBatch();
        await flush();
        onProgress({processed, total: valueRows.length});
        result.truncated = Math.max(0, preExisting + result.imported - (service.data.activities?.length ?? 0));
        await service.advance();
        if(typeof beforeEviction === 'function') {
            await beforeEviction({activities: service.data.activities ?? [], result});
        }
        importCompleted = true;
        return result;
    } finally {
        if(storedActivityData) {
            try {
                await evictImportedData();
                const retainedIds = new Set((await getAllActivityDataKeys())
                    .map(String));
                result.routesRetained = [...routeIds].filter(id => retainedIds.has(String(id))).length;
                result.streamsRetained = [...streamIds].filter(id => retainedIds.has(String(id))).length;
            } catch(error) {
                if(importCompleted) {
                    throw new Error(`History was imported, but route-data cleanup failed: ${error.message}`);
                }
                console.warn('Activity data budget cleanup failed:', error.message);
            }
        }
        importing = false;
    }
}

export default {importArchive, MAX_ARCHIVE_BYTES};
