/**
 * Creates and restores a downloadable copy of this browser's training data. A backup is a JSON text
 * file; recorded FIT files are converted to text so they fit inside it. Version 2 includes coaching,
 * device data, the full synced activity data (sensor streams, GPS route, route signature) and the
 * detected-segment state (pending suggestions and dismissed fingerprints). Only listed settings are
 * copied: integration API keys are deliberately excluded.
 */

import { CoachingService, validateCoachingState } from '../coaching/service.js';
import { openCoachingStorage } from '../coaching/storage.js';
import { microcycleAuditTrail } from '../coaching/microcycle-history.js';
import {validActivityClimbStats} from '../analysis/activity-climbs.js';

const SETTINGS = ['ftp', 'weight', 'theme', 'colorScheme', 'dockMode', 'measurement', 'volume',
    'dataTileSwitch', 'maps', 'segmentAutoDiscovery'];

// Mirrors DISCOVERY_STATE_KEY in segment-discovery.js: pending and dismissed auto-detected segments.
const SEGMENT_DISCOVERY_STATE_KEY = 'too-many-watts-segment-discovery-v1';

// Bounds keep a hand-edited or hostile backup from exhausting memory before validation finishes.
const MAX_RECORDS = 10000;
const MAX_ACTIVITY_BYTES = 50 * 1024 * 1024;
const MAX_TOTAL_ACTIVITY_BYTES = 250 * 1024 * 1024;

/**
 * The largest restore file the settings screen accepts. The largest backup this app can export is
 * the activity recording and packed activity-data budgets base64-expanded, so this guard rejects
 * absurd files without ever refusing a file the app created itself.
 */
export const MAX_BACKUP_FILE_BYTES =
    Math.ceil((MAX_TOTAL_ACTIVITY_BYTES + TOTAL_BUDGET_BYTES) * 4 / 3) + 1024 * 1024;

const isPlainObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const validBackupSegment = segment => isPlainObject(segment) &&
    (segment.climbStats == null || validActivityClimbStats(segment.climbStats)) &&
    typeof segment.id === 'string' && Boolean(segment.id) &&
    typeof segment.name === 'string' && typeof segment.latlngs === 'string' &&
    (segment.altitude == null || typeof segment.altitude === 'string') &&
    (segment.source == null || ['manual', 'auto'].includes(segment.source)) &&
    (segment.sport == null || ['cycling', 'running'].includes(segment.sport)) &&
    (segment.classification == null || ['flat', 'sprint', 'climb'].includes(segment.classification)) &&
    (segment.climbCategory == null || ['hc', 'cat-1', 'cat-2', 'cat-3', 'cat-4',
        'short-hill', 'standard-climb', 'mountain-pass'].includes(segment.climbCategory)) &&
    (segment.climbCategoryVersion == null || Number.isInteger(segment.climbCategoryVersion)) &&
    (segment.climbConfidence == null || ['provisional', 'suggested', 'automatic']
        .includes(segment.climbConfidence)) &&
    (segment.directional == null || typeof segment.directional === 'boolean') &&
    (segment.fingerprint == null ||
        (typeof segment.fingerprint === 'string' && segment.fingerprint.length <= 100)) &&
    (segment.evidenceCount == null ||
        (Number.isInteger(segment.evidenceCount) && segment.evidenceCount >= 0)) &&
    (segment.evidenceDays == null ||
        (Number.isInteger(segment.evidenceDays) && segment.evidenceDays >= 0)) &&
    (segment.discoveryVersion == null || Number.isInteger(segment.discoveryVersion)) &&
    (segment.enabled == null || typeof segment.enabled === 'boolean') &&
    (segment.altitudeSource == null ||
        ['gps-altitude', 'dem-altitude', 'intervals-altitude', 'gpx-altitude']
            .includes(segment.altitudeSource));

/** Accept a base64 field of a packed activity-data record, mirroring the activity blob check. */
const packedField = text => typeof text === 'string' && text.length % 4 === 0 &&
    /^[A-Za-z0-9+/]*={0,2}$/.test(text);

/**
 * Check one packed activity-data record (sensor streams, GPS route, route signature) from a backup
 * and return its decoded byte size so the caller can bound the total. These records are already
 * base64-packed text and are stored unchanged; only their shape is validated here.
 */
function backupActivityDataBytes(record) {
    if(!isPlainObject(record) || typeof record.id !== 'string' || !record.id ||
        (record.streams != null && !isPlainObject(record.streams)) ||
        (record.route != null && !isPlainObject(record.route)) ||
        (record.signature != null && !isPlainObject(record.signature))) {
        throw new Error('Invalid activity data in local backup.');
    }
    let bytes = 0;
    const count = text => {
        if(text == null) return;
        if(!packedField(text)) throw new Error('Invalid activity data in local backup.');
        bytes += text.length * 3 / 4;
    };
    for(const value of Object.values(record.streams ?? {})) count(value);
    count(record.route?.latlngs);
    count(record.route?.indexes);
    count(record.signature?.cells);
    count(record.signature?.waypoints);
    return bytes;
}

/**
 * Check the detected-segment discovery state from a backup: pending suggestions and dismissed
 * fingerprints. Bounds match the writer in segment-discovery.js (200 suggestions, 500 dismissals)
 * so a hand-edited backup cannot smuggle in an unbounded list.
 */
const validBackupSegmentDiscovery = state => isPlainObject(state) &&
    Array.isArray(state.suggestions) && state.suggestions.length <= 200 &&
    state.suggestions.every(suggestion => isPlainObject(suggestion) &&
        typeof suggestion.fingerprint === 'string' && suggestion.fingerprint.length > 0 &&
        suggestion.fingerprint.length <= 100) &&
    Array.isArray(state.dismissed) && state.dismissed.every(fingerprint =>
        typeof fingerprint === 'string' && fingerprint.length > 0 && fingerprint.length <= 100) &&
    state.dismissed.length <= 500 &&
    (state.dismissedClimbs == null || (Array.isArray(state.dismissedClimbs) &&
        state.dismissedClimbs.length <= 1000 && state.dismissedClimbs.every(climb =>
            isPlainObject(climb) && ['cycling', 'running'].includes(climb.sport) &&
            Array.isArray(climb.start) && climb.start.length >= 2 &&
            climb.start.every(Number.isFinite) &&
            Array.isArray(climb.finish) && climb.finish.length >= 2 &&
            climb.finish.every(Number.isFinite) &&
            (climb.points == null || (Array.isArray(climb.points) &&
                climb.points.length <= 250 && climb.points.length >= 2 &&
                climb.points.every(point => Array.isArray(point) && point.length >= 2 &&
                    point.every(Number.isFinite)))) &&
            Number.isFinite(climb.distance) && climb.distance > 0))) &&
    (state.discoveryVersion == null || Number.isInteger(state.discoveryVersion)) &&
    (state.lastCompletedAt == null || typeof state.lastCompletedAt === 'string');

/** Decode one base64 activity recording with format and size checks before allocating the blob. */
function decodeActivity(record) {
    const text = record?.blob;
    if(typeof text !== 'string' || text.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(text)) {
        throw new Error('Invalid activity data in local backup.');
    }
    let bytes;
    try { bytes = Uint8Array.from(atob(text), character => character.charCodeAt(0)); }
    catch { throw new Error('Invalid activity data in local backup.'); }
    if(bytes.byteLength > MAX_ACTIVITY_BYTES) throw new Error('An activity in this backup is too large.');
    return bytes;
}

/**
 * Open the existing ride/workout database, refusing to back up an uninitialized or blocked store
 * rather than presenting an empty backup as success.
 */
async function openDatabase() {
    return new Promise((resolve, reject) => {
        // Open at the app's current schema version: opening an existing database below its real
        // version fails with a VersionError, which would make every backup/restore fail on any
        // install that has already booted once.
        const request = window.indexedDB.open(accountDatabase(), MAIN_DB_VERSION);
        request.onsuccess = () => {
            const database = request.result;
            if(!['workouts', 'activity'].every(name => database.objectStoreNames.contains(name))) {
                database.close();
                reject(new Error('App data is not ready. Reload before backing up or restoring.'));
            } else resolve(database);
        };
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(new Error('App storage is blocked by another tab.'));
    });
}

/** Read every item in one database collection and wait for the read operation to finish. */
async function records(database, name) {
    return new Promise((resolve, reject) => {
        const transaction = database.transaction(name, 'readonly');
        const request = transaction.objectStore(name).getAll();
        transaction.oncomplete = () => resolve(request.result);
        transaction.onabort = () => reject(transaction.error || new Error('Unable to read app data.'));
    });
}

/**
 * Turn binary file bytes into portable text. Small chunks avoid passing a whole recording as
 * thousands of function arguments at once.
 */
function base64(bytes) {
    let text = '';
    for(let offset = 0; offset < bytes.length; offset += 8192) {
        text += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
    }
    return btoa(text);
}

/**
 * Gather saved workouts, recordings, calendar, allowed settings, coaching and full synced activity
 * data into one version-2 backup object. Also keep copies of scheduled built-in workouts so their
 * calendar IDs still resolve after restoration, even if the built-in catalogue changes. The caller
 * downloads the result.
 */
export async function createBackup(library = []) {
    const database = await openDatabase();
    try {
        const [workouts, activityRecords, segmentRecords, activityDataRecords] = await Promise.all([
            records(database, 'workouts'), records(database, 'activity'),
            database.objectStoreNames.contains('segments') ? records(database, 'segments') : Promise.resolve([]),
            database.objectStoreNames.contains(ACTIVITY_DATA_STORE) ?
                records(database, ACTIVITY_DATA_STORE) : Promise.resolve([]),
        ]);
        const activities = await Promise.all(activityRecords.map(async record => ({
            ...record, blob: base64(new Uint8Array(await record.blob.arrayBuffer())),
        })));
        const calendar = JSON.parse(accountStorage.getItem('training-calendar') || '[]');
        const planned = JSON.parse(accountStorage.getItem('planned') || '{"workouts":[],"modified":{}}');
        if(!Array.isArray(calendar)) throw new Error('Stored training calendar must be an array.');
        // Skip an unreadable discovery state rather than shipping a backup that restore would reject.
        let segmentDiscovery = null;
        try {
            const stored = JSON.parse(window.localStorage.getItem(SEGMENT_DISCOVERY_STATE_KEY) || 'null');
            if(validBackupSegmentDiscovery(stored)) segmentDiscovery = stored;
        } catch { /* absent or corrupt state is not backed up */ }
        // Retain scheduled copies so their calendar IDs also resolve after a library update.
        for(const entry of calendar) {
            const workout = library.find(w => String(w.id) === entry.workoutId);
            if(workout && !workouts.some(w => w.id === workout.id)) workouts.push(workout);
        }
        const storage = await openCoachingStorage(window.indexedDB);
        let coaching;
        try { coaching = new CoachingService(storage).data; }
        finally { storage.close(); }
        return {version: 2, savedAt: new Date().toISOString(), workouts, activities, segments: segmentRecords,
            activityData: activityDataRecords, segmentDiscovery, coaching,
            microcycleAudit: microcycleAuditTrail(coaching),
            settings: Object.fromEntries(SETTINGS.map(key => [key, sanitizeSetting(key, accountStorage.getItem(key))])),
            calendar, planned};
    } finally { database.close(); }
}

/**
 * Check the backup before saving its contents. Workouts and recordings are added or replaced by ID,
 * while settings/calendar and version-2 coaching are restored from the file. These storage systems
 * cannot be updated as one operation; a later coaching failure is reported explicitly. Version 1
 * has no coaching state.
 */
export function prepareBackupRestore(backup) {
    if(![1, 2].includes(backup?.version) || !Array.isArray(backup.workouts) || !Array.isArray(backup.activities) ||
       !Array.isArray(backup.calendar) || !isPlainObject(backup.settings) ||
       backup.workouts.length > MAX_RECORDS || backup.activities.length > MAX_RECORDS ||
       backup.calendar.length > MAX_RECORDS ||
       Object.entries(backup.settings).some(([key, value]) => !SETTINGS.includes(key) ||
           (value !== null && typeof value !== 'string')) ||
       backup.workouts.some(w => !w?.id || !isPlainObject(w.meta) || !Array.isArray(w.intervals)) ||
       backup.calendar.some(e => !e?.id || !e.workoutId || !/^\d{4}-\d{2}-\d{2}$/.test(e.date)) ||
       (backup.segments != null && (!Array.isArray(backup.segments) ||
           backup.segments.length > MAX_RECORDS ||
           backup.segments.some(segment => !validBackupSegment(segment)))) ||
       (backup.activityData != null && (!Array.isArray(backup.activityData) ||
           backup.activityData.length > MAX_RECORDS ||
           backup.activityData.some(record => !isPlainObject(record) ||
               typeof record.id !== 'string' || !record.id))) ||
       (backup.segmentDiscovery != null && !validBackupSegmentDiscovery(backup.segmentDiscovery))) {
        throw new Error('Invalid local backup. No data was restored.');
    }
    if(backup.version === 2) {
        if(!backup.coaching || typeof backup.coaching !== 'object') throw new Error('Invalid coaching backup.');
        validateCoachingState(JSON.parse(JSON.stringify(backup.coaching)));
        if(backup.microcycleAudit != null &&
           (!Array.isArray(backup.microcycleAudit) ||
            backup.microcycleAudit.some(entry => !isPlainObject(entry)))) {
            throw new Error('Invalid microcycle audit backup.');
        }
        if(backup.planned && (!Array.isArray(backup.planned.workouts) ||
            backup.planned.workouts.some(workout => !workout?.id || !isPlainObject(workout.meta) || !Array.isArray(workout.intervals)))) {
            throw new Error('Invalid planned workout backup.');
        }
    }
    let totalBytes = 0;
    const activities = backup.activities.map(record => {
        if(!record?.id || record.summary?.id !== record.id) {
            throw new Error('Invalid activity in local backup.');
        }
        const bytes = decodeActivity(record);
        totalBytes += bytes.byteLength;
        if(totalBytes > MAX_TOTAL_ACTIVITY_BYTES) throw new Error('This backup contains too much activity data.');
        return {...record, blob: new Blob([bytes], {type: 'application/octet-stream'})};
    });
    let activityDataBytes = 0;
    const activityData = Array.isArray(backup.activityData) ? backup.activityData.map(record => {
        activityDataBytes += backupActivityDataBytes(record);
        if(activityDataBytes > TOTAL_BUDGET_BYTES) throw new Error('This backup contains too much activity data.');
        return record;
    }) : null;
    return {
        version: backup.version,
        workouts: backup.workouts,
        activities,
        settings: backup.settings,
        calendar: backup.calendar,
        planned: backup.planned ?? null,
        segments: Array.isArray(backup.segments) ? backup.segments : null,
        activityData,
        segmentDiscovery: backup.segmentDiscovery ?? null,
        coaching: backup.coaching ?? null,
        microcycleAudit: backup.microcycleAudit ?? null,
    };
}

/**
 * Save the validated backup, storage system by storage system, and report what was restored. Each
 * system commits on its own, so a later settings, calendar, planned-workout or coaching failure is
 * reported without undoing restored workouts and files.
 */
export async function commitBackupRestore(prepared) {
    const database = await openDatabase();
    const report = {
        version: prepared.version,
        workoutCount: prepared.workouts.length,
        activityCount: prepared.activities.length,
        settingsRestored: false,
        calendarRestored: false,
        segmentsRestored: false,
        activityDataRestored: false, // set only when packed synced activity data is actually written
        segmentDiscoveryRestored: false, // set only when detected-segment state is actually written
        coachingRestored: false, // set only when a v2 backup actually restores coaching data
        plannedRestored: false,
    };
    try {
        // Only name stores that exist in this database, so a restore never fails on a missing store.
        const stores = ['workouts', 'activity'];
        const restoreSegments = prepared.segments !== null && database.objectStoreNames.contains('segments');
        if(restoreSegments) stores.push('segments');
        const restoreActivityData = prepared.activityData !== null &&
            database.objectStoreNames.contains(ACTIVITY_DATA_STORE);
        if(restoreActivityData) stores.push(ACTIVITY_DATA_STORE);
        const resetClimbs = database.objectStoreNames.contains('activity-climbs');
        if(resetClimbs) stores.push('activity-climbs');
        await new Promise((resolve, reject) => {
            const transaction = database.transaction(stores, 'readwrite');
            transaction.oncomplete = resolve;
            transaction.onabort = () => reject(transaction.error || new Error('Restore failed.'));
            try {
                if(resetClimbs) transaction.objectStore('activity-climbs').clear();
                for(const workout of prepared.workouts) transaction.objectStore('workouts').put(workout);
                for(const activity of prepared.activities) transaction.objectStore('activity').put(activity);
                if(restoreSegments) for(const segment of prepared.segments) transaction.objectStore('segments').put(segment);
                if(restoreActivityData) for(const record of prepared.activityData) {
                    transaction.objectStore(ACTIVITY_DATA_STORE).put(record);
                }
            } catch(error) {
                transaction.abort();
                reject(error);
            }
        });
        if(restoreSegments) report.segmentsRestored = true;
        if(restoreActivityData) report.activityDataRestored = true;
        try {
            if(prepared.segmentDiscovery) {
                const state = {...prepared.segmentDiscovery};
                delete state.activityClimbVersion;
                window.localStorage.setItem(SEGMENT_DISCOVERY_STATE_KEY, JSON.stringify(state));
                report.segmentDiscoveryRestored = true;
            } else if(resetClimbs) {
                const stored = window.localStorage.getItem(SEGMENT_DISCOVERY_STATE_KEY);
                if(stored) {
                    const state = JSON.parse(stored);
                    delete state.activityClimbVersion;
                    window.localStorage.setItem(SEGMENT_DISCOVERY_STATE_KEY, JSON.stringify(state));
                }
            }
            for(const [key, value] of Object.entries(prepared.settings)) {
                if(value === null) accountStorage.removeItem(key);
                else accountStorage.setItem(key, value);
            }
            report.settingsRestored = true;
            accountStorage.setItem('training-calendar', JSON.stringify(prepared.calendar));
            report.calendarRestored = true;
            if(prepared.planned) {
                accountStorage.setItem('planned', JSON.stringify(prepared.planned));
                report.plannedRestored = true;
            }
            if(prepared.version === 2) {
                const storage = await openCoachingStorage(window.indexedDB);
                try {
                    await storage.setItem('too-many-watts-coaching-v1', JSON.stringify(prepared.coaching));
                    report.coachingRestored = true;
                } finally { storage.close(); }
            }
        } catch(error) {
            const restoreError = new Error(
                `Files were restored, but the remaining backup data could not be restored completely. Retry: ${error.message}`,
            );
            restoreError.restoreReport = report;
            throw restoreError;
        }
        return report;
    } finally { database.close(); }
}

/** Check the backup and restore it in one call, for screens that do not need the two steps split. */
export async function restoreBackup(backup) {
    const prepared = prepareBackupRestore(backup);
    return commitBackupRestore(prepared);
}
import { accountDatabase, accountStorage } from '../storage/account.js';
import { MAIN_DB_VERSION } from './migrations.js';
import { ACTIVITY_DATA_STORE, TOTAL_BUDGET_BYTES } from './activity-data-codec.js';

/**
 * Strip query string and fragment from a stored map tile URL so a token embedded in the URL can
 * never ride along inside a backup export. The URL is re-validated before every use; a value that
 * does not parse is copied unchanged.
 */
function sanitizeSetting(key, value) {

    if(key !== 'maps' || typeof value !== 'string') return value;
    try {
        const maps = JSON.parse(value);
        if(maps && typeof maps.tileLayerUrl === 'string' && maps.tileLayerUrl) {
            // Strip textually: new URL() would percent-encode the {z}/{x}/{y} tile placeholders.
            maps.tileLayerUrl = maps.tileLayerUrl.replace(/[?#][\s\S]*$/, '');
            return JSON.stringify(maps);
        }
    } catch { /* not JSON: copied as-is and re-validated before use */ }
    return value;
}
