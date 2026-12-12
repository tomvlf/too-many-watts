/**
 * Pure per-activity climb scan for automatic segment discovery. Free of DOM, storage and
 * Worker APIs so the same batch code runs inline on the main thread or inside the climb
 * worker (src/analysis/climb-worker.js) without changes. Returns plain, structured-cloneable
 * candidates: the storage layer attaches activity evidence maps and persistence.
 */

import { detectClimbs } from './climbs.js';
import { sampleRouteForDiscovery } from './segment-discovery.js';
import {activityClimbStats} from './activity-climbs.js';

/**
 * Scan a batch of aligned route activities for climb atoms. Each detected climb carries
 * the attribution fields (activityId, day, altitudeSource) the caller needs to build its
 * evidence record. Activities without usable altitude produce no candidates.
 */
export function scanClimbsBatch(activities) {
    const scanned = [];
    for(const activity of Array.isArray(activities) ? activities : []) {
        const sampled = activity.sampled === null ? null : activity.sampled ??
            sampleRouteForDiscovery(activity.latlngs, activity.routeAltitudes);
        if(!sampled?.hasAltitude) continue;
        for(const candidate of detectClimbs(sampled.points, activity.sport)) {
            scanned.push({
                ...candidate,
                activityId: String(activity.id),
                day: activity.day ?? null,
                altitudeSource: activity.altitudeSource ?? null,
                stats: activityClimbStats(candidate),
            });
        }
    }
    return scanned;
}
