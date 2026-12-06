#!/usr/bin/env node

import fs from 'node:fs';
import {decodeActivityData} from '../../src/storage/activity-data-codec.js';
import {discoverSegments, sampleRouteForDiscovery} from '../../src/analysis/segment-discovery.js';

const backupPath = process.argv[2];
if(!backupPath) {
    console.error('Usage: node proposals/segment-terrain-splitting/probe-backup.mjs <backup.json>');
    process.exitCode = 1;
}
else {
    const backup = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
    const summaries = new Map((backup.coaching?.activities ?? [])
        .map(activity => [String(activity.id), activity]));
    const records = Array.isArray(backup.activityData) ? backup.activityData : [];
    const eligible = records.flatMap(record => {
        const activity = summaries.get(String(record.id));
        const decoded = decodeActivityData(record, {streams: ['altitude']});
        if(!activity || !decoded?.map?.latlngs) return [];
        return [{
            ...activity,
            latlngs: decoded.map.latlngs,
            streams: decoded.streams,
            altitudeSource: decoded.altitudeSource,
        }];
    });
    const prepared = eligible.filter(activity =>
        !activity.indoor &&
        ['cycling', 'running'].includes(activity.sport) &&
        sampleRouteForDiscovery(activity.latlngs, activity.streams?.altitude));
    const found = discoverSegments(eligible);
    const countBy = (values, key) => Object.fromEntries([...values.reduce((counts, value) => {
        const name = value?.[key] ?? 'unavailable';
        counts.set(String(name), (counts.get(String(name)) ?? 0) + 1);
        return counts;
    }, new Map())].sort(([a], [b]) => a.localeCompare(b)));
    const routeSegments = Array.isArray(backup.segments) ? backup.segments : [];
    const suggestions = backup.segmentDiscovery?.suggestions ?? [];
    const climbs = found.filter(candidate => candidate.classification === 'climb');

    console.log(JSON.stringify({
        backup: {
            savedAt: backup.savedAt,
            activityDataRecords: records.length,
            activitySummaries: summaries.size,
            automaticSegments: routeSegments.filter(segment => segment.source === 'auto').length,
            suggestions: suggestions.length,
        },
        altitude: countBy(records, 'altitudeSource'),
        activityEligibility: {
            withGpsAndMatchingSummary: eligible.length,
            preparedCyclingOrRunning: prepared.length,
            sports: countBy(eligible, 'sport'),
        },
        storedAutomaticSegments: {
            classification: countBy(routeSegments.filter(segment => segment.source === 'auto'), 'classification'),
            altitudeSource: countBy(routeSegments.filter(segment => segment.source === 'auto'), 'altitudeSource'),
        },
        storedSuggestions: {
            classification: countBy(suggestions, 'classification'),
        },
        freshDiscovery: {
            candidates: found.length,
            classification: countBy(found, 'classification'),
            confidence: countBy(found, 'confidence'),
            longestMetres: found.reduce((longest, candidate) =>
                Math.max(longest, candidate.geometry.distance), 0),
            climbs: climbs.map(candidate => ({
                distanceMetres: candidate.geometry.distance,
                gainMetres: candidate.elevation.gain,
                gradePct: candidate.elevation.netGrade * 100,
                evidenceCount: candidate.evidenceCount,
                evidenceDays: candidate.evidenceDays,
                activityIds: candidate.activityIds,
                confidence: candidate.confidence,
            })),
        },
        conclusion: climbs.length
            ? `Terrain-splitting discovery found ${climbs.length} climb candidates.`
            : 'Terrain splitting found repeated sprint corridors but no qualifying climbs.',
    }, null, 2));
}
