/*
 * milestones.js: achievement timeline computed from recorded activities, in the spirit of
 * Dreeve's Milestone domain (cumulative distance/elevation/time, activity counts, Eddington,
 * fun comparisons). Pure functions; thresholds are fixed and labelled, dates come from the
 * activity history.
 */

import { sum } from '../coaching/domain.js';

const DISTANCE_STEPS_KM = [100, 500, 1000, 5000, 10_000, 25_000, 50_000, 100_000];
const ELEVATION_STEPS_M = [10_000, 50_000, 100_000, 250_000, 500_000];
const DURATION_STEPS_S = [3600, 36_000, 360_000];
const COUNT_STEPS = [1, 10, 25, 50, 100, 250, 500, 1000];

/** Playful fixed comparisons, attached to the largest achieved distance/elevation milestones. */
export const FUN_COMPARISONS = Object.freeze({
    distance: [
        {meters: 42_195, label: 'a marathon'},
        {meters: 330, label: 'the Eiffel Tower laid end to end'},
    ],
    elevation: [
        {meters: 8_848, label: 'Mount Everest'},
        {meters: 330, label: 'the Eiffel Tower'},
    ],
});

function firstHit(series, threshold) {
    for(const row of series) if(row.total >= threshold) return row;
    return null;
}

function cumulativeByDay(list, days, key) {
    // Sum per day once, then walk the day list: one pass instead of days × activities.
    const perDay = new Map();
    for(const a of list) {
        if(!Number.isFinite(a[key])) continue;
        perDay.set(a.day, (perDay.get(a.day) ?? 0) + a[key]);
    }
    let total = 0;
    return days.map(day => {
        total += perDay.get(day) ?? 0;
        return {day, total};
    });
}

/** Fun comparison as a multiple of the landmark (e.g. "3 × a marathon"), when reached at all. */
function comparisonFor(total, comparisons) {
    const hit = comparisons.find(c => total >= c.meters);
    if(!hit) return undefined;
    const times = Math.floor(total / hit.meters);
    return times > 1 ? `${times} × ${hit.label}` : hit.label;
}

/**
 * Build the milestone list. `eddingtonNumber` is the current Eddington E (see eddington.js).
 * Each milestone: {id, label, display, date, comparison?}. Cumulative milestones carry the day
 * the threshold was crossed; the longest ride carries its own day; the Eddington milestone has
 * no single date.
 */
export function milestones(activities, {eddingtonNumber = null} = {}) {
    // Keep every dated activity: per-key aggregates guard non-finite values themselves, so a
    // malformed record degrades one metric instead of vanishing from all of them.
    const list = (Array.isArray(activities) ? activities : [])
        .filter(a => a?.day && /^\d{4}-\d{2}-\d{2}$/.test(a.day))
        .sort((a, b) => a.day.localeCompare(b.day) || String(a.id).localeCompare(String(b.id)));
    if(!list.length) return [];
    const days = [...new Set(list.map(a => a.day))];
    const out = [];

    const distanceSeries = cumulativeByDay(list, days, 'distance');
    const totalDistance = distanceSeries[distanceSeries.length - 1].total;
    for(const km of DISTANCE_STEPS_KM) {
        const hit = firstHit(distanceSeries, km * 1000);
        if(!hit) continue;
        const isTop = km === DISTANCE_STEPS_KM[DISTANCE_STEPS_KM.length - 1];
        const comparison = isTop ? comparisonFor(totalDistance, FUN_COMPARISONS.distance) : undefined;
        out.push({id: `distance-${km}`, label: `${km.toLocaleString('en')} km ridden`,
            display: `${km.toLocaleString('en')} km`, date: hit.day, comparison});
    }
    const elevationSeries = cumulativeByDay(list, days, 'elevation');
    const totalElevation = elevationSeries[elevationSeries.length - 1].total;
    for(const m of ELEVATION_STEPS_M) {
        const hit = firstHit(elevationSeries, m);
        if(!hit) continue;
        const isTop = m === ELEVATION_STEPS_M[ELEVATION_STEPS_M.length - 1];
        const comparison = isTop ? comparisonFor(totalElevation, FUN_COMPARISONS.elevation) : undefined;
        out.push({id: `elevation-${m}`, label: `${m.toLocaleString('en')} m climbed`,
            display: `${m.toLocaleString('en')} m`, date: hit.day, comparison});
    }
    const durationSeries = cumulativeByDay(list, days, 'duration');
    for(const s of DURATION_STEPS_S) {
        const hit = firstHit(durationSeries, s);
        if(hit) out.push({id: `time-${s}`, label: `${Math.round(s / 3600).toLocaleString('en')} hours in the saddle`,
            display: `${Math.round(s / 3600)} h`, date: hit.day});
    }
    const countsPerDay = new Map();
    for(const a of list) countsPerDay.set(a.day, (countsPerDay.get(a.day) ?? 0) + 1);
    let acc = 0;
    const countByDay = days.map(day => {
        acc += countsPerDay.get(day) ?? 0;
        return {day, total: acc};
    });
    for(const n of COUNT_STEPS) {
        const hit = firstHit(countByDay, n);
        if(hit) out.push({id: `count-${n}`, label: `${n} recorded ${n === 1 ? 'session' : 'sessions'}`,
            display: `${n}`, date: hit.day});
    }
    const longest = list.reduce((best, a) =>
        Number.isFinite(a.distance) && a.distance > (best?.distance ?? -1) ? a : best, null);
    if(longest) out.push({id: 'longest-ride', label: 'Longest ride',
        display: `${(longest.distance / 1000).toLocaleString('en', {maximumFractionDigits: 1})} km`, date: longest.day});
    if(Number.isFinite(eddingtonNumber) && eddingtonNumber > 0) {
        out.push({id: 'eddington', label: `Eddington number E${eddingtonNumber}`, display: `E${eddingtonNumber}`, date: null});
    }
    out.sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')) || a.id.localeCompare(b.id));
    return out;
}
