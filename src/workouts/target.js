/*
 * Pure workout step-target computation, extracted from the watch's step handler
 * so the rules can be tested without the event bus: a step names its targets,
 * a slope drives simulation mode, power without a slope drives ERG mode, and a
 * session-wide bias scales every power target. Absent cadence and power clear
 * the previous target instead of leaking it into this step.
 */

import { existance, exists, } from '../functions.js';

/**
 * Compute what the trainer should hold for one workout step.
 *
 * @param {object} step player step: {power?, slope?, cadence?, distance?}
 * @param {object} args
 *   ftp athlete threshold power in watts;
 *   bias session-wide target scale in percent, zero keeps the prescribed watts;
 *   toAbsolute converts an FTP fraction below nine into watts (models.ftp.toAbsolute),
 *   injected so this module carries no model state of its own.
 * @returns {object} {powerTarget, slopeTarget, cadenceTarget, distanceTarget, mode}
 *   with whole-watt power, cadence zero when the step sets none, and mode naming the
 *   trainer mode this step needs ('sim' or 'erg') or null to keep the current one.
 */
export function stepTargets(step, args = {}) {
    const ftp        = args.ftp;
    const bias       = Number.isFinite(args.bias) ? args.bias : 0;
    const toAbsolute = existance(args.toAbsolute, (fraction, ftpValue) => fraction * ftpValue);

    const slope    = exists(step?.slope)    ? step.slope      : undefined;
    const distance = exists(step?.distance) ? step.distance   : undefined;
    const cadence  = exists(step?.cadence)  ? step.cadence    : 0;

    let powerTarget = 0;
    let mode = null;

    if(exists(step?.power)) {
        // A session-wide workout bias scales every ERG target; zero keeps the prescribed watts.
        powerTarget = Math.round(toAbsolute(step.power, ftp) * (1 + bias / 100));
        if(!exists(step.slope)) mode = 'erg';
    }
    if(exists(step.slope)) mode = 'sim';

    return {
        powerTarget,
        slopeTarget: slope,
        cadenceTarget: cadence,
        distanceTarget: distance,
        mode,
    };
}
