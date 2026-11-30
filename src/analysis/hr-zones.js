/*
 * hr-zones.js: time-in-zone distribution for one activity's heart-rate samples, using the same
 * zone configuration as Coach (src/coaching/domain.js heartRateZonesFor) — the analysis-side
 * counterpart of Dreeve's Athlete HR-zone positioning. Pure function over samples + profile.
 */

import { DEFAULTS, heartRateZonesFor, positive, sportOf, zoneReferenceValue } from '../coaching/domain.js';

/**
 * @param {object} activity Normalized activity with streams.heartRate (one-second bpm samples).
 * @param {object} profile Athlete profile (zones, maxHeartRate, thresholdHeartRate).
 * @returns {{zones: number[], seconds: number[], reference: number|null, basis: string|null,
 *   cuts: number[], threeZoneSeconds: number[]|null, available: boolean}}
 */
export function hrZoneDistribution(activity, profile, config = DEFAULTS) {
    const samples = activity?.streams?.heartRate;
    const zones = heartRateZonesFor(profile || {}, sportOf(profile || {}), config);
    const reference = zoneReferenceValue(profile || {}, zones);
    if(!Array.isArray(samples) || !samples.length || !positive(reference)) {
        return {zones: [], seconds: [], reference: positive(reference) ? reference : null,
            basis: positive(reference) ? zones.reference : null, cuts: zones.cuts,
            threeZoneSeconds: null, available: false};
    }
    const counts = Array(zones.cuts.length + 1).fill(0);
    const three = [0, 0, 0];
    const threeCuts = zones.reference === 'thresholdHeartRate'
        ? config.heartRateThreeZoneThresholdsLthr : config.heartRateThreeZoneThresholds;
    for(const value of samples) {
        if(!Number.isFinite(value) || value <= 0) continue;
        const ratio = value / reference;
        const index = zones.cuts.findIndex(cut => ratio <= cut);
        counts[index < 0 ? zones.cuts.length : index]++;
        three[ratio <= threeCuts[0] ? 0 : ratio <= threeCuts[1] ? 1 : 2]++;
    }
    const seconds = counts; // one-second samples
    return {zones: counts, seconds, reference, basis: zones.reference, cuts: zones.cuts,
        threeZoneSeconds: three, available: seconds.some(s => s > 0)};
}
