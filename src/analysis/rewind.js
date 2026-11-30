/*
 * rewind.js: a compact "year in review" summary for one calendar year, in the spirit of Dreeve's
 * Rewind domain: per-month counts and totals, active/rest days, longest ride, best day, longest
 * streak and a start-time-of-day histogram. Pure functions over normalized activities.
 */

import { sum } from '../coaching/domain.js';

/**
 * @param {Array} activities Normalized activities with {day, start, duration, distance, sport}.
 * @param {number|string} year Four-digit year.
 */
export function yearReview(activities, year) {
    const y = String(year);
    if(!/^\d{4}$/.test(y)) return null;
    const list = (Array.isArray(activities) ? activities : [])
        .filter(a => a?.day && a.day.startsWith(y) && Number.isFinite(a.duration));
    const months = Array.from({length: 12}, (_, index) => {
        const month = `${y}-${String(index + 1).padStart(2, '0')}`;
        const inMonth = list.filter(a => a.day.startsWith(month));
        return {month, count: inMonth.length,
            distance: inMonth.reduce((t, a) => t + (Number.isFinite(a.distance) ? a.distance : 0), 0),
            duration: sum(inMonth.map(a => a.duration))};
    });
    const days = [...new Set(list.map(a => a.day))].sort();
    let longestRun = 0;
    let run = 0;
    let previous = null;
    for(const day of days) {
        run = previous && new Date(`${day}T00:00:00Z`) - new Date(`${previous}T00:00:00Z`) === 86400000 ? run + 1 : 1;
        if(run > longestRun) longestRun = run;
        previous = day;
    }
    const startTimes = Array.from({length: 24}, (_, hour) => ({hour, count: 0}));
    for(const a of list) {
        const hour = new Date(a.start).getUTCHours();
        if(Number.isFinite(hour)) startTimes[hour].count++;
    }
    const longestRide = list.reduce((best, a) =>
        Number.isFinite(a.distance) && a.distance > (best?.distance ?? -1) ? a : best, null);
    const bestDay = list.reduce((best, a) =>
        Number.isFinite(a.distance) && a.distance > (best?.distance ?? -1) ? a : best, null);
    const totalDays = Number(y) === new Date().getUTCFullYear()
        ? Math.min(daysBetweenYearStart(y), 365) : 365;
    return {
        year: y,
        months,
        count: list.length,
        distance: sum(list.map(a => Number.isFinite(a.distance) ? a.distance : 0)),
        duration: sum(list.map(a => a.duration)),
        activeDays: days.length,
        restDays: Math.max(0, totalDays - days.length),
        longestRun,
        longestRide: longestRide ? {day: longestRide.day, distance: longestRide.distance, duration: longestRide.duration} : null,
        bestDay: bestDay ? {day: bestDay.day, distance: bestDay.distance} : null,
        startTimes: startTimes.filter(s => s.count > 0),
    };
}

function daysBetweenYearStart(year) {
    return Math.round((Date.now() - Date.parse(`${year}-01-01T00:00:00Z`)) / 86400000) + 1;
}
