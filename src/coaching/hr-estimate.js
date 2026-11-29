/**
 * Estimates per-sport heart-rate references (maximum, resting and threshold heart rate) and
 * zone boundaries from recorded sport sessions, so the rider's heart-rate zones can be filled in
 * automatically instead of guessed. Every estimate is a labelled observation from the supplied
 * history, never a clinical measurement: a missing value stays null and never becomes zero.
 *
 * Methods, all applied per sport (cycling sessions never set running zones and vice versa):
 * - Maximum HR: the highest observed heart-rate sample or summary across that sport's sessions.
 *   It is a lower bound of the true HRmax; the Tanaka 2001 age formula (208 - 0.7 x age) is not
 *   used because the athlete profile does not collect age.
 * - Resting HR proxy: the lowest observed sample (warm-up minima approximate waking HR).
 * - Threshold HR (LTHR): the D-max point of the binned heart-rate-vs-power curve of long paired
 *   sessions (Cheng et al. 1992, Med Sci Sports Exerc, D-max originally defined on the lactate
 *   curve and widely applied to HR-power curves), or, without paired power, the median of each
 *   session's best sustained-window average heart rate (Friel field-test practice: the average HR
 *   of an all-out ~20-30 minute effort approximates LTHR).
 * - Zone shapes reuse the built-in models: fractions of the estimated LTHR when available
 *   (Coggan-style 81/89/95/103%), otherwise fractions of the observed maximum HR (60/70/80/90%).
 */

import { DEFAULTS, VERSION, positive, mean, validateCoachingConfig } from './domain.js';

const median = values => {
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

/**
 * Least-squares polynomial fit of the given degree via normal equations and Gaussian elimination
 * with partial pivoting. Returns coefficients [c0..cDegree] or null when the system is singular.
 */
function polynomialFit(xs, ys, degree) {
    const n = degree + 1;
    const a = Array.from({length: n}, () => new Array(n).fill(0));
    const b = new Array(n).fill(0);
    for(let i = 0; i < xs.length; i++) {
        for(let r = 0; r < n; r++) {
            b[r] += ys[i] * xs[i] ** r;
            for(let c = 0; c < n; c++) a[r][c] += xs[i] ** (r + c);
        }
    }
    for(let col = 0; col < n; col++) {
        let pivot = col;
        for(let r = col + 1; r < n; r++) if(Math.abs(a[r][col]) > Math.abs(a[pivot][col])) pivot = r;
        if(Math.abs(a[pivot][col]) < 1e-12) return null;
        [a[col], a[pivot]] = [a[pivot], a[col]];
        [b[col], b[pivot]] = [b[pivot], b[col]];
        for(let r = col + 1; r < n; r++) {
            const factor = a[r][col] / a[col][col];
            for(let c = col; c < n; c++) a[r][c] -= factor * a[col][c];
            b[r] -= factor * b[col];
        }
    }
    const coefficients = new Array(n).fill(0);
    for(let r = n - 1; r >= 0; r--) {
        let value = b[r];
        for(let c = r + 1; c < n; c++) value -= a[r][c] * coefficients[c];
        coefficients[r] = value / a[r][r];
    }
    return coefficients.every(Number.isFinite) ? coefficients : null;
}

/**
 * D-max threshold (Cheng et al. 1992) of a binned heart-rate-vs-power curve: fit a cubic to the
 * bin means, then take the curve point with the maximal perpendicular distance from the chord
 * between the first and last bin. Endpoint maxima are artifacts and rejected.
 */
function dmaxHeartRate(points, samples) {
    if(points.length < 4) return null;
    const first = points[0], last = points[points.length - 1];
    const chordDx = last.x - first.x, chordDy = last.y - first.y;
    const chordLength = Math.hypot(chordDx, chordDy);
    if(chordLength < 1e-9) return null;
    const coefficients = polynomialFit(points.map(p => p.x), points.map(p => p.y), 3);
    if(!coefficients) return null;
    const evaluate = x => coefficients.reduce((acc, c, i) => acc + c * x ** i, 0);
    let best = null;
    for(let i = 1; i < samples - 1; i++) {
        const x = first.x + chordDx * i / (samples - 1);
        const y = evaluate(x);
        const distance = Math.abs(chordDy * x - chordDx * y + last.x * first.y - last.y * first.x) / chordLength;
        if(!best || distance > best.distance) best = {x, y, distance, edge: i / (samples - 1)};
    }
    if(!best || best.edge < 0.05 || best.edge > 0.95) return null;
    return {heartRate: best.y, power: best.x};
}

/** Equal-count bins of paired power/heart-rate samples, as {x: mean power, y: mean HR} points. */
function binnedCurve(power, heartRate, bins) {
    const paired = power.map((p, i) => ({p, h: heartRate[i]}))
        .filter(sample => positive(sample.p) && positive(sample.h))
        .sort((a, b) => a.p - b.p);
    if(paired.length < bins * 3) return null;
    const size = Math.floor(paired.length / bins);
    const points = [];
    for(let b = 0; b < bins; b++) {
        const slice = paired.slice(b * size, (b + 1) * size);
        points.push({x: mean(slice.map(s => s.p)), y: mean(slice.map(s => s.h))});
    }
    return points;
}

/** Best (highest) sliding-window average of a one-second heart-rate stream. */
function bestWindowAverage(stream, windowSeconds) {
    if(stream.length < windowSeconds) return null;
    let total = 0;
    for(let i = 0; i < windowSeconds; i++) total += stream[i];
    let best = total;
    for(let i = windowSeconds; i < stream.length; i++) {
        total += stream[i] - stream[i - windowSeconds];
        if(total > best) best = total;
    }
    return best / windowSeconds;
}

/**
 * Estimate the per-sport heart-rate references from normalized activities of one sport.
 *
 * @param {Array<object>} activities - Normalized coaching activities (any sport; filtered here).
 * @param {string} sport - 'cycling' or 'running'.
 * @param {object} [rules=DEFAULTS] - Coaching rules with the estimation thresholds.
 * @returns {{maxHeartRate: number|null, restingHeartRate: number|null, thresholdHeartRate: number|null,
 *   method: string|null, sessionsUsed: number, confidence: string, reason: string, version: string}}
 */
export function estimateHeartRateReferences(activities, sport, rules = DEFAULTS) {
    const config = validateCoachingConfig(rules);
    const items = (activities || [])
        .filter(a => (a.sport === 'running' ? 'running' : 'cycling') === sport);
    let maxHeartRate = null, restingHeartRate = null;
    const dmaxCandidates = [], fieldCandidates = [];
    for(const activity of items) {
        const stream = activity.streams?.heartRate;
        if(stream?.length) {
            const streamMax = Math.max(...stream), streamMin = Math.min(...stream);
            if(positive(streamMax) && streamMax <= 255) maxHeartRate = Math.max(maxHeartRate ?? 0, streamMax);
            if(positive(streamMin)) restingHeartRate = Math.min(restingHeartRate ?? Infinity, streamMin);
        }
        if(positive(activity.maximumHeartRate) && activity.maximumHeartRate <= 255) {
            maxHeartRate = Math.max(maxHeartRate ?? 0, activity.maximumHeartRate);
        }
        const power = activity.streams?.power;
        if(power && stream && power.length === stream.length &&
           stream.length >= config.hrEstimateDmaxMinSeconds) {
            const points = binnedCurve(power, stream, config.hrEstimateDmaxBins);
            const hit = points && dmaxHeartRate(points, config.hrEstimateDmaxSamples);
            if(hit && positive(hit.heartRate)) dmaxCandidates.push(hit.heartRate);
        }
        if(stream?.length >= config.hrEstimateFieldWindowSeconds) {
            const best = bestWindowAverage(stream, config.hrEstimateFieldWindowSeconds);
            if(positive(best)) fieldCandidates.push(best);
        }
    }
    if(maxHeartRate != null &&
       (maxHeartRate < config.hrEstimateMaxHeartRateMinimum || maxHeartRate > config.hrEstimateMaxHeartRateMaximum)) {
        maxHeartRate = null;
    }
    if(restingHeartRate != null &&
       (restingHeartRate < config.hrEstimateRestingHeartRateMinimum ||
        restingHeartRate > config.hrEstimateRestingHeartRateMaximum)) {
        restingHeartRate = null;
    }
    // A threshold estimate must sit plausibly below the observed maximum before it is believed.
    const plausible = value => maxHeartRate != null &&
        value > maxHeartRate * config.hrEstimateLthrMinFraction &&
        value < maxHeartRate * config.hrEstimateLthrMaxFraction;
    const dmax = dmaxCandidates.filter(plausible), field = fieldCandidates.filter(plausible);
    let thresholdHeartRate = null, method = null;
    if(dmax.length >= config.hrEstimateMinSessions) {
        thresholdHeartRate = median(dmax);
        method = 'dmax-hr-power';
    } else if(field.length >= config.hrEstimateMinSessions) {
        thresholdHeartRate = median(field);
        method = 'field-window';
    }
    const sessionsUsed = items.filter(a => a.hasHeartRateStream ||
        positive(a.averageHeartRate) || positive(a.maximumHeartRate)).length;
    const confidence = sessionsUsed ? 'low' : 'unavailable';
    const reason = !sessionsUsed
        ? `No heart-rate data in the ${sport} history; nothing estimated.`
        : method === 'dmax-hr-power'
            ? `LTHR = median D-max heart rate of binned HR-power curves (Cheng et al. 1992) over ${dmax.length} long paired sessions; maximum HR = highest observed value (a lower bound of true HRmax, Tanaka 2001 needs age, which is not collected).`
            : method === 'field-window'
                ? `LTHR = median best ${Math.round(config.hrEstimateFieldWindowSeconds / 60)}-minute sustained average HR (Friel field-test practice) over ${field.length} sessions; maximum HR = highest observed value (a lower bound of true HRmax).`
                : sessionsUsed < config.hrEstimateMinSessions
                    ? `Only ${sessionsUsed} session(s) with heart rate; at least ${config.hrEstimateMinSessions} are required before a threshold is estimated.`
                    : 'No sufficiently long heart-rate stream, so no threshold heart rate could be estimated.';
    return {
        maxHeartRate: maxHeartRate != null ? Math.round(maxHeartRate) : null,
        restingHeartRate: restingHeartRate != null ? Math.round(restingHeartRate) : null,
        thresholdHeartRate: thresholdHeartRate != null ? Math.round(thresholdHeartRate) : null,
        method, sessionsUsed, confidence, reason, version: VERSION,
    };
}

/**
 * Estimate the heart-rate zones of one sport as a profile zone override: anchored to the
 * estimated threshold heart rate when the history supports it, otherwise to the observed
 * maximum heart rate. Returns null when the history holds no usable heart-rate data, so the
 * built-in defaults keep applying instead of fabricated boundaries.
 *
 * @param {Array<object>} activities - Normalized coaching activities.
 * @param {string} sport - 'cycling' or 'running'.
 * @param {object} [rules=DEFAULTS] - Coaching rules with zone fractions and estimation thresholds.
 * @returns {{reference: string, referenceValue: number, cuts: number[], estimate: object}|null}
 */
export function estimateHeartRateZones(activities, sport, rules = DEFAULTS) {
    const config = validateCoachingConfig(rules);
    const references = estimateHeartRateReferences(activities, sport, config);
    const estimate = {source: 'estimated', version: VERSION, method: references.method,
        sessionsUsed: references.sessionsUsed, maxHeartRate: references.maxHeartRate,
        restingHeartRate: references.restingHeartRate, thresholdHeartRate: references.thresholdHeartRate,
        confidence: references.confidence, reason: references.reason};
    if(references.thresholdHeartRate != null) {
        return {reference: 'thresholdHeartRate', referenceValue: references.thresholdHeartRate,
            cuts: [...config.heartRateZonesLthr], estimate};
    }
    if(references.maxHeartRate != null) {
        return {reference: 'maxHeartRate', referenceValue: references.maxHeartRate,
            cuts: [...config.heartRateZones], estimate};
    }
    return null;
}
