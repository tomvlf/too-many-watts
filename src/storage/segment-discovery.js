import { discoverSegmentsAsync, DISCOVERY_LIMITS, SEGMENT_DISCOVERY_VERSION }
    from '../analysis/segment-discovery.js';
import { scanClimbsBatch } from '../analysis/climb-scan.js';
import { CLIMB_CATEGORY_VERSION, classifyClimb, climbFingerprint,
    mergeSimilarClimbs, sameClimb } from '../analysis/climbs.js';
import { yieldToBrowser } from '../scheduler.js';
import { haversineDistance, signatureFor } from '../activity/route-signature.js';
import { localDay } from '../coaching/domain.js';
import { decodeActivityData, encodeActivityData, putActivityData, packTypedArray,
    ACTIVITY_DATA_STORE } from './activity-data.js';
import { getAllSegments, putSegment } from './segments.js';
import { idb } from './idb.js';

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
    return readState().discoveryVersion === SEGMENT_DISCOVERY_VERSION;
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
        distance: routeDistance(segment.latlngs),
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

function activitiesWithRoutes(activities, records, savedActivities = []) {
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
    return records.flatMap(record => {
        const activity = byId.get(String(record.id));
        const decoded = decodeActivityData(record, {streams: []});
        if(!activity || !decoded?.map?.latlngs) return [];
        return [{
            ...activity,
            latlngs: decoded.map.latlngs,
            // Climb detection consumes altitude only in its per-route-point form.
            routeAltitudes: decoded.map.altitudes,
            altitudeSource: decoded.altitudeSource,
        }];
    });
}

/**
 * Upgrade stored records written before per-route-point altitude existed: altitude is
 * derived once from the record's own data — through the stored route indexes for
 * provider-sample altitude, or directly when the altitude stream is already aligned to the
 * route — and written back, so detection never depends on stream alignment again. Records
 * whose altitude cannot be aligned honestly stay untouched; a later provider sync or
 * archive re-import rewrites them with per-point altitude.
 */
async function backfillRouteAltitudes(records) {
    for(const record of records) {
        if(!record?.route?.latlngs || record.route.altitudes) continue;
        let decoded;
        try {
            decoded = decodeActivityData(record, {streams: ['altitude']});
        } catch {
            continue;
        }
        const latlngs = decoded?.map?.latlngs;
        const altitude = decoded?.streams?.altitude;
        const indexes = decoded?.map?.indexes;
        if(!Array.isArray(latlngs) || !Array.isArray(altitude)) continue;
        const perPoint = decoded.altitudeSource === 'intervals-altitude' && Array.isArray(indexes) &&
                indexes.length === latlngs.length
            ? indexes.map(index => altitude[index] ?? null)
            : altitude.length === latlngs.length ? [...altitude] : null;
        if(!perPoint) continue;
        const packed = new Float32Array(perPoint.map(value => value == null ? Number.NaN : value));
        const addedBytes = packed.byteLength;
        record.route = {...record.route, altitudes: packTypedArray(packed)};
        record.bytes = (record.bytes || 0) + addedBytes;
        try {
            await putActivityData(record, {evict: false});
        } catch {
            // Budget or write failures leave the stored record as it was; this scan still
            // reads the in-memory upgrade, and the next discovery run retries it.
        }
    }
}

/** Activities per climb-scan chunk: persistence and idle yielding happen between chunks. */
const CLIMB_SCAN_CHUNK = 10;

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

/**
 * Activity ids whose climbs are already persisted by an interrupted scan. Only a checkpoint
 * for the current discovery version counts, so a version bump rescans everything.
 */
function climbScanCheckpoint(state) {
    const checkpoint = state?.climbScan;
    return checkpoint?.version === SEGMENT_DISCOVERY_VERSION && Array.isArray(checkpoint.activityIds)
        ? new Set(checkpoint.activityIds.map(String)) : null;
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

/**
 * Scan eligible routes for climbs in bounded chunks. Each chunk runs in the climb worker
 * when available, is checkpointed so an interrupted scan resumes, is persisted through
 * onChunk so partial results survive an abort, and yields to the browser between chunks
 * so the page stays responsive while discovery keeps making progress.
 */
async function directClimbCandidates(eligible, {signal, onProgress, onChunk}) {
    const scanned = climbScanCheckpoint(readState()) ?? new Set();
    const pending = eligible.filter(activity => !scanned.has(String(activity.id)));
    const scan = await resolveClimbScanner();
    const found = [];
    for(let start = 0; start < pending.length; start += CLIMB_SCAN_CHUNK) {
        if(signal?.aborted) throw new DOMException('Automatic segment discovery was cancelled.', 'AbortError');
        const batch = pending.slice(start, start + CLIMB_SCAN_CHUNK);
        const scannedCandidates = await (scan ? scan(batch, {signal}) : scanClimbsBatch(batch));
        const withEvidence = scannedCandidates.map(toDirectCandidate);
        found.push(...withEvidence);
        for(const activity of batch) scanned.add(String(activity.id));
        saveClimbScanCheckpoint(scanned);
        if(withEvidence.length) await onChunk?.(mergeSimilarClimbs(withEvidence)
            .map(candidate => ({...candidate, fingerprint: climbFingerprint(candidate)})));
        onProgress({phase: 'climb-scan', activities: eligible.length,
            processed: Math.min(start + CLIMB_SCAN_CHUNK, pending.length)});
        await yieldToBrowser();
    }
    return mergeSimilarClimbs(found).map(candidate => ({
        ...candidate,
        fingerprint: climbFingerprint(candidate),
    }));
}

async function rebuildLocalRouteData(records, savedActivities) {
    const storedIds = new Set(records.map(record => String(record.id)));
    const rebuilt = [];
    for(const record of savedActivities) {
        const ride = record?.ride;
        if(storedIds.has(String(record.id)) || !Array.isArray(ride?.route?.latlngs) ||
            ride.route.latlngs.length < 2) continue;
        // Rides saved before per-route-point altitude carry it in their route streams,
        // already aligned one to one with the route points.
        const altitudes = Array.isArray(ride.route.altitudes) ? ride.route.altitudes
            : Array.isArray(ride.routeStreams?.altitude) &&
                ride.routeStreams.altitude.length === ride.route.latlngs.length
                ? ride.routeStreams.altitude : undefined;
        const packed = encodeActivityData({
            id: String(record.id),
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
            await putActivityData(packed, {evict: false});
        } catch {
            // A full browser store must not abort discovery; the legacy record stays
            // readable from the old store and the next run retries the upgrade.
            continue;
        }
        rebuilt.push(packed);
    }
    return [...records, ...rebuilt];
}

function repeatedClimbs(candidates) {
    return candidates.filter(candidate => candidate.classification === 'climb').map(candidate => {
        const category = classifyClimb({
            distanceMeters: candidate.geometry.distance,
            elevationGainMeters: candidate.elevation.gain,
            gradePct: candidate.elevation.netGrade * 100,
            sport: candidate.sport,
        });
        const support = [...candidate.evidence.values()];
        return {
            ...candidate,
            latlngs: candidate.latlngs,
            points: candidate.latlngs,
            category: category?.key ?? null,
            categoryName: category?.name ?? 'Unclassified climb',
            confidence: candidate.confidence === 'suggestion'
                ? 'suggested' : candidate.confidence,
            activityIds: support.map(entry => entry.activityId),
            activityDays: [...new Set(support.map(entry => entry.day).filter(Boolean))],
        };
    });
}

const routeDistance = points => points.slice(1).reduce((total, point, index) =>
    total + haversineDistance(points[index][0], points[index][1], point[0], point[1]), 0);

const corridorCoverage = (shorter, longer) => {
    if(shorter.length < 2 || longer.length < 2) return 0;
    return shorter.filter(point => longer.some(other =>
        haversineDistance(...point, ...other) <= 30)).length / shorter.length;
};

function legacyAutoCovered(candidate, segment) {
    if(segment.source !== 'auto' || segment.classification !== 'flat' ||
        segment.sport !== candidate.sport || segment.enabled === false ||
        segment.discoveryVersion >= SEGMENT_DISCOVERY_VERSION) return false;
    const candidateDistance = routeDistance(candidate.latlngs);
    const segmentDistance = routeDistance(segment.latlngs);
    if(haversineDistance(...candidate.latlngs[0], ...segment.latlngs[0]) > 50 ||
        haversineDistance(...candidate.latlngs.at(-1), ...segment.latlngs.at(-1)) > 50) return false;
    const shorter = candidateDistance <= segmentDistance ? candidate : segment;
    const longer = shorter === candidate ? segment : candidate;
    return candidateDistance / segmentDistance >= 0.8 &&
        segmentDistance / candidateDistance >= 0.8 &&
        corridorCoverage(shorter.latlngs, longer.latlngs) >= 0.85;
}

function candidateActivityIds(candidate) {
    return [...new Set([...(candidate.activityIds ?? []),
        ...[...candidate.evidence.keys()]])];
}

function candidateActivityDays(candidate) {
    return [...new Set([...(candidate.activityDays ?? []),
        ...[...candidate.evidence.values()].map(entry => entry.day).filter(Boolean)])];
}

const climbConfidenceFor = (count, days) =>
    count >= 3 && days >= 2 ? 'automatic' : count >= 2 ? 'suggested' : 'provisional';

/**
 * The stored segment a candidate reconciles with: by fingerprint first, then, for climbs,
 * by geometry, so chunk persistence and resumed scans merge into one segment instead of
 * leaving a near-duplicate behind. `includePersisted` keeps the run-start view for counting
 * created versus updated segments.
 */
function previousFor(candidate, {existing, previousByFingerprint, persisted},
    {includePersisted = true} = {}) {
    const byFingerprint = previousByFingerprint.get(candidate.fingerprint);
    if(byFingerprint) return byFingerprint;
    if(candidate.classification !== 'climb') return null;
    const pool = includePersisted ? [...persisted.values(), ...existing] : existing;
    return pool.find(segment => segment.classification === 'climb' &&
        segment.source === 'auto' && sameClimb(candidate, {...segment, points: segment.latlngs}));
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
    {state, resumed = false, suggestions = null, suggestionsByClassification = null} = {}) {
    if(state.dismissed.includes(candidate.fingerprint) ||
        (candidate.classification === 'climb' && isDismissedClimb(candidate, state))) return;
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
    };
    let stored;
    try {
        stored = await putSegment(segment);
    } catch(error) {
        if(isStorageQuotaError(error)) {
            // Keep discovering: climbs persisted by earlier chunks stay, and the summary
            // reports how many segments the browser refused to store.
            shared.storageSkipped = (shared.storageSkipped ?? 0) + 1;
            return;
        }
        throw error;
    }
    shared.persisted.set(stored.id, stored);
    if(candidate.classification === 'climb') counts.climbConfidenceCounts[stored.climbConfidence]++;
    for(const legacy of shared.existing) {
        if(candidate.classification !== 'sprint' || shared.superseded.has(legacy.id) ||
            !legacyAutoCovered(candidate, legacy)) continue;
        await putSegment({...legacy, enabled: false});
        shared.superseded.add(legacy.id);
        counts.supersededLegacy++;
    }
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
    const [storedRecords, existing, savedActivities] = await Promise.all([
        idb.getAllChecked(ACTIVITY_DATA_STORE),
        getAllSegments(),
        idb.getAllChecked('activity'),
    ]);
    await backfillRouteAltitudes(storedRecords);
    const records = await rebuildLocalRouteData(storedRecords, savedActivities);
    const withRoutes = activitiesWithRoutes(activities, records, savedActivities);
    const eligible = withRoutes.filter(activity =>
        !activity.indoor && ['cycling', 'running'].includes(activity.sport));
    onProgress({phase: 'matching', activities: eligible.length});
    const previousByFingerprint = new Map(existing.filter(segment => segment.fingerprint)
        .map(segment => [segment.fingerprint, segment]));
    const shared = {existing, previousByFingerprint, persisted: new Map(), superseded: new Set(),
        storageSkipped: 0};
    const resumed = (climbScanCheckpoint(readState())?.size ?? 0) > 0;
    const chunkPersist = async candidates => {
        const counts = {supersededLegacy: 0,
            climbConfidenceCounts: {provisional: 0, suggested: 0, automatic: 0}};
        const state = readState();
        for(const candidate of candidates) {
            if(signal?.aborted) throw new DOMException('Automatic segment discovery was cancelled.', 'AbortError');
            await persistCandidate(candidate, shared, counts, {state,
                suggestions: [], suggestionsByClassification: {sprint: 0, climb: 0}});
        }
    };
    const [candidates, directClimbs] = await Promise.all([
        discoverSegmentsAsync(eligible, {signal, onProgress}),
        directClimbCandidates(eligible, {signal, onProgress, onChunk: chunkPersist}),
    ]);
    const climbs = mergeSimilarClimbs([...directClimbs, ...repeatedClimbs(candidates)]);
    const allCandidates = [...candidates.filter(candidate => candidate.classification !== 'climb'),
        ...climbs];
    if(signal?.aborted) throw new DOMException('Automatic segment discovery was cancelled.', 'AbortError');
    let created = 0;
    let updated = 0;
    const createdByClassification = {sprint: 0, climb: 0};
    const updatedByClassification = {sprint: 0, climb: 0};
    const suggestionsByClassification = {sprint: 0, climb: 0};
    const climbConfidenceCounts = {provisional: 0, suggested: 0, automatic: 0};
    const finalCounts = {supersededLegacy: 0, climbConfidenceCounts};
    const suggestions = [];
    const state = readState();
    for(const candidate of allCandidates) {
        if(signal?.aborted) throw new DOMException('Automatic segment discovery was cancelled.', 'AbortError');
        const previousAtStart = previousFor(candidate, shared, {includePersisted: false});
        await persistCandidate(candidate, shared, finalCounts, {state, resumed, suggestions,
            suggestionsByClassification});
        if(previousAtStart) {
            updated++;
            updatedByClassification[candidate.classification]++;
        } else {
            created++;
            createdByClassification[candidate.classification]++;
        }
        await yieldToBrowser();
    }
    state.suggestions = suggestions.slice(0, 200);
    delete state.climbScan;
    state.discoveryVersion = SEGMENT_DISCOVERY_VERSION;
    state.lastCompletedAt = new Date().toISOString();
    writeState(state);
    // Totals of what is actually persisted after the run: "0 created" is not "no climbs" —
    // climbs reconciled with an existing segment count as updated, and chunk-persisted climbs
    // from a resumed scan survive even when the rest of the history yields nothing new.
    const storedSegments = await getAllSegments();
    const result = {
        activitiesScanned: eligible.length,
        segmentsTotal: storedSegments.length,
        climbsTotal: storedSegments.filter(segment => segment.classification === 'climb').length,
        created, updated, suggestions: suggestions.length,
        supersededLegacy: finalCounts.supersededLegacy,
        createdByClassification, updatedByClassification, suggestionsByClassification,
        climbConfidenceCounts, storageSkipped: shared.storageSkipped,
        routesWithoutAltitude: eligible.filter(activity => !activity.altitudeSource).length,
        // Eligible routes whose per-point route altitude is missing or below the discovery
        // coverage floor are silently dropped by the climb scan, so report them instead of
        // letting "0 climbs" look unexplained.
        skippedAltitudeCoverage: eligible.filter(activity => {
            const altitude = activity.routeAltitudes;
            return !Array.isArray(altitude) || altitude.length < 2 ||
                altitude.filter(Number.isFinite).length / altitude.length <
                    DISCOVERY_LIMITS.minAltitudeCoverage;
        }).length,
        skippedWithoutRoute: records.length - withRoutes.length,
        skippedUnsupported: withRoutes.length - eligible.length,
        terrainAtomsSkipped: candidates.terrainAtomsSkipped ?? 0,
    };
    onProgress({phase: 'done', result});
    return result;
}

/**
 * Ordered pipeline bands for the progress events emitted during discovery: loading, matching,
 * preparing, the climb scan, classifying, deduplicating, done. Within a band the processed/total
 * counts scale the fill, so the percentage maps an event onto 0-100. Unknown phases return null.
 * Callers keep the running maximum, because the climb scan and segment matching run concurrently
 * and their interleaved events must not move the bar backwards.
 */
const DISCOVERY_PHASE_BAND = {loading: 0, matching: 1, preparing: 2,
    'climb-scan': 3, classifying: 4, deduplicating: 5, done: 6};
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
    if(discoveryInFlight) throw new Error('Automatic segment discovery is already running.');
    const run = () => runDiscovery(activities, options);
    const guarded = withSegmentLock(run);
    discoveryInFlight = guarded;
    try {
        return await guarded;
    } finally {
        discoveryInFlight = null;
    }
}
