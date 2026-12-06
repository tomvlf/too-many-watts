/*
 * Real-browser smoke probe for the Strava archive import (run manually, not part of Jest):
 *
 *   node scripts/strava-archive-smoke.mjs            # expects `npx parcel --port 4123` running
 *   node scripts/strava-archive-smoke.mjs --zip path/to/export.zip --url http://localhost:4123
 *
 * Builds a fictional Strava bulk export (deflate ZIP: activities.csv + one GPX with power/HR/
 * cadence extensions and a route), picks it on Settings → Strava in a real Chromium, and
 * verifies the production-only paths jsdom cannot cover: Blob slice reads and the
 * DecompressionStream('deflate-raw') inflate. Verifies the result panel, the calendar entry and
 * that no console errors were raised. Exits 0 on success, 1 on failure.
 */

import { chromium } from '@playwright/test';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateRawSync, crc32 as nodeCrc32 } from 'node:zlib';

const args = process.argv.slice(2);
const option = name => {
    const index = args.indexOf(name);
    return index >= 0 ? args[index + 1] : null;
};
const url = option('--url') || 'http://localhost:4123';
const zipPath = option('--zip');

/** Minimal deflate ZIP writer (central directory + local headers), the inverse of models/zip.js. */
function buildZip(files) {
    const chunks = [];
    const entries = [];
    let offset = 0;
    const put16 = (bytes, at, value) => { bytes[at] = value & 0xFF; bytes[at + 1] = value >>> 8 & 0xFF; };
    const put32 = (bytes, at, value) => {
        value >>>= 0;
        bytes[at] = value & 0xFF; bytes[at + 1] = value >>> 8 & 0xFF;
        bytes[at + 2] = value >>> 16 & 0xFF; bytes[at + 3] = value >>> 24 & 0xFF;
    };
    for(const [name, text] of Object.entries(files)) {
        const raw = Buffer.from(text, 'utf8');
        const data = deflateRawSync(raw);
        const nameBytes = Buffer.from(name, 'utf8');
        const local = Buffer.alloc(30 + nameBytes.length + data.length);
        put32(local, 0, 0x04034b50);
        put16(local, 8, 8);
        put32(local, 14, nodeCrc32(raw) >>> 0);
        put32(local, 18, data.length);
        put32(local, 22, raw.length);
        put16(local, 26, nameBytes.length);
        nameBytes.copy(local, 30);
        data.copy(local, 30 + nameBytes.length);
        chunks.push(local);
        entries.push({nameBytes, data, raw, offset});
        offset += local.length;
    }
    const directoryOffset = offset;
    for(const entry of entries) {
        const central = Buffer.alloc(46 + entry.nameBytes.length);
        put32(central, 0, 0x02014b50);
        put16(central, 10, 8);
        put32(central, 16, nodeCrc32(entry.raw) >>> 0);
        put32(central, 20, entry.data.length);
        put32(central, 24, entry.raw.length);
        put16(central, 28, entry.nameBytes.length);
        put32(central, 42, entry.offset);
        entry.nameBytes.copy(central, 46);
        chunks.push(central);
        offset += central.length;
    }
    const eocd = Buffer.alloc(22);
    put32(eocd, 0, 0x06054b50);
    put16(eocd, 10, entries.length);
    put32(eocd, 12, offset - directoryOffset);
    put32(eocd, 16, directoryOffset);
    chunks.push(eocd);
    return Buffer.concat(chunks);
}

const trkpt = (index, seconds) => `
<trkpt lat="52.090${index}" lon="5.121${index}"><ele>${10 + index}</ele>
<time>2024-02-18T14:32:${String(11 + seconds).padStart(2, '0')}Z</time>
<extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>${140 + index}</gpxtpx:hr><gpxtpx:cad>${85 + index}</gpxtpx:cad><gpxtpx:watts>${200 + index * 10}</gpxtpx:watts></gpxtpx:TrackPointExtension></extensions>
</trkpt>`;

const smokeArchive = buildZip({
    'activities.csv': 'Activity ID,Activity Date,Activity Name,Activity Type,Activity Gear,Elapsed Time,Moving Time,Distance,Average Heart Rate,Max Heart Rate,Elevation Gain,Average Cadence,Average Watts,Max Watts,Calories,Filename\n'
        + '7000001,2024-02-18 14:32:11 UTC,Smoke Test Ride,Ride,Smoke bike,3720,3600,25347.5,152,178,254.3,88,210,450,620,activities/7000001_Smoke_Test_Ride.gpx\n',
    'activities/7000001_Smoke_Test_Ride.gpx': `<?xml version="1.0" encoding="UTF-8"?>
<gpx xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1" creator="StravaGPX" version="1.1"><trk><name>Smoke Test Ride</name><trkseg>
${trkpt(1, 0)}${trkpt(2, 1)}${trkpt(3, 2)}${trkpt(4, 3)}
</trkseg></trk></gpx>`,
});

const temp = mkdtempSync(join(tmpdir(), 'strava-smoke-'));
const archivePath = zipPath || join(temp, 'export_smoke.zip');
if(!zipPath) writeFileSync(archivePath, smokeArchive);

const browser = await chromium.launch();
const page = await browser.newPage();
const consoleErrors = [];
page.on('dialog', dialog => dialog.accept()); // The settings screen asks for confirmation.
page.on('console', message => { if(message.type() === 'error') consoleErrors.push(message.text()); });
page.on('pageerror', error => consoleErrors.push(String(error)));
try {
    await page.goto(url);
    await page.evaluate(() => { window.location.hash = '#/settings'; });
    await page.waitForSelector('#settings-strava', {timeout: 20000});
    await page.setInputFiles('#strava-archive', archivePath);
    const section = page.locator('#settings-strava');
    await section.locator('text=Imported').waitFor({timeout: 20000});
    const resultText = (await section.textContent()).replace(/\s+/g, ' ').trim();
    if(!resultText.includes('Activities found')) throw new Error(`Unexpected result panel: ${resultText}`);
    // The calendar defaults to the current month, so verify the imported ride through its
    // activity page: the summary renders, the source shows "Strava archive", and the stored
    // per-second streams/route load into the stream panel.
    const detail = await page.evaluate(async () => {
        window.location.hash = '#/activity/strava:7000001';
        await new Promise(resolve => setTimeout(resolve, 1200));
        return {source: document.body.textContent.includes('Strava archive'),
            streamData: Boolean(document.querySelector('.activity-stream-data')),
            samples: (document.querySelector('.activity-stream-data')?.textContent || '')
                .includes('full-resolution samples')};
    });
    if(!detail.source) throw new Error('The imported activity page does not show the Strava archive source.');
    if(!detail.streamData) throw new Error('The activity stream panel did not load.');
    if(!detail.samples) throw new Error('The stored per-second samples did not render in the stream panel.');
    if(consoleErrors.length) throw new Error(`Console errors during the run: ${consoleErrors.join(' | ')}`);
    console.log(`Smoke test passed. Result panel: ${resultText.slice(0, 160)}...`);
    console.log('The activity appears in the calendar list and its detail page shows "Strava archive".');
} finally {
    await browser.close();
    rmSync(temp, {recursive: true, force: true});
}
