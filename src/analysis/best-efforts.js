/*
 * best-efforts.js: best observed average power per effort duration, computed from recorded
 * one-second power streams and provider best-effort summaries. Ported in spirit from Dreeve's
 * BestEffort domain (dreeveapp/dreeve), which computes the same power curve server-side.
 *
 * All functions are pure: they take normalized activities ({day, streams.power, bestEfforts,
 * distance, ...}) and return plain data. A missing stream yields a null effort, never a zero.
 */

import { addDays, positive } from '../coaching/domain.js';
import { POWER_DURATIONS } from '../coaching/state.js';

/** Selectable rolling windows, mirroring Dreeve's BestEffortPeriod. */
export const BEST_EFFORT_PERIODS = Object.freeze([
    ['allTime', 'All time', null],
    ['fourWeeks', '4 weeks', 28],
    ['twelveWeeks', '12 weeks', 84],
    ['sixMonths', '6 months', 183],
    ['year', 'Year', 365],
]);

export function periodSince(periodDays, asOf) {
    return periodDays == null ? null : addDays(asOf, -periodDays + 1);
}

/**
 * Max mean power over any sliding window of `seconds` one-second samples. Returns null when the
 * stream is too short to contain one full window.
 */
export function slidingBest(stream, seconds) {
    if(!Array.isArray(stream) || stream.length < seconds || !positive(seconds)) return null;
    let total = 0;
    for(let i = 0; i < seconds; i++) {
        if(!Number.isFinite(stream[i]) || stream[i] < 0) return null;
        total += stream[i];
    }
    let best = total;
    for(let i = seconds; i < stream.length; i++) {
        if(!Number.isFinite(stream[i]) || stream[i] < 0 || !Number.isFinite(stream[i - seconds]) || stream[i - seconds] < 0) return null;
        total += stream[i] - stream[i - seconds];
        if(total > best) best = total;
    }
    return best / seconds;
}

/**
 * Best effort for one duration across the given activities: the better of any provider summary
 * (activity.bestEfforts) and the sliding-window best over the power stream. `weight` (kg) adds
 * W/kg when supplied.
 */
export function bestEffortForDuration(activities, seconds, weight = null) {
    let best = null;
    for(const activity of activities) {
        for(const e of activity.bestEfforts || []) {
            if(e.seconds !== seconds || !positive(e.watts)) continue;
            if(!best || e.watts > best.watts) {
                best = {watts: e.watts, date: activity.day ?? null, activityId: String(activity.id ?? ''),
                    source: 'summary', maximal: e.maximal === true};
            }
        }
        // Decoded activity-data records carry the one-second stream as `watts`; normalized Coach
        // activities use `power`. Accept both so stored streams feed the curve either way.
        const streamBest = slidingBest(activity.streams?.power ?? activity.streams?.watts, seconds);
        if(streamBest != null && (!best || streamBest > best.watts)) {
            best = {watts: streamBest, date: activity.day ?? null, activityId: String(activity.id ?? ''),
                source: 'stream', maximal: false};
        }
    }
    if(!best) return {seconds, watts: null, wKg: null, date: null, activityId: null, source: null, maximal: false};
    return {seconds, watts: best.watts, wKg: positive(weight) ? best.watts / weight : null,
        date: best.date, activityId: best.activityId, source: best.source, maximal: best.maximal};
}

/**
 * Power curve for one period: activities are pre-filtered by the caller (or via `since`);
 * every duration in POWER_DURATIONS gets its best observed effort.
 */
export function bestEfforts(activities, {since = null, durations = POWER_DURATIONS, weight = null} = {}) {
    const list = (Array.isArray(activities) ? activities : [])
        .filter(a => a && (!since || (a.day && a.day >= since)));
    return durations.map(seconds => bestEffortForDuration(list, seconds, weight));
}

/** Best effort per calendar month for one duration (used for the FTP-estimate history). */
export function bestEffortsByMonth(activities, seconds = 1200) {
    const byMonth = new Map();
    for(const activity of Array.isArray(activities) ? activities : []) {
        if(!activity?.day || !/^\d{4}-\d{2}-\d{2}$/.test(activity.day)) continue;
        const month = activity.day.slice(0, 7);
        const effort = bestEffortForDuration([activity], seconds);
        if(effort.watts == null) continue;
        const current = byMonth.get(month);
        if(!current || effort.watts > current.watts) byMonth.set(month, {month, watts: effort.watts, date: activity.day});
    }
    return [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month));
}
