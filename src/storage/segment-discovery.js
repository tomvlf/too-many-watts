import { discoverSegmentsAsync, sampleRouteForDiscovery,
    SEGMENT_DISCOVERY_VERSION } from '../analysis/segment-discovery.js';
import { CLIMB_CATEGORY_VERSION, classifyClimb, climbFingerprint, detectClimbs,
    mergeSimilarClimbs, sameClimb } from '../analysis/climbs.js';
import { haversineDistance, signatureFor } from '../activity/route-signature.js';
import { localDay } from '../coaching/domain.js';
import { decodeActivityData, encodeActivityData, putActivityData,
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
    window.localStorage.setItem(DISCOVERY_STATE_KEY, JSON.stringify(state));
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
    window.localStorage.setItem(DISCOVERY_STATE_KEY, JSON.stringify(state));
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
        const decoded = decodeActivityData(record, {streams: ['altitude', 'distance']});
        if(!activity || !decoded?.map?.latlngs) return [];
        const indexes = decoded.map.indexes;
        const alignedProviderStream = values => decoded.altitudeSource === 'intervals-altitude' &&
            Array.isArray(values) && Array.isArray(indexes)
            ? indexes.map(index => values[index] ?? null)
            : values;
        return [{
            ...activity,
            latlngs: decoded.map.latlngs,
            streams: {
                ...decoded.streams,
                altitude: alignedProviderStream(decoded.streams.altitude),
                distance: alignedProviderStream(decoded.streams.distance),
            },
            altitudeSource: decoded.altitudeSource,
        }];
    });
}

async function directClimbCandidates(eligible, {signal, onProgress}) {
    const found = [];
    for(let index = 0; index < eligible.length; index++) {
        if(signal?.aborted) throw new DOMException('Automatic segment discovery was cancelled.', 'AbortError');
        const activity = eligible[index];
        const sampled = sampleRouteForDiscovery(activity.latlngs, activity.streams?.altitude,
            undefined, activity.streams?.distance);
        if(sampled?.hasAltitude) {
            const detected = detectClimbs(sampled.points, activity.sport).map(candidate => ({
                ...candidate,
                latlngs: candidate.points,
                activityIds: [String(activity.id)],
                activityDays: activity.day ? [activity.day] : [],
                evidenceDays: activity.day ? 1 : 0,
                evidence: new Map([[String(activity.id), {
                    activityId: String(activity.id),
                    day: activity.day ?? null,
                    altitudeSource: activity.altitudeSource ?? null,
                }]]),
            }));
            found.push(...detected);
        }

        if(index % 20 === 19) {
            onProgress({phase: 'climb-scan', activities: eligible.length, processed: index + 1});
            await new Promise(resolve => setTimeout(resolve, 0));
        }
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
            route: ride.route,
            signature: signatureFor(ride.route.latlngs),
        });
        await putActivityData(packed, {evict: false});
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
    const records = await rebuildLocalRouteData(storedRecords, savedActivities);
    const withRoutes = activitiesWithRoutes(activities, records, savedActivities);
    const eligible = withRoutes.filter(activity =>
        !activity.indoor && ['cycling', 'running'].includes(activity.sport));
    onProgress({phase: 'matching', activities: eligible.length});
    const [candidates, directClimbs] = await Promise.all([
        discoverSegmentsAsync(eligible, {signal, onProgress}),
        directClimbCandidates(eligible, {signal, onProgress}),
    ]);
    const climbs = mergeSimilarClimbs([...directClimbs, ...repeatedClimbs(candidates)]);
    const allCandidates = [...candidates.filter(candidate => candidate.classification !== 'climb'),
        ...climbs];
    if(signal?.aborted) throw new DOMException('Automatic segment discovery was cancelled.', 'AbortError');
    const previousByFingerprint = new Map(existing.filter(segment => segment.fingerprint)
        .map(segment => [segment.fingerprint, segment]));
    let created = 0;
    let updated = 0;
    let supersededLegacy = 0;
    const createdByClassification = {sprint: 0, climb: 0};
    const updatedByClassification = {sprint: 0, climb: 0};
    const suggestionsByClassification = {sprint: 0, climb: 0};
    const climbConfidenceCounts = {provisional: 0, suggested: 0, automatic: 0};
    const suggestions = [];
    const state = readState();
    const superseded = new Set();
    for(const candidate of allCandidates) {
        if(signal?.aborted) throw new DOMException('Automatic segment discovery was cancelled.', 'AbortError');
        if(state.dismissed.includes(candidate.fingerprint) ||
            (candidate.classification === 'climb' && isDismissedClimb(candidate, state))) continue;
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
            continue;
        }
        const previous = previousByFingerprint.get(candidate.fingerprint) ??
            (candidate.classification === 'climb'
                ? existing.find(segment => segment.classification === 'climb' &&
                    segment.source === 'auto' && sameClimb(candidate, {
                        ...segment, points: segment.latlngs,
                    }))
                : null);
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
            evidenceCount: candidate.evidenceCount,
            evidenceDays: candidate.evidenceDays,
            discoveryVersion: SEGMENT_DISCOVERY_VERSION,
            enabled: previous?.enabled !== false,
            climbCategory: candidate.classification === 'climb' ? candidate.category : null,
            climbCategoryVersion: candidate.classification === 'climb'
                ? CLIMB_CATEGORY_VERSION : null,
            climbConfidence: candidate.classification === 'climb'
                ? candidate.confidence : null,
            altitudeSource: [...candidate.evidence.values()]
                .find(support => support.altitudeSource)?.altitudeSource ?? null,
        };
        await putSegment(segment);
        if(candidate.classification === 'climb') climbConfidenceCounts[candidate.confidence]++;
        for(const legacy of existing) {
            if(candidate.classification !== 'sprint' || superseded.has(legacy.id) ||
                !legacyAutoCovered(candidate, legacy)) continue;
            await putSegment({...legacy, enabled: false});
            superseded.add(legacy.id);
            supersededLegacy++;
        }
        await new Promise(resolve => setTimeout(resolve, 0));
        if(previous) {
            updated++;
            updatedByClassification[candidate.classification]++;
        } else {
            created++;
            createdByClassification[candidate.classification]++;
        }
    }
    state.suggestions = suggestions.slice(0, 200);
    state.discoveryVersion = SEGMENT_DISCOVERY_VERSION;
    state.lastCompletedAt = new Date().toISOString();
    window.localStorage.setItem(DISCOVERY_STATE_KEY, JSON.stringify(state));
    const result = {
        activitiesScanned: eligible.length,
        created, updated, suggestions: suggestions.length, supersededLegacy,
        createdByClassification, updatedByClassification, suggestionsByClassification,
        climbConfidenceCounts,
        routesWithoutAltitude: eligible.filter(activity => !activity.altitudeSource).length,
        skippedWithoutRoute: records.length - withRoutes.length,
        skippedUnsupported: withRoutes.length - eligible.length,
        terrainAtomsSkipped: candidates.terrainAtomsSkipped ?? 0,
    };
    onProgress({phase: 'done', result});
    return result;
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
