/**
 * Exercises cycling-plan generation, workout matching and future-only adaptation against repeatable
 * fictional history. Scenarios check availability, progression/load budgets, exact workout
 * duration, temporary reductions and preservation of already-resolved sessions. A "safe" plan in a
 * test name means it passes the configured software limits, not that injury is impossible.
 */

import { GOALS, addDays, sum, daysBetween, round } from '../../src/coaching/domain.js';
import { generatePlan, validatePlan, periodise, weeklyTargets, targetDistribution } from '../../src/coaching/planner.js';
import { modelGoalDemand, analyzeGaps } from '../../src/coaching/demands.js';
import { progressWorkout, exportZwo, toAppWorkout, FAMILIES, stepLoad } from '../../src/coaching/workouts.js';
import { adaptPlan, matchWorkout } from '../../src/coaching/adaptation.js';
import { normalizeActivity } from '../../src/coaching/normalizer.js';
import { profile, goal, start, timestamp, state, history } from './fixtures.js';

/**
 * Generate the same baseline plan unless a scenario supplies an explicit override, making changes
 * attributable to the input under test.
 */
const plan = overrides => generatePlan({profile, goal, state: state(), startDate: start,
    generatedAt: timestamp, ...overrides});

describe('goal-specific deterministic planning', () => {
    test('one very short ride does not shrink the plan below the no-history starting volume', () => {
        const ride = normalizeActivity({id: 'tiny', start: `${addDays(start, -1)}T08:00:00Z`,
            duration: 33, normalizedPower: 90, averagePower: 90}, profile);
        const tiny = plan({state: state(profile, [ride])});
        const empty = plan({state: state(profile, [])});
        expect(tiny.workouts.length).toBeGreaterThan(0);
        expect(tiny.initialLimits.minutes).toBe(empty.initialLimits.minutes);
        expect(() => validatePlan(tiny, profile)).not.toThrow();
    });
    test.each(Object.keys(GOALS))('builds safe dated %s plans for realistic availability', type => {
        const p = plan({goal: {...goal, type}});
        expect(p).toEqual(plan({goal: {...goal, type}}));
        expect(p.workouts.length).toBeGreaterThan(0);
        expect(p.phases.some(p => p.type === 'base')).toBe(true);
        expect(p.phases.some(p => p.type === 'build')).toBe(true);
        expect(p.phases.some(p => p.type === 'recovery')).toBe(true);
        expect(p.phases.at(-1).type).toBe('event');
        expect(p.phases.at(-2).type).toBe('taper');
        expect(() => validatePlan(p, profile)).not.toThrow();
        // Taper research (Bosquet 2007): cut volume, keep intensity; arrive from a training week, not a deload.
        const taper = p.weeks.findIndex(w => w.phaseType === 'taper');
        expect(p.weeks[taper - 1].phaseType).not.toBe('recovery');
        expect(p.workouts.some(w => w.weekId === p.weeks[taper].id && FAMILIES[w.family].hard)).toBe(true);
        for(const workout of p.workouts) {
            expect(workout.duration / 60).toBeLessThanOrEqual(profile.maxSessionMinutes[
                new Date(workout.date).getUTCDay()]);
            expect(workout.description).toMatch(/supports/);
            expect(workout.date < goal.date).toBe(true);
        }
    });
    test('demands differ by goal and known gaps affect priority without fabricating unknowns', () => {
        expect(modelGoalDemand({...goal, type: 'sprint'}).capabilities.sprint)
            .toBeGreaterThan(modelGoalDemand(goal).capabilities.sprint);
        const gaps = analyzeGaps(state(), modelGoalDemand({...goal, targetFTP: 300}), {...goal, targetFTP: 300});
        expect(gaps.gaps.threshold.value).toBeCloseTo(1 - 250 / 300);
        const hourGoal = {...goal, targetPower: 300, expectedDurationMinutes: 60};
        const powerTarget = analyzeGaps(state(), modelGoalDemand(hourGoal), hourGoal);
        expect(powerTarget.gaps.threshold.value).toBeCloseTo(1 - 250 / 300);
        const longGoal = {...goal, targetPower: 300, expectedDurationMinutes: 360};
        expect(analyzeGaps(state(), modelGoalDemand(longGoal), longGoal).gaps.threshold.value).toBeNull();
        expect(gaps.gaps.sprint.value).toBeNull();
    });
    test('goal registry is extensible', () => {
        const p = plan({goal: {...goal, type: 'custom'}, registry: {...GOALS, custom: [1, 2, 3, 4, 5]}});
        expect(p.demand.capabilities.durability).toBeCloseTo(7 / 19);
    });
    test('hard sessions rotate between the goal\'s top demands instead of repeating one stimulus', () => {
        const p = plan({goal: {...goal, type: 'ftp_improvement'}});
        const hard = new Set(p.workouts.filter(w => FAMILIES[w.family].hard).map(w => w.family));
        expect(hard.has('threshold')).toBe(true);
        expect(hard.has('aerobic')).toBe(true);
    });
    test('short lead time does not compress demanding build work', () => {
        const p = plan({goal: {...goal, date: addDays(start, 10)}});
        expect(p.phases.every(p => ['preparation', 'taper', 'event'].includes(p.type))).toBe(true);
        expect(p.workouts.every(w => !FAMILIES[w.family].hard)).toBe(true);
        expect(p.validationWarnings.join(' ')).toMatch(/Short lead/);
    });
    test('duration-only and absent history remain useful but more conservative', () => {
        const p = plan({state: state(profile, [])});
        expect(p.weeks[0].targetMinutes).toBeLessThanOrEqual(90);
        expect(p.workouts.every(w => !FAMILIES[w.family].hard)).toBe(true);
        expect(p.weeks.every(w => w.rampLimit === 0.025)).toBe(true);
        expect(p.phases[0].type).toBe('assessment');
    });
    test('intensity thresholds without a recent measurement date receive a recalibration warning', () => {
        const undated = plan();
        expect(undated.validationWarnings.join(' ')).toMatch(/FTP measurement date is not recorded/);

        const oldDate = addDays(start, -91);
        const stale = plan({profile: {...profile, ftpTestDate: oldDate}});
        expect(stale.validationWarnings.join(' ')).toMatch(/over 90 days old/);
        expect(() => plan({profile: {...profile, ftpTestDate: addDays(start, 1)}}))
            .toThrow(/cannot be after the plan start date/);
    });
    test('planned progression levels reflect successfully completed sessions, not scheduled session counts', () => {
        const athleteState = state();
        athleteState.successfulSessionsByFamily = {threshold: 3};
        const p = plan({goal: {...goal, type: 'ftp_improvement'}, state: athleteState});
        const thresholdSessions = p.workouts.filter(w => w.family === 'threshold');
        expect(thresholdSessions.length).toBeGreaterThan(0);
        expect(thresholdSessions.every(w => w.progressionLevel === 2)).toBe(true);

        const noSuccesses = plan({goal: {...goal, type: 'ftp_improvement'}});
        expect(noSuccesses.workouts.filter(w => w.family === 'threshold')
            .every(w => w.progressionLevel === 1)).toBe(true);
    });
    test('initial power load is bounded by the actual recent and baseline power load', () => {
        const rides = Array.from({length: 14}, (_, i) => normalizeActivity({
            id: `easy-${i}`, start: `${addDays(start, -i * 2)}T09:00:00Z`, duration: 3600,
            normalizedPower: 75, averageHeartRate: 100, rpe: 2,
        }, profile));
        const s = state(profile, rides);
        const p = plan({state: s});
        expect(p.weeks[0].scheduledLoad).toBeLessThanOrEqual(s.weeklyLoad);
        expect(p.weeks[0].scheduledLoad).toBeLessThanOrEqual(14 * 9 / 4);
    });
    test('a novice single-day cycling schedule is capped against recent session duration', () => {
        const athlete = {...profile, availableDays: [6], longRideDay: 6,
            maxSessionMinutes: {6: 240}, typicalWeeklyHours: 8, maxWeeklyHours: 8};
        const p = plan({profile: athlete, state: state(athlete),
            goal: {...goal, date: addDays(start, 91)}});
        expect(p.workouts.length).toBeGreaterThan(0);
        expect(p.workouts[0].duration / 60).toBeLessThanOrEqual(75);
        expect(() => validatePlan(p, athlete)).not.toThrow();
    });
    test('planned recovery returns to a bounded prior envelope rather than shrinking indefinitely', () => {
        const p = plan({goal: {...goal, date: addDays(start, 366)}});
        const beforeTaper = p.weeks.filter(w => w.phaseType !== 'taper').at(-1);
        expect(beforeTaper.scheduledMinutes).toBeGreaterThanOrEqual(p.weeks[0].scheduledMinutes);
    });
    test('a long interruption stages the return to training and keeps the stages after the first ride back', () => {
        const p = plan();
        const returnDate = addDays(start, 35);
        const adapted = adaptPlan({plan: p, profile, state: state(profile, history(), returnDate), trigger: 'missed',
            date: returnDate, timestamp, workoutId: p.workouts[0].id});
        expect(adapted.adaptations.at(-1).observations.returnToTraining).toEqual({days: 35, resumedOn: returnDate});
        const upcoming = (candidate, from, week) => sum(candidate.workouts
            .filter(w => w.weekId === week.id && w.date >= from).map(w => w.duration / 60));
        const returnWeek = adapted.weeks.find(w => w.endDate >= returnDate);
        expect(upcoming(adapted, returnDate, returnWeek)).toBeGreaterThan(0);
        expect(upcoming(adapted, returnDate, returnWeek)).toBeLessThanOrEqual(returnWeek.plannedMinutes * 0.33 + 0.01);
        expect(adapted.workouts.some(w => w.date >= returnDate && w.date < addDays(returnDate, 23) &&
            FAMILIES[w.family].hard)).toBe(false);
        expect(() => validatePlan(adapted, profile)).not.toThrow();

        const first = adapted.workouts.find(w => w.date >= returnDate && w.status === 'scheduled');
        const ride = normalizeActivity({id: 'return-ride', start: `${first.date}T09:00:00Z`, duration: first.duration,
            normalizedPower: 150, averageHeartRate: 125, rpe: 3}, profile);
        const resumed = adaptPlan({plan: adapted, profile, state: state(profile, [...history(), ride], first.date),
            trigger: 'completed', date: first.date, timestamp, workoutId: first.id, activity: ride,
            match: {confidence: 1, quality: 1}});
        expect(resumed.adaptations.at(-1).observations.returnToTraining.resumedOn).toBe(first.date);
        const week = resumed.weeks.find(w => w.endDate >= first.date);
        expect(upcoming(resumed, addDays(first.date, 1), week)).toBeLessThanOrEqual(week.plannedMinutes * 0.33 + 0.01);
        expect(resumed.workouts.some(w => w.date > first.date && w.date < addDays(first.date, 23) &&
            FAMILIES[w.family].hard)).toBe(false);
    });
    test('a plan started without recent history is not treated as an interruption on its first day', () => {
        const p = plan({state: state(profile, [])});
        const adapted = adaptPlan({plan: p, profile, state: state(profile, []), trigger: 'feedback',
            date: start, timestamp});
        expect(adapted.adaptations.at(-1).observations.returnToTraining).toBeNull();
    });
    test('generation warnings survive adaptation and an upgraded history prompts regeneration', () => {
        const thin = state(profile, history().slice(0, 3));
        const p = plan({profile: {...profile, ftpTestDate: null}, state: thin});
        expect(p.dataSufficiency).not.toBe('supported');
        expect(p.validationWarnings.join(' ')).toMatch(/FTP measurement date is not recorded/);
        const adapted = adaptPlan({plan: p, profile: {...profile, ftpTestDate: null}, state: state(),
            trigger: 'feedback', date: start, timestamp});
        expect(adapted.validationWarnings.join(' ')).toMatch(/FTP measurement date is not recorded/);
        expect(adapted.validationWarnings.join(' ')).toMatch(/generate a new plan/);
        expect(adapted.workouts.filter(w => FAMILIES[w.family].hard)).toHaveLength(0);
    });
    test('no session fits: explain rather than silently overbook', () => {
        const p = plan({profile: {...profile, availableDays: [2], maxSessionMinutes: {2: 5}, longRideDay: 2}});
        expect(p.workouts).toHaveLength(0);
        expect(p.validationWarnings.join(' ')).toMatch(/No safe session/);
    });
    test('rejects invalid dates, impossible profiles and unsafe modifications', () => {
        expect(() => plan({goal: {...goal, date: start}})).toThrow();
        expect(() => plan({goal: {...goal, date: '2026-02-30'}})).toThrow();
        expect(() => plan({profile: {...profile, maxWeeklyHours: 1}})).toThrow();
        const p = plan();
        p.workouts[0].duration = 99999;
        expect(() => validatePlan(p, profile)).toThrow(/Unsafe/);
    });
    test('structured steps and exports preserve exact duration and relative FTP targets', () => {
        const w = progressWorkout({id: 'w', date: start, minutes: 45, family: 'threshold',
            level: 4, phaseId: 'p', weekId: 'w', phaseType: 'build', profile});
        expect(sum(w.steps.map(s => s.duration))).toBe(2700);
        expect(toAppWorkout(w).coachingWorkoutId).toBe(w.id);
        expect(exportZwo({...w, title: '<x>'})).toContain('&lt;x&gt;');
        expect(toAppWorkout(w).intervals).toHaveLength(w.steps.length);
        expect(toAppWorkout(w).meta.duration).toBe(w.duration);
        expect(toAppWorkout(w).intervals.every(i => i.duration === i.steps[0].duration)).toBe(true);
        expect(toAppWorkout(w).meta.sportType).toBe('bike');
        const run = progressWorkout({id: 'r', date: start, minutes: 30, family: 'endurance',
            level: 1, phaseId: 'p', weekId: 'w', phaseType: 'base',
            profile: {...profile, sport: 'running', thresholdPace: 300}});
        expect(run.sport).toBe('running');
        expect(toAppWorkout(run).meta.sportType).toBe('run');
    });
    test('interval load forecasts equal normalized-power load from ideal execution, not a lower squared-power proxy', () => {
        const steps = [{duration: 300, power: 0.5}, {duration: 300, power: 1.2}, {duration: 300, power: 0.5}];
        const actual = normalizeActivity({id: 'ideal', start: `${start}T10:00:00Z`, duration: 900,
            streams: {power: steps.flatMap(s => Array(s.duration).fill(s.power * profile.ftp))}}, profile);
        const squaredPowerProxy = sum(steps.map(s => s.duration / 3600 * s.power ** 2 * 100));
        expect(stepLoad(steps)).toBeCloseTo(actual.loadMetrics.power.value, 8);
        expect(stepLoad(steps)).toBeGreaterThan(squaredPowerProxy);
    });
    test('availability/lead-time matrix preserves volume and load ramp bounds', () => {
        for(const days of [[1], [1, 2], [0, 1, 2, 3, 4, 5, 6]]) {
            for(const lead of [1, 8, 20, 28, 60, 180, 366]) {
                const athlete = {...profile, availableDays: days,
                    longRideDay: days.at(-1), maxSessionMinutes: Object.fromEntries(days.map(d => [d, 45]))};
                const p = plan({profile: athlete, state: state(athlete), goal: {...goal, date: addDays(start, lead)}});
                expect(() => validatePlan(p, athlete)).not.toThrow();
                for(let i = 1; i < p.weeks.length; i++) {
                    const recent = p.weeks.slice(Math.max(0, i - 4), i);
                    expect(p.weeks[i].scheduledMinutes).toBeLessThanOrEqual(Math.max(...recent.map(w => w.scheduledMinutes)) * 1.05 + 0.01);
                    expect(p.weeks[i].scheduledLoad).toBeLessThanOrEqual(Math.max(...recent.map(w => w.scheduledLoad)) * 1.05 + 0.06);
                }
            }
        }
    });
});

describe('progressive taper, intensity distribution and base quality', () => {
    test('taper weeks deepen progressively (Bosquet 2007)', () => {
        const phases = periodise(start, goal, state(), analyzeGaps(state(), modelGoalDemand(goal), goal));
        const taperWeeks = weeklyTargets(start, goal, state(), profile, phases)
            .filter(w => w.phaseType === 'taper');
        expect(taperWeeks.length).toBeGreaterThan(1);
        const n = taperWeeks.length;
        taperWeeks.forEach((w, i) => expect(w.taperFactor).toBeCloseTo(0.55 ** ((i + 1) / n), 6));
        for(let i = 1; i < taperWeeks.length; i++) {
            expect(taperWeeks[i].taperFactor).toBeLessThan(taperWeeks[i - 1].taperFactor);
        }
    });

    test('target intensity distribution progresses from base to peak (Filipas 2022)', () => {
        const config = state().config;
        expect(targetDistribution(0, 'base', config)).toEqual({easy: 0.8, moderate: 0.15, hard: 0.05});
        expect(targetDistribution(1, 'base', config)).toEqual({easy: 0.86, moderate: 0.06, hard: 0.08});
        // Recovery and taper weeks keep the base shares.
        expect(targetDistribution(1, 'recovery', config)).toEqual({easy: 0.8, moderate: 0.15, hard: 0.05});
        const phases = periodise(start, goal, state(), analyzeGaps(state(), modelGoalDemand(goal), goal));
        const weeks = weeklyTargets(start, goal, state(), profile, phases);
        const training = weeks.filter(w => !['recovery', 'taper'].includes(w.phaseType));
        expect(training[0].targetIntensityDistribution.easy).toBeCloseTo(0.8, 5);
        // generatePlan overwrites targets with actuals, so the progression is checked on weeklyTargets
        // directly: the last training week sits near the peak shares.
        const last = training.at(-1);
        expect(last.targetIntensityDistribution.easy).toBeGreaterThan(0.84);
        expect(last.targetIntensityDistribution.hard).toBeGreaterThan(training[0].targetIntensityDistribution.hard);
        const recovery = weeks.find(w => w.phaseType === 'recovery');
        expect(recovery.targetIntensityDistribution).toEqual({easy: 0.8, moderate: 0.15, hard: 0.05});
    });

    test('time-crunched advanced athletes keep at most one modest hard session per base week', () => {
        const crunched = {...profile, typicalWeeklyHours: 4, maxWeeklyHours: 5,
            maxSessionMinutes: {0: 60, 2: 60, 4: 60, 6: 120}};
        const longGoal = {...goal, date: addDays(start, 182)};
        const p = plan({profile: crunched, state: state(crunched), goal: longGoal});
        const baseDates = new Set(p.phases.filter(ph => ph.type === 'base')
            .flatMap(ph => Array.from({length: daysBetween(ph.startDate, ph.endDate) + 1},
                (_, i) => addDays(ph.startDate, i))));
        expect(baseDates.size).toBeGreaterThan(7);
        const hardOnBaseDays = p.workouts.filter(w => baseDates.has(w.date) && FAMILIES[w.family].hard);
        expect(hardOnBaseDays.length).toBeGreaterThan(0);
        // At most one per week: the base-quality allowance is a weekly cap.
        const perWeek = {};
        for(const w of hardOnBaseDays) perWeek[w.weekId] = (perWeek[w.weekId] ?? 0) + 1;
        expect(Object.values(perWeek).every(n => n <= 1)).toBe(true);
        expect(() => validatePlan(p, crunched)).not.toThrow();
        // Roomier athletes and beginners keep easy-only base days.
        const roomy = plan({goal: longGoal});
        expect(roomy.workouts.filter(w => baseDates.has(w.date) && FAMILIES[w.family].hard)).toHaveLength(0);
        const beginner = {...crunched, experience: 'beginner'};
        const beginnerPlan = plan({profile: beginner, state: state(beginner), goal: longGoal});
        expect(beginnerPlan.workouts.filter(w => baseDates.has(w.date) && FAMILIES[w.family].hard))
            .toHaveLength(0);
    });
});

describe('matching and future-only adaptation', () => {
    test('duration alone does not auto-match; explicit identity is deterministic', () => {
        const p = plan(), w = p.workouts[0];
        const a = normalizeActivity({id: 'a', start: `${w.date}T10:00:00Z`, duration: w.duration}, profile);
        expect(matchWorkout(a, p.workouts).workoutId).toBeNull();
        expect(matchWorkout(a, p.workouts, w.id).workoutId).toBe(w.id);
        expect(matchWorkout({...a, sport: 'running'}, p.workouts, w.id).workoutId).toBeNull();
        expect(matchWorkout({...a, intensityFactor: 1.5}, p.workouts).workoutId).toBeNull();
    });
    test('a recorded power stream can prove hard intervals; skipped intervals cannot', () => {
        const p = plan();
        const w = p.workouts.find(x => FAMILIES[x.family].hard);
        /**
         * Build one-second power evidence for every prescribed step, with a supplied watts function
         * able to simulate following or skipping the hard work.
         */
        const ride = (id, watts) => normalizeActivity({id, start: `${w.date}T10:00:00Z`, duration: w.duration,
            ftp: profile.ftp, streams: {power: w.steps.flatMap(s => Array(s.duration).fill(watts(s)))}}, profile);
        const followed = ride('followed', s => Math.round(s.power * profile.ftp));
        const skipped = ride('skipped', s => Math.round(Math.min(s.power, 0.65) * profile.ftp));
        expect(matchWorkout(followed, p.workouts, w.id).progressionEligible).toBe(true);
        expect(matchWorkout(skipped, p.workouts, w.id).progressionEligible).toBe(false);
        expect(matchWorkout(skipped, p.workouts, w.id).reason).toMatch(/not proven/);
    });
    test.each(['missed', 'failed', 'recovery'])('%s reduces future training and preserves frozen dates', trigger => {
        const p = plan();
        const workout = p.workouts[0];
        const adapted = adaptPlan({plan: p, profile, state: state(), trigger, date: workout.date,
            timestamp, workoutId: trigger === 'recovery' ? null : workout.id});
        expect(adapted.revision).toBe(2);
        expect(p.revision).toBe(1);
        expect(adapted.adaptations[0].loadChange).toBeLessThan(0);
        const frozen = w => trigger === 'recovery' ? w.date < workout.date : w.date <= workout.date;
        expect(adapted.workouts.filter(frozen).map(w => w.steps))
            .toEqual(p.workouts.filter(frozen).map(w => w.steps));
        if(trigger === 'recovery') {
            expect(adapted.workouts.find(w => w.id === workout.id).duration)
                .toBeLessThan(workout.duration);
        }
        expect(adapted.workouts.every(w => p.workouts.some(old => old.id === w.id && old.date === w.date))).toBe(true);
        expect(() => validatePlan(adapted, profile)).not.toThrow();
    });
    test('a short-term reduction stays inside the adaptation window and is held until it ends', () => {
        const p = plan({goal: {...goal, date: addDays(start, 182)}});
        const first = p.workouts[0];
        const windowEnd = addDays(first.date, 7);
        const reduced = adaptPlan({plan: p, profile, state: state(), trigger: 'recovery',
            date: first.date, timestamp});
        const later = w => w.date > windowEnd;
        const before = p.workouts.filter(later), after = reduced.workouts.filter(later);
        const dose = list => list.map(w => `${w.id}:${w.family}:${w.duration}:${JSON.stringify(w.steps)}`);
        // Sessions beyond the window keep their exact planned dose; reductions must not cascade via the ramp cap.
        expect(dose(after)).toEqual(dose(before));
        expect(after.some(w => w.original)).toBe(false);
        const windowed = reduced.workouts.filter(w => w.original);
        expect(windowed.length).toBeGreaterThan(0);
        expect(windowed.every(w => w.original.until === windowEnd && w.date <= windowEnd)).toBe(true);
        expect(() => validatePlan(reduced, profile)).not.toThrow();
        // Later, less cautious events inside the window must not undo the requested easier sessions.
        const pending = w => w.date > first.date && w.date <= windowEnd && w.status === 'scheduled';
        for(const [trigger, workoutId] of [['feedback', null], ['missed', reduced.workouts.find(w => w.date > first.date).id]]) {
            const when = reduced.workouts.find(w => w.id === workoutId)?.date ?? first.date;
            const next = adaptPlan({plan: reduced, profile, state: state(), trigger, date: when, workoutId, timestamp});
            const held = w => w.date > when && pending(w);
            expect(dose(next.workouts.filter(held))).toEqual(dose(reduced.workouts.filter(held)));
            const beyond = w => w.date > addDays(when, 7);
            expect(dose(next.workouts.filter(beyond))).toEqual(dose(p.workouts.filter(beyond)));
            expect(() => validatePlan(next, profile)).not.toThrow();
        }
        // Plans reduced before windows were recorded are restored to their planned dose.
        const legacy = JSON.parse(JSON.stringify(reduced));
        legacy.workouts.forEach(w => { if(w.original) { delete w.original.until; delete w.original.factor; delete w.original.easy; } });
        const restoredPlan = adaptPlan({plan: legacy, profile, state: state(), trigger: 'feedback',
            date: first.date, timestamp});
        const future = w => w.date > first.date;
        expect(dose(restoredPlan.workouts.filter(future))).toEqual(dose(p.workouts.filter(future)));
        expect(restoredPlan.workouts.some(w => w.adaptationNotes.some(n => n.startsWith('Restored')))).toBe(true);
        expect(restoredPlan.workouts.some(w => w.original)).toBe(false);
        expect(() => validatePlan(restoredPlan, profile)).not.toThrow();
    });
    test('a stricter event inside an active reduction window can tighten it', () => {
        const p = plan({goal: {...goal, date: addDays(start, 182)}});
        const first = p.workouts[0];
        const missed = adaptPlan({plan: p, profile, state: state(), trigger: 'missed',
            date: first.date, workoutId: first.id, timestamp});
        const easier = adaptPlan({plan: missed, profile, state: state(), trigger: 'recovery',
            date: first.date, timestamp});
        const inWindow = easier.workouts.filter(w => w.date > first.date && w.date <= addDays(first.date, 7));
        expect(inWindow.length).toBeGreaterThan(0);
        expect(inWindow.every(w => w.family === 'recovery' && w.original.easy)).toBe(true);
        expect(() => validatePlan(easier, profile)).not.toThrow();
    });
    test('missed or failed sessions shorten nearby sessions without converting them to recovery', () => {
        const p = plan({goal: {...goal, date: addDays(start, 182)}});
        const workout = p.workouts[0];
        for(const trigger of ['missed', 'failed']) {
            const adapted = adaptPlan({plan: p, profile, state: state(), trigger, date: workout.date,
                workoutId: workout.id, timestamp});
            const structure = list => list.filter(w => w.date > workout.date && w.family !== 'recovery')
                .map(w => `${w.id}:${w.family}`);
            expect(structure(adapted.workouts)).toEqual(structure(p.workouts));
        }
    });
    test('long unplanned activity reduces the remaining budget without adding catch-up sessions', () => {
        const p = plan(), workout = p.workouts[0];
        const activity = normalizeActivity({id: 'long', start: `${workout.date}T10:00:00Z`,
            duration: 18000, normalizedPower: 230, rpe: 9}, profile);
        const adapted = adaptPlan({plan: p, profile, state: state(), trigger: 'unplanned',
            date: workout.date, activity, timestamp});
        expect(adapted.adaptations[0].loadChange).toBeLessThan(0);
        expect(adapted.workouts.length).toBeLessThanOrEqual(p.workouts.length);
    });
    /**
     * Resolve a sample workout through the real adaptation function with explicit
     * matching/progression evidence, so later scenarios can test preserved history and remaining
     * budgets.
     */
    const complete = (p, w, progressionEligible = false, s = state()) => adaptPlan({plan: p, profile, state: s,
        trigger: 'completed', date: w.date, timestamp, workoutId: w.id,
        activity: normalizeActivity({id: `done-${w.id}`, start: `${w.date}T10:00:00Z`, duration: w.duration,
            normalizedPower: Math.round(w.targetIntensity * profile.ftp), rpe: 5}, profile),
        match: {workoutId: w.id, confidence: 1, quality: 1, progressionEligible}});
    test('a completed ride stays valid history when earlier rides are marked missed afterwards', () => {
        const long = plan().workouts.find(w => w.date === '2026-01-10');
        let next = complete(plan(), long);
        // Overdue sessions are resolved in date order after a sync, as CoachingService.advance does.
        for(const day of ['2026-01-01', '2026-01-03']) {
            next = adaptPlan({plan: next, profile, state: state(), trigger: 'missed', date: day, timestamp,
                workoutId: next.workouts.find(w => w.date === day).id});
        }
        expect(next.workouts.find(w => w.id === long.id)).toMatchObject({status: 'completed', duration: long.duration});
        expect(() => validatePlan(next, profile)).not.toThrow();
    });
    test('overdue sessions awaiting an outcome use the weekly budget before progression', () => {
        const p = plan();
        p.progressionBaseline = Object.fromEntries(Object.keys(FAMILIES).map(family => [family, 20]));
        const next = complete(p, p.workouts.find(w => w.date === '2026-02-14'), true);
        expect(next.workouts.find(w => w.date === '2026-02-12').status).toBe('scheduled');
        expect(() => validatePlan(next, profile)).not.toThrow();
    });
    test('cycling plans stored without a longest-session reference keep their planned rides', () => {
        const longer = Array.from({length: 42}, (_, i) => normalizeActivity({id: `long-${i}`,
            start: `${addDays(start, -2 * i)}T09:00:00Z`, duration: i % 7 === 0 ? 7200 : 3600,
            normalizedPower: 165, averageHeartRate: 130, rpe: 4}, profile));
        const s = state(profile, longer);
        const p = plan({state: s});
        delete p.initialLimits.longestSessionMinutes;
        delete p.initialLimits.longestSessionDate;
        const first = p.workouts.filter(w => w.weekId === p.weeks[0].id).sort((a, b) => b.duration - a.duration)[0];
        const {cyclingInitialSessionMinutes, cyclingSessionSpikeLimit} = p.coachingConfig;
        // Longer than the cap the generic no-history fallback would impose.
        expect(first.duration / 60).toBeGreaterThan(cyclingInitialSessionMinutes * cyclingSessionSpikeLimit);
        const next = complete(p, first, false, s);
        const later = list => list.filter(w => w.date > first.date).map(w => `${w.id}:${w.duration}`);
        expect(later(next.workouts)).toEqual(later(p.workouts));
    });
    test('rejects future or already resolved workouts and completion without evidence', () => {
        const p = plan();
        expect(() => adaptPlan({plan: p, profile, state: state(), trigger: 'completed',
            date: p.workouts[0].date, workoutId: p.workouts[0].id, timestamp})).toThrow();
        expect(() => adaptPlan({plan: p, profile, state: state(), trigger: 'missed',
            date: start, workoutId: p.workouts.at(-1).id, timestamp})).toThrow();
    });
});

describe('chronic-load ramp ceiling and form-gated planning', () => {
    /**
     * An athlete whose last four weeks were far heavier than everything before them: the recent
     * spike sets the percentage-ramp reference, but the chronic load (42-day daily average) has
     * not caught up with the fatigue it created, so the absolute ceiling must cap the plan.
     */
    const spikedState = () => {
        const athlete = {...profile, availableDays: [0, 1, 2, 3, 4, 5, 6],
            maxSessionMinutes: {0: 300, 1: 300, 2: 300, 3: 300, 4: 300, 5: 300, 6: 300},
            typicalWeeklyHours: 25, maxWeeklyHours: 30};
        const easy = Array.from({length: 28}, (_, i) => normalizeActivity({
            id: `easy-${i}`, start: `${addDays(start, -(56 - i))}T09:00:00Z`, duration: 1800,
            normalizedPower: 115, averagePower: 110, averageHeartRate: 110, rpe: 3}, athlete));
        const heavy = Array.from({length: 28}, (_, i) => normalizeActivity({
            id: `heavy-${i}`, start: `${addDays(start, -(28 - i))}T09:00:00Z`, duration: 14400,
            normalizedPower: 162, averagePower: 160, averageHeartRate: 140, rpe: 5}, athlete));
        return {athlete, snapshot: state(athlete, [...easy, ...heavy])};
    };

    test('a large absolute weekly jump is blocked by the projected chronic-load ceiling', () => {
        const {athlete, snapshot} = spikedState();
        const phases = periodise(start, goal, snapshot, analyzeGaps(snapshot, modelGoalDemand(goal), goal));
        const weeks = weeklyTargets(start, goal, snapshot, athlete, phases);
        const uncapped = weeklyTargets(start, goal,
            {...snapshot, config: {...snapshot.config, maxChronicRampPerWeek: 10000}}, athlete, phases);
        // The percentage ramp alone would keep planning at the spiked week's load; the projected
        // chronic ceiling cuts the first weeks down to what fitness can absorb.
        expect(weeks[0].targetLoad).toBeLessThan(uncapped[0].targetLoad);
        expect(weeks[0].targetLoad).toBe(weeks[0].chronicLoadCap);
        // The ceiling is the weekly load that raises the projected chronic load by at most
        // 8 points per day: seven daily loads of chronic + 8 / (1 - weekly decay).
        const decay = Math.exp(-7 / snapshot.config.chronicDays);
        expect(weeks[0].targetLoad).toBeCloseTo(
            round(7 * (snapshot.chronicLoad + snapshot.config.maxChronicRampPerWeek / (1 - decay))), 6);
        // Projecting forward from the snapshot, no planned week may raise the chronic load faster.
        let chronic = snapshot.chronicLoad;
        for(const week of weeks) {
            expect(week.targetLoad).toBeLessThanOrEqual(
                7 * (chronic + snapshot.config.maxChronicRampPerWeek / (1 - decay)) + 0.01);
            chronic = chronic * decay + (week.targetLoad / 7) * (1 - decay);
        }
        expect(weeks[0].rationale).toMatch(/projected chronic load/);
    });

    test('the chronic-load ceiling keeps the whole generated plan valid', () => {
        const {athlete, snapshot} = spikedState();
        const p = generatePlan({profile: athlete, goal: {...goal, date: addDays(start, 91)},
            state: snapshot, startDate: start, generatedAt: timestamp});
        expect(() => validatePlan(p, athlete)).not.toThrow();
        expect(p.weeks.every(w => Number.isFinite(w.chronicLoadCap))).toBe(true);
    });

    test('without history there is no chronic load to project, so only the percentage ramp applies', () => {
        const empty = state(profile, []);
        expect(empty.chronicLoad).toBeNull();
        const phases = periodise(start, goal, empty, analyzeGaps(empty, modelGoalDemand(goal), goal));
        const weeks = weeklyTargets(start, goal, empty, profile, phases);
        expect(weeks.every(w => w.chronicLoadCap == null)).toBe(true);
        expect(weeks.every(w => !w.rationale.includes('projected chronic load'))).toBe(true);
    });

    test('deep negative form suppresses the weekly ramp through the conservative low-data path', () => {
        const fixture = state();
        // The fixture's own form balance is slightly negative, which must not gate anything.
        expect(fixture.formBalance).toBeGreaterThan(-15);
        const phases = periodise(start, goal, fixture, analyzeGaps(fixture, modelGoalDemand(goal), goal));
        // The snapshot's form balance is the planner input under test.
        const weeksFor = formBalance => weeklyTargets(start, goal, {...fixture, formBalance}, profile, phases);
        const slightlyNegative = weeksFor(fixture.formBalance);
        expect(slightlyNegative.every(w => w.rampLimit === 0.05 && w.formGatedRamp === false)).toBe(true);
        // Exactly at the threshold the gate stays open, matching the strict below -15 semantics.
        const atThreshold = weeksFor(-15);
        expect(atThreshold.every(w => w.rampLimit === 0.05 && w.formGatedRamp === false)).toBe(true);
        const justBelow = weeksFor(-15.01);
        expect(justBelow.every(w => w.rampLimit === 0.025 && w.formGatedRamp === true)).toBe(true);
        expect(justBelow[0].rationale).toMatch(/Form balance is deeply negative/);
        expect(justBelow[0].rationale).toMatch(/held to the conservative 3% ramp/);
    });
});

describe('form-gated adaptation', () => {
    const hardSessions = p => p.workouts.filter(w => FAMILIES[w.family].hard)
        .sort((a, b) => a.date.localeCompare(b.date));
    test('deeply negative form eases the next hard session to easy aerobic work only', () => {
        const p = plan();
        const hard = hardSessions(p);
        expect(hard.length).toBeGreaterThan(1);
        const adapted = adaptPlan({plan: p, profile, state: {...state(), formBalance: -25.01},
            trigger: 'feedback', date: start, timestamp});
        const eased = adapted.workouts.find(w => w.id === hard[0].id);
        expect(eased.family).toBe('endurance');
        expect(eased.adaptationNotes.join(' ')).toMatch(/Form balance is deeply negative/);
        expect(adapted.adaptations[0].observations.formBalance).toBe(-25.01);
        // Only the next hard session is eased; later hard sessions keep their planned family.
        expect(adapted.workouts.find(w => w.id === hard[1].id).family).toBe(hard[1].family);
        expect(() => validatePlan(adapted, profile)).not.toThrow();
    });
    test('mildly negative and exactly-threshold form leave hard sessions intact', () => {
        const p = plan();
        const hard = hardSessions(p);
        for(const formBalance of [-10, -25]) {
            const adapted = adaptPlan({plan: p, profile, state: {...state(), formBalance},
                trigger: 'feedback', date: start, timestamp});
            expect(adapted.workouts.find(w => w.id === hard[0].id).family).toBe(hard[0].family);
            expect(adapted.workouts.some(w => w.formEased)).toBe(false);
        }
    });
    test('an eased session stays easy while form stays deep and returns once form recovers', () => {
        const p = plan();
        const hard = hardSessions(p);
        const deep = {...state(), formBalance: -30};
        const first = adaptPlan({plan: p, profile, state: deep, trigger: 'feedback',
            date: start, timestamp});
        expect(first.workouts.find(w => w.id === hard[0].id).family).toBe('endurance');
        // A second review while form is still deep keeps the earlier ease and eases the next one.
        const second = adaptPlan({plan: first, profile, state: {...deep, formBalance: -30},
            trigger: 'feedback', date: start, timestamp});
        expect(second.workouts.find(w => w.id === hard[0].id).family).toBe('endurance');
        expect(second.workouts.find(w => w.id === hard[1].id).family).toBe('endurance');
        expect(() => validatePlan(second, profile)).not.toThrow();
        // Recovered form restores both sessions to their planned families.
        const recovered = adaptPlan({plan: second, profile, state: {...deep, formBalance: -10},
            trigger: 'feedback', date: start, timestamp});
        expect(recovered.workouts.find(w => w.id === hard[0].id).family).toBe(hard[0].family);
        expect(recovered.workouts.find(w => w.id === hard[1].id).family).toBe(hard[1].family);
        expect(recovered.workouts.some(w => w.formEased)).toBe(false);
        expect(() => validatePlan(recovered, profile)).not.toThrow();
    });
});
