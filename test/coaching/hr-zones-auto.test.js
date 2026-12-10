/**
 * Automatic per-sport heart-rate zone calculation on the athlete profile: zones are estimated
 * from recorded sessions by default, a manual entry stops recalculation for that sport, and only
 * turning auto-calculation back on overwrites manual zones again. Fictional sample data only.
 */

import { DEFAULTS, validateProfile, heartRateZonesFor, zoneReferenceValue,
    heartRateZonesAutoFor } from '../../src/coaching/domain.js';
import { CoachingService } from '../../src/coaching/service.js';
import { profile, goal, start, timestamp, memoryStorage } from './fixtures.js';

// A recorded run with a warm-up, a sustained block and an end sprint (source too-many-watts so
// it can also be deleted again).
const runRaw = (id, sustained = 168, sprint = 193) => ({id, source: 'too-many-watts', sport: 'running',
    start: `${start}T08:00:00Z`, duration: 3600,
    streams: {heartRate: Array.from({length: 3600}, (_, i) => i < 600 ? 120 : i >= 3540 ? sprint : sustained)}});

const serviceWithRuns = async (runs = [runRaw('r1'), runRaw('r2'), runRaw('r3')]) => {
    const storage = memoryStorage();
    const service = new CoachingService(storage, () => timestamp);
    await service.importActivities(runs);
    await service.configure(profile, goal);
    return {service, storage};
};

describe('automatic heart-rate zone calculation', () => {
    test('fills in per-sport zones from history on configure, auto enabled by default', async () => {
        const {service, storage} = await serviceWithRuns();
        const zones = service.data.profile.heartRateZones;
        expect(zones.running.reference).toBe('thresholdHeartRate');
        expect(zones.running.cuts).toEqual([...DEFAULTS.heartRateZonesLthr]);
        expect(zones.running.referenceValue).toBeGreaterThanOrEqual(166);
        expect(zones.running.referenceValue).toBeLessThanOrEqual(172);
        expect(zones.running.estimate.method).toBe('field-window');
        expect(zones.running.estimate.sessionsUsed).toBe(3);
        expect(heartRateZonesAutoFor(service.data.profile, 'running')).toBe(true);
        // No cycling heart-rate data: no override, but auto stays on for cycling too.
        expect(zones.cycling).toBeUndefined();
        expect(heartRateZonesAutoFor(service.data.profile, 'cycling')).toBe(true);
        // The stored state survives a reload through validation.
        const reloaded = new CoachingService(storage, () => timestamp);
        expect(reloaded.data.profile.heartRateZones.running.referenceValue)
            .toBe(zones.running.referenceValue);
        expect(heartRateZonesAutoFor(reloaded.data.profile, 'running')).toBe(true);
    });
    test('recalculates when new sessions are recorded while auto is on', async () => {
        const {service} = await serviceWithRuns();
        expect(service.data.profile.heartRateZones.running.estimate.maxHeartRate).toBe(193);
        await service.recordRide(runRaw('r4', 175, 200));
        const estimate = service.data.profile.heartRateZones.running.estimate;
        expect(estimate.sessionsUsed).toBe(4);
        expect(estimate.maxHeartRate).toBe(200);
    });
    test('manual zones are never recalculated until auto is turned back on', async () => {
        const {service} = await serviceWithRuns();
        const manual = {reference: 'maxHeartRate', cuts: [0.6, 0.7, 0.8, 0.9]};
        await service.setHeartRateZones('running', manual);
        expect(service.data.profile.heartRateZones.running.cuts).toEqual([0.6, 0.7, 0.8, 0.9]);
        expect(heartRateZonesAutoFor(service.data.profile, 'running')).toBe(false);
        // New history must not overwrite the athlete's own zones.
        await service.recordRide(runRaw('r4', 180, 205));
        expect(service.data.profile.heartRateZones.running.cuts).toEqual([0.6, 0.7, 0.8, 0.9]);
        expect(service.data.profile.heartRateZones.running.referenceValue).toBeUndefined();
        // Turning auto back on recalculates and overwrites the manual zones.
        await service.setHeartRateZonesAuto('running', true);
        expect(heartRateZonesAutoFor(service.data.profile, 'running')).toBe(true);
        const recalculated = service.data.profile.heartRateZones.running;
        expect(recalculated.estimate).toBeDefined();
        expect(recalculated.cuts).toEqual([...DEFAULTS.heartRateZonesLthr]);
        expect(recalculated.estimate.sessionsUsed).toBe(4);
        expect(recalculated.estimate.maxHeartRate).toBe(205);
    });
    test('reset (null) returns the sport to automatic calculation immediately', async () => {
        const {service} = await serviceWithRuns();
        await service.setHeartRateZones('running', {reference: 'maxHeartRate', cuts: [0.6, 0.7, 0.8, 0.9]});
        await service.setHeartRateZones('running', null);
        expect(heartRateZonesAutoFor(service.data.profile, 'running')).toBe(true);
        expect(service.data.profile.heartRateZones.running.estimate).toBeDefined();
        // Without any heart-rate history a reset leaves no override: built-in defaults apply.
        const empty = new CoachingService(memoryStorage(), () => timestamp);
        await empty.configure(profile, goal);
        expect(empty.data.profile.heartRateZones).toBeUndefined();
        await empty.setHeartRateZones('cycling', null);
        expect(empty.data.profile.heartRateZones).toBeUndefined();
        expect(heartRateZonesAutoFor(empty.data.profile, 'cycling')).toBe(true);
    });
    test('deleting the heart-rate sessions removes the auto-managed override', async () => {
        const {service} = await serviceWithRuns();
        expect(service.data.profile.heartRateZones.running).toBeDefined();
        for(const id of ['r1', 'r2', 'r3']) await service.deleteRide(id);
        expect(service.data.profile.heartRateZones?.running).toBeUndefined();
        expect(heartRateZonesAutoFor(service.data.profile, 'running')).toBe(true);
    });
    test('setHeartRateZonesAuto validates its input and disabling keeps the current zones fixed', async () => {
        const {service} = await serviceWithRuns();
        await expect(service.setHeartRateZonesAuto('swimming', true)).rejects.toThrow(/sport/i);
        await expect(service.setHeartRateZonesAuto('running', 'yes')).rejects.toThrow(/on or off/i);
        const before = JSON.stringify(service.data.profile.heartRateZones.running);
        await service.setHeartRateZonesAuto('running', false);
        expect(heartRateZonesAutoFor(service.data.profile, 'running')).toBe(false);
        expect(JSON.stringify(service.data.profile.heartRateZones.running)).toBe(before);
        await service.recordRide(runRaw('r4', 180, 205));
        expect(JSON.stringify(service.data.profile.heartRateZones.running)).toBe(before);
    });
});

describe('zone override reference values and auto flags in profile validation', () => {
    test('accepts an override with its own referenceValue and estimate metadata', () => {
        const p = {...profile, heartRateZones: {running: {reference: 'thresholdHeartRate',
            referenceValue: 169, cuts: [0.81, 0.89, 0.95, 1.03],
            estimate: {source: 'estimated', method: 'field-window', sessionsUsed: 3}}}};
        expect(validateProfile(p)).toBe(p);
        expect(heartRateZonesFor(p, 'running')).toEqual({reference: 'thresholdHeartRate',
            referenceValue: 169, cuts: [0.81, 0.89, 0.95, 1.03]});
        expect(zoneReferenceValue(p, heartRateZonesFor(p, 'running'))).toBe(169);
        expect(zoneReferenceValue(p, heartRateZonesFor(p, 'cycling'))).toBe(190);
    });
    test('rejects invalid reference values, estimate shapes and auto flags', () => {
        const zones = cuts => ({reference: 'maxHeartRate', cuts});
        expect(() => validateProfile({...profile,
            heartRateZones: {cycling: {...zones([0.6, 0.7, 0.8, 0.9]), referenceValue: 0}}})).toThrow(/cycling/);
        expect(() => validateProfile({...profile,
            heartRateZones: {cycling: {...zones([0.6, 0.7, 0.8, 0.9]), referenceValue: 300}}})).toThrow(/cycling/);
        expect(() => validateProfile({...profile,
            heartRateZones: {cycling: {...zones([0.6, 0.7, 0.8, 0.9]), estimate: [1]}}})).toThrow(/cycling/);
        expect(() => validateProfile({...profile, heartRateZonesAuto: {cycling: 'yes'}})).toThrow(/automatic/i);
        expect(() => validateProfile({...profile, heartRateZonesAuto: {swimming: true}})).toThrow(/automatic/i);
        expect(validateProfile({...profile, heartRateZonesAuto: {cycling: false, running: true}}))
            .toMatchObject({heartRateZonesAuto: {cycling: false, running: true}});
    });
    test('threshold-anchored zones accept an override referenceValue without a profile threshold', () => {
        const p = {...profile, heartRateZones: {cycling: {reference: 'thresholdHeartRate',
            referenceValue: 170, cuts: [0.81, 0.89, 0.95, 1.03]}}};
        expect(validateProfile(p)).toBe(p);
        expect(() => validateProfile({...profile, heartRateZones: {cycling:
            {reference: 'thresholdHeartRate', cuts: [0.81, 0.89, 0.95, 1.03]}}})).toThrow(/threshold heart rate/i);
    });
});
