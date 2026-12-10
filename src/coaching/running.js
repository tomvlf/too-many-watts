/**
 * Running-specific sessions for the shared Coach. Threshold pace is seconds per kilometre; targets
 * use threshold SPEED, so a larger fraction means faster running, not a longer time per kilometre.
 * Session and weekly caps are coaching heuristics, not proven injury-prevention limits.
 * Daniels-style quality caps use time as a proxy for distance; Riegel (1981) supplies race-time
 * estimates. Keep this module independent of workouts.js and planner.js, which import it; rule
 * changes also need the coaching guide and running tests updated.
 */

import { DEFAULTS, sum } from './domain.js';

export const RUN_FAMILIES = Object.freeze({
    endurance: {power: 0.8, rpe: 3, hard: false},
    recovery: {power: 0.72, rpe: 2, hard: false},
    threshold: {power: 0.98, rpe: 7, hard: true},
    aerobic: {power: 1.07, rpe: 8, hard: true},
    sprint: {power: 1.15, rpe: 7, hard: true},
    durability: {power: 0.8, rpe: 4, hard: false},
});
export const RUN_TITLES = Object.freeze({
    endurance: 'Easy run', recovery: 'Recovery run', threshold: 'Threshold run',
    aerobic: 'VO2max intervals', sprint: 'Speed repetitions', durability: 'Long run',
});
export const RUN_JOG = 0.7;
export const RUN_WARMUP = 0.75;
export const RUN_WALK = 0.5;
export const STRIDE = 1.15;
// [run seconds, walk seconds]; each stage lasts runWalkStageWeeks plan weeks.
export const RUN_WALK_STAGES = Object.freeze([[60, 90], [90, 60], [120, 60], [180, 60], [300, 60], [480, 60]]);

/**
 * A workout is a run when its ZWO metadata says so; missing metadata means bike. Both the player
 * and the ride engine use this to switch between power and pace guidance.
 */
export const isRunWorkout = workout => workout?.meta?.sportType === 'run';

/** Named guides used by the compact running pace reference and workout guidance. */
export const RUN_PACE_GUIDES = Object.freeze([
    ['Recovery', RUN_FAMILIES.recovery.power, 'Very easy movement or recovery between hard days.'],
    ['Easy', RUN_FAMILIES.endurance.power, 'Conversational aerobic running and long-run work.'],
    ['Threshold', RUN_FAMILIES.threshold.power, 'Comfortably hard sustained work or cruise intervals.'],
    ['Intervals', RUN_FAMILIES.aerobic.power, 'Repeated high-aerobic efforts with recovery.'],
    ['Repetitions', RUN_FAMILIES.sprint.power, 'Short, fast repetitions with enough easy recovery.'],
]);

/** Resolve the guide in display order, retaining threshold-speed fractions as the source of truth. */
export function runningPaceGuide(thresholdPace) {
    if(!(thresholdPace > 0)) return [];
    return RUN_PACE_GUIDES.map(([name, intensity, description]) => ({
        name, intensity, description, pace: paceForIntensity(thresholdPace, intensity),
    }));
}

/**
 * Name the pace-guide zone a threshold-speed fraction prescribes: the highest guide whose
 * intensity the fraction reaches. Fractions below the easiest guide (walking) and missing
 * references have no zone; this is a display reference, not a physiological measurement.
 */
export function runEffortZone(intensity, thresholdPace) {
    if(!(thresholdPace > 0) || !Number.isFinite(intensity)) return null;
    let match = null;
    for(const zone of runningPaceGuide(thresholdPace)) {
        if(intensity + 1e-9 >= zone.intensity) match = zone;
    }
    return match;
}

const QUALITY = Object.freeze({
    threshold: {on: [300, 300, 480, 480, 600], reps: [3, 4, 3, 4, 3], rest: on => Math.max(60, Math.round(on / 5)),
        share: 'runThresholdWeeklyShare'},
    aerobic: {on: [120, 120, 180, 180, 240], reps: [4, 5, 4, 5, 4], rest: on => on, share: 'runIntervalWeeklyShare'},
    sprint: {on: [45, 60, 60, 75, 90], reps: [6, 6, 8, 8, 8], rest: on => on * 2, share: 'runRepetitionWeeklyShare'},
});

/** Checks each quality family's total across the week, not just each individual session. */
export function runQualityExcess(workouts, weeklyMinutes, rules = DEFAULTS) {
    return Object.entries(QUALITY).filter(([family, quality]) => {
        const seconds = sum(workouts.filter(w => w.family === family)
            .flatMap(w => w.steps.filter(s => s.power > rules.hardPowerThreshold)).map(s => s.duration));
        return seconds > weeklyMinutes * 60 * rules[quality.share] + 0.01;
    }).map(([family]) => family);
}

/**
 * Riegel (1981) endurance model.
 *
 * @returns {number} Predicted time in the same unit as `time`.
 */
export const riegelTime = (time, distance, targetDistance, exponent = DEFAULTS.riegelExponent) =>
    time * (targetDistance / distance) ** exponent;

/**
 * Estimates threshold pace as the pace a runner could race for 60 minutes (Daniels "T" pace).
 *
 * @param {number} distanceKm - Recent race or all-out time-trial distance.
 * @param {number} seconds - Finish time in seconds.
 * @returns {number|null} Threshold pace in seconds per kilometre, rounded to whole seconds.
 */
export function thresholdPaceFromRace(distanceKm, seconds, exponent = DEFAULTS.riegelExponent) {
    if(!(distanceKm > 0) || !(seconds > 0)) return null;
    const hourDistance = distanceKm * (3600 / seconds) ** (1 / exponent);
    return Math.round(3600 / hourDistance);
}

/**
 * Estimates threshold pace from recent recorded runs: each run's distance and duration feed the
 * Riegel 60-minute model, and the median of the per-run estimates is the candidate. The median,
 * not the fastest run, keeps one all-out effort or one very easy jog from dominating. Accepts raw
 * activity summaries (`timestamp`) as well as normalized activities (`start`); runs need
 * `sport: 'running'`, positive `duration` in seconds and `distance` in metres.
 *
 * @param {Array<object>} activities - Recorded activities to consider.
 * @param {object} [options]
 * @param {string} [options.asOf] - ISO timestamp the recency window is anchored to (default now).
 * @param {number} [options.windowDays=84] - Only runs inside this many days before asOf count.
 * @param {number} [options.minSessions=3] - Fewer qualifying runs than this yields null.
 * @param {number} [options.minDistanceKm=1] - Shorter runs are too noisy for a Riegel estimate.
 * @returns {{pace: number, sessionsUsed: number, windowDays: number}|null} Estimate in seconds
 *     per kilometre, or null when the history cannot support one. A low-confidence heuristic,
 *     not a measured threshold.
 */
export function thresholdPaceFromHistory(activities, {asOf = new Date().toISOString(), windowDays = 84,
    minSessions = 3, minDistanceKm = 1} = {}) {
    const end = Date.parse(asOf);
    if(!Number.isFinite(end) || !(windowDays > 0)) return null;
    const windowStart = end - windowDays * 86400000;
    const estimates = [];
    for(const activity of activities || []) {
        if(activity?.sport !== 'running') continue;
        const when = activity.start ? Date.parse(activity.start) : activity.timestamp;
        const duration = Number(activity.duration), distanceKm = Number(activity.distance) / 1000;
        if(!Number.isFinite(when) || when < windowStart || when > end) continue;
        if(!(duration > 0) || !(distanceKm >= minDistanceKm)) continue;
        const pace = thresholdPaceFromRace(distanceKm, duration);
        if(pace != null) estimates.push(pace);
    }
    if(estimates.length < minSessions) return null;
    estimates.sort((a, b) => a - b);
    const middle = Math.floor(estimates.length / 2);
    const median = estimates.length % 2 ? estimates[middle] : (estimates[middle - 1] + estimates[middle]) / 2;
    const pace = Math.round(median);
    if(pace < DEFAULTS.runThresholdPaceMinimum || pace > DEFAULTS.runThresholdPaceMaximum) return null;
    return {pace, sessionsUsed: estimates.length, windowDays};
}

/**
 * Predicts a finish time from threshold pace with Riegel's exponent; optimistic beyond the
 * half marathon (Vickers & Vertosick 2016), so callers must label it low confidence.
 */
export function predictedRaceSeconds(thresholdPace, distanceKm, exponent = DEFAULTS.riegelExponent) {
    if(!(thresholdPace > 0) || !(distanceKm > 0)) return null;
    return riegelTime(3600, 3600 / thresholdPace, distanceKm, exponent);
}

/**
 * A speed fraction divides the pace: at 80% of threshold speed, each kilometre takes longer, not
 * 80% as long.
 */
export const paceForIntensity = (thresholdPace, intensity) => thresholdPace / intensity;

/** Read the independent reference, retaining compatibility with older saved Coach profiles. */
export function runningPaceReference(data) {
    if(data && Object.hasOwn(data, 'runningThresholdPace')) return data.runningThresholdPace;
    const profile = data?.profile;
    return profile?.thresholdPace > 0 ? {pace: profile.thresholdPace,
        source: profile.thresholdPaceSource, date: profile.thresholdPaceDate} : null;
}

/**
 * Show seconds per kilometre as a minutes:seconds pace, converting to per-mile units for an
 * imperial display. Missing/nonpositive pace produces no pace label.
 */
export function formatPace(secondsPerKm, unitSystem = 'metric') {
    if(!(secondsPerKm > 0)) return '';
    const value = Math.round(unitSystem === 'imperial' ? secondsPerKm * 1.609344 : secondsPerKm);
    return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}/${unitSystem === 'imperial' ? 'mi' : 'km'}`;
}

/**
 * Read a minutes:seconds entry into total seconds. Reject seconds above 59 and unrecognized text
 * with null so callers can report invalid input.
 */
export function parsePace(text) {
    const match = /^\s*(\d{1,2}):([0-5]\d)\s*$/.exec(String(text ?? ''));
    return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

const PACE_LABELS = [[STRIDE, 'strides/repetitions'], [RUN_FAMILIES.aerobic.power, 'intervals'],
    [RUN_FAMILIES.threshold.power, 'threshold'], [RUN_FAMILIES.endurance.power, 'easy'], [RUN_WARMUP, 'warm-up'],
    [RUN_FAMILIES.recovery.power, 'recovery'], [RUN_JOG, 'jog'], [0, 'walk']];

/**
 * Pace guide for a run, fastest first, e.g. "threshold 4:42/km, easy 5:45/km".
 *
 * @returns {string} Empty when threshold pace is unknown.
 */
export function describeRunPaces(steps, thresholdPace, unitSystem = 'metric') {
    if(!(thresholdPace > 0)) return '';
    const seen = new Map();
    for(const power of [...new Set(steps.map(s => s.power))].sort((a, b) => b - a)) {
        const name = PACE_LABELS.find(([minimum]) => power >= minimum - 1e-9)[1];
        if(!seen.has(name)) seen.set(name, `${name} ${formatPace(paceForIntensity(thresholdPace, power), unitSystem)}`);
    }
    return [...seen.values()].join(', ');
}

/**
 * Selects a run-walk stage for runners whose longest recent run is below the continuous-running threshold.
 *
 * @param {number} longestMinutes - Longest run in the reference window.
 * @param {number} weekIndex - Zero-based plan week.
 * @returns {number[]|null} `[runSeconds, walkSeconds]`, or null for continuous running.
 */
export function runWalkStage(longestMinutes, weekIndex, rules = DEFAULTS) {
    if(longestMinutes >= rules.runWalkThresholdMinutes) return null;
    const start = longestMinutes < 10 ? 0 : longestMinutes < 20 ? 2 : 4;
    const stage = start + Math.floor(weekIndex / rules.runWalkStageWeeks);
    return stage < RUN_WALK_STAGES.length ? [...RUN_WALK_STAGES[stage]] : null;
}

/**
 * Fill the available seconds with whole run/walk pairs, an initial walk when time allows and a
 * final remainder. This preserves the requested duration without creating a partial fast
 * repetition.
 */
function runWalkSteps(seconds, [run, walk], power) {
    const steps = [];
    let remaining = seconds;
    if(remaining >= 300 + run + walk) {
        steps.push({duration: 300, power: RUN_WALK});
        remaining -= 300;
    }
    while(remaining >= run + walk) {
        steps.push({duration: run, power}, {duration: walk, power: RUN_WALK});
        remaining -= run + walk;
    }
    if(remaining > 0) steps.push({duration: remaining, power: steps.length ? RUN_WALK : power});
    return steps;
}

/**
 * Generates the steps of one run. Step `power` is a fraction of threshold speed.
 *
 * @param {object} slot - `{family, minutes, level, weeklyMinutes, runFormat}`.
 * @returns {Array<object>|null} Steps whose durations sum to the slot, or null when a quality
 *     session cannot fit two repetitions inside the session and the weekly quality cap.
 */
export function runSteps({family, minutes, level = 1, weeklyMinutes = null, runFormat = null}, rules = DEFAULTS) {
    const seconds = minutes * 60;
    const spec = RUN_FAMILIES[family];
    if(runFormat?.runWalk) return spec.hard ? null : runWalkSteps(seconds, runFormat.runWalk, spec.power);
    if(spec.hard) {
        const quality = QUALITY[family];
        const index = Math.min(level, quality.on.length) - 1;
        const on = quality.on[index], rest = quality.rest(on);
        const warmup = 600, cooldown = seconds >= 3000 ? 600 : 300;
        const weeklyCap = Number.isFinite(weeklyMinutes) ? weeklyMinutes * 60 * rules[quality.share] : Infinity;
        const reps = Math.min(quality.reps[index], Math.floor(weeklyCap / on),
            Math.floor((seconds - warmup - cooldown) / (on + rest)));
        if(reps < 2) return null;
        const steps = [{duration: warmup, power: RUN_WARMUP}];
        for(let i = 0; i < reps; i++) steps.push({duration: on, power: spec.power}, {duration: rest, power: RUN_JOG});
        const easy = seconds - sum(steps.map(s => s.duration)) - cooldown;
        if(easy > 0) steps.push({duration: easy, power: RUN_FAMILIES.endurance.power});
        steps.push({duration: cooldown, power: RUN_JOG});
        return steps;
    }
    const strides = family === 'endurance' ? runFormat?.strides || 0 : 0;
    if(strides && seconds >= 1200 + strides * 80) {
        const steps = [{duration: seconds - strides * 80 - 120, power: spec.power}];
        for(let i = 0; i < strides; i++) steps.push({duration: 20, power: STRIDE}, {duration: 60, power: RUN_JOG});
        steps.push({duration: 120, power: spec.power});
        return steps;
    }
    return [{duration: seconds, power: spec.power}];
}
