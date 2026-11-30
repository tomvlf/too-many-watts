/*
 * rolling.js: rolling-window totals (distance, time, load, count) over the trailing N days,
 * like Dreeve's RollingStats dashboard widget. Pure functions over normalized activities.
 */

import { addDays, sum } from '../coaching/domain.js';

const finite = value => Number.isFinite(value) ? value : null;

/**
 * @param {Array} activities Normalized activities with {day, duration, distance, loadMetrics}.
 * @param {string} asOf YYYY-MM-DD, inclusive window end.
 * @param {Array<number>} windows Window lengths in days, e.g. [28, 84].
 * @param {string} loadSource One of the activity.loadMetrics keys, or 'duration' for minutes.
 */
export function rollingTotals(activities, asOf, windows = [28, 84], loadSource = 'power') {
    if(!/^\d{4}-\d{2}-\d{2}$/.test(String(asOf))) return [];
    const list = (Array.isArray(activities) ? activities : []).filter(a => a?.day);
    return windows.filter(days => days > 0).map(days => {
        const start = addDays(asOf, -days + 1);
        const inWindow = list.filter(a => a.day >= start && a.day <= asOf);
        const distances = inWindow.map(a => finite(a.distance));
        const durations = inWindow.map(a => finite(a.duration));
        const loads = inWindow.map(a => loadSource === 'duration'
            ? finite(a.duration) != null ? a.duration / 60 : null
            : finite(a.loadMetrics?.[loadSource]?.value));
        const total = values => {
            const known = values.filter(v => v != null);
            return {value: known.length ? sum(known) : null, complete: known.length === values.length};
        };
        return {days, count: inWindow.length,
            distance: total(distances), duration: total(durations), load: total(loads)};
    });
}
