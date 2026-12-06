import { discoverSegmentsAsync, SEGMENT_DISCOVERY_VERSION } from '../analysis/segment-discovery.js';
import { haversineDistance } from '../activity/route-signature.js';
import { decodeActivityData, ACTIVITY_DATA_STORE } from './activity-data.js';
import { getAllSegments, putSegment } from './segments.js';
import { idb } from './idb.js';

export const AUTO_DISCOVERY_SETTING = 'segmentAutoDiscovery';
export const DISCOVERY_STATE_KEY = 'too-many-watts-segment-discovery-v1';

export function automaticSegmentDiscoveryEnabled() {
    return window.localStorage.getItem(AUTO_DISCOVERY_SETTING) !== 'false';
}

export function setAutomaticSegmentDiscovery(enabled) {
    window.localStorage.setItem(AUTO_DISCOVERY_SETTING, String(Boolean(enabled)));
}

function readState() {
    const stored = window.localStorage.getItem(DISCOVERY_STATE_KEY);
    if(!stored) return {suggestions: [], dismissed: []};
    const value = JSON.parse(stored);
    if(!Array.isArray(value?.suggestions) || !Array.isArray(value?.dismissed)) {
        throw new Error('Stored automatic-segment state is invalid. Clear it in local data settings before retrying.');
    }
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

const autoName = candidate => `Auto ${candidate.sport} ${candidate.classification} · ` +
    `${(candidate.geometry.distance / 1000).toFixed(1)} km` +
    (candidate.classification === 'climb'
        ? ` · ${(candidate.elevation.netGrade * 100).toFixed(1)}%`
        : '');

function activitiesWithRoutes(activities, records) {
    const byId = new Map((Array.isArray(activities) ? activities : [])
        .map(activity => [String(activity.id), activity]));
    return records.flatMap(record => {
        const activity = byId.get(String(record.id));
        const decoded = decodeActivityData(record, {streams: ['altitude']});
        if(!activity || !decoded?.map?.latlngs) return [];
        return [{
            ...activity,
            latlngs: decoded.map.latlngs,
            streams: decoded.streams,
            altitudeSource: decoded.altitudeSource,
        }];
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
export async function runAutomaticSegmentDiscovery(activities, {
    onProgress = () => {}, signal = null,
} = {}) {
    if(signal?.aborted) throw new DOMException('Automatic segment discovery was cancelled.', 'AbortError');
    onProgress({phase: 'loading'});
    const [records, existing] = await Promise.all([
        idb.getAllChecked(ACTIVITY_DATA_STORE),
        getAllSegments(),
    ]);
    const withRoutes = activitiesWithRoutes(activities, records);
    const eligible = withRoutes.filter(activity =>
        !activity.indoor && ['cycling', 'running'].includes(activity.sport));
    onProgress({phase: 'matching', activities: eligible.length});
    const candidates = await discoverSegmentsAsync(eligible, {signal, onProgress});
    if(signal?.aborted) throw new DOMException('Automatic segment discovery was cancelled.', 'AbortError');
    const previousByFingerprint = new Map(existing.filter(segment => segment.fingerprint)
        .map(segment => [segment.fingerprint, segment]));
    let created = 0;
    let updated = 0;
    let supersededLegacy = 0;
    const createdByClassification = {sprint: 0, climb: 0};
    const updatedByClassification = {sprint: 0, climb: 0};
    const suggestionsByClassification = {sprint: 0, climb: 0};
    const suggestions = [];
    const state = readState();
    const superseded = new Set();
    for(const candidate of candidates) {
        if(signal?.aborted) throw new DOMException('Automatic segment discovery was cancelled.', 'AbortError');
        if(state.dismissed.includes(candidate.fingerprint)) continue;
        if(candidate.confidence === 'suggestion') {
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
        const previous = previousByFingerprint.get(candidate.fingerprint);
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
            altitudeSource: [...candidate.evidence.values()]
                .find(support => support.altitudeSource)?.altitudeSource ?? null,
        };
        await putSegment(segment);
        for(const legacy of existing) {
            if(superseded.has(legacy.id) || !legacyAutoCovered(candidate, legacy)) continue;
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
        routesWithoutAltitude: eligible.filter(activity => !activity.altitudeSource).length,
        skippedWithoutRoute: records.length - withRoutes.length,
        skippedUnsupported: withRoutes.length - eligible.length,
        terrainAtomsSkipped: candidates.terrainAtomsSkipped ?? 0,
    };
    onProgress({phase: 'done', result});
    return result;
}
