/*
 * Probe: exercise the real Settings > Local backup export and restore flow in a browser against
 * the dev server, with activity-data records of controlled size seeded into IndexedDB.
 */
import { chromium } from '@playwright/test';
import { readFileSync, statSync } from 'node:fs';

const URL = 'http://localhost:1234/#/settings';

const seed = async (page, {records}) => {
    await page.evaluate(async ({records}) => {
        // The app opens the DB itself at startup; open the same name/version read-write.
        const open = (name, version) => new Promise((resolve, reject) => {
            const request = indexedDB.open(name, version);
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
        const db = await open('store', 5);
        await new Promise((resolve, reject) => {
            const tx = db.transaction(['workouts', 'activity', 'segments', 'activity-data'], 'readwrite');
            for(const store of ['workouts', 'activity', 'segments', 'activity-data']) tx.objectStore(store).clear();
            for(const record of records) tx.objectStore('activity-data').put(record);
            tx.oncomplete = resolve;
            tx.onabort = () => reject(tx.error);
        });
        db.close();
        localStorage.setItem('ftp', '250');
        localStorage.removeItem('too-many-watts-segment-discovery-v1');
    }, {records});
};

/** One packed activity-data record whose watts stream is base64Chars of base64 characters. */
const makeRecord = (index, base64Chars) => ({
    formatVersion: 2,
    id: `probe-${index}`,
    externalId: `ext-${index}`,
    analyzed: null,
    start: '2026-01-01T00:00:00.000Z',
    bytes: base64Chars.length * 3 / 4,
    streams: {watts: base64Chars},
    streamTypes: {},
    advertisedStreamTypes: [],
    altitudeSource: null,
    unavailableResources: [],
});

const describeFile = path => {
    const bytes = statSync(path).size;
    const text = readFileSync(path, 'utf8');
    let parsed = null, error = null;
    try { parsed = JSON.parse(text); } catch(e) { error = e.message; }
    return {
        path,
        bytes,
        lines: text.split('\n').length,
        longestLine: Math.max(...text.split('\n').map(line => line.length)),
        validJson: error === null,
        jsonError: error,
        keys: parsed ? Object.keys(parsed) : [],
        activityDataCount: parsed?.activityData?.length,
    };
};

const downloadBackup = async page => {
    const group = page.locator('#settings-backup, [data-group="settings-backup"]').first();
    await group.scrollIntoViewIfNeeded();
    const downloadPromise = page.waitForEvent('download', {timeout: 30000});
    await page.locator('[data-action="backup"]').click();
    const download = await downloadPromise;
    const path = `/tmp/probe-backup-${Date.now()}.json`;
    await download.saveAs(path);
    return path;
};

const run = async () => {
    const browser = await chromium.launch();
    const page = await browser.newPage();
    page.on('console', message => { if(message.type() === 'error') console.log('console error:', message.text()); });
    page.on('pageerror', error => console.log('page error:', error.message));
    page.on('dialog', dialog => dialog.accept());

    await page.goto(URL);
    await page.waitForSelector('#settings-backup', {timeout: 20000});

    // --- Probe 1: small activity data; export must be valid JSON and round-trip through restore.
    await seed(page, {records: [makeRecord(1, 'AAAA'.repeat(64))]});
    const smallPath = await downloadBackup(page);
    console.log('PROBE 1 small export:', JSON.stringify(describeFile(smallPath), null, 2));

    // Remove the seeded record, change a setting, restore the file, verify the reload lands the data.
    await page.evaluate(async () => {
        const open = name => new Promise((resolve, reject) => {
            const request = indexedDB.open(name);
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
        const db = await open('store');
        await new Promise((resolve, reject) => {
            const tx = db.transaction(['activity-data'], 'readwrite');
            tx.objectStore('activity-data').delete('probe-1');
            tx.oncomplete = resolve;
            tx.onabort = () => reject(tx.error);
        });
        db.close();
        localStorage.setItem('ftp', '999');
    });
    await page.setInputFiles('#restore-backup', smallPath);
    await page.waitForTimeout(3000); // restore then reload
    const afterRestore = await page.evaluate(async () => {
        const open = name => new Promise((resolve, reject) => {
            const request = indexedDB.open(name);
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
        const db = await open('store');
        const record = await new Promise((resolve, reject) => {
            const tx = db.transaction(['activity-data'], 'readonly');
            const request = tx.objectStore('activity-data').get('probe-1');
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
        db.close();
        return {ftp: localStorage.getItem('ftp'), restored: Boolean(record)};
    });
    console.log('PROBE 1 after restore:', JSON.stringify(afterRestore));

    // --- Probe 2: big activity data; export size vs the 25 MB restore cap.
    // 12 records x ~2.7 MB base64 = ~32 MB of JSON, like a synced Intervals.icu history.
    await seed(page, {records: Array.from({length: 12}, (_, index) => makeRecord(index, 'QUJD'.repeat(700000)))});
    const bigPath = await downloadBackup(page);
    console.log('PROBE 2 big export:', JSON.stringify(describeFile(bigPath), null, 2));

    // --- Probe 3: restore the big file after clearing the store; what does the user see?
    const messageBefore = await page.locator('.error, [role="alert"]').allTextContents();
    await page.evaluate(async () => {
        const open = name => new Promise((resolve, reject) => {
            const request = indexedDB.open(name);
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
        const db = await open('store');
        await new Promise((resolve, reject) => {
            const tx = db.transaction(['activity-data'], 'readwrite');
            tx.objectStore('activity-data').clear();
            tx.oncomplete = resolve;
            tx.onabort = () => reject(tx.error);
        });
        db.close();
        localStorage.setItem('ftp', '999');
    });
    await page.setInputFiles('#restore-backup', bigPath);
    await page.waitForTimeout(3000); // restore then reload
    const bigRestore = await page.evaluate(async () => {
        const open = name => new Promise((resolve, reject) => {
            const request = indexedDB.open(name);
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
        const db = await open('store');
        const records = await new Promise((resolve, reject) => {
            const tx = db.transaction(['activity-data'], 'readonly');
            const request = tx.objectStore('activity-data').getAll();
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
        db.close();
        return {ftp: localStorage.getItem('ftp'), restored: records.length};
    });
    const alerts = await page.locator('[role="alert"], [role="status"]').allTextContents();
    console.log('PROBE 3 restore of >25MB file — reported:', JSON.stringify(alerts),
        'url:', page.url(), 'messages before:', JSON.stringify(messageBefore));
    console.log('PROBE 3 store after restore:', JSON.stringify(bigRestore));

    // --- Probe 4: select the same file again; does anything happen?
    await page.setInputFiles('#restore-backup', bigPath);
    await page.waitForTimeout(1500);
    const alerts2 = await page.locator('[role="alert"], [role="status"]').allTextContents();
    console.log('PROBE 4 re-select same file — reported:', JSON.stringify(alerts2), 'url:', page.url());

    await browser.close();
};

run().catch(error => { console.error('probe failed:', error); process.exit(1); });
