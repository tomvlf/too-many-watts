/**
 * Automatic verified snapshots of this browser's training data. A snapshot serializes exactly the
 * payload the manual backup in backup.js produces, compresses it with the browser's gzip stream and
 * stores it in an IndexedDB store beside the data it protects, together with a SHA-256 checksum of
 * the exact stored bytes. Reading decompresses and re-hashes, so a partially written or damaged
 * record is flagged instead of restored. Retention keeps a bounded set: the most recent
 * snapshots, the first of each day, week and month, and the snapshots taken before restores.
 * These copies protect against corruption and bugs; only a downloaded backup survives clearing
 * site data, so Settings keeps offering the manual download.
 */

import { debounce, xf } from '../functions.js';
import { ACTIVITY_EVENTS, COACH_EVENTS, DB_EVENTS } from '../state/events.js';
import { createBackup } from './backup.js';
import { idb } from './idb.js';
import { uuid } from './uuid.js';

/** Store name inside the main database; created by migration add-auto-backups-store. */
export const AUTO_BACKUP_STORE = 'auto-backups';

// Apex-style retention bounds: a recent tail plus first-of-period anchors.
const RECENT_KEEP = 14;
const DAY_KEEP = 30;
const WEEK_KEEP = 12;
const MONTH_KEEP = 12;
const BEFORE_RESTORE_KEEP = 5;
const DEBOUNCE_MS = 15000;

/** Run bytes through a web TransformStream and collect the output as one Uint8Array. */
async function pipeBytes(bytes, transform) {
    const reader = new Blob([bytes]).stream().pipeThrough(transform).getReader();
    const chunks = [];
    let length = 0;
    for(;;) {
        const {done, value} = await reader.read();
        if(done) break;
        chunks.push(value);
        length += value.byteLength;
    }
    const out = new Uint8Array(length);
    let offset = 0;
    for(const chunk of chunks) {
        out.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return out;
}

/**
 * Compress the backup text with the browser's gzip stream. Browsers without the stream API keep
 * an uncompressed copy instead of losing the snapshot; the encoding field records which form a
 * record uses, and verification covers both.
 */
async function compressBytes(bytes) {
    if(typeof globalThis.CompressionStream !== 'function') return {bytes, encoding: 'none'};
    return {bytes: await pipeBytes(bytes, new CompressionStream('gzip')), encoding: 'gzip'};
}

/** Undo compressBytes; an unknown encoding is treated as corrupt by the caller's catch. */
async function decompressBytes(bytes, encoding) {
    if(encoding === 'none') return bytes;
    if(encoding !== 'gzip' || typeof globalThis.DecompressionStream !== 'function') {
        throw new Error('Unsupported snapshot encoding.');
    }
    return pipeBytes(bytes, new DecompressionStream('gzip'));
}

/** Hash bytes with the browser's SHA-256 and return the digest as lowercase hex text. */
async function sha256Hex(bytes) {
    const subtle = globalThis.crypto?.subtle;
    if(!subtle) throw new Error('Secure hashing is unavailable in this browser.');
    const digest = new Uint8Array(await subtle.digest('SHA-256', bytes));
    return [...digest].map(value => value.toString(16).padStart(2, '0')).join('');
}

const snapshotInfo = (record, verified) => ({
    id: record.id,
    name: record.name,
    at: record.at,
    reason: record.reason,
    counts: record.counts ?? {},
    verified,
    corrupt: !verified,
});

/**
 * Verification results per snapshot id, keyed with the byte size and checksum so a replaced or
 * edited record is checked again. Snapshots are immutable once written, so a verified record
 * does not need to be decompressed and re-hashed on every Settings visit.
 */
const verifiedCache = new Map();

/**
 * Decompress one stored snapshot and compare the SHA-256 of the exact bytes with the recorded
 * checksum. Any failure means the snapshot is not trusted for restore.
 */
async function verifyRecord(record) {
    if(!record || typeof record.bytes?.arrayBuffer !== 'function' || typeof record.checksum !== 'string') {
        return false;
    }
    const cached = verifiedCache.get(record.id);
    if(cached && cached.size === record.bytes.size && cached.checksum === record.checksum) {
        return cached.verified;
    }
    let verified = false;
    try {
        const bytes = new Uint8Array(await record.bytes.arrayBuffer());
        verified = (await sha256Hex(await decompressBytes(bytes, record.encoding))) === record.checksum;
    } catch {
        // A snapshot that cannot be read is corrupt; the caller decides how to show it.
        verified = false;
    }
    verifiedCache.set(record.id, {size: record.bytes.size, checksum: record.checksum, verified});
    return verified;
}

/**
 * Serialize the current data through the manual backup format, compress it, hash it and store the
 * record. The snapshot is written before pruning, so a pruning failure never loses the new copy.
 */
export async function createAutoBackupSnapshot({library = [], reason = 'automatic'} = {}) {
    const backup = await createBackup(library);
    const raw = new TextEncoder().encode(JSON.stringify(backup));
    const {bytes, encoding} = await compressBytes(raw);
    const at = new Date().toISOString();
    const record = {
        id: uuid(),
        name: `too-many-watts-snapshot-${at.replaceAll(':', '-')}.json`,
        at,
        reason,
        checksum: await sha256Hex(raw),
        encoding,
        counts: {
            workouts: backup.workouts.length,
            activities: backup.activities.length,
            calendar: backup.calendar.length,
            segments: Array.isArray(backup.segments) ? backup.segments.length : 0,
        },
        bytes: new Blob([bytes]),
    };
    await idb.putChecked(AUTO_BACKUP_STORE, record);
    try {
        await pruneAutoBackups();
    } catch(error) {
        // The snapshot is saved; only removing older copies failed.
        console.error('Automatic snapshot saved, but removing older copies failed:', error);
    }
    return snapshotInfo(record, true);
}

/** Take the safety snapshot of the current data before any restore changes it. */
export function writeBeforeRestoreSnapshot(library = []) {
    return createAutoBackupSnapshot({library, reason: 'before-restore'});
}

/**
 * List every stored snapshot, newest first, with its verification state. Corrupt records stay in
 * the list so the athlete can see that a copy became unreadable.
 */
export async function listAutoBackups() {
    const records = await idb.getAllChecked(AUTO_BACKUP_STORE);
    const infos = await Promise.all(records.map(async record =>
        snapshotInfo(record, await verifyRecord(record))));
    return infos.sort((a, b) => String(b.at ?? '').localeCompare(String(a.at ?? '')));
}

/**
 * Read one snapshot, verify its checksum and return the backup payload together with its record
 * information. A checksum or parse failure rejects, so a restore never uses unverified bytes.
 */
export async function readAutoBackup(id) {
    if(typeof id !== 'string' || !id) throw new Error('Select a snapshot to read.');
    const record = await idb.getChecked(AUTO_BACKUP_STORE, id);
    if(!record) throw new Error('This snapshot is no longer available.');
    if(!await verifyRecord(record)) {
        throw new Error('This snapshot failed its checksum test and was not restored.');
    }
    const bytes = new Uint8Array(await record.bytes.arrayBuffer());
    let backup;
    try {
        backup = JSON.parse(new TextDecoder().decode(await decompressBytes(bytes, record.encoding)));
    } catch {
        throw new Error('This snapshot could not be decoded and was not restored.');
    }
    return {backup, info: snapshotInfo(record, true)};
}

/**
 * Remove snapshots outside the retention set: the newest RECENT_KEEP, the first snapshot of each
 * of the last DAY_KEEP days, WEEK_KEEP weeks and MONTH_KEEP months, and the last few
 * before-restore snapshots. Records with unusable metadata are kept, like unreadable files.
 */
export async function pruneAutoBackups() {
    const records = await idb.getAllChecked(AUTO_BACKUP_STORE);
    records.sort((a, b) => String(b.at ?? '').localeCompare(String(a.at ?? '')));
    const keep = new Set(records.slice(0, RECENT_KEEP).map(record => record.id));
    const days = new Set(), weeks = new Set(), months = new Set();
    let restoreCount = 0;
    for(const record of records) {
        const date = new Date(record.at);
        if(typeof record.id !== 'string' || !Number.isFinite(date.getTime())) {
            keep.add(record.id);
            continue;
        }
        const day = record.at.slice(0, 10);
        const month = day.slice(0, 7);
        const monday = new Date(date);
        monday.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
        const week = monday.toISOString().slice(0, 10);
        if(!days.has(day) && days.size < DAY_KEEP) { days.add(day); keep.add(record.id); }
        if(!weeks.has(week) && weeks.size < WEEK_KEEP) { weeks.add(week); keep.add(record.id); }
        if(!months.has(month) && months.size < MONTH_KEEP) { months.add(month); keep.add(record.id); }
        if(record.reason === 'before-restore' && restoreCount++ < BEFORE_RESTORE_KEEP) keep.add(record.id);
    }
    const removed = records.filter(record => !keep.has(record.id)).map(record => record.id);
    for(const id of removed) verifiedCache.delete(id);
    await idb.removeManyChecked(AUTO_BACKUP_STORE, removed);
}

/**
 * Start the automatic snapshot triggers: a debounced snapshot after activity, workout or coaching
 * saves, plus one snapshot at open. Ordinary snapshots are capped at one per UTC day; the debounce
 * and app-open paths share that guard. The debounce window is configurable for tests; listeners stay
 * registered for the page's lifetime and the returned function removes them again.
 */
export function startAutoBackups({getLibrary = () => [], notify = () => {}, debounceMs = DEBOUNCE_MS} = {}) {
    const ordinarySnapshotExistsToday = async () => {
        const today = new Date().toISOString().slice(0, 10);
        const snapshots = await listAutoBackups();
        return snapshots.some(snapshot => !snapshot.corrupt &&
            snapshot.reason !== 'before-restore' && snapshot.at?.slice(0, 10) === today);
    };
    const write = (reason, quiet = false) => Promise.resolve()
        .then(async () => {
            if(reason !== 'before-restore' && await ordinarySnapshotExistsToday()) return;
            await createAutoBackupSnapshot({library: getLibrary(), reason});
        })
        .catch(error => {
            // A fresh profile has no database stores to snapshot yet; that is not an error the
            // athlete needs to act on. Everything else is visible through notify.
            if(quiet && /not ready/i.test(error.message)) return;
            notify(`Automatic snapshot could not be saved: ${error.message}`);
        });
    const debounced = debounce(() => void write('automatic'), debounceMs);
    const subscriptions = [
        ACTIVITY_EVENTS.saveSuccess, ACTIVITY_EVENTS.add, COACH_EVENTS.changed,
        DB_EVENTS.field('workouts'),
    ].map(event => [event, xf.sub(event, debounced)]);
    // The daily check runs once per app open, not on a timer. Save-triggered checks also share
    // the same-calendar-day guard so save bursts cannot create several ordinary copies.
    void ordinarySnapshotExistsToday()
        .then(existsToday => {
            if(!existsToday) return write('daily', true);
        })
        .catch(() => {
            // Without a readable snapshot store no daily copy can be written either; the next
            // save after the app reloads retries the whole path.
        });
    return () => {
        for(const [event, wrapper] of subscriptions) xf.unsub(event, wrapper);
    };
}
