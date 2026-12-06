#!/usr/bin/env node

import fs from 'node:fs';
import {decodeActivityData} from '../../src/storage/activity-data-codec.js';
import {discoverSegments, sampleRouteForDiscovery} from '../../src/analysis/segment-discovery.js';
import {classifyClimb, detectClimbs, mergeSimilarClimbs} from '../../src/analysis/climbs.js';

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
        const decoded = decodeActivityData(record, {streams: ['altitude', 'distance']});
        if(!activity || !decoded?.map?.latlngs) return [];
        const indexes = decoded.map.indexes;
        const aligned = values => decoded.altitudeSource === 'intervals-altitude' &&
            Array.isArray(values) && Array.isArray(indexes)
            ? indexes.map(index => values[index] ?? null)
            : values;
        return [{
            ...activity,
            latlngs: decoded.map.latlngs,
            streams: {
                ...decoded.streams,
                altitude: aligned(decoded.streams.altitude),
                distance: aligned(decoded.streams.distance),
            },
            altitudeSource: decoded.altitudeSource,
        }];
    });
    const prepared = eligible.filter(activity =>
        !activity.indoor &&
        ['cycling', 'running'].includes(activity.sport) &&
        sampleRouteForDiscovery(activity.latlngs, activity.streams?.altitude));
    const found = discoverSegments(eligible);
    const directClimbs = prepared.flatMap(activity => {
        const sampled = sampleRouteForDiscovery(activity.latlngs, activity.streams?.altitude,
            undefined, activity.streams?.distance);
        if(!sampled?.hasAltitude) return [];
        return detectClimbs(sampled.points, activity.sport).map(candidate => ({
            ...candidate,
            activityIds: [String(activity.id)],
            activityDays: activity.day ? [activity.day] : [],
            evidenceDays: activity.day ? 1 : 0,
        }));
    });
    const repeatedClimbs = found.filter(candidate => candidate.classification === 'climb')
        .map(candidate => {
            const category = classifyClimb({
                distanceMeters: candidate.geometry.distance,
                elevationGainMeters: candidate.elevation.gain,
                gradePct: candidate.elevation.netGrade * 100,
                sport: candidate.sport,
            });
            return {
                ...candidate, points: candidate.latlngs,
                category: category?.key ?? null,
                categoryName: category?.name ?? 'Unclassified climb',
                confidence: candidate.confidence === 'suggestion'
                    ? 'suggested' : candidate.confidence,
                activityIds: [...candidate.evidence.keys()],
                activityDays: [...new Set([...candidate.evidence.values()]
                    .map(support => support.day).filter(Boolean))],
            };
        });
    const mergedClimbs = mergeSimilarClimbs([...directClimbs, ...repeatedClimbs]);
    const countBy = (values, key) => Object.fromEntries([...values.reduce((counts, value) => {
        const name = value?.[key] ?? 'unavailable';
        counts.set(String(name), (counts.get(String(name)) ?? 0) + 1);
        return counts;
    }, new Map())].sort(([a], [b]) => a.localeCompare(b)));
    const routeSegments = Array.isArray(backup.segments) ? backup.segments : [];
    const suggestions = backup.segmentDiscovery?.suggestions ?? [];
    const climbs = mergedClimbs;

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
                category: candidate.category ?? 'unclassified',
            })),
        },
        conclusion: climbs.length
            ? `Terrain-splitting discovery found ${climbs.length} climb candidates.`
            : 'Terrain splitting found repeated sprint corridors but no qualifying climbs.',
    }, null, 2));
}
