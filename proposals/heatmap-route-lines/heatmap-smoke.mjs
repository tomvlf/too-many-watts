/*
 * heatmap-smoke.mjs: re-runnable browser smoke check for the fine-grained route heatmap.
 *
 * Prerequisites: the dev server on port 4174 (npm start -- --port 4174) and the repo's
 * Playwright chromium (npx playwright install). Run with: node proposals/heatmap-route-lines/heatmap-smoke.mjs
 *
 * Seeds three synthetic rides into the activity-data store — a shared ~8 km road everyone
 * rides plus an individual ~40 km loop each — then screenshots #/heatmap with the interactive
 * Leaflet map on (tiles disabled) and with the SVG fallback, and prints the aggregated stats.
 */
import { chromium } from 'playwright';

const BASE = 'http://127.0.0.1:4174';

// One ride: the shared main road (with per-ride GPS jitter and ride 2 riding it in reverse),
// then a big loop back to the start. The jitter and direction changes exercise the segment
// merging: the shared road must render as one continuous consensus line, not parallel or
// dashed strokes.
function ridePoints(i) {
    const points = [];
    const jitter = i * 0.00003; // ~3 m of lateral GPS drift per ride
    const road = t => [52.30 + 0.02 * t, 4.70 + 0.10 * t];
    for(let t = 0; t <= 1.0001; t += 1 / 120) { // ~8 km shared road everyone rides
        const [lat, lng] = road(t);
        points.push([lat + jitter, lng]);
    }
    const radius = 0.06 + i * 0.015; // ~7..10 km loops, so a "big course"
    const phase = i * 1.1;
    for(let a = 0; a <= 2 * Math.PI + 1e-9; a += 2 * Math.PI / 160) {
        points.push([52.32 + radius * Math.sin(a + phase), 4.80 + radius * Math.cos(a + phase)]);
    }
    if(i === 2) points.reverse(); // one ride runs the whole course backwards
    return points;
}

// Seed packed activity-data records the way the app stores them. Must run AFTER the app
// finished opening its database: opening 'store' before it exists would create it at
// version 1 and block the app's v5 upgrade.
const seedScript = rides => {
    const LAT_OFFSET = 9_000_000, LNG_OFFSET = 18_000_000, LNG_CELL_COUNT = 360_001;
    const pack = typed => {
        const bytes = new Uint8Array(typed.buffer);
        let text = '';
        for(let offset = 0; offset < bytes.length; offset += 8192) {
            text += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
        }
        return btoa(text);
    };
    const cellOf = (lat, lng) =>
        Math.floor((Math.round(lat * 100_000) + LAT_OFFSET) / 100) * LNG_CELL_COUNT +
        Math.floor((Math.round(lng * 100_000) + LNG_OFFSET) / 100);
    return new Promise((resolve, reject) => {
        const request = indexedDB.open('store');
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
            const database = request.result;
            const transaction = database.transaction('activity-data', 'readwrite');
            const store = transaction.objectStore('activity-data');
            rides.forEach((points, i) => {
                const packedRoute = new Int32Array(points.length * 2);
                const cells = new Set();
                points.forEach(([lat, lng], index) => {
                    packedRoute[index * 2] = Math.round(lat * 1e7);
                    packedRoute[index * 2 + 1] = Math.round(lng * 1e7);
                    cells.add(cellOf(lat, lng));
                });
                const waypoints = new Int32Array(14);
                for(let w = 0; w < 7; w++) {
                    const point = points[Math.floor(points.length * (w + 1) / 8)];
                    waypoints[w * 2] = Math.round(point[0] * 100_000);
                    waypoints[w * 2 + 1] = Math.round(point[1] * 100_000);
                }
                const sortedCells = Float64Array.from([...cells].sort((a, b) => a - b));
                store.put({
                    formatVersion: 2,
                    id: `smoke-${i}`,
                    externalId: `smoke-${i}`,
                    analyzed: null,
                    start: `2026-12-0${i + 1}`,
                    bytes: packedRoute.byteLength + sortedCells.byteLength,
                    streams: {},
                    streamTypes: {},
                    advertisedStreamTypes: [],
                    altitudeSource: null,
                    unavailableResources: [],
                    route: {latlngs: pack(packedRoute), count: points.length},
                    signature: {checksum: `smoke${i}`, cellCount: sortedCells.length,
                        cells: pack(sortedCells), waypoints: pack(waypoints)},
                });
            });
            transaction.oncomplete = () => resolve(database.close());
            transaction.onerror = () => reject(transaction.error);
        };
    });
};

async function screenshotHeatmap(interactive, path) {
    const browser = await chromium.launch();
    const page = await browser.newPage({viewport: {width: 1280, height: 900}});
    // The maps setting must exist before the app restores it: db.maps is read once at startup,
    // so writing localStorage afterwards would not change what #/heatmap renders.
    await page.addInitScript(interactive =>
        localStorage.setItem('maps', JSON.stringify({interactive, tileLayerUrl: ''})), interactive);
    await page.goto(BASE, {waitUntil: 'domcontentloaded'});
    await page.waitForSelector('#platform', {timeout: 30_000});
    await page.waitForTimeout(2000);
    await page.evaluate(seedScript, [ridePoints(0), ridePoints(1), ridePoints(2)]);
    await page.evaluate(() => localStorage.removeItem('route-heatmap-cache'));
    await page.goto(`${BASE}/#/heatmap`);
    await page.waitForSelector(interactive ? '.heatmap-map canvas' : '.heatmap-map svg path',
        {timeout: 60_000, state: 'attached'});
    await page.waitForTimeout(1500);
    console.log(await page.textContent('.heatmap-page .stats'));
    await page.locator('.heatmap-map').screenshot({path});
    await browser.close();
}

await screenshotHeatmap(true, 'proposals/heatmap-route-lines/heatmap-map.png');
await screenshotHeatmap(false, 'proposals/heatmap-route-lines/heatmap-fallback.png');
console.log('screenshots written to proposals/heatmap-route-lines/');
