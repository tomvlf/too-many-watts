import { discoverSegmentsAsync, SEGMENT_DISCOVERY_VERSION } from '../analysis/segment-discovery.js';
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
    `${(candidate.geometry.distance / 1000).toFixed(1)} km`;

function eligibleActivities(activities, records) {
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
    const eligible = eligibleActivities(activities, records);
    onProgress({phase: 'matching', activities: eligible.length});
    const candidates = await discoverSegmentsAsync(eligible, {signal, onProgress});
    if(signal?.aborted) throw new DOMException('Automatic segment discovery was cancelled.', 'AbortError');
    const previousByFingerprint = new Map(existing.filter(segment => segment.fingerprint)
        .map(segment => [segment.fingerprint, segment]));
    let created = 0;
    let updated = 0;
    const suggestions = [];
    const state = readState();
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
            altitudeSource: candidate.evidence.values().next().value?.altitudeSource ?? null,
        };
        await putSegment(segment);
        await new Promise(resolve => setTimeout(resolve, 0));
        if(previous) updated++; else created++;
    }
    state.suggestions = suggestions.slice(0, 200);
    state.discoveryVersion = SEGMENT_DISCOVERY_VERSION;
    state.lastCompletedAt = new Date().toISOString();
    window.localStorage.setItem(DISCOVERY_STATE_KEY, JSON.stringify(state));
    const result = {
        activitiesScanned: eligible.length,
        created, updated, suggestions: suggestions.length,
        skippedWithoutRoute: records.length - eligible.length,
    };
    onProgress({phase: 'done', result});
    return result;
}
