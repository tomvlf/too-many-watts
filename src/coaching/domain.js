/**
 * Shared vocabulary, date rules and input checks for the Coach. A profile describes the athlete and
 * available training time; a goal describes what they are preparing for. DEFAULTS are adjustable
 * software rules, not proven medical limits. Durations use seconds unless named Minutes/Hours, and
 * intensity fractions use 1 for the athlete's threshold. Calendar dates have no time of day;
 * timestamps identify a specific moment.
 */

export const VERSION = 'coaching-1';
export const DAY = 86400000;
export const DEFAULTS = Object.freeze({
    shortDays: 7, mediumDays: 28, longDays: 84,
    chronicDays: 42, acuteDays: 7, maxRamp: 0.05, lowDataRamp: 0.025,
    // Absolute ramp ceiling: planned weekly loads may not raise the projected chronic-load EWMA
    // (the same 42-day daily average the snapshot reports as chronicLoad) by more than this many
    // load points per day per week, so a percentage of a big week cannot become a big absolute jump.
    maxChronicRampPerWeek: 8,
    // Form (formBalance = chronic - acute, TSB-like) gates: deep negative form suppresses the
    // weekly ramp and eases the next hard session instead of stacking more fatigue on top of it.
    formBalanceRampThreshold: -15, formBalanceEaseThreshold: -25,
    recoveryFactor: 0.7, taperFactor: 0.55, initialMinutes: 90,
    readinessVolumeFactor: 0.7, basePhaseEndFraction: 0.4,
    buildPhaseEndFraction: 0.7, specificPhaseMinimumDays: 14,
    initialLoadPower: 0.65, weeklyPlanningLoadPower: 0.7,
    recoveryWeekInterval: 4, recoveryWeekOffset: 3,
    // Bosquet et al. 2007 meta-analysis: ~2-week taper, volume -41-60%, intensity and frequency kept.
    taperDaysPriorityA: 14, taperDaysPriorityB: 7, taperDaysPriorityC: 3, taperMaximumPlanShare: 0.25,
    taperQualityMinimumPlanDays: 21, taperQualityMinimumDaysBeforeEvent: 3, hardFocusCandidates: 2,
    longRideAllocationShare: 0.4,
    longEventDurationThreshold: 240, longEventDistanceThreshold: 150,
    longEventDurabilityWeightBonus: 2, climbingElevationThreshold: 2000,
    climbingThresholdWeightBonus: 2,
    minimumSessionMinutes: 10, minimumHardSessionMinutes: 25,
    beginnerHardSessionsPerWeek: 1, experiencedHardSessionsPerWeek: 2,
    minimumHardSeparationDays: 2, hardPowerThreshold: 0.9, weeklyHardTimeShare: 0.2,
    readinessWindowDays: 3, readinessHighRpe: 9, readinessRpeMargin: 2, readinessLowSleepQuality: 2,
    readinessLowLegFreshness: 2, readinessHighSoreness: 4, readinessHighStress: 4,
    readinessCautionScore: 3, readinessRpeScore: 3, readinessLegFreshnessScore: 2,
    readinessSorenessScore: 2, readinessStressScore: 1, readinessSleepScore: 1,
    // Foster 1998 (PMID 9662690): monotony (mean/std of daily load) as a monitoring readiness signal.
    // Score 2 sits below the caution threshold 3, so monotony alone never reduces training.
    readinessMonotonyThreshold: 2, readinessMonotonyScore: 2,
    // The most extreme ratings (soreness 5/5, leg freshness 1/5) reach caution on their own.
    readinessExtremeSoreness: 5, readinessExtremeLegFreshness: 1, readinessExtremeScore: 3,
    readinessConservativeFactor: 0.7, outcomeReductionFactor: 0.85, adaptationWindowDays: 7,
    automaticMatchMinimumConfidence: 0.65,
    progressionSuccessfulSessionsPerLevel: 3, progressionMinimumQuality: 0.8,
    progressionMaximumLevel: 5,
    libraryMaximumPower: 1.5, libraryEnduranceMaximumPower: 0.8,
    libraryRecoveryMaximumPower: 0.65, libraryEffortPowerThreshold: 0.88,
    libraryHardPowerThreshold: 0.9, libraryMaximumHardTimeShare: 0.18,
    libraryMinimumEfforts: 2, libraryMinimumEasyStepSeconds: 60, libraryProgressionBaseShare: 0.4,
    libraryProgressionIncrement: 0.15, libraryTechniqueSeparationDays: 7, libraryTechniqueFitTolerance: 0.15,
    easyPower: 0.75, durabilityMinimumSeconds: 3600, durabilityWarmupSeconds: 600,
    durabilityMinimumPowerShare: 0.5, durabilityMaximumPowerShare: 0.75,
    durabilityMaximumPowerVariation: 0.1, durabilityMinimumHeartRate: 40,
    cpMinimumEfforts: 3, cpMinimumDuration: 120, cpMaximumDuration: 1200,
    cpMinimumDurationRatio: 3, cpMinimumFitQuality: 0.95,
    cpMinimumPower: 50, cpMaximumPower: 600, wPrimeMinimum: 1000, wPrimeMaximum: 50000,
    maxPlanDays: 366, powerZones: Object.freeze([0.55, 0.75, 0.9, 1.05, 1.2, 1.5]),
    heartRateZones: Object.freeze([0.6, 0.7, 0.8, 0.9]),
    // LTHR-anchored alternative zones: fractions of threshold heart rate, used when the profile
    // declares one. 0.81-1.03 spans below-threshold steady work to just over threshold.
    heartRateZonesLthr: Object.freeze([0.81, 0.89, 0.95, 1.03]),
    powerThreeZoneThresholds: Object.freeze([0.75, 1.05]),
    heartRateThreeZoneThresholds: Object.freeze([0.7, 0.9]),
    heartRateThreeZoneThresholdsLthr: Object.freeze([0.85, 1]),
    // Automatic per-sport HR zone estimation from history (hr-estimate.js): a threshold estimate
    // needs this many heart-rate sessions; the D-max curve needs a long paired power/HR stream;
    // the field-test fallback uses the best sustained-window average HR. Observed extremes are
    // sanity-bounded before they can anchor zones.
    hrEstimateMinSessions: 3,
    hrEstimateDmaxMinSeconds: 1800, hrEstimateDmaxBins: 12, hrEstimateDmaxSamples: 100,
    hrEstimateFieldWindowSeconds: 1200,
    hrEstimateMaxHeartRateMinimum: 90, hrEstimateMaxHeartRateMaximum: 255,
    hrEstimateRestingHeartRateMinimum: 25, hrEstimateRestingHeartRateMaximum: 120,
    hrEstimateLthrMinFraction: 0.6, hrEstimateLthrMaxFraction: 0.98,
    // Banister TRIMP male coefficients (Morton, Fitz-Clarke & Banister 1990; Foster 1998):
    // load = minutes x HR-reserve x 0.64 x e^(1.92 x HR-reserve).
    heartRateTrimpCoefficient: 0.64, heartRateTrimpExponent: 1.92,
    // Progressive intensity distribution (Filipas 2022, PMID 34792817): base-phase shares that
    // shift toward slightly less easy and more hard work toward the peak of the plan.
    baseIntensityDistribution: Object.freeze([0.8, 0.15, 0.05]),
    peakIntensityDistribution: Object.freeze([0.86, 0.06, 0.08]),
    // Running: intensities are fractions of threshold speed (Friel pace zones re-expressed as speed).
    runPaceZones: Object.freeze([0.78, 0.88, 0.94, 1.01, 1.03, 1.11]),
    runInitialLoadPower: 0.8, runWeeklyPlanningLoadPower: 0.85, runLongRunShare: 0.3,
    // Duration proxy for the distance-spike association in Frandsen et al. 2025, not a proven safe limit.
    runSessionSpikeLimit: 1.1, runLongestSessionReferenceDays: 30, runInitialLongestSessionMinutes: 30,
    cyclingSessionSpikeLimit: 1.25, cyclingSessionReferenceDays: 30, cyclingInitialSessionMinutes: 60,
    // Return after a sport-specific break, adapted from Daniels' Running Formula return guidance
    // (expert practice, not trial evidence): staged shares of the planned dose over a period as
    // long as the break, capped, with no hard sessions until the configured share is reached.
    returnToTrainingDays: 14, returnToTrainingShortGapDays: 28, returnToTrainingMaximumDays: 63,
    returnToTrainingShortStages: Object.freeze([0.5, 0.75]),
    returnToTrainingLongStages: Object.freeze([0.33, 0.5, 0.75]), returnToTrainingHardMinimumShare: 0.75,
    // Hard-session eligibility: regular recent training plus some intensity evidence, any sensor.
    sufficiencyMinimumSessions: 8, sufficiencyMinimumWeeks: 3, sufficiencyIntensityEvidenceShare: 0.5,
    // Interval evidence from a one-second power stream (engineering heuristic): smoothed power at or
    // above this share of the lowest hard target, for this share of the planned hard time.
    intervalEvidenceTargetShare: 0.9, intervalEvidenceTimeShare: 0.85,
    runBeginnerMaximumDays: 4, runWalkThresholdMinutes: 30, runWalkStageWeeks: 2,
    // Daniels-style quality caps, expressed as shares of weekly running time.
    runThresholdWeeklyShare: 0.1, runIntervalWeeklyShare: 0.08, runRepetitionWeeklyShare: 0.05,
    // Coaching heuristic (not trial evidence): flag potentially insufficient long-run preparation.
    runRaceReadinessShare: 0.5,
    runLongEventDurationThreshold: 180, runLongEventDistanceThreshold: 30,
    runClimbingElevationThreshold: 1000, riegelExponent: 1.06,
    runThresholdPaceMinimum: 120, runThresholdPaceMaximum: 900,
    // Minetti et al. 2002 (PMID 12183501) gradient approximation: running on a grade multiplies the
    // cost roughly linearly near level ground; grade-adjusted speed = speed x (1 + gradient x 3).
    runGradeAdjustment: 3,
    // Modest hard-session allowance in base for time-crunched athletes (coaching practice, not trial
    // evidence): only when weekly time is at or under the cap and never for beginners.
    baseQualityMaxWeeklyMinutes: 240, baseQualityHardSessionsPerWeek: 1,
});
/**
 * Each goal gives relative importance to endurance, threshold, aerobic ability, sprint and
 * durability, in that order. These weights rank planning priorities; they do not predict
 * performance gains.
 */
export const GOALS = Object.freeze({
    general_fitness: [5, 2, 1, 1, 1],
    ftp_improvement: [2, 5, 3, 1, 1],
    gran_fondo: [5, 3, 2, 1, 4],
    climbing: [3, 5, 3, 1, 3],
    time_trial: [3, 5, 2, 1, 2],
    road_race: [3, 3, 4, 3, 3],
    criterium: [2, 3, 4, 5, 1],
    sprint: [1, 1, 2, 5, 1],
    long_distance_completion: [5, 2, 1, 1, 5],
});
// Same capability order as GOALS; for running "sprint" means short repetitions and strides.
export const RUN_GOALS = Object.freeze({
    general_running: [5, 2, 1, 1, 1],
    first_5k: [5, 1, 1, 1, 1],
    run_5k: [3, 3, 5, 2, 1],
    run_10k: [4, 5, 4, 1, 2],
    half_marathon: [4, 5, 2, 1, 3],
    marathon: [5, 4, 1, 1, 5],
    ultra_trail: [5, 2, 1, 1, 5],
});
export const SPORTS = Object.freeze(['cycling', 'running']);
/**
 * Older profiles with no sport still mean cycling. The goal helpers select the corresponding sport
 * and its priority table.
 */
export const sportOf = profile => profile?.sport === 'running' ? 'running' : 'cycling';
export const goalRegistry = sport => sport === 'running' ? RUN_GOALS : GOALS;
export const sportForGoalType = type => Object.hasOwn(RUN_GOALS, type) ? 'running' : 'cycling';
export const CAPABILITIES = ['endurance', 'threshold', 'aerobic', 'sprint', 'durability'];
/**
 * These small numerical helpers are shared by calculations. mean deliberately returns null for an
 * empty list so missing observations are not mistaken for an average of zero.
 */
export const sum = values => values.reduce((a, b) => a + b, 0);
export const mean = values => values.length ? sum(values) / values.length : null;
export const positive = value => Number.isFinite(value) && value > 0;
export const round = value => Math.round(value * 100) / 100;

/** Heart-rate zone boundaries are stored as fractions of the chosen reference heart rate. */
export const HR_ZONE_REFERENCES = Object.freeze(['maxHeartRate', 'thresholdHeartRate']);

/** Named heart-rate zone models offered in Settings; cuts are fractions of the reference HR. */
export const HR_ZONE_MODELS = Object.freeze({
    standard: Object.freeze({reference: 'maxHeartRate', cuts: DEFAULTS.heartRateZones}),
    lthr: Object.freeze({reference: 'thresholdHeartRate', cuts: DEFAULTS.heartRateZonesLthr}),
    three: Object.freeze({reference: 'maxHeartRate', cuts: DEFAULTS.heartRateThreeZoneThresholds}),
});

/**
 * Resolve the effective heart-rate zones for a sport: the profile's per-sport override when set,
 * otherwise the built-in default anchored to threshold heart rate when declared, else maximum HR.
 *
 * @param {object} profile - Athlete profile, optionally with per-sport heartRateZones.
 * @param {string} sport - 'cycling' or 'running'.
 * @param {object} [config=DEFAULTS] - Coaching rules holding the built-in zone fractions.
 * @returns {{reference: string, cuts: number[]}} Reference key and increasing fraction cuts.
 */
export function heartRateZonesFor(profile, sport, config = DEFAULTS) {
    const zones = profile?.heartRateZones?.[sport];
    if(zones) return {reference: zones.reference, cuts: [...zones.cuts],
        // An estimated (or custom) override can carry its own absolute reference in bpm, e.g. a
        // per-sport threshold heart rate that differs from the profile-level value.
        ...(positive(zones.referenceValue) ? {referenceValue: zones.referenceValue} : {})};
    const lthr = positive(profile?.thresholdHeartRate);
    return {reference: lthr ? 'thresholdHeartRate' : 'maxHeartRate',
        cuts: [...(lthr ? config.heartRateZonesLthr : config.heartRateZones)]};
}

/**
 * Resolve the absolute reference heart rate (bpm) a zone set is anchored to: the override's own
 * referenceValue when it carries one, otherwise the profile's threshold or maximum heart rate.
 */
export function zoneReferenceValue(profile, zones) {
    if(positive(zones?.referenceValue)) return zones.referenceValue;
    return zones?.reference === 'thresholdHeartRate' ? profile?.thresholdHeartRate : profile?.maxHeartRate;
}

/**
 * Whether heart-rate zones of a sport are still auto-calculated from history. Automatic is the
 * default; saving manual zones for a sport turns it off until the athlete turns it back on.
 */
export const heartRateZonesAutoFor = (profile, sport) => profile?.heartRateZonesAuto?.[sport] !== false;

const bounded = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;
const increasingThresholds = values => Array.isArray(values) && values.length > 0 &&
    values.every((value, i) => positive(value) && (i === 0 || value > values[i - 1]));

/**
 * Merges and validates the versioned coaching rules.
 *
 * @param {object} [overrides={}] - Explicit overrides for safety and planning thresholds.
 * @returns {object} Validated configuration snapshot.
 */
export function validateCoachingConfig(overrides = {}) {
    const config = {...DEFAULTS, ...overrides};
    const positiveIntegers = ['shortDays', 'mediumDays', 'longDays', 'chronicDays', 'acuteDays',
        'readinessWindowDays', 'minimumSessionMinutes', 'minimumHardSessionMinutes',
        'beginnerHardSessionsPerWeek', 'experiencedHardSessionsPerWeek',
        'minimumHardSeparationDays', 'progressionSuccessfulSessionsPerLevel', 'specificPhaseMinimumDays',
        'progressionMaximumLevel', 'adaptationWindowDays', 'libraryTechniqueSeparationDays',
        'recoveryWeekInterval', 'recoveryWeekOffset',
        'taperDaysPriorityA', 'taperDaysPriorityB', 'taperDaysPriorityC',
        'taperQualityMinimumPlanDays', 'taperQualityMinimumDaysBeforeEvent', 'hardFocusCandidates',
        'runLongestSessionReferenceDays', 'runBeginnerMaximumDays', 'runWalkStageWeeks',
        'baseQualityHardSessionsPerWeek', 'baseQualityMaxWeeklyMinutes',
        'cyclingSessionReferenceDays', 'returnToTrainingDays', 'returnToTrainingShortGapDays',
        'returnToTrainingMaximumDays', 'sufficiencyMinimumSessions', 'sufficiencyMinimumWeeks',
        'maxPlanDays', 'hrEstimateMinSessions', 'hrEstimateDmaxMinSeconds', 'hrEstimateDmaxBins',
        'hrEstimateDmaxSamples', 'hrEstimateFieldWindowSeconds',
        'durabilityMinimumSeconds', 'durabilityWarmupSeconds', 'cpMinimumEfforts',
        'cpMinimumDuration', 'cpMaximumDuration'];
    if(positiveIntegers.some(key => !Number.isInteger(config[key]) || config[key] < 1) ||
       config.shortDays > config.mediumDays || config.mediumDays > config.longDays) {
        throw new Error('Invalid coaching configuration windows or integer thresholds.');
    }
    const shares = ['maxRamp', 'lowDataRamp', 'recoveryFactor', 'taperFactor',
        'readinessConservativeFactor', 'readinessVolumeFactor', 'outcomeReductionFactor',
        'automaticMatchMinimumConfidence', 'basePhaseEndFraction', 'buildPhaseEndFraction',
        'initialLoadPower', 'weeklyPlanningLoadPower',
        'longRideAllocationShare',
        'weeklyHardTimeShare', 'progressionMinimumQuality', 'libraryMaximumHardTimeShare',
        'libraryProgressionBaseShare', 'libraryProgressionIncrement', 'libraryTechniqueFitTolerance',
        'durabilityMinimumPowerShare', 'durabilityMaximumPowerShare',
        'durabilityMaximumPowerVariation', 'cpMinimumFitQuality', 'taperMaximumPlanShare',
        'runInitialLoadPower', 'runWeeklyPlanningLoadPower', 'runLongRunShare',
        'runThresholdWeeklyShare', 'runIntervalWeeklyShare', 'runRepetitionWeeklyShare', 'runRaceReadinessShare',
        'returnToTrainingHardMinimumShare', 'sufficiencyIntensityEvidenceShare',
        'intervalEvidenceTargetShare', 'intervalEvidenceTimeShare'];
    const stages = values => increasingThresholds(values) && values.every(value => value < 1);
    // Three intensity shares, each in 0..1, summing to 1 (within floating-point tolerance).
    const distribution = values => Array.isArray(values) && values.length === 3 &&
        values.every(value => bounded(value, 0, 1)) && Math.abs(sum(values) - 1) < 1e-9;
    if(shares.some(key => !bounded(config[key], 0, 1)) ||
       !positive(config.initialMinutes) || !positive(config.minimumSessionMinutes) ||
       !positive(config.minimumHardSessionMinutes) ||
       !bounded(config.readinessHighRpe, 0, 10) || !bounded(config.readinessRpeMargin, 0, 10) ||
       !bounded(config.readinessLowSleepQuality, 1, 5) ||
       !bounded(config.readinessLowLegFreshness, 1, 5) ||
       !bounded(config.readinessHighSoreness, 1, 5) ||
       !bounded(config.readinessHighStress, 1, 5) ||
       !bounded(config.readinessCautionScore, 1, 20) ||
       !bounded(config.readinessRpeScore, 0, 10) ||
       !bounded(config.readinessLegFreshnessScore, 0, 10) ||
       !bounded(config.readinessSorenessScore, 0, 10) ||
       !bounded(config.readinessStressScore, 0, 10) ||
       !bounded(config.readinessSleepScore, 0, 10) ||
       !bounded(config.readinessMonotonyThreshold, 1, 10) ||
       !bounded(config.readinessMonotonyScore, 0, 10) ||
       !bounded(config.runGradeAdjustment, 0, 20) ||
       !positive(config.heartRateTrimpCoefficient) || !bounded(config.heartRateTrimpCoefficient, 0, 2) ||
       !positive(config.heartRateTrimpExponent) || !bounded(config.heartRateTrimpExponent, 0, 4) ||
       !distribution(config.baseIntensityDistribution) || !distribution(config.peakIntensityDistribution) ||
       config.readinessCautionScore <= config.readinessSleepScore ||
       !Number.isInteger(config.libraryMinimumEfforts) || !bounded(config.libraryMinimumEfforts, 1, 20) ||
       !positive(config.libraryMinimumEasyStepSeconds) ||
       config.recoveryWeekOffset >= config.recoveryWeekInterval ||
       !positive(config.libraryMaximumPower) ||
       !positive(config.libraryEnduranceMaximumPower) ||
       !positive(config.libraryRecoveryMaximumPower) ||
       !positive(config.libraryEffortPowerThreshold) ||
       !positive(config.libraryHardPowerThreshold) ||
       !positive(config.easyPower) ||
       !positive(config.durabilityMaximumPowerVariation) ||
       !positive(config.durabilityMinimumHeartRate) ||
       !positive(config.longEventDurationThreshold) || !positive(config.longEventDistanceThreshold) ||
       !positive(config.longEventDurabilityWeightBonus) || !positive(config.climbingElevationThreshold) ||
       !positive(config.climbingThresholdWeightBonus) ||
       !positive(config.cpMinimumDurationRatio) ||
       !positive(config.cpMinimumPower) || config.cpMaximumPower <= config.cpMinimumPower ||
       !positive(config.wPrimeMinimum) || config.wPrimeMaximum <= config.wPrimeMinimum ||
       config.cpMaximumDuration <= config.cpMinimumDuration ||
       config.libraryProgressionBaseShare +
           (config.progressionMaximumLevel - 1) * config.libraryProgressionIncrement > 1 ||
       config.basePhaseEndFraction >= config.buildPhaseEndFraction ||
       config.durabilityMinimumPowerShare >= config.durabilityMaximumPowerShare ||
       !increasingThresholds(config.powerZones) || !increasingThresholds(config.heartRateZones) ||
       !increasingThresholds(config.powerThreeZoneThresholds) ||
       !increasingThresholds(config.heartRateThreeZoneThresholds) ||
       !increasingThresholds(config.heartRateZonesLthr) ||
       !increasingThresholds(config.heartRateThreeZoneThresholdsLthr) ||
       !increasingThresholds(config.runPaceZones) || config.runBeginnerMaximumDays > 7 ||
       !bounded(config.runSessionSpikeLimit, 1, 2) || !positive(config.runInitialLongestSessionMinutes) ||
       !positive(config.runWalkThresholdMinutes) || !bounded(config.riegelExponent, 1, 1.2) ||
       !positive(config.runLongEventDurationThreshold) || !positive(config.runLongEventDistanceThreshold) ||
       !positive(config.cyclingInitialSessionMinutes) ||
       !stages(config.returnToTrainingShortStages) || !stages(config.returnToTrainingLongStages) ||
       config.returnToTrainingShortGapDays < config.returnToTrainingDays ||
       config.returnToTrainingMaximumDays < config.returnToTrainingShortGapDays ||
       !bounded(config.readinessExtremeSoreness, 1, 5) || !bounded(config.readinessExtremeLegFreshness, 1, 5) ||
       !positive(config.maxChronicRampPerWeek) ||
       !bounded(config.formBalanceRampThreshold, -200, 0) || !bounded(config.formBalanceEaseThreshold, -200, 0) ||
       config.formBalanceEaseThreshold >= config.formBalanceRampThreshold ||
       config.readinessExtremeSoreness < config.readinessHighSoreness ||
       config.readinessExtremeLegFreshness > config.readinessLowLegFreshness ||
       !bounded(config.readinessExtremeScore, 0, 10) ||
       !bounded(config.cyclingSessionSpikeLimit, 1, 2) ||
       !positive(config.runClimbingElevationThreshold) || !positive(config.runThresholdPaceMinimum) ||
       config.runThresholdPaceMaximum <= config.runThresholdPaceMinimum ||
       !bounded(config.hrEstimateMaxHeartRateMinimum, 1, 255) ||
       !bounded(config.hrEstimateMaxHeartRateMaximum, 1, 255) ||
       config.hrEstimateMaxHeartRateMaximum <= config.hrEstimateMaxHeartRateMinimum ||
       !bounded(config.hrEstimateRestingHeartRateMinimum, 1, 255) ||
       !bounded(config.hrEstimateRestingHeartRateMaximum, 1, 255) ||
       config.hrEstimateRestingHeartRateMaximum <= config.hrEstimateRestingHeartRateMinimum ||
       !bounded(config.hrEstimateLthrMinFraction, 0, 1) || !bounded(config.hrEstimateLthrMaxFraction, 0, 1) ||
       config.hrEstimateLthrMaxFraction <= config.hrEstimateLthrMinFraction ||
       config.hrEstimateFieldWindowSeconds > config.hrEstimateDmaxMinSeconds) {
        throw new Error('Invalid coaching configuration thresholds or ranges.');
    }
    return config;
}
/**
 * Validates a date string and ensures it is an actual date in ISO YYYY-MM-DD format.
 *
 * This is a strict helper because the planner and calendar operate on comparable dates,
 * and even a single invalid date can offset a full training week or cause misalignment
 * with imported activities.
 *
 * @param {string} value - Raw date value to validate.
 * @returns {string} The same valid date string.
 */
export function date(value) {
    if(typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
       !Number.isFinite(Date.parse(`${value}T00:00:00Z`)) ||
       new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value) {
        throw new Error('Expected a valid YYYY-MM-DD date.');
    }
    return value;
}
/**
 * Adds a number of calendar days to an ISO date while preserving the date's timezone semantics.
 *
 * @param {string} value - Base date in YYYY-MM-DD format.
 * @param {number} days - Positive or negative day offset.
 * @returns {string} The shifted date in YYYY-MM-DD format.
 */
export const addDays = (value, days) => new Date(Date.parse(`${date(value)}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
/**
 * Date arithmetic uses midnight UTC as a consistent counting convention, not as the athlete's
 * training time. weekday follows JavaScript numbering: Sunday is 0 and Saturday is 6.
 */
export const daysBetween = (a, b) => (Date.parse(date(b)) - Date.parse(date(a))) / DAY;
export const weekday = value => new Date(`${date(value)}T00:00:00Z`).getUTCDay();
/**
 * Returns the local calendar day for a timestamp in a specific time zone.
 *
 * @param {number|string} timestamp - UTC timestamp or ISO date value.
 * @param {string} timeZone - IANA time zone such as Europe/Amsterdam.
 * @returns {string} The athlete-local date in YYYY-MM-DD format.
 */
export function localDay(timestamp, timeZone) {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(new Date(timestamp));
    const part = name => parts.find(p => p.type === name).value;
    return `${part('year')}-${part('month')}-${part('day')}`;
}
/**
 * Validates an athlete configuration before it is accepted by the planner.
 *
 * The coaching engine relies on the profile being internally consistent: training time,
 * weekday availability, FTP, and any heart-rate thresholds must all align or the plan
 * can become misleading or impossible to execute.
 *
 * @param {object} profile - Athlete profile and availability.
 * @returns {object} The validated profile.
 */
export function validateProfile(profile) {
    if(!profile.id || !positive(profile.weight) || (profile.ftp != null && !positive(profile.ftp)) ||
       !['beginner', 'intermediate', 'advanced'].includes(profile.experience) ||
       !positive(profile.typicalWeeklyHours) || !positive(profile.maxWeeklyHours) ||
       profile.typicalWeeklyHours > profile.maxWeeklyHours) {
        throw new Error('Invalid athlete profile, FTP, body mass or weekly availability.');
    }
    new Intl.DateTimeFormat('en', {timeZone: profile.timeZone}).format();
    if(!profile.timeZone || !Array.isArray(profile.availableDays) || !profile.availableDays.length ||
       new Set(profile.availableDays).size !== profile.availableDays.length ||
       profile.availableDays.some(day => !Number.isInteger(day) || day < 0 || day > 6 ||
           !positive(profile.maxSessionMinutes?.[day]) || profile.maxSessionMinutes[day] > 1440)) {
        throw new Error('Specify unique available weekdays and positive session limits in minutes.');
    }
    if(profile.longRideDay != null && !profile.availableDays.includes(profile.longRideDay)) {
        throw new Error('The long-ride day must be available.');
    }
    if(profile.unitSystem != null && !['metric', 'imperial'].includes(profile.unitSystem)) throw new Error('Invalid unit system.');
    if(profile.sport != null && !SPORTS.includes(profile.sport)) throw new Error('Invalid coaching sport.');
    if(profile.thresholdPace != null && !bounded(profile.thresholdPace, DEFAULTS.runThresholdPaceMinimum,
        DEFAULTS.runThresholdPaceMaximum)) {
        throw new Error('Threshold pace must be 2:00-15:00 per kilometre.');
    }
    for(const key of ['ftpTestDate', 'thresholdPaceDate']) {
        if(profile[key] != null) date(profile[key]);
    }
    for(const key of ['maxHeartRate', 'thresholdHeartRate', 'restingHeartRate']) {
        if(profile[key] != null && (!positive(profile[key]) || profile[key] > 255)) throw new Error(`Invalid ${key}.`);
    }
    if(profile.maxHeartRate != null &&
       (profile.restingHeartRate >= profile.maxHeartRate || profile.thresholdHeartRate > profile.maxHeartRate)) {
        throw new Error('Heart-rate thresholds contradict maximum heart rate.');
    }
    if(profile.thresholdHeartRate != null && profile.restingHeartRate != null &&
       profile.thresholdHeartRate <= profile.restingHeartRate) {
        throw new Error('Threshold heart rate must be higher than resting heart rate.');
    }
    if(profile.heartRateZones != null) {
        if(typeof profile.heartRateZones !== 'object' || Array.isArray(profile.heartRateZones)) {
            throw new Error('Invalid heart-rate zones.');
        }
        for(const [sport, zones] of Object.entries(profile.heartRateZones)) {
            if(!SPORTS.includes(sport) || !zones || typeof zones !== 'object' || Array.isArray(zones) ||
               !HR_ZONE_REFERENCES.includes(zones.reference) ||
               !increasingThresholds(zones.cuts) || zones.cuts.some(cut => cut > 1.5)) {
                throw new Error(`Invalid heart-rate zones for ${sport}.`);
            }
            if(zones.referenceValue != null && (!positive(zones.referenceValue) || zones.referenceValue > 255)) {
                throw new Error(`Invalid heart-rate zone reference value for ${sport}.`);
            }
            if(zones.estimate != null && (typeof zones.estimate !== 'object' || Array.isArray(zones.estimate))) {
                throw new Error(`Invalid heart-rate zone estimate for ${sport}.`);
            }
            if(zones.reference === 'thresholdHeartRate' &&
               !positive(profile.thresholdHeartRate) && !positive(zones.referenceValue)) {
                throw new Error('Threshold-based heart-rate zones require a threshold heart rate.');
            }
        }
    }
    if(profile.heartRateZonesAuto != null &&
       (typeof profile.heartRateZonesAuto !== 'object' || Array.isArray(profile.heartRateZonesAuto) ||
        Object.entries(profile.heartRateZonesAuto).some(([sport, value]) =>
            !SPORTS.includes(sport) || typeof value !== 'boolean'))) {
        throw new Error('Invalid automatic heart-rate zone flags.');
    }
    for(const key of ['powerMeter', 'heartRateMonitor', 'smartTrainer']) {
        if(profile[key] != null && typeof profile[key] !== 'boolean') throw new Error(`Invalid ${key}.`);
    }
    if(Object.values(profile.dayPreferences || {}).some(v => !['indoor', 'outdoor', 'either'].includes(v))) {
        throw new Error('Invalid indoor/outdoor day preference.');
    }
    return profile;
}
/**
 * Validates a training goal before it can generate a plan.
 *
 * @param {object} goal - Goal metadata and target values.
 * @param {string} startDate - Plan start date in YYYY-MM-DD format.
 * @param {Record<string, number[]>} [registry=GOALS] - Supported goal archetypes.
 * @returns {object} The validated goal.
 */
export function validateGoal(goal, startDate, registry = GOALS, rules = DEFAULTS) {
    const config = validateCoachingConfig(rules);
    date(startDate);
    date(goal.date);
    if(!goal.id || !goal.name || !registry[goal.type] || !['A', 'B', 'C'].includes(goal.priority) ||
       goal.active === false || daysBetween(startDate, goal.date) < 1 ||
       daysBetween(startDate, goal.date) > config.maxPlanDays) {
        throw new Error(`An active supported goal must be dated 1-${config.maxPlanDays} days after plan start.`);
    }
    for(const key of ['distanceKm', 'elevationM', 'expectedDurationMinutes', 'targetPower',
        'targetFTP', 'targetWKg', 'finishTimeMinutes']) {
        if(goal[key] != null && !positive(goal[key])) throw new Error(`Invalid goal ${key}.`);
    }
    return goal;
}
/**
 * Keep an estimate together with its explanation, calculation version, inputs and confidence. A
 * missing value stays unavailable; it does not become zero or evidence of fitness.
 */
export function metric(value, confidence, reason, inputs = {}) {
    return {value, confidence: value == null ? 'unavailable' : confidence, reason,
        source: 'derived', version: VERSION, inputs};
}
