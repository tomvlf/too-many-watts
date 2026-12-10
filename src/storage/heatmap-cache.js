/*
 * heatmap-cache.js: derived cache of route-signature cell lists and simplified track lines
 * (activity id -> {cells, line}) for the route heatmap pages. The line feeds the fine-grained
 * Strava/Komoot-style rendering; it is stored delta-encoded so the persisted document stays
 * small next to the cells. Instead of reading and decoding every full activity-data record on
 * each page visit, the pages aggregate this small map. The cache is updated incrementally when
 * activity data is written or evicted (Intervals.icu sync/import pays that cost once per change)
 * and persisted to localStorage so visits stay fast across reloads. The activity-data store
 * remains the source of truth: a missing, outdated or unreadable cache is rebuilt from it.
 * The cache is derived data, excluded from backups, and cleared with the rest of the local data.
 */
import { accountStorage } from './account.js';
import { getAllActivityDataChecked, decodeActivityData } from './activity-data-codec.js';
import { decodeRouteLine, encodeRouteLine, simplifyRouteLine,
         MAX_ROUTE_LINE_POINTS } from '../analysis/heatmap.js';
import { signatureFor } from '../activity/route-signature.js';

export const HEATMAP_CACHE_KEY = 'route-heatmap-cache';
const CACHE_VERSION = 5;
const PERSIST_DEBOUNCE_MS = 400;

// In-memory id -> {cells: number[], line: number[] (delta-encoded, possibly empty)}. null means
// "not loaded yet"; a load either restores the persisted document or rebuilds from the
// activity-data store, so the two never diverge silently.
let records = null;
let loadingPromise = null;
let persistTimer = null;
let pageHideHooked = false;
let rebuildComplete = true;
const rebuildProcessedIds = new Set();
let cacheGeneration = 0;

/** Parse a persisted cache document; null when absent, malformed or from another version. */
function parseCache(text) {
    if(typeof text !== 'string' || !text) return null;
    try {
        const parsed = JSON.parse(text);
        if(parsed?.version !== CACHE_VERSION || !parsed.records || typeof parsed.records !== 'object') return null;
        if(typeof parsed.complete !== 'boolean') return null;
        if(parsed.complete === false &&
            (!Array.isArray(parsed.processedIds) ||
             parsed.processedIds.some(id => typeof id !== 'string'))) return null;
        const map = new Map();
        for(const [id, entry] of Object.entries(parsed.records)) {
            if(!id || !entry || typeof entry !== 'object') return null;
            if(!Array.isArray(entry.cells) || entry.cells.some(cell => !Number.isInteger(cell))) return null;
            if(!Array.isArray(entry.line) || entry.line.some(delta => !Number.isInteger(delta))) return null;
            if(entry.cells.length) map.set(id, {cells: entry.cells, line: entry.line});
        }
        return {
            map,
            complete: parsed.complete,
            processedIds: parsed.complete ? [] : parsed.processedIds,
        };
    } catch {
        return null;
    }
}

/** Write the cache synchronously; a full or blocked localStorage only costs the next rebuild. */
function persistNow() {
    if(!records) return;
    try {
        accountStorage.setItem(HEATMAP_CACHE_KEY,
            JSON.stringify({
                version: CACHE_VERSION,
                complete: rebuildComplete,
                ...(rebuildComplete ? {} : {processedIds: [...rebuildProcessedIds]}),
                records: Object.fromEntries(records),
            }));
    } catch {
        console.warn('Route heatmap cache could not be persisted; it will rebuild from stored activity data.');
    }
}

/** Bound every cache entry even if a caller supplies a larger already-decoded line. */
function boundCacheLine(flat) {
    const points = decodeRouteLine(flat);
    if(!points || points.length <= MAX_ROUTE_LINE_POINTS) {
        return encodeRouteLine(points) ?? [];
    }
    const lastIndex = points.length - 1;
    const kept = [];
    for(let index = 0; index < MAX_ROUTE_LINE_POINTS; index++) {
        kept.push(points[Math.round(index * lastIndex / (MAX_ROUTE_LINE_POINTS - 1))]);
    }
    return encodeRouteLine(kept) ?? [];
}

/** Coalesce bursts of writes (a sync adds many records) into one localStorage write. */
function schedulePersist() {
    if(persistTimer) return;
    if(typeof window !== 'undefined' && !pageHideHooked) {
        pageHideHooked = true;
        window.addEventListener('pagehide', () => {
            if(persistTimer) clearTimeout(persistTimer);
            persistTimer = null;
            persistNow();
        });
    }
    persistTimer = setTimeout(() => {
        persistTimer = null;
        persistNow();
    }, PERSIST_DEBOUNCE_MS);
}

/**
 * Rebuild the cache from the activity-data store. Routes are decoded too (the signature-only
 * decode no longer suffices): the rebuild is the one place that pays for reading the packed
 * routes, and every visit after it aggregates the small cached lines instead.
 */
async function buildFromStore(initialMap = new Map(), processedIds = new Set(), generation = cacheGeneration) {
    const map = initialMap;
    rebuildComplete = false;
    rebuildProcessedIds.clear();
    processedIds.forEach(id => rebuildProcessedIds.add(id));
    // Checked read: a storage failure must propagate, never rebuild as an empty cache.
    const stored = await getAllActivityDataChecked();
    if(generation !== cacheGeneration) return map;
    const storedIds = new Set(stored.map(record => String(record.id)));
    for(const id of [...map.keys()]) {
        if(!storedIds.has(id)) map.delete(id);
    }
    for(let index = 0; index < stored.length; index++) {
        const record = stored[index];
        const id = String(record.id);
        if(rebuildProcessedIds.has(id)) continue;
        // Signature plus route: the streams stay packed, the route is needed for the track line.
        const decoded = decodeActivityData(record, {streams: [], includeRoute: true});
        const routeCells = Array.isArray(decoded?.map?.latlngs)
            ? signatureFor(decoded.map.latlngs).cells
            : null;
        const cells = routeCells?.length ? routeCells : decoded?.signature?.cells;
        if(Array.isArray(cells) && cells.length && cells.every(Number.isInteger)) {
            const line = encodeRouteLine(simplifyRouteLine(
                decoded?.map?.latlngs ?? [], MAX_ROUTE_LINE_POINTS)) ?? [];
            map.set(id, {cells, line});
        } else {
            map.delete(id);
        }
        rebuildProcessedIds.add(id);
        if(rebuildProcessedIds.size % 25 === 0) {
            persistNow();
            await new Promise(resolve => setTimeout(resolve, 0));
            if(generation !== cacheGeneration) return map;
        }
    }
    if(generation === cacheGeneration) {
        records = map;
        rebuildComplete = true;
        rebuildProcessedIds.clear();
        persistNow();
    }
    return map;
}

/** Load the cache once: persisted document when valid, otherwise a rebuild from the store. */
async function ensureLoaded() {
    if(records) return records;
    if(!loadingPromise) {
        const generation = cacheGeneration;
        const promise = (async () => {
            try {
                const persisted = parseCache(accountStorage.getItem(HEATMAP_CACHE_KEY));
                if(persisted) {
                    records = persisted.map;
                    if(!persisted.complete) {
                        // Resume a rebuild that was interrupted by navigation, reload or tab close.
                        // Already-processed ids stay in the checkpoint; unfinished records are retried.
                        records = await buildFromStore(records, new Set(persisted.processedIds), generation);
                    } else {
                        rebuildComplete = true;
                        rebuildProcessedIds.clear();
                    }
                } else {
                    // A failed rebuild propagates with records still null: nothing is persisted,
                    // and the next access retries the rebuild instead of reusing an empty cache.
                    records = await buildFromStore(new Map(), new Set(), generation);
                }
                if(generation !== cacheGeneration) return null;
                return records;
            } catch(error) {
                if(generation === cacheGeneration) {
                    records = null;
                    rebuildComplete = true;
                    rebuildProcessedIds.clear();
                }
                throw error;
            }
        })();
        loadingPromise = promise;
        void promise.then(
            () => { if(loadingPromise === promise) loadingPromise = null; },
            () => { if(loadingPromise === promise) loadingPromise = null; },
        );
    }
    return loadingPromise;
}

/**
 * Route signatures and simplified track lines of every stored activity, as
 * [{id, signature: {cells}, line}], the shape the heatmap model aggregates. line is the decoded
 * [[lat, lng], ...] polyline, or null when the record has no cached route. Fast path: one
 * localStorage read per session; the activity-data store is only read when the cache has to be
 * rebuilt.
 */
export async function routeHeatmapRecords() {
    const map = await ensureLoaded();
    return [...map].map(([id, entry]) =>
        ({id, signature: {cells: entry.cells}, line: decodeRouteLine(entry.line)}));
}

/**
 * Record one activity's signature cells and track line after its activity-data record was
 * written. A null or empty cells list removes the id, so a re-sync without a route cannot leave
 * stale cells or lines behind. The line is the delta-encoded form; a malformed line is stored as
 * no line (the record keeps its cells until the next rebuild).
 * Awaits the one-time load so the first write after startup also sees every older record.
 */
export async function heatmapCacheAdd(id, cells, line = null) {
    const map = await ensureLoaded();
    id = String(id);
    const validLine = Array.isArray(line) && line.every(Number.isInteger)
        ? boundCacheLine(line)
        : [];
    if(Array.isArray(cells) && cells.length) map.set(id, {cells, line: validLine});
    else map.delete(id);
    schedulePersist();
}

/** Drop one activity from the cache (record evicted or deleted from the store). */
export function heatmapCacheRemove(id) {
    if(!records) return;
    if(records.delete(String(id))) schedulePersist();
}

/** Forget everything, in memory and in storage (erase-all, tests). */
export function heatmapCacheReset() {
    cacheGeneration++;
    records = null;
    loadingPromise = null;
    rebuildComplete = true;
    rebuildProcessedIds.clear();
    if(persistTimer) {
        clearTimeout(persistTimer);
        persistTimer = null;
    }
    try { accountStorage.removeItem(HEATMAP_CACHE_KEY); } catch { /* storage may be gone */ }
}

/** Write any pending change immediately (tests, shutdown). */
export function flushHeatmapCache() {
    if(persistTimer) {
        clearTimeout(persistTimer);
        persistTimer = null;
    }
    persistNow();
}
