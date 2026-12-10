/*
 * Guided FTP-test logic, in the spirit of Cyclotron's ftp-tests.ts: a ramp test
 * ends itself when the athlete can no longer hold the target, and the ride's
 * samples yield the result — 75% of the best rolling minute for a ramp, 95% of
 * the best rolling 20 minutes for the classic test. A ramp whose scripted steps
 * run out without a failure escalates through nextRampStep until the athlete, or
 * the trainer power cap, ends it. Pure functions; setting the profile FTP stays
 * a separate explicit user action, as with analysis/ftp.js.
 */

import { toFixed } from '../functions.js';

/** Ramp-test result: share of the best rolling minute, per the workout's own description. */
export const RAMP_SHARE = 0.75;
/** Ramp Lite result: the same share of the best rolling minute. */
export const RAMP_LITE_SHARE = 0.75;
/** Classic 20-minute test result: share of the best rolling 20 minutes. */
export const TWENTY_MIN_SHARE = 0.95;
/** 8-minute test result (CTS): share of the better 8-minute all-out effort. */
export const EIGHT_MIN_SHARE = 0.90;
/** Rolling windows in one-hertz samples, matching the recorded ride stream. */
export const RAMP_WINDOW = 60;
export const TWENTY_MIN_WINDOW = 1200;
export const EIGHT_MIN_WINDOW = 480;

/** Fallback ramp escalation when the scripted steps carry no readable rising progression: +7% FTP. */
export const RAMP_FALLBACK_POWER = 0.07;
/** Fallback length in seconds of an appended ramp step when the last scripted step has none. */
export const RAMP_FALLBACK_STEP_SECONDS = 60;
/** Trainer power ceiling in watts for an extended ramp; the test ends here rather than escalating on. */
export const RAMP_MAX_POWER = 2000;

/**
 * Which guided test a workout is, by its library name; null for any other workout.
 * Ramp Lite is matched before Ramp so "Ramp Test Lite" is not read as a full ramp.
 * @param {object} meta workout metadata with a name
 * @returns {'ramp'|'ramp-lite'|'twenty'|'eight'|null}
 */
export function ftpTestKind(meta) {
    const name = String(meta?.name ?? '');
    if(/ramp[ -]?test[ -]?lite|ramp[ -]?lite/i.test(name)) return 'ramp-lite';
    if(/ramp test/i.test(name)) return 'ramp';
    if(/20[ -]?minute ftp test/i.test(name)) return 'twenty';
    if(/8[ -]?minute ftp test/i.test(name)) return 'eight';
    return null;
}

/**
 * Watches a guided ramp test each second and reports when the athlete has failed:
 * power below 80% of the target for 10 seconds, or cadence below 40 rpm for
 * 5 seconds. Missing power or cadence counts as unknown, never as low — a
 * trainer or strap without cadence must not end the test by itself.
 *
 * @param {{powerShare?: number, powerSeconds?: number, cadenceMin?: number, cadenceSeconds?: number}} args
 *   thresholds; samples are assumed to arrive at one per second
 */
export function RampFailureDetector(args = {}) {
    const powerShare    = args.powerShare ?? 0.8;
    const powerSeconds  = args.powerSeconds ?? 10;
    const cadenceMin    = args.cadenceMin ?? 40;
    const cadenceSeconds = args.cadenceSeconds ?? 5;

    let lowPowerFor   = 0;
    let lowCadenceFor = 0;

    /**
     * @param {{power?: number|null, powerTarget?: number|null, cadence?: number|null}} sample
     * @returns {boolean} true once the test is failed, then on every further failing sample
     */
    function sample({power, powerTarget, cadence} = {}) {
        if(Number.isFinite(power) && Number.isFinite(powerTarget) && powerTarget > 0) {
            lowPowerFor = (power < powerShare * powerTarget) ? lowPowerFor + 1 : 0;
        }
        // Missing cadence holds the current count: it proves neither pedalling nor stopping.
        if(Number.isFinite(cadence)) {
            lowCadenceFor = (cadence < cadenceMin) ? lowCadenceFor + 1 : 0;
        }

        return lowPowerFor >= powerSeconds || lowCadenceFor >= cadenceSeconds;
    }

    return Object.freeze({sample});
}

/**
 * The test result from a recorded ride: the best rolling window's mean power
 * scaled by the test's share. Samples without a power reading are skipped
 * rather than counted as zero watts.
 *
 * @param {'ramp'|'ramp-lite'|'twenty'|'eight'} kind which guided test
 * @param {Array<{power?: number}>} records the ride's one-hertz recording stream
 * @returns {{ftp: number, share: number, window: number}|null} null when too few
 *   powered samples exist for the window
 */
export function analyzeFtpTest(kind, records) {
    const share  = kind === 'ramp' || kind === 'ramp-lite' ? RAMP_SHARE
        : kind === 'twenty' ? TWENTY_MIN_SHARE
        : kind === 'eight' ? EIGHT_MIN_SHARE
        : null;
    const window = kind === 'ramp' || kind === 'ramp-lite' ? RAMP_WINDOW
        : kind === 'twenty' ? TWENTY_MIN_WINDOW
        : kind === 'eight' ? EIGHT_MIN_WINDOW
        : null;
    if(share == null || window == null) return null;
    const powers = (Array.isArray(records) ? records : [])
        .map(record => record?.power)
        .filter(Number.isFinite);

    if(powers.length < window) return null;

    let sum = 0;
    for(let i = 0; i < window; i++) sum += powers[i];
    let best = sum;
    for(let i = window; i < powers.length; i++) {
        sum += powers[i] - powers[i - window];
        if(sum > best) best = sum;
    }

    return {ftp: Math.round((best / window) * share), share, window};
}

/**
 * The next step for a ramp test whose scripted steps have run out without a failure: escalate
 * by the progression the workout's own steps already use — the trailing two powered steps — or
 * +7% FTP when no rising progression is readable, and keep the scripted step length. The
 * trainer power cap, applied with the session bias exactly as the ERG target would be, ends
 * the ramp rather than silently clamping it.
 *
 * @param {Array<{steps?: Array<{duration?: number, power?: number}>}>} intervals the workout's plan
 * @param {{ftp?: number, bias?: number}} args athlete FTP in watts and session-wide target bias in percent
 * @returns {{duration: number, power: number}|null} null when the ramp cannot escalate: no FTP
 *   to verify the cap against, no final power target to escalate from, or the cap is reached
 */
export function nextRampStep(intervals, args = {}) {
    const ftp  = args.ftp;
    const bias = Number.isFinite(args.bias) ? args.bias : 0;

    if(!Number.isFinite(ftp) || !Array.isArray(intervals)) return null;

    const step = lastStepOf(intervals);
    if(step == null || !Number.isFinite(step.power)) return null;

    const previous = trailingPoweredSteps(intervals, 2)[1];
    const powerDx = (previous != null && step.power > previous.power)
        ? step.power - previous.power
        : RAMP_FALLBACK_POWER;

    const duration = (Number.isFinite(step.duration) && step.duration >= 1)
        ? step.duration
        : RAMP_FALLBACK_STEP_SECONDS;

    const power = toFixed(step.power + powerDx, 2);

    if(Math.round(ftp * power * (1 + bias / 100)) > RAMP_MAX_POWER) return null;

    return {duration, power};
}

/** The plan's actual last step, or null for an empty plan. */
function lastStepOf(intervals) {
    for(let i = intervals.length - 1; i >= 0; i--) {
        const steps = intervals[i]?.steps ?? [];
        if(steps.length > 0) return steps[steps.length - 1];
    }
    return null;
}

/** Steps with a power target, counted backwards from the end of the plan. */
function trailingPoweredSteps(intervals, count) {
    const found = [];
    for(let i = intervals.length - 1; i >= 0 && found.length < count; i--) {
        const steps = intervals[i]?.steps ?? [];
        for(let s = steps.length - 1; s >= 0 && found.length < count; s--) {
            if(Number.isFinite(steps[s]?.power)) found.push(steps[s]);
        }
    }
    return found;
}
