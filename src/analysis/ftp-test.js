/*
 * Guided FTP-test logic, in the spirit of Cyclotron's ftp-tests.ts: a ramp test
 * ends itself when the rider can no longer hold the target, and the ride's
 * samples yield the result — 75% of the best rolling minute for a ramp, 95% of
 * the best rolling 20 minutes for the classic test. Pure functions; setting the
 * profile FTP stays a separate explicit user action, as with analysis/ftp.js.
 */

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
 * Watches a guided ramp test each second and reports when the rider has failed:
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
