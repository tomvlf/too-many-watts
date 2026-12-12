/**
 * Coordinates the local Coach: saved history -> a dated summary of the athlete -> a plan ->
 * revisions after new information. "State" is the full saved set of data; a "snapshot" records what
 * was known at a date; a "revision" preserves an earlier plan. This service uses browser storage,
 * not a remote AI. Methods that save return Promises and must be awaited before reporting success.
 */

import { VERSION, DEFAULTS, SPORTS, addDays, localDay, sportOf, goalRegistry, GOALS, RUN_GOALS, validateProfile,
    validateGoal, validateCoachingConfig, date, positive, heartRateZonesAutoFor } from './domain.js';
import { normalizeActivity } from './normalizer.js';
import { estimateHeartRateZones } from './hr-estimate.js';
import { estimateState } from './state.js';
import { generatePlan } from './planner.js';
import { matchWorkout, adaptPlan, intervalsVerified } from './adaptation.js';
import { openCoachingStorage } from './storage.js';
import { FAMILIES } from './workouts.js';

const KEY = 'too-many-watts-coaching-v1';
/** The blank saved record: no profile, goal, activities, snapshots, revisions or plan yet. */
const empty = () => ({version: VERSION, profile: null, runningThresholdPace: null, goal: null, activities: [],
    snapshots: [], revisions: [], plan: null, microcycleReviews: []});

// A plain object is a data record (not a list or function), the only shape accepted in saved state.
const isPlainObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

function sameData(left, right) {
    if(left === right) return true;
    if(!left || !right || typeof left !== 'object' || typeof right !== 'object' ||
       Array.isArray(left) !== Array.isArray(right)) return false;
    if(Array.isArray(left)) {
        return left.length === right.length && left.every((value, index) => sameData(value, right[index]));
    }
    const keys = Object.keys(left);
    return keys.length === Object.keys(right).length &&
        keys.every(key => Object.hasOwn(right, key) && sameData(left[key], right[key]));
}

function affectsPlan(activity, profile, asOf, rules) {
    if(activity.day > asOf || activity.day <= addDays(asOf, -rules.longDays)) return false;
    if(activity.sport === sportOf(profile)) return true;
    return activity.day > addDays(asOf, -rules.readinessWindowDays) &&
        (activity.rpe != null || Object.values(activity.feedback).some(value => value != null));
}

function planningProfile(profile) {
    if(!profile) return profile;
    const result = {...profile};
    delete result.unitSystem;
    if(sportOf(profile) === 'running') delete result.ftpTestDate;
    else {
        delete result.thresholdPace;
        delete result.thresholdPaceDate;
        delete result.thresholdPaceSource;
    }
    return result;
}

function planningEvidence(activity, profile) {
    if(activity.sport !== sportOf(profile)) {
        const {id, day, sport, rpe, feedback} = activity;
        return {id, day, sport, rpe, feedback};
    }
    const {id, day, start, sport, duration, distance, loadMetrics, bestEfforts, streams, ftp, rpe,
        feedback, intensityFactor, averageHeartRate, dataLevel, warnings} = activity;
    return {id, day, start, sport, duration, distance, loadMetrics, bestEfforts, streams, ftp, rpe,
        feedback, intensityFactor, averageHeartRate, dataLevel, warnings};
}

/** Plan history is capped so a long-lived install cannot grow its saved state without bound. */
const MAX_REVISIONS = 50;

/** Dated state snapshots are capped at roughly a year of daily estimates. */
const MAX_SNAPSHOTS = 400;

/** Imported activity history is capped; the oldest entries are dropped first. */
const MAX_ACTIVITIES = 2000;

/** Append a deep copy of a plan to the revision history, keeping at most MAX_REVISIONS entries. */
export function pushRevision(next, plan) {
    next.revisions.push(JSON.parse(JSON.stringify(plan)));
    if(next.revisions.length > MAX_REVISIONS) next.revisions.splice(0, next.revisions.length - MAX_REVISIONS);
}

/** Enforce the growth caps on a state before it is stored, whatever path built it. */
function capState(next) {
    if(next.snapshots.length > MAX_SNAPSHOTS) next.snapshots.splice(0, next.snapshots.length - MAX_SNAPSHOTS);
    if(next.activities.length > MAX_ACTIVITIES) next.activities.splice(0, next.activities.length - MAX_ACTIVITIES);
    if(next.revisions.length > MAX_REVISIONS) next.revisions.splice(0, next.revisions.length - MAX_REVISIONS);
    return next;
}

/** Validate the Coach state shape before it reaches rendering or planning logic. */
export function validateCoachingState(state) {
    if(!isPlainObject(state) || state.version !== VERSION) {
        throw new Error('Unsupported or corrupt coaching storage; export or repair it before continuing.');
    }
    for(const key of ['activities', 'snapshots', 'revisions']) {
        if(!Array.isArray(state[key])) {
            throw new Error('Unsupported or corrupt coaching storage; export or repair it before continuing.');
        }
    }
    if(!Array.isArray(state.microcycleReviews)) state.microcycleReviews = [];
    for(const [key, value] of Object.entries({
        profile: state.profile,
        goal: state.goal,
        plan: state.plan,
    })) {
        if(value != null && !isPlainObject(value)) {
            throw new Error(`Invalid coaching ${key}; export or repair it before continuing.`);
        }
    }
    if(!state.activities.every(isPlainObject) ||
       !state.snapshots.every(isPlainObject) ||
       !state.revisions.every(isPlainObject) ||
       !state.microcycleReviews.every(isPlainObject)) {
        throw new Error('Invalid coaching history; export or repair it before continuing.');
    }
    if(state.profile) validateProfile(state.profile);
    if(!Object.hasOwn(state, 'runningThresholdPace')) {
        const profile = state.profile;
        state.runningThresholdPace = profile?.thresholdPace > 0 ? {
            pace: profile.thresholdPace,
            ...(typeof profile.thresholdPaceSource === 'string' ? {source: profile.thresholdPaceSource} : {}),
            ...(profile.thresholdPaceDate != null ? {date: profile.thresholdPaceDate} : {}),
        } : null;
    }
    const reference = state.runningThresholdPace;
    if(reference != null) {
        if(!isPlainObject(reference) || !Number.isFinite(reference.pace) ||
            reference.pace < DEFAULTS.runThresholdPaceMinimum ||
            reference.pace > DEFAULTS.runThresholdPaceMaximum ||
            (reference.source != null && typeof reference.source !== 'string')) {
            throw new Error('Invalid saved running threshold pace.');
        }
        if(reference.date != null) date(reference.date);
    }
    if(state.profile && sportOf(state.profile) === 'running' &&
        (state.profile.thresholdPace ?? null) !== (reference?.pace ?? null)) {
        throw new Error('Running pace and Coach profile disagree. Restore a consistent backup before continuing.');
    }
    if(state.goal) {
        // Structural check only: a stored goal may legitimately be near or past its date,
        // so the plan-relative checks in validateGoal do not apply at load time.
        const goal = state.goal;
        if(!goal.id || !goal.name || !(Object.hasOwn(GOALS, goal.type) || Object.hasOwn(RUN_GOALS, goal.type)) ||
           !['A', 'B', 'C'].includes(goal.priority) || goal.active === false) {
            throw new Error('Invalid coaching goal; export or repair it before continuing.');
        }
        date(goal.date);
    }
    const validPlan = plan => typeof plan.id === 'string' && plan.id.length > 0 &&
        Array.isArray(plan.workouts) && Array.isArray(plan.weeks);
    if(state.plan && !validPlan(state.plan)) {
        throw new Error('Invalid coaching plan; export or repair it before continuing.');
    }
    if(!state.revisions.every(validPlan)) {
        throw new Error('Invalid coaching plan history; export or repair it before continuing.');
    }
    return state;
}

/**
 * Stores the athlete profile, training goal, imported activities, and generated plan.
 *
 * This service is the central coaching state container for Too Many Watts. It keeps the athlete's
 * profile and plan together in one JSON object so the planner, activity importer, and UI
 * can all read a single consistent state instead of separate fragmented stores.
 */
export class CoachingService {
    /**
     * Creates a coaching state manager bound to a storage implementation.
     *
     * @param {{getItem: Function, setItem: Function}} storage - Persistence layer for the coached athlete state.
     * @param {Function} [clock=() => new Date().toISOString()] - Clock used to generate timestamps and local-day checks.
     */
    constructor(storage, clock = () => new Date().toISOString(), rules = DEFAULTS) {
        this.storage = storage;
        this.clock = clock;
        this.rules = validateCoachingConfig(rules);
        this.saving = false;
        this.idleWaiters = [];
        this.ftpQueue = null;
        const stored = storage.getItem(KEY);
        this.data = stored ? validateCoachingState(JSON.parse(stored)) : empty();
        delete this.data.safetyStatus;
        if(!Array.isArray(this.data.microcycleReviews)) this.data.microcycleReviews = [];
    }
    /**
     * Persists the next coaching state and swaps the runtime state only after a successful write.
     *
     * @param {object} next - The full coaching state object to store.
     * @returns {Promise<object>} The just-saved and active state snapshot.
     */
    async commit(next) {
        // A single atomic storage write: failure leaves the prior in-memory revision intact.
        if(this.saving) throw new Error('Another coaching update is saving; retry when it finishes.');
        this.saving = true;
        try {
            capState(next);
            await this.storage.setItem(KEY, JSON.stringify(next));
            this.data = next;
            return next;
        } finally {
            this.saving = false;
            const waiters = this.idleWaiters.splice(0);
            for(const resolve of waiters) resolve();
        }
    }
    /**
     * Resolves once no commit is in flight. Background updates (for example following a device
     * FTP change) await this so rapid setting changes serialize instead of racing each other.
     */
    whenIdle() {
        if(!this.saving) return Promise.resolve();
        return new Promise(resolve => this.idleWaiters.push(resolve));
    }
    /**
     * Recalculate the heart-rate zones of every sport whose auto-calculation is still enabled
     * (the default) from the current history, storing the estimate as the sport's zone override.
     * Sports the athlete set manually (auto flag false) are never touched here; turning auto back
     * on is the only way their zones get overwritten. When the history no longer supports an
     * estimate, the auto-managed override is removed so the built-in defaults apply again.
     *
     * @param {object} next - Coaching state being mutated; must have a profile.
     */
    applyAutoHeartRateZones(next) {
        const profile = next.profile;
        if(!profile) return;
        const overrides = {...(profile.heartRateZones || {})};
        const auto = {...(profile.heartRateZonesAuto || {})};
        for(const sport of SPORTS) {
            if(!heartRateZonesAutoFor(profile, sport)) continue;
            const estimate = estimateHeartRateZones(next.activities || [], sport, this.rules);
            if(estimate) {
                overrides[sport] = {reference: estimate.reference, cuts: [...estimate.cuts],
                    referenceValue: estimate.referenceValue, estimate: estimate.estimate};
                auto[sport] = true;
            } else {
                // No estimate: remove the auto-managed override and keep the default (auto on)
                // implicit rather than persisting a redundant flag.
                delete overrides[sport];
                delete auto[sport];
            }
        }
        const nextOverrides = JSON.stringify(overrides), nextAuto = JSON.stringify(auto);
        if(JSON.stringify(profile.heartRateZones || {}) === nextOverrides &&
           JSON.stringify(profile.heartRateZonesAuto || {}) === nextAuto) return;
        if(Object.keys(overrides).length) profile.heartRateZones = overrides;
        else delete profile.heartRateZones;
        if(Object.keys(auto).length) profile.heartRateZonesAuto = auto;
        else delete profile.heartRateZonesAuto;
        validateProfile(profile);
    }
    /**
     * Recalculate the remaining plan from the current profile, goal and history: regenerate every
     * session from the given day onward and carry over the resolved (completed/missed/failed)
     * sessions before it. The previous plan is discarded, not archived. Runs on a state copy, so a
     * planner failure leaves the existing plan untouched.
     *
     * @param {object} next - Coaching state being mutated; must have an active plan.
     * @param {string} trigger - What caused the recalculation (activity, import, missed, feedback, configure, ftp-change).
     * @param {string} asOf - Local day (YYYY-MM-DD) the recalculation is anchored to.
     * @returns {object|null} The new active plan, or null when nothing can be replanned.
     */
    replanOn(next, trigger, asOf) {
        const plan = next.plan;
        if(!plan || plan.status !== 'active' || !next.profile) return null;
        const today = date(asOf || localDay(this.clock(), next.profile.timeZone));
        const goal = trigger === 'configure' ? next.goal : plan.goalDefinition || next.goal;
        if(!goal || today < plan.startDate || today >= plan.endDate) return null;
        // Regenerate the full horizon with the state as of the anchor day, so already-done
        // trainings and current settings/goal are all taken into account, then graft the resolved
        // outcomes of the old plan onto the regenerated sessions of the same date. Workout ids
        // stay stable per date, so calendar and matching references survive the recalculation.
        const state = this.snapshot(next, today);
        const fresh = generatePlan({profile: next.profile, goal, state,
            startDate: plan.startDate, referenceDate: today, generatedAt: this.clock()});
        const oldByDate = new Map(plan.workouts.map(w => [w.date, w]));
        fresh.workouts = fresh.workouts.map(w => {
            const previous = oldByDate.get(w.date);
            if(!previous) return w;
            const merged = {...w, id: previous.id};
            if(previous.status !== 'scheduled' && previous.date <= today) {
                Object.assign(merged, {
                    status: previous.status, matchedActivity: previous.matchedActivity,
                    matchConfidence: previous.matchConfidence,
                    completionQuality: previous.completionQuality,
                    progressionEligible: previous.progressionEligible,
                    completionDurationMinutes: previous.completionDurationMinutes,
                });
            }
            return merged;
        });
        fresh.id = plan.id;
        fresh.revision = (plan.revision || 0) + 1;
        fresh.replanTrigger = trigger;
        next.plan = fresh;
        return fresh;
    }
    /**
     * Replan the active plan, falling back to the already-adapted plan when the planner cannot
     * produce a safe recalculation, so an outcome is never lost because of a replan failure.
     *
     * @returns {boolean} True when the plan was recalculated and replaced.
     */
    replanActive(next, trigger, asOf) {
        try {
            return Boolean(this.replanOn(next, trigger, asOf));
        } catch(error) {
            console.warn('Automatic plan recalculation failed; keeping the adapted plan:', error.message);
            // Let the UI tell the athlete the recalculation was skipped (db.js wires this to coaching:error).
            this.onReplanFailure?.(`Automatic plan recalculation failed; keeping the previous plan. ${error.message}`);
            return false;
        }
    }
    /**
     * Saves the athlete profile and dated goal and blocks invalid or mismatched athlete data. When a
     * plan is active it is recalculated automatically from the new profile and goal instead of
     * requiring a manual archive.
     *
     * @param {object} profile - Athlete profile including FTP, availability, and limits.
     * @param {object} goal - Active training goal with priority, date, and objectives.
     * @returns {Promise<object>} Updated coaching state with the athlete configuration applied.
     */
    async configure(profile, goal) {
        while(this.saving) await this.whenIdle();
        validateProfile(profile);
        if(profile.adultAthleteConfirmed !== true) throw new Error('The coaching plan is designed for adults; confirm that the athlete is 18 or older.');
        if(this.data.activities.length && this.data.profile && this.data.profile.id !== profile.id) throw new Error('Existing coaching history belongs to a different athlete.');
        profile = JSON.parse(JSON.stringify(profile));
        let runningThresholdPace = this.data.runningThresholdPace;
        if(sportOf(profile) === 'running') {
            if(profile.thresholdPace != null) {
                runningThresholdPace = {pace: profile.thresholdPace,
                    ...(typeof profile.thresholdPaceSource === 'string' ? {source: profile.thresholdPaceSource} : {}),
                    ...(profile.thresholdPaceDate != null ? {date: profile.thresholdPaceDate} : {})};
            } else if(runningThresholdPace) {
                profile.thresholdPace = runningThresholdPace.pace;
                if(runningThresholdPace.source != null) profile.thresholdPaceSource = runningThresholdPace.source;
                if(runningThresholdPace.date != null) profile.thresholdPaceDate = runningThresholdPace.date;
            }
        }
        if(sameData(profile, this.data.profile) && sameData(goal, this.data.goal) &&
           sameData(runningThresholdPace, this.data.runningThresholdPace)) return this.data;
        const activities = this.data.activities.map(activity => normalizeActivity({
            ...activity.original, providerIds: activity.providerIds,
            rpe: activity.rpe, feedback: activity.feedback,
        }, profile));
        const next = {...this.data, activities, profile, runningThresholdPace,
            goal: JSON.parse(JSON.stringify(goal))};
        this.applyAutoHeartRateZones(next);
        if(!sameData(planningProfile(next.profile), planningProfile(this.data.profile)) ||
           !sameData(next.goal, this.data.goal)) this.replanActive(next, 'configure');
        return this.commit(next);
    }
    /**
     * Follow a device-side FTP change (Settings or Intervals.icu sync) into the Coach profile and
     * recalculate the active plan. Recorded history keeps the FTP each ride was logged with; only
     * future estimates and the plan use the new value.
     *
     * @param {number} ftp - The new device FTP in watts.
     * @returns {Promise<object>} Updated coaching state.
     */
    async syncDeviceFtp(ftp) {
        // Serialize calls and any in-flight commit, then re-read the live state: rapid device
        // changes collapse into the latest value instead of racing each other.
        const run = (this.ftpQueue ?? Promise.resolve())
            .then(() => this.whenIdle())
            .then(() => this.applyDeviceFtp(ftp));
        this.ftpQueue = run.catch(() => {});
        return run;
    }
    async applyDeviceFtp(ftp) {
        while(this.saving) await this.whenIdle();
        if(!this.data.profile || sportOf(this.data.profile) !== 'cycling') return this.data;
        // A malformed value must be an explicit error, never a silent no-op that looks handled.
        if(!Number.isInteger(ftp) || ftp < 1 || ftp > 1500) throw new Error(`Invalid FTP value: ${ftp}`);
        if(this.data.profile.ftp === ftp) return this.data;
        const next = JSON.parse(JSON.stringify(this.data));
        next.profile.ftp = ftp;
        validateProfile(next.profile);
        this.replanActive(next, 'ftp-change');
        this.applyAutoHeartRateZones(next);
        return this.commit(next);
    }
    /**
     * Save or clear the running threshold pace and update any running Coach plan. `source` records where
     * the pace came from ('declared', 'race-estimate' or 'history-estimate'); pass a null pace to
     * clear it and return to effort-only guidance for run workouts.
     *
     * @param {number|null} pace - Threshold pace in seconds per kilometre, or null to clear.
     * @param {string} [source] - Provenance label stored next to the pace.
     * @returns {Promise<object>} Updated coaching state.
     */
    async setThresholdPace(pace, source) {
        while(this.saving) await this.whenIdle();
        if(pace != null && (!Number.isFinite(pace) || pace < DEFAULTS.runThresholdPaceMinimum ||
            pace > DEFAULTS.runThresholdPaceMaximum)) throw new Error(`Invalid threshold pace: ${pace}`);
        if(source != null && typeof source !== 'string') throw new Error('Invalid threshold pace source.');
        const next = JSON.parse(JSON.stringify(this.data));
        const profile = next.profile;
        next.runningThresholdPace = pace == null ? null : {
            pace: Math.round(pace), ...(source != null ? {source} : {}),
            date: localDay(this.clock(), profile?.timeZone),
        };
        const runningProfile = profile && sportOf(profile) === 'running';
        const planInputsChanged = runningProfile &&
            ((profile.thresholdPace ?? null) !== (next.runningThresholdPace?.pace ?? null) ||
             (profile.thresholdPaceDate ?? null) !== (next.runningThresholdPace?.date ?? null));
        if(sameData(next.runningThresholdPace, this.data.runningThresholdPace) &&
           (!runningProfile || (!planInputsChanged &&
             (profile.thresholdPaceSource ?? null) === (next.runningThresholdPace?.source ?? null)))) return this.data;
        if(runningProfile) {
            if(pace == null) {
                delete profile.thresholdPace;
                delete profile.thresholdPaceSource;
                delete profile.thresholdPaceDate;
            } else {
                profile.thresholdPace = next.runningThresholdPace.pace;
                profile.thresholdPaceSource = source;
                profile.thresholdPaceDate = next.runningThresholdPace.date;
            }
            validateProfile(profile);
            if(planInputsChanged) this.replanOn(next, 'pace-change');
        }
        return this.commit(next);
    }
    /**
     * Save or clear the heart-rate zones of one sport on the athlete profile. Unlike configure(),
     * this does not require archiving an active plan: zones only change how history is banded and
     * displayed, never the generated plan itself. Saving zones is a manual entry: automatic
     * recalculation for that sport stops until the athlete turns it back on. Pass null to reset the
     * sport to automatic calculation, which recalculates from the current history immediately.
     *
     * @param {string} sport - 'cycling' or 'running'.
     * @param {{reference: string, cuts: number[], referenceValue?: number}|null} zones - Zone
     *   reference, fraction cuts and optional absolute reference in bpm, or null to reset.
     * @returns {Promise<object>} Updated coaching state with the zone override applied.
     */
    async setHeartRateZones(sport, zones) {
        if(!this.data.profile) throw new Error('Set up the athlete profile in Coach first.');
        if(!SPORTS.includes(sport)) throw new Error('Invalid coaching sport.');
        const next = {...this.data, profile: JSON.parse(JSON.stringify(this.data.profile))};
        const profile = next.profile;
        const overrides = {...(profile.heartRateZones || {})};
        const auto = {...(profile.heartRateZonesAuto || {})};
        if(zones == null) {
            delete overrides[sport];
            // Reset means "automatic again": drop any manual flag so the default applies.
            delete auto[sport];
        } else {
            overrides[sport] = {reference: zones.reference, cuts: [...zones.cuts],
                ...(positive(zones.referenceValue) ? {referenceValue: zones.referenceValue} : {})};
            // A athlete-entered zone set is never overwritten by automatic recalculation.
            auto[sport] = false;
        }
        if(Object.keys(overrides).length) profile.heartRateZones = overrides;
        else delete profile.heartRateZones;
        if(Object.keys(auto).length) profile.heartRateZonesAuto = auto;
        else delete profile.heartRateZonesAuto;
        if(zones == null) this.applyAutoHeartRateZones(next);
        validateProfile(profile);
        return this.commit(next);
    }
    /**
     * Turn automatic heart-rate zone calculation for one sport on or off. Turning it on
     * recalculates the zones from the current history right away, which may overwrite zones the
     * athlete entered manually; turning it off keeps the current zones fixed.
     *
     * @param {string} sport - 'cycling' or 'running'.
     * @param {boolean} enabled - Whether zones of this sport are auto-calculated from history.
     * @returns {Promise<object>} Updated coaching state.
     */
    async setHeartRateZonesAuto(sport, enabled) {
        if(!this.data.profile) throw new Error('Set up the athlete profile in Coach first.');
        if(!SPORTS.includes(sport)) throw new Error('Invalid coaching sport.');
        if(typeof enabled !== 'boolean') throw new Error('Automatic zone calculation must be on or off.');
        const next = {...this.data, profile: JSON.parse(JSON.stringify(this.data.profile))};
        const auto = {...(next.profile.heartRateZonesAuto || {})};
        auto[sport] = enabled;
        if(Object.keys(auto).length) next.profile.heartRateZonesAuto = auto;
        else delete next.profile.heartRateZonesAuto;
        if(enabled) this.applyAutoHeartRateZones(next);
        else validateProfile(next.profile);
        return this.commit(next);
    }
    /**
     * Build a read-only preview for a simple goal/profile change. It does not archive or alter
     * the live plan and can be discarded without creating a revision.
     *
     * @param {object} input - New sport, goal and profile.
     * @returns {object} Stable preview with source revisions and candidate plan.
     */
    previewQuickGoal({profile, goal}) {
        profile = JSON.parse(JSON.stringify(profile));
        if(sportOf(profile) === 'running') {
            const reference = this.data.runningThresholdPace;
            if(reference) {
                profile.thresholdPace = reference.pace;
                if(reference.source != null) profile.thresholdPaceSource = reference.source;
                else delete profile.thresholdPaceSource;
                if(reference.date != null) profile.thresholdPaceDate = reference.date;
                else delete profile.thresholdPaceDate;
            } else {
                delete profile.thresholdPace;
                delete profile.thresholdPaceSource;
                delete profile.thresholdPaceDate;
            }
        }
        validateProfile(profile);
        const sport = sportOf(profile);
        validateGoal(goal, this.data.plan?.startDate || date(localDay(this.clock(), profile.timeZone)),
            goalRegistry(sport), this.rules);
        if(goal.type && !Object.hasOwn(goalRegistry(sport), goal.type)) {
            throw new Error('The selected goal is not supported for this sport.');
        }
        const next = JSON.parse(JSON.stringify(this.data));
        next.profile = JSON.parse(JSON.stringify(profile));
        next.goal = JSON.parse(JSON.stringify(goal));
        const startDate = next.plan?.startDate || date(localDay(this.clock(), profile.timeZone));
        const referenceDate = sport === 'running' && profile.thresholdPaceDate > startDate
            ? localDay(this.clock(), profile.timeZone) : startDate;
        const state = estimateState(next.activities, profile, referenceDate, this.rules,
            next.plan?.workouts.filter(workout => workout.status !== 'scheduled').map(workout =>
                ({date: workout.date, status: workout.status, quality: workout.completionQuality,
                    family: workout.family, activityId: workout.matchedActivity,
                    expectedRpe: workout.expectedRpe, progressionEligible: workout.progressionEligible})) || []);
        state.id += `:${next.snapshots.length + 1}`;
        const candidate = generatePlan({profile, goal, state,
            startDate, referenceDate, generatedAt: this.clock()});
        candidate.id = next.plan?.id || candidate.id;
        candidate.revision = (next.plan?.revision || 0) + 1;
        candidate.sourceSnapshot = state.id;
        const before = next.plan?.workouts || [];
        const after = candidate.workouts || [];
        const beforeMap = new Map(before.map(workout => [workout.id, workout]));
        const afterMap = new Map(after.map(workout => [workout.id, workout]));
        const changes = [...new Set([...beforeMap.keys(), ...afterMap.keys()])].sort()
            .flatMap(id => {
                const previous = beforeMap.get(id) || null;
                const current = afterMap.get(id) || null;
                if(JSON.stringify(previous) === JSON.stringify(current)) return [];
                return [{workoutId: id,
                    action: !previous ? 'added' : !current ? 'removed' : 'modified',
                    previous, current}];
            });
        return {
            source: {
                planId: next.plan?.id || null,
                revision: next.plan?.revision || 0,
                goalId: this.data.goal?.id || null,
                profile: JSON.stringify(this.data.profile),
                goal: JSON.stringify(this.data.goal),
            },
            profile,
            goal,
            state,
            candidate,
            changes,
            warnings: candidate.validationWarnings || [],
            forecast: {
                beforeMinutes: before.reduce((total, workout) => total + workout.duration / 60, 0),
                afterMinutes: after.reduce((total, workout) => total + workout.duration / 60, 0),
                beforeLoad: before.reduce((total, workout) => total + (workout.targetLoad || 0), 0),
                afterLoad: after.reduce((total, workout) => total + (workout.targetLoad || 0), 0),
            },
        };
    }
    /**
     * Atomically create or replace the Coach plan after a quick goal preview.
     * Rebuilds the candidate before commit so stale or tampered previews are rejected.
     */
    async acceptQuickGoal(preview) {
        if(!preview?.source || !preview.profile || !preview.goal || !preview.candidate) {
            throw new Error('A complete quick-goal preview is required.');
        }
        if((this.data.plan?.id || null) !== preview.source.planId ||
           (this.data.plan?.revision || 0) !== preview.source.revision ||
           (this.data.goal?.id || null) !== preview.source.goalId ||
           JSON.stringify(this.data.profile) !== preview.source.profile ||
           JSON.stringify(this.data.goal) !== preview.source.goal) {
            throw new Error('The quick-goal preview is stale. Build a new preview.');
        }
        const rebuilt = this.previewQuickGoal({profile: preview.profile, goal: preview.goal});
        if(JSON.stringify(rebuilt.candidate) !== JSON.stringify(preview.candidate) ||
           JSON.stringify(rebuilt.changes) !== JSON.stringify(preview.changes)) {
            throw new Error('The quick-goal preview changed. Build a new preview.');
        }
        const next = JSON.parse(JSON.stringify(this.data));
        next.profile = JSON.parse(JSON.stringify(rebuilt.profile));
        next.goal = JSON.parse(JSON.stringify(preview.goal));
        next.activities = next.activities.map(activity => normalizeActivity({
            ...activity.original,
            providerIds: activity.providerIds,
            rpe: activity.rpe,
            feedback: activity.feedback,
        }, next.profile));
        if(next.plan) {
            next.plan.status = 'archived';
            pushRevision(next, next.plan);
        }
        const startDate = next.plan?.startDate || date(localDay(this.clock(), next.profile.timeZone));
        const referenceDate = sportOf(next.profile) === 'running' && next.profile.thresholdPaceDate > startDate
            ? localDay(this.clock(), next.profile.timeZone) : startDate;
        const state = this.snapshot(next, referenceDate);
        const candidate = generatePlan({profile: next.profile, goal: next.goal, state,
            startDate, referenceDate, generatedAt: this.clock()});
        candidate.id = preview.candidate.id;
        candidate.revision = preview.candidate.revision;
        candidate.sourceSnapshot = state.id;
        next.plan = candidate;
        pushRevision(next, candidate);
        next.microcycleReviews = [];
        await this.commit(next);
        return {plan: this.data.plan, state, preview: rebuilt};
    }
    /**
     * Captures a training-state snapshot at a specific date for planning and historical comparison.
     *
     * @param {object} data - Current coaching state.
     * @param {string} asOf - Date string representing the snapshot date.
     * @param {object|null} [outcome=null] - Optional workout completion outcome to fold into the state.
     * @returns {object} Derived athlete state used to generate or adapt a plan.
     */
    snapshot(data, asOf, outcome = null) {
        const outcomes = data.plan?.workouts.filter(w => w.status !== 'scheduled').map(w =>
            ({date: w.date, status: w.status, quality: w.completionQuality, family: w.family,
                activityId: w.matchedActivity ?? null, expectedRpe: w.expectedRpe ?? null,
                progressionEligible: w.progressionEligible ?? false})) || [];
        if(outcome) outcomes.push(outcome);
        const state = estimateState(data.activities, data.profile, asOf, this.rules, outcomes);
        state.id += `:${data.snapshots.length + 1}`;
        data.snapshots.push(state);
        return state;
    }
    /**
     * Creates a fresh training plan from the configured athlete and goal.
     *
     * @param {string} startDate - Plan start date in YYYY-MM-DD format.
     * @returns {Promise<object>} The generated plan object.
     */
    async generate(startDate) {
        const next = JSON.parse(JSON.stringify(this.data));
        if(!next.profile || !next.goal) throw new Error('Configure an athlete and dated goal first.');
        if(next.profile.adultAthleteConfirmed !== true) throw new Error('Confirm that the athlete is 18 or older before generating a plan.');
        const state = this.snapshot(next, date(startDate));
        next.plan = generatePlan({profile: next.profile, goal: next.goal, state,
            startDate, generatedAt: this.clock()});
        pushRevision(next, next.plan);
        next.microcycleReviews = [];
        return (await this.commit(next)).plan;
    }
    /**
     * Marks the current active plan as archived so it stops being considered live.
     *
     * @returns {Promise<object>} Updated coaching state with the plan moved to archived status.
     */
    async archive() {
        if(!this.data.plan) throw new Error('No plan to archive.');
        const next = JSON.parse(JSON.stringify(this.data));
        next.plan.status = 'archived';
        pushRevision(next, next.plan);
        next.microcycleReviews = [];
        return this.commit(next);
    }
    /**
     * Persist only the minimal status of a microcycle review fingerprint. Candidate plans,
     * snapshots and availability details are never stored by this method.
     *
     * @param {object|null} trigger - Trigger returned by microcycleReviewTrigger().
     * @param {'dismissed'|'seen'} status - Minimal review status.
     * @returns {Promise<object>} Updated coaching state.
     */
    async setMicrocycleReviewStatus(trigger, status) {
        if(!trigger?.fingerprint || !['dismissed', 'seen'].includes(status)) {
            throw new Error('A valid microcycle review trigger and status are required.');
        }
        const plan = this.data.plan;
        if(!plan) return this.data;
        const next = JSON.parse(JSON.stringify(this.data));
        next.microcycleReviews = (next.microcycleReviews || []).filter(entry =>
            entry.fingerprint !== trigger.fingerprint);
        next.microcycleReviews.push({
            fingerprint: trigger.fingerprint,
            status,
            dismissedAt: status === 'dismissed' ? this.clock() : null,
            planId: plan.id,
            revision: plan.revision,
        });
        next.microcycleReviews = next.microcycleReviews.slice(-50);
        await this.commit(next);
        return this.data;
    }
    /**
     * Imports raw provider activity data and normalizes it into Too Many Watts's internal activity model.
     *
     * @param {Array<object>} rawActivities - Raw ride records from a provider like Intervals.icu.
     * @returns {Promise<object>} Updated coaching state with the imported activities applied.
     */
    async importActivities(rawActivities) {
        while(this.saving) await this.whenIdle();
        if(!Array.isArray(rawActivities)) throw new Error('Activity import must be a JSON array.');
        if(!rawActivities.length) return this.data;
        // Validate the entire batch before committing any of it.
        const normalized = rawActivities.map(raw => normalizeActivity(raw, this.data.profile || undefined));
        const next = JSON.parse(JSON.stringify(this.data));
        const added = [];
        let changed = false;
        let refreshed = false;
        const asOf = next.plan?.status === 'active'
            ? [localDay(this.clock(), next.profile.timeZone), next.plan.endDate].sort()[0] : null;
        for(const activity of normalized) {
            const index = next.activities.findIndex(a => a.id === activity.id);
            if(index !== -1) {
                const previous = next.activities[index];
                if(previous.source === 'too-many-watts' && activity.source === 'intervals') {
                    const updated = {...previous, providerIds: {...previous.providerIds, ...activity.providerIds},
                        syncedAt: activity.syncedAt};
                    if(!sameData(previous, updated)) changed = true;
                    next.activities[index] = updated;
                    continue;
                }
                // Provider refreshes must not erase the athlete's subjective feedback or re-complete a session.
                if(activity.source !== 'manual' && previous.source === activity.source &&
                   previous.externalId === activity.externalId) {
                    const updated = normalizeActivity({...activity.original,
                        rpe: previous.rpe ?? activity.rpe,
                        feedback: Object.fromEntries(Object.keys(previous.feedback).map(key =>
                            [key, previous.feedback[key] ?? activity.feedback[key]]))},
                    next.profile || undefined);
                    if(!sameData(previous, updated)) {
                        changed = true;
                        if(asOf && (affectsPlan(previous, next.profile, asOf, this.rules) ||
                           affectsPlan(updated, next.profile, asOf, this.rules)) &&
                           !sameData(planningEvidence(previous, next.profile),
                               planningEvidence(updated, next.profile))) refreshed = true;
                    }
                    next.activities[index] = updated;
                }
                continue;
            }
            next.activities.push(activity);
            added.push(activity);
            changed = true;
        }
        if(!changed) return this.data;
        if(next.plan?.status === 'active') {
            const today = asOf;
            if(today >= next.plan.startDate) {
                let touched = false;
                for(const activity of added.filter(a => a.sport === sportOf(next.profile) &&
                    a.day <= today && a.day >= next.plan.startDate)) {
                    this.applyActivity(next, activity, today);
                    touched = true;
                }
                if(refreshed || added.some(a => affectsPlan(a, next.profile, today, this.rules) &&
                    (a.sport !== sportOf(next.profile) || a.day < next.plan.startDate))) {
                    const state = this.snapshot(next, today);
                    next.plan = adaptPlan({plan: next.plan, profile: next.profile, state,
                        trigger: 'feedback', date: today, timestamp: this.clock()});
                    touched = true;
                }
                // Any new information recalculates the remaining plan from current state; the
                // intermediate adapted plan is only kept as a revision when no replan happened.
                if(touched && !this.replanActive(next, 'import', today)) {
                    pushRevision(next, next.plan);
                }
            }
        }
        this.applyAutoHeartRateZones(next);
        return this.commit(next);
    }
    /**
     * Applies a completed ride to the active plan and updates the plan adaptation state.
     *
     * @param {object} next - Coaching state being mutated.
     * @param {object} activity - Normalized ride being applied.
     * @param {string} asOf - Date when the ride was considered complete.
     * @param {string|null} [explicitId=null] - Optional workout ID when the athlete explicitly matches a workout.
     */
    applyActivity(next, activity, asOf, explicitId = null) {
        if(activity.sport !== sportOf(next.profile) || activity.day > asOf || activity.day < next.plan.startDate) return;
        const match = matchWorkout(activity, next.plan.workouts, explicitId, this.rules);
        const matched = next.plan.workouts.find(w => w.id === match.workoutId);
        const state = this.snapshot(next, asOf, matched
            ? {date: activity.day, status: 'completed', quality: match.quality, family: matched.family,
                activityId: activity.id, expectedRpe: matched.expectedRpe ?? null,
                progressionEligible: match.progressionEligible} : null);
        next.plan = adaptPlan({plan: next.plan, profile: next.profile, state,
            trigger: match.workoutId ? 'completed' : 'unplanned', date: asOf,
            timestamp: this.clock(), workoutId: match.workoutId, activity,
            match: match.workoutId ? match : null});
    }
    /**
     * Records a freshly created ride and tries to map it to the active coaching plan.
     *
     * @param {object} raw - Ride payload from the app or a provider.
     * @param {string|null} [explicitId=null] - Optional explicit workout ID when the athlete matched a planned session.
     * @returns {Promise<object|null>} The active plan after the ride is recorded.
     */
    async recordRide(raw, explicitId = null) {
        const existing = this.data.activities.find(a => a.id === String(raw.id));
        if(existing) {
            if(existing.source === 'intervals' && raw.source === 'too-many-watts') {
                const next = JSON.parse(JSON.stringify(this.data));
                next.activities[next.activities.findIndex(a => a.id === existing.id)] =
                    normalizeActivity({...raw, providerIds: existing.providerIds}, this.data.profile || undefined);
                this.applyAutoHeartRateZones(next);
                await this.commit(next);
            }
            return this.data.plan;
        }
        const activity = normalizeActivity(raw, this.data.profile || undefined);
        const next = JSON.parse(JSON.stringify(this.data));
        next.activities.push(activity);
        // A Train Now ride is ad-hoc by design: keep it in history and load, but never let it
        // reschedule or adapt the active plan.
        if(next.plan?.status === 'active' && raw.trainNow !== true) {
            const asOf = localDay(this.clock(), next.profile.timeZone);
            const mayResolveWorkout = activity.sport === sportOf(next.profile) &&
                activity.day >= next.plan.startDate && activity.day <= asOf &&
                (explicitId != null || next.plan.workouts.some(workout => workout.date === activity.day &&
                    ['scheduled', 'missed'].includes(workout.status)));
            if(asOf >= next.plan.startDate && asOf <= next.plan.endDate &&
               (mayResolveWorkout || affectsPlan(activity, next.profile, asOf, this.rules))) {
                this.applyActivity(next, activity, asOf, explicitId);
                if(!this.replanActive(next, 'activity', asOf)) {
                    pushRevision(next, next.plan);
                }
            }
        }
        this.applyAutoHeartRateZones(next);
        await this.commit(next);
        return next.plan;
    }
    /**
     * Remove an Too Many Watts recording from local coaching history only. The caller handles the FIT
     * file; previous plan decisions and external uploads are not undone.
     */
    async deleteRide(id) {
        const activity = this.data.activities.find(item => item.id === id);
        if(!activity) throw new Error('Activity not found.');
        if(activity.source !== 'too-many-watts') throw new Error('Only Too Many Watts recordings can be deleted here.');
        const next = JSON.parse(JSON.stringify(this.data));
        next.activities = next.activities.filter(item => item.id !== id);
        this.applyAutoHeartRateZones(next);
        return this.commit(next);
    }
    /**
     * Apply a athlete-confirmed outcome, such as missed or substituted, to the active plan. Check the
     * date, sport, evidence and duplicate matches before storing an adapted plan and its revision.
     */
    async resolve({workoutId = null, trigger, activityId = null, feedback = null, asOf}) {
        const next = JSON.parse(JSON.stringify(this.data));
        if(!next.plan || next.plan.status !== 'active') throw new Error('No active plan to adapt.');
        const today = date(asOf || localDay(this.clock(), next.profile.timeZone));
        const activity = activityId ? next.activities.find(a => a.id === activityId) : null;
        if(activityId && !activity) throw new Error('Activity not found.');
        if(activity && next.plan.workouts.some(w => w.matchedActivity === activity.id)) {
            throw new Error('This activity is already matched to a workout.');
        }
        if(feedback) {
            if(!activity) throw new Error('Feedback requires an activity.');
            const updated = normalizeActivity({...activity.original, id: activity.id, streams: activity.streams,
                rpe: feedback.rpe ?? activity.rpe, feedback: {...activity.feedback, ...feedback}}, next.profile);
            Object.assign(activity, updated);
        }
        const workout = next.plan.workouts.find(w => w.id === workoutId);
        if(activity && workout && activity.sport !== (workout.sport ?? 'cycling')) {
            throw new Error('A different sport cannot substitute for this workout.');
        }
        if(activity && workout && activity.day !== workout.date) throw new Error('Substitution must occur on the scheduled local date.');
        const progressionEligible = activity && workout ? intervalsVerified(activity, workout, this.rules) : false;
        const match = activity && workout ? {workoutId, confidence: 1,
            quality: Math.min(activity.duration, workout.duration) / Math.max(activity.duration, workout.duration),
            progressionEligible,
            reason: `Athlete-confirmed substitution; duration quality${FAMILIES[workout.family]?.hard
                ? progressionEligible ? ', interval execution supported by an interval summary or power stream.'
                    : ', interval fidelity unknown.' : '.'}`} : null;
        const state = this.snapshot(next, today, workout
            ? {date: workout.date, status: trigger, quality: match?.quality, family: workout.family,
                activityId: activity?.id ?? null, expectedRpe: workout.expectedRpe ?? null,
                progressionEligible: match?.progressionEligible ?? false} : null);
        next.plan = adaptPlan({plan: next.plan, profile: next.profile, state, trigger, date: today,
            timestamp: this.clock(), workoutId, activity, match});
        if(!this.replanActive(next, trigger, today)) {
            pushRevision(next, next.plan);
        }
        return (await this.commit(next)).plan;
    }
    /**
     * Save effort and recovery ratings on an existing activity, then review upcoming training
     * without marking the same workout complete again.
     */
    async updateFeedback(activityId, feedback, asOf) {
        const next = JSON.parse(JSON.stringify(this.data));
        const activity = next.activities.find(a => a.id === activityId);
        if(!activity) throw new Error('Activity not found.');
        const keys = ['rpe', 'legFreshness', 'sleepQuality', 'muscleSoreness', 'stress'];
        if(!Object.keys(feedback).length || Object.entries(feedback).some(([key, value]) =>
            !keys.includes(key) || !Number.isFinite(value) || value < (key === 'rpe' ? 0 : 1) ||
            value > (key === 'rpe' ? 10 : 5))) throw new Error('Supply RPE 0-10 or feedback ratings 1-5.');
        if(Object.entries(feedback).every(([key, value]) =>
            value === (key === 'rpe' ? activity.rpe : activity.feedback[key]))) return this.data;
        const updated = normalizeActivity({...activity.original, id: activity.id, streams: activity.streams,
            rpe: feedback.rpe ?? activity.rpe, feedback: {...activity.feedback, ...feedback}}, next.profile);
        Object.assign(activity, updated);
        if(next.plan?.status === 'active') {
            const today = date(asOf || localDay(this.clock(), next.profile.timeZone));
            if(affectsPlan(activity, next.profile, today, this.rules)) {
                const state = this.snapshot(next, today);
                next.plan = adaptPlan({plan: next.plan, profile: next.profile, state, trigger: 'feedback',
                    date: today, timestamp: this.clock(), activity});
                if(!this.replanActive(next, 'feedback', today)) {
                    pushRevision(next, next.plan);
                }
            }
        }
        return this.commit(next);
    }
    /**
     * Review unresolved sessions before today as missed, recording a snapshot per outcome but
     * saving once. A plan at its end date is marked finished.
     */
    async advance(asOf) {
        while(this.saving) await this.whenIdle();
        if(this.data.plan?.status !== 'active') return this.data.plan;
        const today = date(asOf || localDay(this.clock(), this.data.profile.timeZone));
        const due = this.data.plan.workouts.filter(w => w.status === 'scheduled' && w.date < today);
        if(!due.length && today < this.data.plan.endDate) return this.data.plan;
        // Resolve overdue sessions in one persistent transaction, with one snapshot per outcome.
        const next = JSON.parse(JSON.stringify(this.data));
        for(const workout of due) {
            const current = next.plan.workouts.find(item => item.id === workout.id);
            if(current?.status !== 'scheduled') continue;
            const state = this.snapshot(next, today, {date: workout.date, status: 'missed', quality: null});
            next.plan = adaptPlan({plan: next.plan, profile: next.profile, state,
                trigger: 'missed', date: workout.date, timestamp: this.clock(), workoutId: workout.id});
        }
        if(due.length && !this.replanActive(next, 'missed', today)) {
            pushRevision(next, next.plan);
        }
        if(today >= next.plan.endDate) next.plan.status = 'finished';
        await this.commit(next);
        return next.plan;
    }
}

let instance;
let initializing;
/**
 * Load one shared Coach instance for the page. Concurrent callers wait for the same database
 * opening rather than creating competing instances.
 */
export async function initializeCoaching(indexedDB = window.indexedDB) {
    if(!instance && !initializing) {
        initializing = openCoachingStorage(indexedDB)
            .then(storage => { instance = new CoachingService(storage); return instance; })
            .finally(() => { initializing = null; });
    }
    if(initializing) await initializing;
    return instance;
}
/**
 * Return the loaded Coach, or throw a useful error if an action was attempted before initialization
 * finished.
 */
export function coachingService() {
    if(!instance) throw new Error('Coaching history is not loaded yet. Reload if this message persists.');
    return instance;
}
/**
 * Screens may use null to show a loading state. Actions that change data use coachingService
 * instead, so unavailable storage cannot look like an empty successful Coach.
 */
export const coachingData = () => instance?.data ?? null;
