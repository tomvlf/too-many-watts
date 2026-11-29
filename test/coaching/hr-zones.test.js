/**
 * Per-sport heart-rate zone overrides on the athlete profile: validation, resolution, history
 * banding and the service save/reset path. All data is fictional sample input; zone fractions are
 * fractions of the chosen reference heart rate, not medical thresholds.
 */

import { validateProfile, heartRateZonesFor, HR_ZONE_MODELS, DEFAULTS } from '../../src/coaching/domain.js';
import { intensityDistribution } from '../../src/coaching/state.js';
import { CoachingService } from '../../src/coaching/service.js';
import { normalizeActivity } from '../../src/coaching/normalizer.js';
import { profile, goal, start, timestamp, memoryStorage } from './fixtures.js';

const ride = (overrides, p = profile) => normalizeActivity(
    {id: 'ride', sport: 'cycling', start: `${start}T09:00:00Z`, duration: 4,
        streams: {heartRate: [130, 150, 165, 175]}, ...overrides}, p);

const zones = (cuts, reference = 'maxHeartRate') => ({reference, cuts});

describe('heart-rate zone profile validation', () => {
    test('accepts valid per-sport overrides and the built-in models', () => {
        const withZones = {...profile, heartRateZones: {
            cycling: zones([0.6, 0.7, 0.8, 0.9]),
            running: zones([0.62, 0.72, 0.82, 0.92]),
        }};
        expect(validateProfile(withZones)).toBe(withZones);
        const withLthr = {...profile, thresholdHeartRate: 168};
        for(const model of Object.values(HR_ZONE_MODELS)) {
            expect(() => validateProfile({...withLthr, heartRateZones: {cycling: zones([...model.cuts], model.reference)}}))
                .not.toThrow();
        }
    });
    test('rejects malformed, non-increasing or out-of-range zone cuts', () => {
        expect(() => validateProfile({...profile, heartRateZones: {cycling: zones([0.8, 0.7])}})).toThrow(/cycling/);
        expect(() => validateProfile({...profile, heartRateZones: {cycling: zones([0.6, 1.6])}})).toThrow(/cycling/);
        expect(() => validateProfile({...profile, heartRateZones: {cycling: zones([])}})).toThrow(/cycling/);
        expect(() => validateProfile({...profile, heartRateZones: {cycling: zones([0.6], 'restingHeartRate')}})).toThrow(/cycling/);
        expect(() => validateProfile({...profile, heartRateZones: {swimming: zones([0.6])}})).toThrow(/swimming/);
        expect(() => validateProfile({...profile, heartRateZones: [zones([0.6])]})).toThrow(/heart-rate zones/i);
    });
    test('threshold-based zones require a declared threshold heart rate', () => {
        expect(() => validateProfile({...profile, heartRateZones: {cycling: zones([0.81, 0.89], 'thresholdHeartRate')}}))
            .toThrow(/threshold heart rate/i);
        expect(() => validateProfile({...profile, thresholdHeartRate: 168,
            heartRateZones: {cycling: zones([0.81, 0.89], 'thresholdHeartRate')}})).not.toThrow();
    });
});

describe('heartRateZonesFor resolution', () => {
    test('falls back to max HR, or threshold HR when declared, and honors per-sport overrides', () => {
        expect(heartRateZonesFor(profile, 'cycling')).toEqual(
            {reference: 'maxHeartRate', cuts: [...DEFAULTS.heartRateZones]});
        expect(heartRateZonesFor({...profile, thresholdHeartRate: 168}, 'running')).toEqual(
            {reference: 'thresholdHeartRate', cuts: [...DEFAULTS.heartRateZonesLthr]});
        const custom = {...profile, heartRateZones: {running: zones([0.65, 0.75, 0.85, 0.95])}};
        expect(heartRateZonesFor(custom, 'running')).toEqual({reference: 'maxHeartRate', cuts: [0.65, 0.75, 0.85, 0.95]});
        expect(heartRateZonesFor(custom, 'cycling')).toEqual(
            {reference: 'maxHeartRate', cuts: [...DEFAULTS.heartRateZones]});
    });
});

describe('intensityDistribution with per-sport zones', () => {
    test('bands each sport with its own zones and exposes the breakdown', () => {
        const p = {...profile, heartRateZones: {
            cycling: zones([0.6, 0.7, 0.8, 0.9]),
            running: zones([0.5, 0.75, 0.85]),
        }};
        const cycling = ride({id: 'c', streams: {heartRate: [100, 140, 160, 180]}});
        const running = ride({id: 'r', sport: 'running', streams: {heartRate: [100, 140, 160, 180]}}, p);
        const result = intensityDistribution([cycling, running], p);
        // Profile sport is cycling: the top-level heart-rate distribution is the cycling one.
        expect(result.heartRate.reference).toBe(190);
        expect(result.heartRate.thresholds).toEqual([0.6, 0.7, 0.8, 0.9]);
        expect(result.heartRate.seconds).toEqual([1, 0, 1, 1, 1]);
        expect(result.heartRate.bySport.running.thresholds).toEqual([0.5, 0.75, 0.85]);
        expect(result.heartRate.bySport.running.seconds).toEqual([0, 2, 1, 1]);
        expect(result.heartRate.bySport.cycling.seconds).toEqual(result.heartRate.seconds);
    });
    test('without overrides the built-in behavior is unchanged', () => {
        const a = ride({streams: {heartRate: [130, 150, 165, 175]}});
        const result = intensityDistribution([a], profile);
        expect(result.heartRate.referenceBasis).toBe('maxHeartRate');
        expect(result.heartRate.thresholds).toEqual([...DEFAULTS.heartRateZones]);
        expect(result.heartRate.seconds).toEqual([0, 1, 1, 1, 1]);
        expect(result.heartRate.bySport).toBeUndefined();
        const lthr = intensityDistribution([a], {...profile, thresholdHeartRate: 168});
        expect(lthr.heartRate.referenceBasis).toBe('thresholdHeartRate');
        expect(lthr.heartRate.seconds).toEqual([1, 0, 1, 1, 1]);
    });
});

describe('coaching service heart-rate zone overrides', () => {
    test('saves, persists and resets a per-sport override, also with an active plan', async () => {
        const storage = memoryStorage();
        const service = new CoachingService(storage, () => timestamp);
        await expect(service.setHeartRateZones('cycling', zones([0.6, 0.7, 0.8, 0.9])))
            .rejects.toThrow(/profile/i);
        await service.configure(profile, goal);
        await service.generate(start);
        expect(service.data.plan.status).toBe('active');
        await service.setHeartRateZones('cycling', zones([0.62, 0.72, 0.82, 0.92]));
        expect(service.data.profile.heartRateZones.cycling).toEqual(zones([0.62, 0.72, 0.82, 0.92]));
        // Reloading from storage validates and keeps the override.
        const reloaded = new CoachingService(storage, () => timestamp);
        expect(reloaded.data.profile.heartRateZones.cycling.cuts).toEqual([0.62, 0.72, 0.82, 0.92]);
        await reloaded.setHeartRateZones('cycling', null);
        expect(reloaded.data.profile.heartRateZones).toBeUndefined();
        expect(new CoachingService(storage, () => timestamp).data.profile.heartRateZones).toBeUndefined();
    });
    test('rejects invalid zones and leaves the saved state untouched', async () => {
        const storage = memoryStorage();
        const service = new CoachingService(storage, () => timestamp);
        await service.configure(profile, goal);
        const before = JSON.stringify(service.data.profile);
        await expect(service.setHeartRateZones('cycling', zones([0.9, 0.8]))).rejects.toThrow(/cycling/);
        await expect(service.setHeartRateZones('swimming', zones([0.6]))).rejects.toThrow(/sport/i);
        await expect(service.setHeartRateZones('cycling',
            zones([0.81, 0.89], 'thresholdHeartRate'))).rejects.toThrow(/threshold/i);
        expect(JSON.stringify(service.data.profile)).toBe(before);
        expect(new CoachingService(storage, () => timestamp).data.profile.heartRateZones).toBeUndefined();
    });
});
