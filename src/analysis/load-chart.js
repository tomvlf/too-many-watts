/*
 * load-chart.js: performance-management-chart series (CTL/ATL/TSB and the acute:chronic ratio)
 * built from dated daily loads, plus a simple projection. Extends the EWMA load model already
 * used by Coach (src/coaching/state.js) into a per-day chart series, in the spirit of Dreeve's
 * TrainingLoad widget (TSB, AcRatio, rest days, forecast projection).
 *
 * Pure functions over [{day, load}]; calendar gaps become zero-load rest days, so the
 * model decays through breaks exactly like the Coach's every-day load model.
 */

import { DEFAULTS, addDays, mean } from '../coaching/domain.js';

const ewmaStep = (previous, load, days) => previous + (load - previous) * (1 - Math.exp(-1 / days));

/**
 * Per-day CTL (chronic), ATL (acute), TSB = CTL - ATL and AC ratio = ATL / CTL, zero-initialized
 * on the first dated entry. Missing calendar days between entries carry zero load, so the model
 * decays through gaps exactly like the Coach load model, which steps every calendar day.
 */
export function pmcSeries(dailyLoad, config = DEFAULTS) {
    const rows = (Array.isArray(dailyLoad) ? dailyLoad : [])
        .filter(e => e && /^\d{4}-\d{2}-\d{2}$/.test(String(e.day)) && Number.isFinite(e.load))
        .sort((a, b) => String(a.day).localeCompare(String(b.day)));
    const filled = [];
    for(const entry of rows) {
        // Bridge calendar gaps with zero-load rest days so both models age through breaks alike.
        while(filled.length && addDays(filled[filled.length - 1].day, 1) < entry.day) {
            filled.push({day: addDays(filled[filled.length - 1].day, 1), load: 0});
        }
        filled.push(entry);
    }
    let ctl = 0;
    let atl = 0;
    return filled.map(entry => {
        ctl = ewmaStep(ctl, entry.load, config.chronicDays);
        atl = ewmaStep(atl, entry.load, config.acuteDays);
        return {day: entry.day, load: entry.load, ctl, atl, tsb: ctl - atl,
            ac: ctl > 0 ? atl / ctl : null, incomplete: entry.incomplete === true};
    });
}

/**
 * Project the series forward assuming each future day carries the mean load of the last
 * `config.acuteDays` days. Returns projected rows without load, appended after the last real day.
 */
export function projectPmc(series, days = 28, config = DEFAULTS) {
    if(!Array.isArray(series) || !series.length || !(days > 0)) return [];
    const last = series[series.length - 1];
    const recent = series.slice(-config.acuteDays).map(e => e.load);
    const assumed = mean(recent) ?? 0;
    let ctl = last.ctl;
    let atl = last.atl;
    return Array.from({length: days}, (_, index) => {
        ctl = ewmaStep(ctl, assumed, config.chronicDays);
        atl = ewmaStep(atl, assumed, config.acuteDays);
        return {day: addDays(last.day, index + 1), load: null, ctl, atl, tsb: ctl - atl,
            ac: ctl > 0 ? atl / ctl : null, projected: true};
    });
}

/** Rest days in the trailing window: calendar days with no recorded load. */
export function restDays(dailyLoad, asOf, days = 28) {
    if(!/^\d{4}-\d{2}-\d{2}$/.test(String(asOf)) || !(days > 0)) return null;
    const start = addDays(asOf, -days + 1);
    const active = new Set((Array.isArray(dailyLoad) ? dailyLoad : [])
        .filter(e => e && e.day >= start && e.day <= asOf && Number.isFinite(e.load) && e.load > 0)
        .map(e => e.day));
    return days - active.size;
}
