/**
 * @jest-environment node
 *
 * Automatic verified snapshots against fake-indexeddb, using Node's real gzip streams and
 * SHA-256 (the same web APIs the browser module calls). Exercises the round trip through the
 * manual backup payload, checksum verification of damaged records, retention pruning, the
 * debounced and daily triggers, and the no-compression fallback.
 */

import { indexedDB } from 'fake-indexeddb';
import { Blob as NodeBlob } from 'node:buffer';
import { webcrypto } from 'node:crypto';
import { xf } from '../../src/functions.js';
import { ACTIVITY_EVENTS } from '../../src/state/events.js';
import { idb } from '../../src/storage/idb.js';
import { createBackup } from '../../src/storage/backup.js';
import { AUTO_BACKUP_STORE, createAutoBackupSnapshot, listAutoBackups, readAutoBackup,
    pruneAutoBackups, writeBeforeRestoreSnapshot, startAutoBackups } from '../../src/storage/auto-backup.js';
import { MAIN_DB_VERSION } from '../../src/storage/migrations.js';
import { openCoachingStorage } from '../../src/coaching/storage.js';

const workout = {id: 'custom-workout', meta: {name: 'My workout'}, intervals: []};
const calendar = [{id: 'entry', date: '2026-01-01', workoutId: workout.id, name: 'My workout'}];

/** Minimal window for the storage modules: the event bus needs a real EventTarget. */
const makeWindow = () => {
    const win = new EventTarget();
    win.indexedDB = indexedDB;
    win.crypto = webcrypto;
    const values = new Map();
    win.localStorage = {
        getItem: key => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, value),
        removeItem: key => values.delete(key),
        clear: () => values.clear(),
    };
    return win;
};

/** Seed one workout, calendar entry and setting so snapshots carry real payload counts. */
const seedData = async () => {
    await idb.putChecked('workouts', workout);
    global.window.localStorage.setItem('ftp', '250');
    global.window.localStorage.setItem('training-calendar', JSON.stringify(calendar));
};

beforeAll(async () => {
    global.window = makeWindow();
    global.Blob = NodeBlob;
    const database = await new Promise((resolve, reject) => {
        // The app's schema version with every store the snapshot flow touches; opening below the
        // real version would fail with VersionError.
        const request = indexedDB.open('store', MAIN_DB_VERSION);
        request.onupgradeneeded = () => {
            for(const name of ['workouts', 'activity', 'segments', 'activity-data', 'auto-backups']) {
                request.result.createObjectStore(name, {keyPath: 'id'});
            }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
    database.close();
    await idb.start('store', MAIN_DB_VERSION, ['session', 'workouts', 'activity']);
});

afterAll(async () => {
    delete global.window;
    delete global.Blob;
});

beforeEach(async () => {
    global.window.localStorage.clear();
    const storage = await openCoachingStorage(indexedDB);
    await storage.setItem('too-many-watts-coaching-v1', null);
    storage.close();
    await idb.clear(AUTO_BACKUP_STORE);
    await idb.clear('workouts');
});

test('snapshots round-trip the manual backup payload with a verified gzip checksum', async () => {
    await seedData();
    const info = await createAutoBackupSnapshot({reason: 'automatic'});
    expect(info).toMatchObject({reason: 'automatic', verified: true, corrupt: false,
        counts: {workouts: 1, activities: 0, calendar: 1}});
    const record = await idb.getChecked(AUTO_BACKUP_STORE, info.id);
    expect(record.encoding).toBe('gzip');
    // Compressed storage actually shrinks the repetitive JSON payload.
    expect(record.bytes.size).toBeLessThan(JSON.stringify(await createBackup()).length);
    const list = await listAutoBackups();
    expect(list).toEqual([info]);
    const {backup, info: listed} = await readAutoBackup(info.id);
    expect(listed.verified).toBe(true);
    // The snapshot is exactly the payload the manual download produces, so either can be restored.
    expect(backup.version).toBe(2);
    expect(backup.workouts).toEqual([workout]);
    expect(backup.calendar).toEqual(calendar);
    expect(backup.settings.ftp).toBe('250');
    const restored = await readAutoBackup(list[0].id);
    expect(restored.backup.workouts).toEqual([workout]);
});

test('a damaged snapshot is flagged corrupt and refused for restore', async () => {
    await seedData();
    const info = await createAutoBackupSnapshot({reason: 'automatic'});
    const record = await idb.getChecked(AUTO_BACKUP_STORE, info.id);
    await idb.putChecked(AUTO_BACKUP_STORE, {...record, checksum: '0'.repeat(64)});
    const list = await listAutoBackups();
    expect(list[0]).toMatchObject({id: info.id, corrupt: true, verified: false});
    await expect(readAutoBackup(info.id)).rejects.toThrow('checksum test');
});

test('a snapshot whose checksum matches undecodable bytes is refused too', async () => {
    await seedData();
    const info = await createAutoBackupSnapshot({reason: 'automatic'});
    const record = await idb.getChecked(AUTO_BACKUP_STORE, info.id);
    const junk = new TextEncoder().encode('this is not json');
    const digest = new Uint8Array(await webcrypto.subtle.digest('SHA-256', junk));
    await idb.putChecked(AUTO_BACKUP_STORE, {...record, encoding: 'none',
        checksum: [...digest].map(value => value.toString(16).padStart(2, '0')).join(''),
        bytes: new NodeBlob([junk])});
    await expect(readAutoBackup(info.id)).rejects.toThrow('decoded');
});

test('snapshots stay verifiable when the browser has no compression stream', async () => {
    await seedData();
    const compression = globalThis.CompressionStream;
    delete globalThis.CompressionStream;
    try {
        const info = await createAutoBackupSnapshot({reason: 'daily'});
        const record = await idb.getChecked(AUTO_BACKUP_STORE, info.id);
        expect(record.encoding).toBe('none');
        const list = await listAutoBackups();
        expect(list[0]).toMatchObject({id: info.id, verified: true});
        const {backup} = await readAutoBackup(info.id);
        expect(backup.workouts).toEqual([workout]);
    } finally {
        globalThis.CompressionStream = compression;
    }
});

test('before-restore snapshots record their reason', async () => {
    await seedData();
    const info = await writeBeforeRestoreSnapshot([]);
    expect(info.reason).toBe('before-restore');
    expect((await listAutoBackups())[0].reason).toBe('before-restore');
});

test('retention keeps recent snapshots and prunes same-day bursts', async () => {
    // 20 snapshots minutes apart on one day: only the newest RECENT_KEEP survive.
    const at = minutes => `2026-03-01T10:${String(minutes).padStart(2, '0')}:00.000Z`;
    for(let index = 0; index < 20; index++) {
        await idb.putChecked(AUTO_BACKUP_STORE, {id: `burst-${index}`, at: at(index), reason: 'automatic'});
    }
    await pruneAutoBackups();
    const remaining = (await idb.getAllChecked(AUTO_BACKUP_STORE)).map(record => record.id).sort();
    expect(remaining).toEqual(Array.from({length: 14}, (_, index) => `burst-${index + 6}`).sort());
});

test('retention keeps the first snapshot of each day and drops older days beyond the day budget', async () => {
    // One snapshot per day for 40 days starting on a Monday: the 30 newest days stay. Older
    // days are dropped except the newest record of the week outside the day window, which
    // survives as that week's anchor.
    const dayAt = day => new Date(Date.UTC(2026, 0, 5 + day, 12)).toISOString();
    for(let day = 0; day < 40; day++) {
        await idb.putChecked(AUTO_BACKUP_STORE, {id: `day-${day}`, at: dayAt(day), reason: 'automatic'});
    }
    await pruneAutoBackups();
    const remaining = new Set((await idb.getAllChecked(AUTO_BACKUP_STORE)).map(record => record.id));
    // 30 day anchors plus the newest record of the week outside the day window.
    expect(remaining.size).toBe(31);
    expect(remaining.has('day-39')).toBe(true);
    expect(remaining.has('day-10')).toBe(true);
    expect(remaining.has('day-9')).toBe(false);
    expect(remaining.has('day-7')).toBe(false);
    expect(remaining.has('day-6')).toBe(true);
    expect(remaining.has('day-0')).toBe(false);
});

test('retention keeps the last few before-restore snapshots beyond the recent budget', async () => {
    // Fourteen daily snapshots fill the whole recent budget.
    for(let index = 0; index < 14; index++) {
        await idb.putChecked(AUTO_BACKUP_STORE, {id: `auto-${index}`,
            at: new Date(Date.UTC(2026, 2, 10 + index, 12)).toISOString(), reason: 'automatic'});
    }
    // Six older safety snapshots on one earlier day: only the first of that day and the last few
    // before-restore copies survive; the sixth is dropped.
    for(let index = 0; index < 6; index++) {
        await idb.putChecked(AUTO_BACKUP_STORE, {id: `restore-${index}`,
            at: new Date(Date.UTC(2026, 2, 5, 12, index)).toISOString(), reason: 'before-restore'});
    }
    await pruneAutoBackups();
    const remaining = new Set((await idb.getAllChecked(AUTO_BACKUP_STORE)).map(record => record.id));
    expect(remaining.size).toBe(19);
    expect([...remaining].filter(id => id.startsWith('restore-')).length).toBe(5);
    expect(remaining.has('restore-0')).toBe(false);
});

test('retention never removes records with unusable metadata', async () => {
    await idb.putChecked(AUTO_BACKUP_STORE, {id: 'damaged', reason: 'automatic'});
    for(let index = 0; index < 20; index++) {
        await idb.putChecked(AUTO_BACKUP_STORE, {id: `auto-${index}`,
            at: `2026-03-${String(index + 10).padStart(2, '0')}T12:00:00.000Z`, reason: 'automatic'});
    }
    await pruneAutoBackups();
    const remaining = new Set((await idb.getAllChecked(AUTO_BACKUP_STORE)).map(record => record.id));
    expect(remaining.has('damaged')).toBe(true);
});

test('automatic triggers snapshot after saves, debounced, and daily only once per day', async () => {
    await seedData();
    const failures = [];
    // fake-indexeddb completes its transactions on the macrotask queue, so settling waits for
    // setImmediate rounds instead of promise ticks only.
    const settle = async (rounds = 60) => {
        for(let i = 0; i < rounds; i++) await new Promise(resolve => setImmediate(resolve));
    };
    // The snapshot pipeline (backup read, gzip, hash, store put) needs a machine-dependent
    // number of macrotask rounds; a fixed count that holds on a quiet workstation truncates
    // the write on a loaded CI runner and flakes the suite. Poll the observable outcome
    // instead of assuming the round count.
    const waitForSnapshots = async count => {
        for(let round = 0; (await listAutoBackups()).length < count && round < 500; round++) {
            await settle(5);
        }
    };
    const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
    // The first window is far longer than any settle loop can take, so the "saves only
    // schedule" assertion cannot race the debounce on a slow runner; the pending timer
    // outlives the test file and is discarded with the jest environment.
    const stop = startAutoBackups({getLibrary: () => [], notify: message => failures.push(message),
        debounceMs: 60_000});
    // The daily check at open writes one snapshot right away.
    await waitForSnapshots(1);
    expect(await listAutoBackups()).toHaveLength(1);
    expect((await listAutoBackups())[0].reason).toBe('daily');
    // Save events only schedule; the snapshot waits for the debounce window to coalesce them.
    xf.dispatch(ACTIVITY_EVENTS.saveSuccess, {});
    xf.dispatch(ACTIVITY_EVENTS.add, {});
    await settle();
    expect(await listAutoBackups()).toHaveLength(1);
    // A restart with a short window, repeated save events, and a same-day second open must not
    // create another ordinary snapshot for this day.
    stop();
    const stopAgain = startAutoBackups({getLibrary: () => [], notify: message => failures.push(message),
        debounceMs: 40});
    xf.dispatch(ACTIVITY_EVENTS.saveSuccess, {});
    xf.dispatch(ACTIVITY_EVENTS.add, {});
    xf.dispatch(ACTIVITY_EVENTS.saveSuccess, {});
    await pause(80);
    await settle();
    const list = await listAutoBackups();
    expect(list).toHaveLength(1);
    expect(list.filter(snapshot => snapshot.reason === 'daily')).toHaveLength(1);
    // No further snapshots appear once the debounce has coalesced the saves.
    await pause(80);
    await settle();
    expect(await listAutoBackups()).toHaveLength(1);
    expect(failures).toEqual([]);
    // The returned stop removes the save listeners again.
    stopAgain();
    xf.dispatch(ACTIVITY_EVENTS.saveSuccess, {});
    await pause(120);
    await settle();
    expect(await listAutoBackups()).toHaveLength(1);
});

test('trigger failures are reported instead of swallowed', async () => {
    const failures = [];
    startAutoBackups({getLibrary: () => { throw new Error('library unavailable'); },
        notify: message => failures.push(message)});
    for(let i = 0; i < 25; i++) await new Promise(resolve => setImmediate(resolve));
    expect(failures).toHaveLength(1);
    expect(failures[0]).toContain('library unavailable');
});
