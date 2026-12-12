import { prepareRouteForDiscovery,
    SEGMENT_DISCOVERY_VERSION }
    from '../analysis/segment-discovery.js';
import { scanClimbsBatch } from '../analysis/climb-scan.js';
import { CLIMB_CATEGORY_VERSION, climbFingerprint, sameClimb } from '../analysis/climbs.js';
import {climbConfidenceFor, uniqueClimbActivityIds} from '../analysis/climb-evidence.js';
import {polylineDistance, routeCorridorCoverage} from '../analysis/route-corridor.js';
import { yieldToBrowser } from '../scheduler.js';
import { haversineDistance, signatureFor } from '../activity/route-signature.js';
import { localDay } from '../coaching/domain.js';
import { decodeActivityData, encodeActivityData, putActivityData, packTypedArray,
    ACTIVITY_DATA_STORE } from './activity-data.js';
import { getAllSegments, putSegment, decodeSegment, SEGMENTS_STORE } from './segments.js';
import { idb } from './idb.js';
import {ACTIVITY_CLIMB_VERSION, climbInputFingerprint} from '../analysis/activity-climbs.js';
import {ACTIVITY_CLIMBS_STORE, encodeActivityClimbs, getActivityClimbs,
    putActivityClimbs, storedClimbInputFingerprint} from './activity-climbs.js';

export const AUTO_DISCOVERY_SETTING = 'segmentAutoDiscovery';
export const DISCOVERY_STATE_KEY = 'too-many-watts-segment-discovery-v1';
let discoveryInFlight = null;
let segmentOperationQueue = Promise.resolve();

export function withSegmentLock(operation) {
    if(typeof globalThis.navigator?.locks?.request === 'function') {
        return globalThis.navigator.locks.request('too-many-watts-climb-segments', operation);
    }
    const operationResult = segmentOperationQueue.then(operation, operation);
    segmentOperationQueue = operationResult.catch(() => {});
    return operationResult;
}

export function automaticSegmentDiscoveryEnabled() {
    return window.localStorage.getItem(AUTO_DISCOVERY_SETTING) !== 'false';
}

export function automaticSegmentDiscoveryAvailable() {
    return ['getAllChecked', 'getAllKeysChecked', 'getChecked', 'putChecked']
        .every(method => typeof idb[method] === 'function');
}

export function setAutomaticSegmentDiscovery(enabled) {
    window.localStorage.setItem(AUTO_DISCOVERY_SETTING, String(Boolean(enabled)));
}

/** Browser storage quota failures (IndexedDB puts, full localStorage). */
function isStorageQuotaError(error) {
    return error?.name === 'QuotaExceededError' ||
        /quota/i.test(String(error?.message ?? error ?? ''));
}

/**
 * Best-effort state write: a full localStorage must never abort discovery, because the
 * in-memory state is still valid for this run and the next run simply retries.
 */
function writeState(state) {
    try {
        window.localStorage.setItem(DISCOVERY_STATE_KEY, JSON.stringify(state));
    } catch {
        // Discovery state is a checkpoint, not user data; skipping the write is safe.
    }
}

function readState() {
    const stored = window.localStorage.getItem(DISCOVERY_STATE_KEY);
    if(!stored) return {suggestions: [], dismissed: [], dismissedClimbs: []};
    const value = JSON.parse(stored);
    if(!Array.isArray(value?.suggestions) || !Array.isArray(value?.dismissed) ||
        (value.dismissedClimbs != null && !Array.isArray(value.dismissedClimbs))) {
        throw new Error('Stored automatic-segment state is invalid. Clear it in local data settings before retrying.');
    }
    value.dismissedClimbs ??= [];
    return value;
}

export function segmentDiscoveryState() {
    return readState();
}

export function segmentDiscoveryIsCurrent() {
    const state = readState();
    return state.discoveryVersion === SEGMENT_DISCOVERY_VERSION &&
        state.activityClimbVersion === ACTIVITY_CLIMB_VERSION;
}

export function dismissSegmentSuggestion(fingerprint) {
    const state = readState();
    state.dismissed = [...new Set([...state.dismissed, String(fingerprint)])].slice(-500);
    state.suggestions = state.suggestions.filter(candidate => candidate.fingerprint !== fingerprint);
    writeState(state);
}

export function dismissClimb(segment) {
    if(segment?.source !== 'auto' || segment.classification !== 'climb' ||
        !Array.isArray(segment.latlngs) || segment.latlngs.length < 2) return;
    const state = readState();
    const tombstone = {
        sport: segment.sport,
        start: segment.latlngs[0],
        finish: segment.latlngs.at(-1),
        distance: polylineDistance(segment.latlngs),
        points: segment.latlngs.filter((_, index, points) =>
            index === 0 || index === points.length - 1 ||
            index % Math.max(1, Math.ceil(points.length / 248)) === 0),
    };
    if(!state.dismissedClimbs.some(existing => sameClimb({
        sport: tombstone.sport, classification: 'climb', points: tombstone.points,
    }, {
        sport: existing.sport, classification: 'climb',
        points: Array.isArray(existing.points) && existing.points.length >= 2
            ? existing.points : [existing.start, existing.finish],
    }))) {
        if(state.dismissedClimbs.length >= 1000) {
            throw new Error('Too many dismissed climbs are stored. Clear local discovery state before deleting more.');
        }
        state.dismissedClimbs = [...state.dismissedClimbs, tombstone];
    }
    if(segment.fingerprint) {
        state.dismissed = [...new Set([...state.dismissed, segment.fingerprint])].slice(-500);
    }
    writeState(state);
}

function isDismissedClimb(candidate, state) {
    return (state.dismissedClimbs ?? []).some(tombstone => {
        if(tombstone.sport !== candidate.sport ||
            !Array.isArray(tombstone.start) || !Array.isArray(tombstone.finish) ||
            !Number.isFinite(tombstone.distance)) return false;
        return sameClimb(candidate, {
            sport: tombstone.sport,
            classification: 'climb',
            points: Array.isArray(tombstone.points) && tombstone.points.length >= 2
                ? tombstone.points : [tombstone.start, tombstone.finish],
        });
    });
}

const autoName = candidate => candidate.classification === 'climb'
    ? `Auto ${candidate.categoryName ?? 'climb'} · ` +
        `${(candidate.geometry.distance / 1000).toFixed(1)} km · ` +
        `${(candidate.elevation.netGrade * 100).toFixed(1)}%`
    : `Auto ${candidate.sport} ${candidate.classification} · ` +
        `${(candidate.geometry.distance / 1000).toFixed(1)} km`;

function prepareStoredRoute(activity, record, upgrades) {
    if(!record?.route?.latlngs || !activity) return {hasRoute: false, prepared: null};
    const decoded = decodeActivityData(record, {
        streams: record.route.altitudes ? [] : ['altitude'],
        includeSignature: false,
    });
    const latlngs = decoded?.map?.latlngs;
    if(!Array.isArray(latlngs)) return {hasRoute: false, prepared: null};
    let routeAltitudes = decoded.map.altitudes;
    if(!routeAltitudes) {
        const altitude = decoded.streams.altitude;
        const indexes = decoded.map.indexes;
        const perPoint = decoded.altitudeSource === 'intervals-altitude' &&
                Array.isArray(indexes) && indexes.length === latlngs.length
            ? indexes.map(index => altitude?.[index] ?? null)
            : Array.isArray(altitude) && altitude.length === latlngs.length
                ? [...altitude] : null;
        if(perPoint) {
            const packed = new Float32Array(perPoint.map(value =>
                value == null ? Number.NaN : value));
            record.route = {...record.route, altitudes: packTypedArray(packed)};
            record.bytes = (record.bytes || 0) + packed.byteLength;
            routeAltitudes = perPoint;
            upgrades.push(record);
        }
    }
    let prepared = prepareRouteForDiscovery({
        ...activity,
        latlngs,
        routeAltitudes,
        altitudeSource: decoded.altitudeSource ?? activity.altitudeSource ?? null,
    });
    if(!prepared && !activity.indoor && ['cycling', 'running'].includes(activity.sport)) {
        prepared = {
            id: activity.id,
            day: activity.day ?? null,
            sport: activity.sport,
            altitudeSource: decoded.altitudeSource ?? activity.altitudeSource ?? null,
            sampled: null,
            cells: [],
        };
    }
    return {hasRoute: true, prepared};
}

async function compactActivitiesWithRoutes(activities, savedActivities = [], {
    onBatch = async () => {},
} = {}) {
    const byId = new Map((Array.isArray(activities) ? activities : [])
        .map(activity => [String(activity.id), activity]));
    for(const record of savedActivities) {
        if(!record?.ride || byId.has(String(record.id))) continue;
        byId.set(String(record.id), {
            ...record.ride,
            id: String(record.id),
            day: localDay(record.ride.start, record.ride.timeZone ??
                Intl.DateTimeFormat().resolvedOptions().timeZone),
        });
    }
    const storedIds = new Set();
    const upgrades = [];
    let batch = [];
    let records = 0;
    let withRoute = 0;
    let eligible = 0;
    let withoutAltitude = 0;
    let skippedAltitudeCoverage = 0;
    const flushUpgrades = async () => {
        const pending = upgrades.splice(0);
        for(const record of pending) {
            try {
                await putActivityData(record, {evict: false, refreshEfforts: false});
            } catch {
                // The in-memory scan remains valid; a later run retries the compact backfill.
            }
        }
    };
    const consume = async record => {
        records++;
        storedIds.add(String(record.id));
        const activity = byId.get(String(record.id));
        const upgradeCount = upgrades.length;
        const storedRecord = ['cycling', 'running'].includes(activity?.sport) &&
                record.sport !== activity.sport
            ? {...record, sport: activity.sport} : record;
        const inputFingerprint = storedClimbInputFingerprint({...storedRecord,
            day: activity?.day ?? storedRecord.day, indoor: activity?.indoor ?? storedRecord.indoor});
        const cache = await getActivityClimbs(record.id);
        const cached = cache?.inputFingerprint === inputFingerprint && activity &&
            !activity.indoor && ['cycling', 'running'].includes(activity.sport);
        const route = cached ? {
            hasRoute: Boolean(record.route?.latlngs),
            prepared: {...activity, cachedClimbs: cache, inputFingerprint,
                sampled: {hasAltitude: cache.status === 'analyzed', points: []}},
        } : prepareStoredRoute(activity, storedRecord, upgrades);
        if(route.prepared) route.prepared.inputFingerprint = storedClimbInputFingerprint({
            ...storedRecord, day: activity?.day ?? storedRecord.day,
            indoor: activity?.indoor ?? storedRecord.indoor,
        });
        if(storedRecord !== record && upgrades.length === upgradeCount) upgrades.push(storedRecord);
        if(route.hasRoute) withRoute++;
        if(route.prepared) {
            eligible++;
            if(!route.prepared.sampled?.hasAltitude) skippedAltitudeCoverage++;
            if(!route.prepared.altitudeSource) withoutAltitude++;
            batch.push(route.prepared);
            if(batch.length >= CLIMB_SCAN_CHUNK) {
                await onBatch(batch);
                batch = [];
            }
        }
        if(upgrades.length >= 8) await flushUpgrades();
    };
    const keys = await idb.getAllKeysChecked(ACTIVITY_DATA_STORE);
    for(const key of keys) {
        const record = await idb.getChecked(ACTIVITY_DATA_STORE, key);
        if(record) await consume(record);
    }
    await flushUpgrades();
    for(const saved of savedActivities) {
        const ride = saved?.ride;
        if(storedIds.has(String(saved.id)) || !Array.isArray(ride?.route?.latlngs) ||
            ride.route.latlngs.length < 2) continue;
        const altitudes = Array.isArray(ride.route.altitudes) ? ride.route.altitudes
            : Array.isArray(ride.routeStreams?.altitude) &&
                ride.routeStreams.altitude.length === ride.route.latlngs.length
                ? ride.routeStreams.altitude : undefined;
        const packed = encodeActivityData({
            id: String(saved.id),
            start: ride.start,
            day: localDay(ride.start, ride.timeZone ??
                Intl.DateTimeFormat().resolvedOptions().timeZone),
            sport: ride.sport,
            indoor: ride.indoor,
            timeZone: ride.timeZone,
            retained: true,
            streams: ride.routeStreams,
            altitudeSource: ride.altitudeSource,
            route: {...ride.route, altitudes},
            signature: signatureFor(ride.route.latlngs),
        });
        try {
            await putActivityData(packed, {evict: false, refreshEfforts: false});
        } catch {
            // The in-memory route is still usable; a later run retries the upgrade.
        }
        await consume(packed);
    }
    if(batch.length) await onBatch(batch);
    return {
        records,
        withRoute,
        eligible,
        withoutAltitude,
        skippedAltitudeCoverage,
    }
}

/** Activities per climb-scan chunk: persistence and idle yielding happen between chunks. */
const CLIMB_SCAN_CHUNK = 4;

/** Resolved worker scanner; null means scan inline. Loaded once per page. */
let climbScanner = null;

async function resolveClimbScanner() {
    if(climbScanner !== null) return climbScanner;
    climbScanner = typeof Worker === 'function'
        ? await import('./climb-scan-worker.js')
            .then(module => module.scanClimbs, () => null)
        : null;
    return climbScanner;
}

function saveClimbScanCheckpoint(scanned) {
    const state = readState();
    state.climbScan = {version: SEGMENT_DISCOVERY_VERSION,
        activityIds: [...scanned].slice(-1000)};
    writeState(state);
}

/** Attach activity attribution and an evidence map to one scanned climb candidate. */
const toDirectCandidate = candidate => ({
    ...candidate,
    latlngs: candidate.points,
    activityIds: [candidate.activityId],
    activityDays: candidate.day ? [candidate.day] : [],
    evidenceDays: candidate.day ? 1 : 0,
    evidence: new Map([[candidate.activityId, {
        activityId: candidate.activityId,
        day: candidate.day,
        altitudeSource: candidate.altitudeSource,
    }]]),
});

const compactStoredSegment = segment => {
    const points = Array.isArray(segment.latlngs) ? segment.latlngs : [];
    const stride = Math.max(1, Math.ceil(points.length / 200));
    const copy = {...segment,
        latlngs: points.filter((_, index) =>
            index % stride === 0 || index === points.length - 1)};
    delete copy.altitude;
    return copy;
};

function rememberPersisted(shared, segment) {
    const compact = compactStoredSegment(segment);
    shared.persisted.set(compact.id, compact);
    if(shared.climbIndex) indexStoredClimb(shared.climbIndex, compact);
    for(const [fingerprint, previous] of shared.previousByFingerprint) {
        if(previous.id === compact.id) shared.previousByFingerprint.set(fingerprint, compact);
    }
    if(compact.fingerprint) shared.previousByFingerprint.set(compact.fingerprint, compact);
    if(shared.persisted.size > 500) {
        const evictedId = shared.persisted.keys().next().value;
        const evicted = shared.persisted.get(evictedId);
        shared.persisted.delete(evictedId);
        if(evicted.fingerprint && !shared.existingIds.has(evicted.id) &&
            shared.previousByFingerprint.get(evicted.fingerprint)?.id === evicted.id) {
            shared.previousByFingerprint.delete(evicted.fingerprint);
        }
    }
}

async function createDirectClimbScanner({
    signal, onProgress, onChunk, total, checkpoint = true,
}) {
    const scanned = new Set();
    const scan = await resolveClimbScanner();
    let processed = 0;
    const scanBatch = async batch => {
        if(signal?.aborted) throw new DOMException(
            'Automatic segment discovery was cancelled.', 'AbortError');
        for(const activity of batch) {
            const inputFingerprint = activity.inputFingerprint ?? climbInputFingerprint([
                activity.sport, activity.indoor, activity.day, activity.altitudeSource,
                JSON.stringify(activity.sampled?.points ?? null),
            ]);
            let cache = activity.cachedClimbs ?? await getActivityClimbs(activity.id);
            const unchanged = cache?.inputFingerprint === inputFingerprint;
            if(!unchanged) {
                const prepared = activity.sampled !== undefined ? activity
                    : prepareRouteForDiscovery(activity) ?? {...activity, sampled: null};
                const candidates = scan
                    ? await scan([prepared], {signal}) : scanClimbsBatch([prepared]);
                cache = {id: String(activity.id), inputFingerprint,
                    status: prepared.sampled?.hasAltitude &&
                        prepared.sampled.points.every(point => Number.isFinite(point.altitude))
                        ? 'analyzed' : 'unavailable',
                    candidates: candidates.map(candidate => ({
                        ...candidate, fingerprint: climbFingerprint(candidate), segmentId: null,
                    })), linked: false};
                await putActivityClimbs(cache);
            }
            const withEvidence = cache.candidates.map(candidate => ({
                ...toDirectCandidate(candidate), cached: unchanged && cache.linked,
            }));
            await onChunk?.(withEvidence, cache);
            scanned.add(String(activity.id));
            await yieldToBrowser();
        }
        if(checkpoint) saveClimbScanCheckpoint(scanned);
        processed += batch.length;
        onProgress({phase: 'climb-scan', activities: total,
            processed: Math.min(processed, total)});
        await yieldToBrowser();
    };
    return {scanBatch};
}

export async function scanImportedClimbRoutes(activities, {signal = null, link = true} = {}) {
    return withSegmentLock(async () => {
        const existing = await getAllSegments();
        const previousByFingerprint = new Map(existing.filter(segment => segment.fingerprint)
            .map(segment => [segment.fingerprint, segment]));
        const shared = {existing, existingIds: new Set(existing.map(segment => segment.id)),
            previousByFingerprint, persisted: new Map(), superseded: new Set()};
        const prepared = (Array.isArray(activities) ? activities : []).map(activity => ({
            ...activity,
            inputFingerprint: activity.inputFingerprint ?? climbInputFingerprint([
                activity.sport, activity.indoor, activity.day, activity.altitudeSource,
                JSON.stringify(activity.latlngs ?? null),
                JSON.stringify(activity.routeAltitudes ?? null),
            ]),
        }));
        const scanner = await createDirectClimbScanner({
            signal,
            checkpoint: false,
            total: prepared.length,
            onProgress: () => {},
            onChunk: async (candidates, cache) => {
                if(!link) return;
                const state = readState();
                const counts = {supersededLegacy: 0,
                    climbConfidenceCounts: {provisional: 0, suggested: 0, automatic: 0}};
                for(const candidate of candidates) {
                    await persistCandidate(candidate, shared, counts, {
                        state,
                        cache,
                        suggestions: [],
                        suggestionsByClassification: {sprint: 0, climb: 0},
                    });
                }
                await finishActivityClimbLinks(cache, shared);
            },
        });
        for(let start = 0; start < prepared.length; start += CLIMB_SCAN_CHUNK) {
            await scanner.scanBatch(prepared.slice(start, start + CLIMB_SCAN_CHUNK));
        }

        return {activitiesScanned: prepared.length};
    });
}

async function finishActivityClimbLinks(cache, shared) {
    if(cache.linked) return;
    const linkedIds = new Set(cache.candidates.map(candidate => candidate.segmentId).filter(Boolean));
    const segments = new Map([...shared.existing, ...shared.persisted.values()]
        .map(segment => [segment.id, segment]));
    for(const segment of segments.values()) {
        if(segment.source !== 'auto' || !segment.activityIds?.includes(cache.id)) continue;
        const activityIds = linkedIds.has(segment.id) ? segment.activityIds
            : segment.activityIds.filter(id => id !== cache.id);
        const days = new Set();
        for(const id of activityIds) {
            const evidence = id === cache.id ? cache : await getActivityClimbs(id);
            const occurrences = evidence?.candidates.filter(candidate => candidate.segmentId === segment.id);
            if(!occurrences?.length) {
                for(const day of segment.activityDays ?? []) days.add(day);
            } else for(const candidate of occurrences) {
                if(candidate.day) days.add(candidate.day);
            }
        }
        const confidence = climbConfidenceFor(activityIds.length, days.size);
        if(activityIds.length === segment.activityIds.length &&
            segment.evidenceCount === activityIds.length && segment.evidenceDays === days.size &&
            segment.activityDays?.length === days.size &&
            segment.activityDays.every(day => days.has(day)) &&
            segment.climbConfidence === confidence) continue;
        const stored = await putSegment({...segment, activityIds, activityDays: [...days],
            evidenceCount: activityIds.length, evidenceDays: days.size,
            climbConfidence: confidence},
        {relatedEntries: [[ACTIVITY_CLIMBS_STORE, encodeActivityClimbs(cache)]]});
        rememberPersisted(shared, stored);
    }
    if(cache.candidates.every(candidate => candidate.segmentId || candidate.dismissed)) {
        cache.linked = true;
        await putActivityClimbs(cache);
    }
}
function legacyAutoCovered(candidate, segment) {
    if(segment.source !== 'auto' || segment.classification !== 'flat' ||
        segment.sport !== candidate.sport || segment.enabled === false ||
        segment.discoveryVersion >= SEGMENT_DISCOVERY_VERSION) return false;
    const candidateDistance = polylineDistance(candidate.latlngs);
    const segmentDistance = polylineDistance(segment.latlngs);
    if(haversineDistance(...candidate.latlngs[0], ...segment.latlngs[0]) > 50 ||
        haversineDistance(...candidate.latlngs.at(-1), ...segment.latlngs.at(-1)) > 50) return false;
    const shorter = candidateDistance <= segmentDistance ? candidate : segment;
    const longer = shorter === candidate ? segment : candidate;
    return candidateDistance / segmentDistance >= 0.8 &&
        segmentDistance / candidateDistance >= 0.8 &&
        routeCorridorCoverage(shorter.latlngs, longer.latlngs, {
            thresholdMeters: 30, sampleLimit: Number.MAX_SAFE_INTEGER,
        }) >= 0.85;
}

function candidateActivityIds(candidate) {
    return uniqueClimbActivityIds(candidate.activityIds, [...candidate.evidence.keys()]);
}

function candidateActivityDays(candidate) {
    return [...new Set([...(candidate.activityDays ?? []),
        ...[...candidate.evidence.values()].map(entry => entry.day).filter(Boolean)])];
}

/**
 * Disable redundant stored auto climbs: extents of the same climb that earlier scans stored
 * separately (the same start, both endpoints then beyond the old strict gates) collapse onto
 * the evidence-densest record. User-created and manual segments are never touched. Returns
 * how many records were disabled.
 */
async function disableDuplicateClimbs() {
    const climbs = (await getAllSegments()).filter(segment =>
        segment.source === 'auto' && segment.classification === 'climb' &&
        segment.enabled !== false && Array.isArray(segment.latlngs) &&
        segment.latlngs.length >= 2);
    // Bucket by the start point's 50 m cell so sameClimb only runs on start-neighbours:
    // linear on realistic stores instead of O(n²) over every stored climb.
    const cellOf = point =>
        `${Math.floor(point[0] * 100000 / 50)}:${Math.floor(point[1] * 100000 / 50)}`;
    const byCell = new Map();
    for(const climb of climbs) {
        const key = cellOf(climb.latlngs[0]);
        const bucket = byCell.get(key) ?? [];
        bucket.push(climb);
        byCell.set(key, bucket);
    }
    const disabled = new Set();
    const climbOf = segment => ({
        sport: segment.sport, classification: 'climb',
        points: segment.latlngs, activityIds: segment.activityIds,
    });
    for(const [key, bucket] of byCell) {
        const [latCell, lonCell] = key.split(':').map(Number);
        for(const a of bucket) {
            if(disabled.has(a.id)) continue;
            for(let dLat = -1; dLat <= 1; dLat++) {
                for(let dLon = -1; dLon <= 1; dLon++) {
                    for(const b of byCell.get(`${latCell + dLat}:${lonCell + dLon}`) ?? []) {
                        if(b.id === a.id || disabled.has(b.id) ||
                            disabled.has(a.id)) continue;
                        if(!sameClimb(climbOf(a), climbOf(b))) continue;
                        // Weaker record loses: fewer evidence rides, then the larger id so
                        // the tie-break stays deterministic.
                        const loser = a.evidenceCount < b.evidenceCount ||
                                (a.evidenceCount === b.evidenceCount &&
                                    String(a.id) > String(b.id)) ? a : b;
                        await putSegment({...loser, enabled: false});
                        disabled.add(loser.id);
                    }
                }
            }
        }
    }
    return disabled.size;
}

/**
 * The stored segment a candidate reconciles with: by fingerprint first, then, for climbs,
 * by geometry, so chunk persistence and resumed scans merge into one segment instead of
 * leaving a near-duplicate behind. `includePersisted` keeps the run-start view for counting
 * created versus updated segments.
 */
function indexStoredClimb(index, segment) {
    if(segment.classification !== 'climb' || segment.source !== 'auto') return;
    for(const point of [segment.latlngs[0], segment.latlngs.at(-1)]) {
        const key = Math.floor(point[0] * 1000);
        const bucket = index.cells.get(key) ?? new Map();
        bucket.set(segment.id, segment);
        index.cells.set(key, bucket);
    }
    for(const id of segment.activityIds ?? []) {
        const bucket = index.activities.get(id) ?? new Map();
        bucket.set(segment.id, segment);
        index.activities.set(id, bucket);
    }
}

function previousFor(candidate, shared,
    {includePersisted = true} = {}) {
    const {existing, previousByFingerprint, persisted} = shared;
    const byFingerprint = previousByFingerprint.get(candidate.fingerprint);
    if(byFingerprint) return byFingerprint;
    if(candidate.classification !== 'climb') return null;
    if(!shared.climbIndex) {
        shared.climbIndex = {cells: new Map(), activities: new Map()};
        for(const segment of existing) indexStoredClimb(shared.climbIndex, segment);
        for(const segment of persisted.values()) indexStoredClimb(shared.climbIndex, segment);
    }
    const nearby = new Map();
    for(const point of [candidate.points[0], candidate.points.at(-1)]) {
        const cell = Math.floor(point[0] * 1000);
        for(let offset = -1; offset <= 1; offset++) {
            for(const [id, segment] of shared.climbIndex.cells.get(cell + offset) ?? []) {
                nearby.set(id, persisted.get(id) ?? segment);
            }
        }
    }
    for(const [id, segment] of shared.climbIndex.activities.get(candidate.activityId) ?? []) {
        nearby.set(id, persisted.get(id) ?? segment);
    }
    const pool = includePersisted ? [...nearby.values()]
        : existing.filter(segment => nearby.has(segment.id));
    return pool.find(segment => segment.classification === 'climb' &&
        segment.source === 'auto' &&
        ((segment.activityIds ?? []).includes(candidate.activityId) ||
            haversineDistance(...candidate.points[0], ...segment.latlngs[0]) <= 90 ||
            haversineDistance(...candidate.points.at(-1), ...segment.latlngs.at(-1)) <= 90) &&
        sameClimb(candidate, {...segment, points: segment.latlngs}));
}

/**
 * Climb evidence merged with the reconciled previous segment. A previous record carrying
 * activity ids unions with the candidate's rides; a record from before ids were stored is
 * summed only when this scan resumed a checkpoint, because a full rescan already covers
 * every previous ride. Returns null when the candidate's own evidence is complete, so
 * ordinary scans keep exactly their merged evidence and confidence.
 */
function reconciledClimbEvidence(candidate, previous, resumed) {
    if(!previous) return null;
    const activityIds = candidateActivityIds(candidate);
    const activityDays = candidateActivityDays(candidate);
    if(Array.isArray(previous.activityIds) && previous.activityIds.length) {
        const mergedIds = [...new Set([...previous.activityIds, ...activityIds])];
        if(mergedIds.length === activityIds.length) return null;
        const mergedDays = [...new Set([...(previous.activityDays ?? []), ...activityDays])];
        return {activityIds: mergedIds, activityDays: mergedDays,
            evidenceCount: mergedIds.length, evidenceDays: mergedDays.length};
    }
    if(!resumed) return null;
    return {activityIds, activityDays,
        evidenceCount: (previous.evidenceCount ?? 0) + (candidate.evidenceCount ?? activityIds.length),
        evidenceDays: (previous.evidenceDays ?? 0) + (candidate.evidenceDays ?? activityDays.length)};
}

/**
 * Persist one automatic candidate idempotently: fingerprint-keyed, reusing the reconciled
 * segment's id, name, createdAt and enabled state, and superseding legacy auto flats
 * covered by a confirmed sprint. Counts and suggestions are passed by the caller, so
 * chunk persistence can write segments without touching the run's reported totals.
 */
async function persistCandidate(candidate, shared, counts,
    {state, resumed = false, suggestions = null, suggestionsByClassification = null,
        cache = null, tolerateQuota = false} = {}) {
    if(state.dismissed.includes(candidate.fingerprint) ||
        (candidate.classification === 'climb' && isDismissedClimb(candidate, state))) {
        if(cache) {
            const item = cache.candidates.find(item => item.fingerprint === candidate.fingerprint);
            item.segmentId = null;
            item.dismissed = true;
            cache.linked = false;
        }
        return;
    }
    if(candidate.cached && candidate.segmentId) {
        const stored = shared.persisted.get(candidate.segmentId) ??
            shared.existing.find(segment => segment.id === candidate.segmentId);
        if(stored) return {stored, previousAtStart: shared.existingIds.has(stored.id)};
        if(cache) cache.linked = false;
    }
    if(candidate.classification !== 'climb' && candidate.confidence === 'suggestion') {
        suggestions.push({
            fingerprint: candidate.fingerprint,
            sport: candidate.sport,
            classification: candidate.classification,
            distance: candidate.geometry.distance,
            evidenceCount: candidate.evidenceCount,
            evidenceDays: candidate.evidenceDays,
        });
        suggestionsByClassification[candidate.classification]++;
        return;
    }
    const previous = previousFor(candidate, shared);
    const previousAtStart = Boolean(previous && shared.existingIds.has(previous.id));
    const reconciled = candidate.classification === 'climb'
        ? reconciledClimbEvidence(candidate, previous, resumed) : null;
    const segment = {
        id: previous?.id ?? `auto-${candidate.fingerprint}`,
        name: previous?.name ?? autoName(candidate),
        createdAt: previous?.createdAt,
        latlngs: candidate.latlngs,
        altitude: candidate.altitude,
        source: 'auto',
        sport: candidate.sport,
        classification: candidate.classification,
        directional: true,
        fingerprint: candidate.fingerprint,
        evidenceCount: reconciled ? reconciled.evidenceCount : candidate.evidenceCount,
        evidenceDays: reconciled ? reconciled.evidenceDays : candidate.evidenceDays,
        discoveryVersion: SEGMENT_DISCOVERY_VERSION,
        enabled: previous?.enabled !== false,
        climbCategory: candidate.classification === 'climb' ? candidate.category : null,
        climbCategoryVersion: candidate.classification === 'climb'
            ? CLIMB_CATEGORY_VERSION : null,
        climbConfidence: candidate.classification === 'climb'
            ? (reconciled ? climbConfidenceFor(reconciled.evidenceCount, reconciled.evidenceDays)
                : candidate.confidence)
            : null,
        altitudeSource: [...candidate.evidence.values()]
            .find(support => support.altitudeSource)?.altitudeSource ?? null,
        activityIds: reconciled ? reconciled.activityIds : candidateActivityIds(candidate),
        activityDays: reconciled ? reconciled.activityDays : candidateActivityDays(candidate),
        climbStats: candidate.stats,
    };
    if(previous?.climbStats?.distanceMeters >= candidate.geometry.distance) {
        const full = decodeSegment(await idb.getChecked(SEGMENTS_STORE, previous.id));
        if(full) {
            segment.latlngs = full.latlngs;
            segment.altitude = full.altitude;
            segment.climbStats = full.climbStats;
            segment.climbCategory = full.climbCategory;
            segment.altitudeSource = full.altitudeSource;
        }
    }
    if(cache) {
        cache.candidates.find(item => item.fingerprint === candidate.fingerprint).segmentId = segment.id;
    }
    let stored;
    try {
        stored = await putSegment(segment, {relatedEntries: cache
            ? [[ACTIVITY_CLIMBS_STORE, encodeActivityClimbs(cache)]] : []});
    } catch(error) {
        if(tolerateQuota && isStorageQuotaError(error)) {
            // Keep discovering: climbs persisted by earlier chunks stay, and the summary
            // reports how many segments the browser refused to store.
            shared.storageSkipped = (shared.storageSkipped ?? 0) + 1;
            if(cache) cache.candidates.find(item =>
                item.fingerprint === candidate.fingerprint).segmentId = null;
            return;
        }
        throw error;
    }
    rememberPersisted(shared, stored);
    if(candidate.classification === 'climb') counts.climbConfidenceCounts[stored.climbConfidence]++;
    for(const legacy of shared.existing) {
        if(candidate.classification !== 'sprint' || shared.superseded.has(legacy.id) ||
            !legacyAutoCovered(candidate, legacy)) continue;
        await putSegment({...legacy, enabled: false});
        shared.superseded.add(legacy.id);
        counts.supersededLegacy++;
    }
    return {stored, previousAtStart};
}

/**
 * Run discovery over the complete checked activity-data store. The write for every automatic
 * candidate is idempotent by fingerprint and failures remain visible to the caller.
 */
async function runDiscovery(activities, {
    onProgress = () => {}, signal = null,
} = {}) {
    if(signal?.aborted) throw new DOMException('Automatic segment discovery was cancelled.', 'AbortError');
    onProgress({phase: 'loading'});
    const [existing, savedActivities] = await Promise.all([
        getAllSegments(),
        idb.getAllChecked('activity'),
    ]);
    const previousByFingerprint = new Map(existing.filter(segment => segment.fingerprint)
        .map(segment => [segment.fingerprint, segment]));
    const shared = {existing, existingIds: new Set(existing.map(segment => segment.id)),
        previousByFingerprint, persisted: new Map(), superseded: new Set(),
        storageSkipped: 0};
    const countedSegmentIds = new Set();
    const chunkTotals = {
        created: 0,
        updated: 0,
        createdByClassification: {sprint: 0, climb: 0},
        updatedByClassification: {sprint: 0, climb: 0},
        climbConfidenceCounts: {provisional: 0, suggested: 0, automatic: 0},
    };
    const chunkPersist = async (candidates, cache) => {
        const counts = {supersededLegacy: 0,
            climbConfidenceCounts: {provisional: 0, suggested: 0, automatic: 0}};
        const state = readState();
        for(const candidate of candidates) {
            if(signal?.aborted) throw new DOMException('Automatic segment discovery was cancelled.', 'AbortError');
            const outcome = await persistCandidate(candidate, shared, counts, {state, cache, tolerateQuota: true,
                suggestions: [], suggestionsByClassification: {sprint: 0, climb: 0}});
            if(!outcome?.stored || countedSegmentIds.has(outcome.stored.id)) continue;
            countedSegmentIds.add(outcome.stored.id);
            const kind = outcome.previousAtStart ? 'updated' : 'created';
            chunkTotals[kind]++;
            chunkTotals[`${kind}ByClassification`][candidate.classification]++;
            if(candidate.classification === 'climb') {
                chunkTotals.climbConfidenceCounts[outcome.stored.climbConfidence]++;
            }
        }
        await finishActivityClimbLinks(cache, shared);
    };
    const directScanner = await createDirectClimbScanner({
        signal, onProgress, onChunk: chunkPersist,
        total: Array.isArray(activities) ? activities.length : 0,
    });
    const compacted = await compactActivitiesWithRoutes(activities, savedActivities, {
        onBatch: directScanner.scanBatch,
    });
    onProgress({phase: 'preparing', activities: compacted.eligible});
    if(signal?.aborted) throw new DOMException('Automatic segment discovery was cancelled.', 'AbortError');
    const created = chunkTotals.created;
    const updated = chunkTotals.updated;
    const createdByClassification = {...chunkTotals.createdByClassification};
    const updatedByClassification = {...chunkTotals.updatedByClassification};
    const suggestionsByClassification = {sprint: 0, climb: 0};
    const climbConfidenceCounts = {...chunkTotals.climbConfidenceCounts};
    const finalCounts = {supersededLegacy: 0, climbConfidenceCounts};
    const suggestions = [];
    const state = readState();
    const duplicateClimbsDisabled = await disableDuplicateClimbs();
    state.suggestions = suggestions.slice(0, 200);
    delete state.climbScan;
    state.discoveryVersion = SEGMENT_DISCOVERY_VERSION;
    if(shared.storageSkipped === 0) state.activityClimbVersion = ACTIVITY_CLIMB_VERSION;
    else delete state.activityClimbVersion;
    state.lastCompletedAt = new Date().toISOString();
    writeState(state);
    // Totals of what is actually persisted after the run: "0 created" is not "no climbs" —
    // climbs reconciled with an existing segment count as updated, and chunk-persisted climbs
    // from a resumed scan survive even when the rest of the history yields nothing new.
    const storedSegments = await getAllSegments();
    climbConfidenceCounts.provisional = 0;
    climbConfidenceCounts.suggested = 0;
    climbConfidenceCounts.automatic = 0;
    for(const segment of storedSegments) {
        if(countedSegmentIds.has(segment.id) && segment.climbConfidence) {
            climbConfidenceCounts[segment.climbConfidence]++;
        }
    }
    const result = {
        duplicateClimbsDisabled,
        activitiesScanned: compacted.eligible,
        repeatedActivitiesCompared: 0,
        segmentsTotal: storedSegments.length,
        climbsTotal: storedSegments.filter(segment => segment.classification === 'climb').length,
        created, updated, suggestions: suggestions.length,
        supersededLegacy: finalCounts.supersededLegacy,
        createdByClassification, updatedByClassification, suggestionsByClassification,
        climbConfidenceCounts, storageSkipped: shared.storageSkipped,
        routesWithoutAltitude: compacted.withoutAltitude,
        // Eligible routes whose per-point route altitude is missing or below the discovery
        // coverage floor are silently dropped by the climb scan, so report them instead of
        // letting "0 climbs" look unexplained.
        skippedAltitudeCoverage: compacted.skippedAltitudeCoverage,
        skippedWithoutRoute: compacted.records - compacted.withRoute,
        skippedUnsupported: compacted.withRoute - compacted.eligible,
        matchingPairEvaluations: 0,
    };
    onProgress({phase: 'done', result});
    return result;
}

/**
 * Ordered pipeline bands for the progress events emitted during discovery: loading, the climb
 * scan, preparing, matching, classifying, deduplicating and done. Within a band processed/total
 * counts scale the fill, so the percentage maps an event onto 0-100. Unknown phases return null.
 * Callers keep the running maximum so repeated events for one phase never move the bar backwards.
 */
const DISCOVERY_PHASE_BAND = {loading: 0, 'climb-scan': 1, preparing: 2,
    matching: 3, classifying: 4, deduplicating: 5, done: 6};
const DISCOVERY_PHASE_MAX_BAND = 6;

export function discoveryProgressPercent(event = {}) {
    const band = DISCOVERY_PHASE_BAND[event.phase];
    if(band == null) return null;
    const total = event.total ?? event.activities ?? 0;
    const processed = event.processed ?? event.seeds ?? 0;
    const fraction = total > 0 ? Math.min(1, processed / total) : 0;
    return Math.round(Math.min(DISCOVERY_PHASE_MAX_BAND, band + fraction) / DISCOVERY_PHASE_MAX_BAND * 100);
}

export async function runAutomaticSegmentDiscovery(activities, options = {}) {
    if(!automaticSegmentDiscoveryAvailable()) {
        throw new Error('Automatic segment discovery storage is unavailable in this browser.');
    }
    while(discoveryInFlight) {
        try {
            await discoveryInFlight;
        } catch {
            // A queued import scan still needs to cover the newly available routes.
        }
    }
    options.onStart?.();
    const run = () => runDiscovery(activities, options);
    const guarded = withSegmentLock(run);
    discoveryInFlight = guarded;
    let result;
    try {
        result = await guarded;
    } finally {
        discoveryInFlight = null;
    }
    const {refreshSegmentEfforts} = await import('./segment-efforts.js');
    await refreshSegmentEfforts();
    return result;
}
