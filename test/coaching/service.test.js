/**
 * Checks the full local Coach cycle: configure, import, estimate, plan, record, adapt and reload.
 * The service uses isolated memory storage and a controllable clock. Scenarios protect stable
 * identities, feedback, saved revisions and explicit failures; repeated inputs must not create
 * duplicate history or extra adaptations.
 */

import { CoachingService } from '../../src/coaching/service.js';
import { addDays, VERSION } from '../../src/coaching/domain.js';
import { validatePlan } from '../../src/coaching/planner.js';
import { profile, goal, start, timestamp, history, memoryStorage } from './fixtures.js';

/**
 * Create and populate a fresh local service, then generate a plan at a fixed date. setDate moves
 * only the injected test clock so overdue-session behavior can be tested without waiting.
 */
async function setup() {
    const storage = memoryStorage();
    let now = timestamp;
    const clock = () => now;
    const service = new CoachingService(storage, clock);
    await service.configure(profile, goal);
    await service.importActivities(history().map(a => a.original));
    await service.generate(start);
    return {service, storage, clock, setDate: day => { now = `${day}T20:00:00Z`; }};
}

describe('persistent coaching loop', () => {
    test('deletes only Too Many Watts rides persistently without rewriting plan decisions', async () => {
        const {service, storage, clock} = await setup();
        await service.recordRide({id: 'app-ride', source: 'too-many-watts', start: timestamp, duration: 60});
        await service.importActivities([{id: 'external', source: 'intervals', start: timestamp, duration: 60}]);
        const plan = JSON.parse(JSON.stringify(service.data.plan));
        await expect(service.deleteRide('external')).rejects.toThrow('Only Too Many Watts');
        await expect(service.deleteRide('missing')).rejects.toThrow('not found');
        await service.deleteRide('app-ride');
        expect(service.data.plan).toEqual(plan);
        expect(new CoachingService(storage, clock).data.activities.some(item => item.id === 'app-ride')).toBe(false);
        expect(service.data.activities.some(item => item.id === 'external')).toBe(true);
    });
    test('ride history is persisted before opting into Coach and provider refreshes retain athlete feedback', async () => {
        const service = new CoachingService(memoryStorage(), () => timestamp);
        const raw = {id: 'intervals:one', source: 'intervals', externalId: 'one',
            start: timestamp, duration: 1800, averagePower: 150};
        await service.importActivities([raw]);
        expect(service.data.profile).toBeNull();
        await service.updateFeedback(raw.id, {rpe: 5});
        await service.importActivities([{...raw, duration: 1900, averagePower: 155}]);
        expect(service.data.activities).toHaveLength(1);
        expect(service.data.activities[0].duration).toBe(1900);
        expect(service.data.activities[0].rpe).toBe(5);
        await service.configure(profile, goal);
        expect(service.data.activities).toHaveLength(1);
    });
    test('uploaded app recordings and later provider imports share one identity without losing streams', async () => {
        const service = new CoachingService(memoryStorage(), () => timestamp);
        await service.recordRide({id: 'app-ride', source: 'too-many-watts', start: timestamp,
            duration: 60, streams: {power: Array(60).fill(150)}});
        await service.importActivities([{id: 'app-ride', source: 'intervals', externalId: 'provider-id',
            providerIds: {intervals: 'provider-id'}, start: timestamp, duration: 60}]);
        expect(service.data.activities).toHaveLength(1);
        expect(service.data.activities[0].streams.power).toHaveLength(60);
        expect(service.data.activities[0].source).toBe('too-many-watts');
        expect(service.data.activities[0].providerIds.intervals).toBe('provider-id');
    });
    test('first profile recalculates imported history using declared timezone and FTP without losing provenance or feedback', async () => {
        const service = new CoachingService(memoryStorage(), () => timestamp);
        await service.importActivities([{id: 'intervals:midnight', source: 'intervals',
            start: '2026-01-01T23:30:00Z', duration: 3600, normalizedPower: 200,
            providerIds: {intervals: 'midnight'}, syncedAt: timestamp}]);
        await service.updateFeedback('intervals:midnight', {rpe: 6, sleepQuality: 3});
        expect(service.data.activities[0].day).toBe('2026-01-01');
        expect(service.data.activities[0].loadMetrics.power.value).toBeNull();
        await service.configure(profile, goal);
        const activity = service.data.activities[0];
        expect(activity.day).toBe('2026-01-02');
        expect(activity.loadMetrics.power.value).toBeCloseTo(64);
        expect(activity.providerIds).toEqual({intervals: 'midnight'});
        expect(activity.syncedAt).toBe(timestamp);
        expect(activity.rpe).toBe(6);
        expect(activity.feedback.sleepQuality).toBe(3);
    });
    test('history -> snapshot -> plan is persistent and repeatable with an injected clock', async () => {
        const {service, storage, clock} = await setup();
        const restored = new CoachingService(storage, clock);
        expect(restored.data).toEqual(service.data);
        expect(service.data.snapshots).toHaveLength(1);
        expect(service.data.plan.sourceSnapshot).toBe(service.data.snapshots[0].id);
        expect(service.data.revisions).toHaveLength(1);
        expect(service.data.plan).toEqual((await setup()).service.data.plan);
    });
    test('completion, feedback and missed-session review recalculate the remaining plan', async () => {
        const {service, setDate} = await setup();
        const original = JSON.parse(JSON.stringify(service.data.plan));
        const workout = service.data.plan.workouts[0];
        setDate(workout.date);
        await service.recordRide({id: 'done', start: `${workout.date}T10:00:00Z`,
            duration: workout.duration, normalizedPower: workout.targetIntensity * profile.ftp,
            averageHeartRate: 130, rpe: 4}, workout.id);
        // One revision bump for the outcome resolution plus one for the automatic recalculation.
        expect(service.data.plan.revision).toBe(3);
        expect(service.data.plan.workouts.find(w => w.id === workout.id).status).toBe('completed');
        expect(service.data.snapshots.at(-1).completionRate.value).toBe(1);
        expect(service.data.revisions[0]).toEqual(original);
        await service.updateFeedback('done', {sleepQuality: 1, muscleSoreness: 5}, workout.date);
        expect(service.data.plan.revision).toBe(5);
        expect(service.data.snapshots.at(-1).readiness.status).toBe('caution');
        expect(service.data.plan.replanTrigger).toBe('feedback');
        const next = service.data.plan.workouts.find(w => w.status === 'scheduled');
        setDate(addDays(next.date, 1));
        await service.advance();
        expect(service.data.plan.workouts.find(w => w.id === next.id).status).toBe('missed');
        expect(() => validatePlan(service.data.plan, profile)).not.toThrow();
        expect(new Set(service.data.snapshots.map(s => s.id)).size).toBe(service.data.snapshots.length);
    });
    test('advance does not clone or persist an active plan with no overdue sessions', async () => {
        const {service, storage} = await setup();
        const plan = service.data.plan;
        const persist = jest.spyOn(storage, 'setItem');
        expect(await service.advance(plan.startDate)).toBe(plan);
        expect(service.data.plan).toBe(plan);
        expect(persist).not.toHaveBeenCalled();
    });
    test('unchanged setup and empty imports do not save or recalculate the plan', async () => {
        const {service, storage} = await setup();
        const plan = JSON.parse(JSON.stringify(service.data.plan));
        const persist = jest.spyOn(storage, 'setItem');
        await service.configure(service.data.profile, service.data.goal);
        await service.importActivities([]);
        expect(service.data.plan).toEqual(plan);
        expect(persist).not.toHaveBeenCalled();
    });
    test('presentation-only profile changes are saved without rebuilding the plan', async () => {
        const {service} = await setup();
        const plan = JSON.parse(JSON.stringify(service.data.plan));
        await service.configure({...service.data.profile, unitSystem: 'imperial'}, service.data.goal);
        expect(service.data.profile.unitSystem).toBe('imperial');
        expect(service.data.plan).toEqual(plan);
    });
    test('a changed goal recalculates the plan using the new goal', async () => {
        const {service} = await setup();
        const changed = {...goal, date: addDays(goal.date, 7)};
        await service.configure(service.data.profile, changed);
        expect(service.data.plan.goalDefinition.date).toBe(changed.date);
        expect(service.data.plan.endDate).toBe(changed.date);
    });
    test('unrelated activities are saved without recalculation, but recent cross-sport feedback matters', async () => {
        const {service, setDate} = await setup();
        setDate('2026-01-03');
        const revision = service.data.plan.revision;
        await service.importActivities([{id: 'old', start: '2025-01-01T10:00:00Z', duration: 1800}]);
        await service.importActivities([{id: 'cross', sport: 'running',
            start: '2026-01-03T10:00:00Z', duration: 1800, distance: 5000}]);
        expect(service.data.plan.revision).toBe(revision);
        expect(service.data.activities.some(activity => activity.id === 'cross')).toBe(true);
        await service.updateFeedback('cross', {muscleSoreness: 5});
        expect(service.data.plan.replanTrigger).toBe('feedback');
        expect(service.data.plan.revision).toBeGreaterThan(revision);
    });
    test('a future or out-of-window recorded activity does not recalculate the active plan', async () => {
        const {service} = await setup();
        const revision = service.data.plan.revision;
        await service.recordRide({id: 'future', start: '2026-01-03T10:00:00Z', duration: 1800});
        await service.recordRide({id: 'old', start: '2025-01-01T10:00:00Z', duration: 1800});
        expect(service.data.plan.revision).toBe(revision);
        expect(service.data.activities.some(activity => activity.id === 'future')).toBe(true);
    });
    test('identical feedback is idempotent and invalid feedback is rejected explicitly', async () => {
        const {service, setDate} = await setup();
        const workout = service.data.plan.workouts[0];
        setDate(workout.date);
        await service.recordRide({id: 'feedback', start: `${workout.date}T10:00:00Z`, duration: workout.duration}, workout.id);
        await service.updateFeedback('feedback', {sleepQuality: 1});
        const revision = service.data.plan.revision;
        await service.updateFeedback('feedback', {sleepQuality: 1});
        expect(service.data.plan.revision).toBe(revision);
        await expect(service.updateFeedback('feedback', {rpe: 99})).rejects.toThrow(/RPE/);
    });
    test('duplicate entries within a new import batch cause only one adaptation', async () => {
        const {service, setDate} = await setup();
        const workout = service.data.plan.workouts[0];
        setDate(workout.date);
        const raw = {id: 'batch', start: `${workout.date}T10:00:00Z`, duration: workout.duration};
        await service.importActivities([raw, raw]);
        expect(service.data.plan.revision).toBe(3);
    });
    test('provider corrections refresh coaching state without resolving a completed workout again', async () => {
        const {service, storage, clock, setDate} = await setup();
        const workout = service.data.plan.workouts[0];
        setDate(addDays(workout.date, 1));
        const raw = {id: 'intervals:corrected', externalId: 'corrected', source: 'intervals',
            start: `${workout.date}T10:00:00Z`, duration: workout.duration,
            normalizedPower: workout.targetIntensity * profile.ftp, ftp: profile.ftp,
            syncedAt: clock()};
        await service.importActivities([raw]);
        const completed = JSON.parse(JSON.stringify(service.data.plan.workouts.find(w => w.id === workout.id)));
        expect(completed.status).toBe('completed');
        await service.updateFeedback(raw.id, {rpe: 5, sleepQuality: 3});
        const revision = service.data.plan.revision;
        const previousLoad = service.data.snapshots.at(-1).acuteLoad;
        await service.importActivities([{...raw, normalizedPower: 300, syncedAt: `${workout.date}T15:00:00Z`}]);
        // One bump for the refreshed-evidence adaptation plus one for the automatic recalculation.
        expect(service.data.plan.revision).toBe(revision + 2);
        expect(service.data.snapshots.at(-1).acuteLoad).not.toEqual(previousLoad);
        // The session content is recalculated, but the resolved outcome is grafted onto it.
        expect(service.data.plan.workouts.find(w => w.id === workout.id)).toMatchObject({
            status: completed.status, matchedActivity: completed.matchedActivity,
            completionQuality: completed.completionQuality,
        });
        expect(service.data.activities.find(a => a.id === raw.id)).toMatchObject({rpe: 5, feedback: {sleepQuality: 3}});
        const updatedRevision = service.data.plan.revision;
        await service.importActivities([{...raw, normalizedPower: 300, syncedAt: `${workout.date}T16:00:00Z`}]);
        expect(service.data.plan.revision).toBe(updatedRevision);
        expect(new CoachingService(storage, clock).data).toEqual(service.data);
    });
    test('provider metadata changes are saved without recalculating the plan', async () => {
        const {service} = await setup();
        const raw = {id: 'intervals:metadata', externalId: 'metadata', source: 'intervals',
            start: timestamp, duration: 1800, name: 'Morning ride', syncedAt: timestamp};
        await service.importActivities([raw]);
        const revision = service.data.plan.revision;
        await service.importActivities([{...raw, name: 'Renamed ride', syncedAt: '2026-01-01T12:00:00Z'}]);
        expect(service.data.activities.find(activity => activity.id === raw.id).name).toBe('Renamed ride');
        expect(service.data.plan.revision).toBe(revision);
    });
    test('returning after the plan ends still matches imported rides before finishing the plan', async () => {
        const {service, setDate} = await setup();
        const workout = service.data.plan.workouts[0];
        setDate(addDays(service.data.plan.endDate, 1));
        await service.importActivities([{id: 'offline', start: `${workout.date}T10:00:00Z`,
            duration: workout.duration, normalizedPower: workout.targetIntensity * profile.ftp}]);
        expect(service.data.plan.workouts.find(w => w.id === workout.id).status).toBe('completed');
        await service.advance();
        expect(service.data.plan.status).toBe('finished');
        expect(service.data.plan.workouts.find(w => w.id === workout.id).status).toBe('completed');
    });
    test('feedback on an old history ride does not consume the current load budget', async () => {
        const {service} = await setup();
        const before = service.data.plan.workouts.map(w => ({id: w.id, duration: w.duration, steps: w.steps}));
        await service.updateFeedback('ride-28', {rpe: 3});
        expect(service.data.plan.workouts.map(w => ({id: w.id, duration: w.duration, steps: w.steps}))).toEqual(before);
    });
    test('unmatched duration-only ride can be explicitly substituted, not double counted', async () => {
        const {service, setDate} = await setup();
        const workout = service.data.plan.workouts[0];
        setDate(workout.date);
        await service.importActivities([{id: 'cross-sport', sport: 'running',
            start: `${workout.date}T10:00:00Z`, duration: workout.duration, distance: 5000}]);
        await expect(service.resolve({workoutId: workout.id, trigger: 'substituted',
            activityId: 'cross-sport'})).rejects.toThrow(/different sport/);
        await service.recordRide({id: 'outdoor', start: `${workout.date}T10:00:00Z`, duration: workout.duration});
        expect(service.data.plan.workouts.find(w => w.id === workout.id).status).toBe('scheduled');
        await service.resolve({workoutId: workout.id, trigger: 'substituted', activityId: 'outdoor'});
        const matched = service.data.plan.workouts.find(w => w.id === workout.id);
        expect(matched.status).toBe('substituted');
        expect(matched.matchedActivity).toBe('outdoor');
        await expect(service.resolve({workoutId: workout.id, trigger: 'substituted', activityId: 'outdoor'})).rejects.toThrow(/already matched/);
    });
    test('repeated ride imports and records are idempotent', async () => {
        const {service, setDate} = await setup();
        const workout = service.data.plan.workouts[0];
        setDate(workout.date);
        const raw = {id: 'same', start: `${workout.date}T10:00:00Z`, duration: workout.duration};
        await service.recordRide(raw, workout.id);
        const revision = service.data.plan.revision;
        await service.recordRide(raw, workout.id);
        await service.importActivities([raw, raw]);
        expect(service.data.activities.filter(a => a.id === 'same')).toHaveLength(1);
        expect(service.data.plan.revision).toBe(revision);
    });
    test('Train Now rides enter history without adapting the plan or resolving a planned session', async () => {
        const {service, setDate} = await setup();
        const workout = service.data.plan.workouts[0];
        const plan = JSON.parse(JSON.stringify(service.data.plan));
        const revisions = JSON.parse(JSON.stringify(service.data.revisions));
        setDate(workout.date);
        await service.recordRide({
            id: 'train-now', start: `${workout.date}T10:00:00Z`, duration: workout.duration,
            normalizedPower: workout.targetIntensity * profile.ftp, trainNow: true,
            trainNowReasoning: 'Readiness supported a hard session.',
        }, workout.id);
        expect(service.data.activities.find(activity => activity.id === 'train-now')).toMatchObject({
            trainNow: true,
            trainNowReasoning: 'Readiness supported a hard session.',
        });
        expect(service.data.plan).toEqual(plan);
        expect(service.data.revisions).toEqual(revisions);
    });
    test('batch imports are atomic and storage failures are explicit', async () => {
        const {service, storage, clock} = await setup();
        const before = JSON.parse(JSON.stringify(service.data));
        await expect(service.importActivities([{id: 'invalid'}])).rejects.toThrow();
        expect(service.data).toEqual(before);
        storage.setItem = () => { throw new Error('Quota exceeded'); };
        await expect(service.archive()).rejects.toThrow('Quota exceeded');
        expect(service.data).toEqual(before);
        expect(new CoachingService(storage, clock).data).toEqual(before);
    });
    test('refuses unsupported storage; regenerating or reconfiguring replaces the active plan', async () => {
        const {service, storage} = await setup();
        const before = JSON.parse(JSON.stringify(service.data.plan));
        await service.generate(start);
        expect(service.data.plan).not.toEqual(before);
        expect(service.data.plan.status).toBe('active');
        await service.configure(profile, goal);
        expect(service.data.plan.status).toBe('active');
        storage.setItem('too-many-watts-coaching-v1', '{"version":"unknown"}');
        expect(() => new CoachingService(storage)).toThrow(/Unsupported/);
    });
    test('device FTP changes follow into the profile and recalculate the active plan automatically', async () => {
        const {service} = await setup();
        const before = JSON.parse(JSON.stringify(service.data.plan));
        const activities = JSON.parse(JSON.stringify(service.data.activities));
        await service.syncDeviceFtp(265);
        expect(service.data.profile.ftp).toBe(265);
        expect(service.data.plan.replanTrigger).toBe('ftp-change');
        expect(service.data.plan.revision).toBe(before.revision + 1);
        expect(service.data.plan.id).toBe(before.id);
        // Recorded history keeps the FTP each ride was logged with; only the plan recalculates.
        expect(service.data.activities).toEqual(activities);
        expect(() => validatePlan(service.data.plan, {...profile, ftp: 265})).not.toThrow();
        // Idempotent: the same FTP does not replan again.
        await service.syncDeviceFtp(265);
        expect(service.data.plan.revision).toBe(before.revision + 1);
        // Invalid values are an explicit error, never a silent no-op.
        await expect(service.syncDeviceFtp(0)).rejects.toThrow(/Invalid FTP/);
        expect(service.data.profile.ftp).toBe(265);
    });
    test('requires an adult confirmation before a profile can be configured', async () => {
        const service = new CoachingService(memoryStorage(), () => timestamp);
        await expect(service.configure({...profile, adultAthleteConfirmed: false}, goal))
            .rejects.toThrow(/18 or older/);
    });
    test('late activity imports reconcile a matching workout already marked missed', async () => {
        const {service, setDate} = await setup();
        const workout = service.data.plan.workouts[0];
        setDate(addDays(workout.date, 1));
        await service.advance();
        expect(service.data.plan.workouts.find(w => w.id === workout.id).status).toBe('missed');
        await service.importActivities([{id: 'late-activity', start: `${workout.date}T10:00:00Z`,
            duration: workout.duration, normalizedPower: workout.targetIntensity * profile.ftp,
            ftp: profile.ftp}]);
        expect(service.data.plan.workouts.find(w => w.id === workout.id)).toMatchObject({
            status: 'completed', matchedActivity: 'late-activity',
        });
    });
    test('missed workouts are reviewed only once and dates after the event finish the plan', async () => {
        const {service, setDate} = await setup();
        const workout = service.data.plan.workouts[0];
        setDate(addDays(workout.date, 1));
        await service.advance();
        const revision = service.data.plan.revision;
        await service.advance();
        expect(service.data.plan.revision).toBe(revision);
        setDate(addDays(goal.date, 1));
        await service.advance();
        expect(service.data.plan.status).toBe('finished');
        expect(service.data.plan.workouts.every(w => w.status !== 'scheduled')).toBe(true);
    });
    test('previews and atomically accepts a quick goal change', async () => {
        const {service} = await setup();
        const originalRevision = service.data.plan.revision;
        const originalGoal = JSON.stringify(service.data.goal);
        const changedGoal = {...goal, date: addDays(start, 182), name: 'New long-term goal'};
        const preview = service.previewQuickGoal({profile, goal: changedGoal});
        expect(preview.changes.length).toBeGreaterThanOrEqual(0);
        expect(JSON.stringify(service.data.goal)).toBe(originalGoal);
        expect(service.data.plan.revision).toBe(originalRevision);

        const result = await service.acceptQuickGoal(preview);
        expect(service.data.goal).toMatchObject({name: 'New long-term goal', date: changedGoal.date});
        expect(service.data.plan.revision).toBe(originalRevision + 1);
        expect(result.plan).toEqual(service.data.plan);
        expect(service.data.revisions.at(-1)).toEqual(service.data.plan);
    });
    test('rejects stale and tampered quick goal previews', async () => {
        const {service} = await setup();
        const preview = service.previewQuickGoal({profile,
            goal: {...goal, date: addDays(start, 182), name: 'Changed goal'}});
        await service.recordRide({id: 'stale-ride', source: 'too-many-watts',
            start: timestamp, duration: 3600});
        await expect(service.acceptQuickGoal(preview)).rejects.toThrow(/stale|preview changed/i);
    });
    test('rejects a quick goal preview after an unrelated profile change', async () => {
        const {service} = await setup();
        const preview = service.previewQuickGoal({profile,
            goal: {...goal, date: addDays(start, 182), name: 'Changed goal'}});
        await service.setHeartRateZones('cycling', {
            reference: 'maxHeartRate',
            cuts: [0.6, 0.7, 0.8, 0.9],
        });
        await expect(service.acceptQuickGoal(preview)).rejects.toThrow(/stale|preview changed/i);
    });
    test('creates a first plan atomically from a quick goal and existing profile', async () => {
        const storage = memoryStorage();
        const service = new CoachingService(storage, () => timestamp);
        await service.configure(profile, {...goal, date: addDays(start, 91)});
        const preview = service.previewQuickGoal({
            profile,
            goal: {...goal, date: addDays(start, 182), name: 'First simple goal'},
        });
        // Reconfigure normally leaves no active plan; the preview must remain acceptable.
        preview.source.planId = null;
        preview.source.revision = 0;
        preview.source.goalId = goal.id;
        const result = await service.acceptQuickGoal(preview);
        expect(result.plan.goalId).toBe('goal');
        expect(service.data.goal.name).toBe('First simple goal');
        expect(service.data.plan.status).toBe('active');
    });
    test('previews and accepts a quick goal when today differs from the existing plan start', async () => {
        const {service, setDate} = await setup();
        setDate('2026-11-27');
        const preview = service.previewQuickGoal({
            profile,
            goal: {...goal, date: addDays(start, 182), name: 'Future goal'},
        });
        expect(preview.candidate.startDate).toBe(start);
        await expect(service.acceptQuickGoal(preview)).resolves.toEqual(expect.objectContaining({
            plan: expect.objectContaining({goalId: 'goal'}),
        }));
    });
    test('an app recording replaces an imported provider ride with the same identity', async () => {
        const service = new CoachingService(memoryStorage(), () => timestamp);
        await service.importActivities([{id: 'ext-ride', source: 'intervals', externalId: 'ext-ride',
            providerIds: {intervals: 'ext-ride'}, start: timestamp, duration: 3600, averagePower: 150}]);
        await service.recordRide({id: 'ext-ride', source: 'too-many-watts', start: timestamp,
            duration: 3700, streams: {power: Array(3700).fill(160)}});
        expect(service.data.activities).toHaveLength(1);
        expect(service.data.activities[0]).toMatchObject({
            id: 'ext-ride', source: 'too-many-watts', duration: 3700,
        });
        expect(service.data.activities[0].providerIds).toEqual({intervals: 'ext-ride'});
        expect(service.data.activities[0].streams.power).toHaveLength(3700);
    });
});

describe('guard rails and replan fallbacks', () => {
    test('rejects corrupt coaching history entries explicitly', () => {
        const storage = memoryStorage();
        storage.setItem('too-many-watts-coaching-v1', JSON.stringify({
            version: VERSION, profile: null, goal: null, activities: [42], snapshots: [],
            revisions: [], plan: null,
        }));
        expect(() => new CoachingService(storage)).toThrow(/Invalid coaching history/);
    });

    test('rejects a stored goal with an unknown type or invalid date', () => {
        const base = {version: VERSION, profile: null, activities: [], snapshots: [],
            revisions: [], plan: null};
        const storage = memoryStorage();
        storage.setItem('too-many-watts-coaching-v1', JSON.stringify(
            {...base, goal: {...goal, type: 'not-a-goal'}}));
        expect(() => new CoachingService(storage)).toThrow(/Invalid coaching goal/);
        storage.setItem('too-many-watts-coaching-v1', JSON.stringify(
            {...base, goal: {...goal, date: 'not-a-date'}}));
        expect(() => new CoachingService(storage)).toThrow();
    });

    test('caps snapshots, activities and revisions at commit on every path', async () => {
        const {service} = await setup();
        const next = JSON.parse(JSON.stringify(service.data));
        next.snapshots = Array.from({length: 500}, (_, i) => ({id: `s${i}`}));
        next.activities = Array.from({length: 2500}, (_, i) => ({id: `a${i}`}));
        next.revisions = Array.from({length: 80}, (_, i) => ({id: `r${i}`, workouts: [], weeks: []}));
        await service.commit(next);
        expect(service.data.snapshots).toHaveLength(400);
        expect(service.data.activities).toHaveLength(2000);
        expect(service.data.revisions).toHaveLength(50);
        // Oldest entries are dropped first.
        expect(service.data.snapshots[0].id).toBe('s100');
        expect(service.data.revisions[0].id).toBe('r30');
    });

    test('rejects an incomplete quick-goal preview', async () => {
        const {service} = await setup();
        await expect(service.acceptQuickGoal({source: {planId: null, revision: 0, goalId: 'goal'}}))
            .rejects.toThrow('complete quick-goal preview');
    });

    test('rejects a tampered quick-goal candidate', async () => {
        const {service} = await setup();
        const preview = service.previewQuickGoal({profile,
            goal: {...goal, date: addDays(start, 182), name: 'Tampered goal'}});
        preview.candidate.revision += 100;
        await expect(service.acceptQuickGoal(preview)).rejects.toThrow('preview changed');
        expect(service.data.plan.revision).toBe(preview.source.revision);
    });

    test('feedback in a resolve requires an existing activity', async () => {
        const {service, setDate} = await setup();
        const workout = service.data.plan.workouts[0];
        setDate(workout.date);
        await expect(service.resolve({workoutId: workout.id, trigger: 'completed', feedback: {rpe: 5}}))
            .rejects.toThrow('Feedback requires an activity.');
    });

    test('stores only the minimal microcycle review status and rejects invalid input', async () => {
        const {service} = await setup();
        await expect(service.setMicrocycleReviewStatus(null, 'seen'))
            .rejects.toThrow('valid microcycle review trigger');
        await expect(service.setMicrocycleReviewStatus({fingerprint: 'fp'}, 'bogus'))
            .rejects.toThrow('valid microcycle review trigger');
        await service.setMicrocycleReviewStatus({fingerprint: 'fp'}, 'seen');
        expect(service.data.microcycleReviews).toEqual([expect.objectContaining({
            fingerprint: 'fp', status: 'seen', dismissedAt: null, planId: service.data.plan.id,
        })]);
        await service.setMicrocycleReviewStatus({fingerprint: 'fp'}, 'dismissed');
        expect(service.data.microcycleReviews).toHaveLength(1);
        expect(service.data.microcycleReviews[0]).toMatchObject({status: 'dismissed'});
        expect(service.data.microcycleReviews[0].dismissedAt).toBeTruthy();
    });

    test('a ride on the last plan day resolves the session but skips recalculation past the horizon', async () => {
        const {service, setDate} = await setup();
        const workout = service.data.plan.workouts[0];
        setDate(service.data.plan.endDate);
        const revisionsBefore = service.data.revisions.length;
        await service.recordRide({id: 'closing-ride', start: `${workout.date}T10:00:00Z`,
            duration: workout.duration}, workout.id);
        expect(service.data.plan.workouts.find(w => w.id === workout.id).status).toBe('completed');
        // No replan is possible at the horizon end, so the adapted plan is kept as a revision.
        expect(service.data.revisions.length).toBe(revisionsBefore + 1);
        expect(service.data.plan.replanTrigger).not.toBe('activity');
    });

    test('a failing recalculation keeps the adapted plan and warns instead of losing the outcome', async () => {
        const {service, setDate} = await setup();
        const workout = service.data.plan.workouts[0];
        setDate(workout.date);
        await service.recordRide({id: 'kept-ride', start: `${workout.date}T10:00:00Z`,
            duration: workout.duration}, workout.id);
        const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
        const replan = jest.spyOn(service, 'replanOn')
            .mockImplementation(() => { throw new Error('planner unavailable'); });
        await service.updateFeedback('kept-ride', {rpe: 7}, workout.date);
        expect(warn).toHaveBeenCalledWith(
            'Automatic plan recalculation failed; keeping the adapted plan:', 'planner unavailable');
        expect(service.data.plan.workouts.find(w => w.id === workout.id).status).toBe('completed');
        expect(service.data.plan).not.toBeNull();
        replan.mockRestore();
        warn.mockRestore();
    });

    test('whenIdle resolves only after an in-flight commit finishes', async () => {
        const {service, storage} = await setup();
        const originalSet = storage.setItem.bind(storage);
        let release;
        storage.setItem = (key, value) => new Promise(resolve => {
            release = () => { originalSet(key, value); resolve(); };
        });
        const pending = service.recordRide({id: 'slow-ride', start: `${start}T10:00:00Z`, duration: 60});
        const idle = service.whenIdle();
        let idleResolved = false;
        void idle.then(() => { idleResolved = true; });
        await Promise.resolve();
        expect(idleResolved).toBe(false);
        release();
        await pending;
        await idle;
        expect(idleResolved).toBe(true);
        expect(service.data.activities.some(a => a.id === 'slow-ride')).toBe(true);
    });

    test('reviewing overdue sessions waits for a concurrent save and uses its updated state', async () => {
        const {service, storage, setDate} = await setup();
        const workout = service.data.plan.workouts[0];
        setDate(addDays(workout.date, 1));
        const originalSet = storage.setItem.bind(storage);
        let release;
        const write = jest.spyOn(storage, 'setItem').mockImplementationOnce((key, value) =>
            new Promise(resolve => {
                release = () => { originalSet(key, value); resolve(); };
            }));
        const pending = service.recordRide({id: 'slow-ride', start: `${workout.date}T10:00:00Z`,
            duration: workout.duration}, workout.id);
        const review = service.advance();
        release();
        await pending;
        await review;
        expect(service.data.activities.some(a => a.id === 'slow-ride')).toBe(true);
        expect(service.data.plan.workouts.find(w => w.id === workout.id).status).toBe('completed');
        write.mockRestore();
    });
    test('configuration waits for an in-flight save before deciding whether it changed', async () => {
        const {service, storage} = await setup();
        const originalProfile = JSON.parse(JSON.stringify(service.data.profile));
        const pendingState = JSON.parse(JSON.stringify(service.data));
        pendingState.profile.ftp = 265;
        const originalSet = storage.setItem.bind(storage);
        let release;
        const write = jest.spyOn(storage, 'setItem').mockImplementationOnce((key, value) =>
            new Promise(resolve => {
                release = () => { originalSet(key, value); resolve(); };
            }));
        const pending = service.commit(pendingState);
        const configure = service.configure(originalProfile, service.data.goal);
        release();
        await pending;
        await configure;
        expect(service.data.profile.ftp).toBe(originalProfile.ftp);
        write.mockRestore();
    });

    test('auto heart-rate zones fall back to defaults when the history cannot estimate them', async () => {
        const service = new CoachingService(memoryStorage(), () => timestamp);
        await service.configure({...profile,
            heartRateZonesAuto: {cycling: true},
            heartRateZones: {cycling: {reference: 'maxHeartRate', cuts: [0.7], referenceValue: 140}}}, goal);
        // No history yet: the auto-managed override is removed instead of kept stale.
        expect(service.data.profile.heartRateZonesAuto).toBeUndefined();
        expect(service.data.profile.heartRateZones).toBeUndefined();
    });
});

describe('running threshold pace updates', () => {
    const runner = {...profile, sport: 'running', ftp: null, powerMeter: false, smartTrainer: false,
        thresholdPace: 300, availableDays: [1, 3, 5, 6], maxSessionMinutes: {1: 60, 3: 60, 5: 60, 6: 120},
        longRideDay: 6, typicalWeeklyHours: 5, maxWeeklyHours: 6};
    const runGoal = {id: 'run-goal', name: 'Spring 10 km', type: 'run_10k', date: '2026-04-01',
        priority: 'A', active: true, distanceKm: 10};
    test('a running pace date does not prevent recalculating a cycling plan', async () => {
        const service = new CoachingService(memoryStorage(), () => timestamp);
        await service.configure(profile, goal);
        await service.generate(start);
        const failures = [];
        service.onReplanFailure = message => failures.push(message);
        await service.configure({...profile, typicalWeeklyHours: 5,
            thresholdPace: 300, thresholdPaceDate: '2026-01-02'}, goal);
        expect(failures).toEqual([]);
        expect(service.data.plan.replanTrigger).toBe('configure');
    });
    test('a cycling FTP date does not prevent recalculating a running plan', async () => {
        const service = new CoachingService(memoryStorage(), () => timestamp);
        await service.configure(runner, runGoal);
        await service.generate(start);
        const failures = [];
        service.onReplanFailure = message => failures.push(message);
        await service.configure({...runner, typicalWeeklyHours: 4, ftpTestDate: '2026-01-02'}, runGoal);
        expect(failures).toEqual([]);
        expect(service.data.plan.replanTrigger).toBe('configure');
    });
    test('setThresholdPace saves the pace and source, replans the active plan and persists across reload', async () => {
        const storage = memoryStorage();
        const service = new CoachingService(storage, () => timestamp);
        await service.configure(runner, runGoal);
        await service.generate(start);
        const before = JSON.parse(JSON.stringify(service.data.plan));
        await service.setThresholdPace(280, 'history-estimate');
        expect(service.data.profile.thresholdPace).toBe(280);
        expect(service.data.profile.thresholdPaceSource).toBe('history-estimate');
        expect(service.data.profile.thresholdPaceDate).toBe('2026-01-01');
        expect(service.data.plan.replanTrigger).toBe('pace-change');
        expect(service.data.plan.revision).toBe(before.revision + 1);
        expect(() => validatePlan(service.data.plan, {...runner, thresholdPace: 280})).not.toThrow();
        // The new pace survives a reload from storage.
        expect(new CoachingService(storage, () => timestamp).data.profile.thresholdPace).toBe(280);
        // Clearing returns run workouts to effort-only guidance.
        await service.setThresholdPace(null);
        expect(service.data.profile.thresholdPace).toBeUndefined();
        expect(service.data.profile.thresholdPaceSource).toBeUndefined();
        // Invalid values are explicit errors, never a silent no-op.
        await expect(service.setThresholdPace(0, 'declared')).rejects.toThrow(/Invalid threshold pace/);
        await expect(service.setThresholdPace(9999, 'declared')).rejects.toThrow();
        expect(service.data.profile.thresholdPace).toBeUndefined();
    });
    test('repeating a pace or changing only its source does not recalculate the plan', async () => {
        const storage = memoryStorage();
        const service = new CoachingService(storage, () => timestamp);
        await service.configure(runner, runGoal);
        await service.generate(start);
        await service.setThresholdPace(280, 'declared');
        const revision = service.data.plan.revision;
        const persist = jest.spyOn(storage, 'setItem');
        await service.setThresholdPace(280, 'declared');
        expect(persist).not.toHaveBeenCalled();
        await service.setThresholdPace(280, 'history-estimate');
        expect(service.data.runningThresholdPace.source).toBe('history-estimate');
        expect(service.data.plan.revision).toBe(revision);
    });
    test.each([false, true])('saves pace without a running Coach profile (cycling: %s)', async cycling => {
        const storage = memoryStorage();
        const service = new CoachingService(storage, () => timestamp);
        if(cycling) {
            await service.configure(profile, goal);
            await service.generate(start);
        }
        const plan = JSON.parse(JSON.stringify(service.data.plan));
        await service.setThresholdPace(300, 'declared');
        expect(service.data.runningThresholdPace).toMatchObject({pace: 300, source: 'declared'});
        expect(service.data.plan).toEqual(plan);
        expect(new CoachingService(storage, () => timestamp).data.runningThresholdPace.pace).toBe(300);
    });

    test('retains a legacy profile pace and does not restore it after clearing', async () => {
        const storage = memoryStorage();
        const service = new CoachingService(storage, () => timestamp);
        await service.configure(runner, runGoal);
        const old = JSON.parse(storage.getItem('too-many-watts-coaching-v1'));
        delete old.runningThresholdPace;
        storage.setItem('too-many-watts-coaching-v1', JSON.stringify(old));
        const migrated = new CoachingService(storage, () => timestamp);
        expect(migrated.data.runningThresholdPace.pace).toBe(300);
        await migrated.setThresholdPace(null);
        const restored = new CoachingService(storage, () => timestamp);
        expect(restored.data.runningThresholdPace).toBeNull();
        expect(restored.data.profile.thresholdPace).toBeUndefined();
    });

    test('a failed pace write leaves the saved reference unchanged', async () => {
        const storage = memoryStorage();
        const service = new CoachingService(storage, () => timestamp);
        await service.setThresholdPace(300, 'declared');
        storage.setItem = () => { throw new Error('Storage unavailable'); };
        await expect(service.setThresholdPace(280, 'history-estimate')).rejects.toThrow('Storage unavailable');
        expect(service.data.runningThresholdPace.pace).toBe(300);
        expect(new CoachingService(storage, () => timestamp).data.runningThresholdPace.pace).toBe(300);
    });

    test('updates an active running plan when pace changes after the plan started', async () => {
        const storage = memoryStorage();
        let now = timestamp;
        const service = new CoachingService(storage, () => now);
        await service.configure(runner, runGoal);
        await service.generate(start);
        const revision = service.data.plan.revision;
        now = '2026-01-02T10:00:00Z';
        await service.setThresholdPace(280, 'declared');
        expect(service.data.plan.revision).toBe(revision + 1);
        expect(service.data.plan.replanTrigger).toBe('pace-change');
        expect(service.data.plan.startDate).toBe(start);
        expect(service.data.profile.thresholdPaceDate).toBe('2026-01-02');
        const future = JSON.parse(JSON.stringify(service.data));
        future.profile.thresholdPaceDate = '2026-01-03';
        expect(() => service.replanOn(future, 'pace-change')).toThrow(/after the plan reference date/);
    });

    test('a quick switch from cycling to running uses the independent pace', async () => {
        const storage = memoryStorage();
        let now = timestamp;
        const service = new CoachingService(storage, () => now);
        await service.configure(profile, goal);
        await service.generate(start);
        now = '2026-01-02T10:00:00Z';
        await service.setThresholdPace(280, 'declared');
        const preview = service.previewQuickGoal({profile: runner, goal: runGoal});
        expect(preview.profile.thresholdPace).toBe(280);
        await service.acceptQuickGoal(preview);
        expect(service.data.profile.thresholdPace).toBe(280);
        expect(new CoachingService(storage, () => now).data.runningThresholdPace.pace).toBe(280);
    });
});
