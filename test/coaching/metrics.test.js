/**
 * Checks how activity evidence becomes training-load and readiness estimates. Scenarios distinguish
 * missing sensors from real zero readings, keep different load scales separate, use local calendar
 * days and retain calculation provenance. Synthetic power/feedback examples verify equations and
 * decisions, not medical outcomes.
 */

import { normalizeActivity, fromRecordedRide, degreesFromSemicircles } from '../../src/coaching/normalizer.js';
import { estimateCriticalPower, estimateState, powerDuration, estimateDurability,
    intensityDistribution } from '../../src/coaching/state.js';
import { addDays, localDay, validateProfile } from '../../src/coaching/domain.js';
import { profile, start, history } from './fixtures.js';

/**
 * Start with one fixed-date, one-hour activity, then override only the measurements relevant to the
 * current scenario.
 */
const ride = overrides => normalizeActivity({id: 'ride', start: `${start}T09:00:00Z`, duration: 3600, ...overrides}, profile);

describe('activity normalization', () => {
    test('rejects a threshold heart rate at or below the declared resting heart rate', () => {
        expect(() => validateProfile({...profile, thresholdHeartRate: 50})).toThrow(/higher than resting/);
        expect(() => validateProfile({...profile, thresholdHeartRate: 45})).toThrow(/higher than resting/);
    });
    test('calculates independent loads, preserves originals and documents inputs', () => {
        const a = ride({normalizedPower: 200, averageHeartRate: 120, rpe: 6, source: 'manual'});
        expect(a.intensityFactor).toBe(0.8);
        expect(a.loadMetrics.power.value).toBeCloseTo(64);
        expect(a.loadMetrics.sessionRpe.value).toBe(360);
        expect(a.loadMetrics.heartRate.value).toBeCloseTo(60 * 0.5 * 0.64 * Math.exp(1.92 * 0.5));
        expect(a.loadMetrics.power.inputs.ftp).toBe(250);
        expect(a.original.normalizedPower).toBe(200);
        expect(a.dataLevel).toBe('B');
    });
    test('does not silently substitute average power for normalized power', () => {
        const a = ride({averagePower: 200});
        expect(a.loadMetrics.power.value).toBeNull();
        expect(a.warnings.join(' ')).toMatch(/average power is not used/);
        expect(a.streamAveragePower.value).toBeNull();
    });
    test('derives normalized power only from sufficiently complete one-second streams', () => {
        const a = ride({duration: 60, streams: {power: Array(60).fill(200), heartRate: Array(60).fill(140)}, rpe: 4});
        expect(a.normalizedPower).toBe(200);
        expect(a.normalizedPowerCalculation.source).toMatch(/^derived/);
        expect(a.dataLevel).toBe('A');
        expect(a.averageHeartRate).toBe(140);
        expect(a.averageHeartRateCalculation.source).toBe('derived-stream-mean');
        expect(a.loadMetrics.heartRate.value).not.toBeNull();
        expect(a.maximumPower).toBe(200);
        expect(a.maximumPowerCalculation.source).toMatch(/^derived/);
        expect(ride({streams: {power: Array(60).fill(200)}}).normalizedPower).toBeNull();
    });
    test.each([
        [{averageHeartRate: 120, rpe: 5}, 'C'], [{rpe: 5}, 'D'], [{}, 'E'],
    ])('supports weaker data levels %s', (input, level) => expect(ride(input).dataLevel).toBe(level));
    test('invalid input is rejected or flagged and never converted to valid evidence', () => {
        expect(() => ride({duration: -1})).toThrow();
        expect(() => ride({start: '2026-02-30T10:00:00Z'})).toThrow();
        const a = ride({rpe: 15, streams: {power: [NaN]}, feedback: {sleepQuality: 9}});
        expect(a.rpe).toBeNull();
        expect(a.feedback.sleepQuality).toBeNull();
        expect(a.hasPower).toBe(false);
        expect(a.warnings.length).toBeGreaterThan(2);
    });
    test('run workouts tag the recorded ride as running so the Coach matches it as a run', () => {
        const base = {elapsed: 60, records: [{timestamp: 1000, power: 0, heart_rate: 140}]};
        const ride = fromRecordedRide({...base, workout: {meta: {name: 'Ride', sportType: 'bike'}}}, 'r', 0);
        const run = fromRecordedRide({...base, workout: {meta: {name: 'Run', sportType: 'run'}}}, 'r', 0);
        const free = fromRecordedRide(base, 'r', 0);
        expect(ride.sport).toBe('cycling');
        expect(run.sport).toBe('running');
        expect(free.sport).toBe('cycling');
    });
    test('records a real moving GPS route but ignores default coordinates and virtual altitude', () => {
        const latitude = 52.1;
        const longitude = 4.1;
        const records = Array.from({length: 20}, (_, index) => ({
            timestamp: Date.parse('2026-01-01T10:00:00Z') + index * 1000,
            power: 200,
            heart_rate: 130,
            position_lat: latitude * (2 ** 31) / 180,
            position_long: (longitude + index * 0.001) * (2 ** 31) / 180,
            gps_valid: true,
            gps_altitude: 100 + index * 2,
            gps_altitude_accuracy: 4,
        }));
        const ride = fromRecordedRide({elapsed: 20, records, altitude: 999,
            workout: {meta: {sportType: 'bike'}}}, 'gps-ride', Date.parse('2026-01-01T10:00:00Z'));
        expect(ride.indoor).toBe(false);
        expect(ride.route.latlngs).toHaveLength(20);
        expect(ride.routeStreams.altitude).toEqual(records.map(record => record.gps_altitude));
        expect(ride.altitudeSource).toBe('gps-altitude');
        expect(ride.route.latlngs[0][0]).toBeCloseTo(latitude);
        expect(degreesFromSemicircles(records[0].position_lat)).toBeCloseTo(latitude);

        const indoor = fromRecordedRide({elapsed: 20,
            records: records.map(record => ({...record, gps_valid: false}))}, 'indoor', 0);
        expect(indoor.indoor).toBe(true);
        expect(indoor.route).toBeNull();

        const course = fromRecordedRide({elapsed: 20, records: records.map((record, index) => ({
            ...record,
            position_lat: 10 * (2 ** 31) / 180,
            position_long: 10 * (2 ** 31) / 180,
            gps_position_lat: record.position_lat,
            gps_position_long: record.position_long,
            gps_altitude: 100 + index * 2,
        }))}, 'course', Date.parse('2026-01-01T10:00:00Z'));
        expect(course.route.latlngs[0][0]).toBeCloseTo(latitude);
        expect(course.route.latlngs.at(-1)[0]).toBeCloseTo(latitude);
    });
    test('does not treat interrupted recording as contiguous power samples', () => {
        const raw = fromRecordedRide({elapsed: 60, records: [{timestamp: 1000, power: 100},
            {timestamp: 5000, power: 200}]}, 'ride', Date.parse('2026-01-01T09:00:00Z'));
        expect(raw.streams.power).toBeUndefined();
    });
    test('missing or disconnected sensors never become measured zero-power rides', () => {
        const records = Array.from({length: 60}, (_, i) => ({
            timestamp: Date.parse('2026-01-01T09:00:00Z') + i * 1000,
            power: 0, heart_rate: 140, powerValid: false, heartRateValid: false,
        }));
        const raw = fromRecordedRide({elapsed: 60, records, powerAvg: 0, heartRateAvg: 140,
            heartRateMax: 150, ftp: 250}, 'ride', records[0].timestamp);
        const activity = normalizeActivity(raw, profile);
        expect(activity.averagePower).toBeNull();
        expect(activity.averageHeartRate).toBeNull();
        expect(activity.maximumHeartRate).toBeNull();
        expect(activity.hasPower).toBe(false);
        expect(activity.hasHeartRate).toBe(false);
        expect(activity.loadMetrics.power.value).toBeNull();
    });
    test('connected zero-watt samples remain valid measurements, never fabricated data', () => {
        const records = Array.from({length: 60}, (_, i) => ({
            timestamp: Date.parse('2026-01-01T09:00:00Z') + i * 1000,
            power: 0, heart_rate: 140, powerValid: true, heartRateValid: true,
        }));
        const db = {elapsed: 60, records, powerAvg: 0, heartRateAvg: 140, ftp: 250};
        const complete = normalizeActivity(fromRecordedRide(db, 'ride', records[0].timestamp), profile);
        expect(complete.averagePower).toBe(0);
        expect(complete.normalizedPower).toBe(0);
        expect(complete.hasPower).toBe(true);
        expect(complete.hasHeartRate).toBe(true);
    });
    test('a brief sensor dropout keeps the measured seconds and their load instead of erasing the ride', () => {
        const records = Array.from({length: 1800}, (_, i) => ({
            timestamp: Date.parse('2026-01-01T09:00:00Z') + i * 1000,
            power: 200, heart_rate: 140, powerValid: true, heartRateValid: true,
        }));
        records[900].powerValid = false;
        records[901].power = NaN;
        const raw = fromRecordedRide({elapsed: 1800, records, powerAvg: 199, ftp: 250},
            'ride', records[0].timestamp);
        expect(raw.streams.power).toHaveLength(1798);
        expect(raw.averagePower).toBeNull();
        const activity = normalizeActivity(raw, profile);
        expect(activity.averagePower).toBe(200);
        expect(activity.averagePowerCalculation.source).toBe('derived-stream-mean');
        expect(activity.normalizedPower).toBe(200);
        expect(activity.loadMetrics.power.value).toBeCloseTo(32);
        expect(activity.hasPower).toBe(true);
        expect(activity.hasHeartRate).toBe(true);
    });
    test('a sustained sensor dropout still leaves load unavailable instead of passing off partial data', () => {
        const records = Array.from({length: 60}, (_, i) => ({
            timestamp: Date.parse('2026-01-01T09:00:00Z') + i * 1000,
            power: i < 30 ? 200 : 0, heart_rate: 140, powerValid: i < 30, heartRateValid: true,
        }));
        const raw = fromRecordedRide({elapsed: 60, records, powerAvg: 100, ftp: 250},
            'ride', records[0].timestamp);
        expect(raw.streams.power).toBeUndefined();
        expect(raw.averagePower).toBeNull();
        const activity = normalizeActivity(raw, profile);
        expect(activity.hasPower).toBe(false);
        expect(activity.loadMetrics.power.value).toBeNull();
    });
    test('interleaved RR-interval payloads do not break stream contiguity', () => {
        const records = [];
        for(let i = 0; i < 60; i++) {
            records.push({timestamp: Date.parse('2026-01-01T09:00:00Z') + i * 1000,
                power: 200, heart_rate: 140, powerValid: true, heartRateValid: true});
            records.push({time: [900, 500]});
        }
        const raw = fromRecordedRide({elapsed: 60, records, powerAvg: 200, ftp: 250},
            'ride', records[0].timestamp);
        expect(raw.streams.power).toHaveLength(60);
        expect(raw.streams.heartRate).toHaveLength(60);
        const activity = normalizeActivity(raw, profile);
        expect(activity.normalizedPower).toBe(200);
        expect(activity.loadMetrics.power.value).not.toBeNull();
    });
    test('uses the athlete time zone at midnight and DST boundaries', () => {
        expect(localDay('2026-01-01T23:30:00Z', 'Europe/Paris')).toBe('2026-01-02');
        expect(localDay('2026-03-29T22:30:00Z', 'Europe/Paris')).toBe('2026-03-30');
    });
});

describe('versioned rider-state estimation', () => {
    test('recovers synthetic CP and W-prime without equating CP and FTP', () => {
        const fit = estimateCriticalPower([120, 360, 720].map(seconds =>
            ({seconds, watts: 250 + 18000 / seconds, maximal: true})));
        expect(fit.cp).toBe(250);
        expect(fit.wPrime).toBe(18000);
        expect(fit.fitQuality).toBeCloseTo(1);
        expect(fit.version).toBeDefined();
    });
    test.each([
        [], [{seconds: 300, watts: 300, maximal: true}],
        [120, 130, 140].map(seconds => ({seconds, watts: 400, maximal: true})),
        [120, 360, 720].map(seconds => ({seconds, watts: 250 + 18000 / seconds})),
        [120, 360, 720].map(seconds => ({seconds, watts: 900 + 18000 / seconds, maximal: true})),
    ].map(efforts => [efforts]))('rejects insufficient, unconfirmed, narrow or implausible fits', efforts => {
        expect(estimateCriticalPower(efforts).cp).toBeNull();
    });
    test('rolling best powers are exact and missing efforts never prove decline', () => {
        const a = ride({duration: 60, streams: {power: [...Array(30).fill(100), ...Array(30).fill(300)]}});
        const curve = powerDuration([a], 75);
        expect(curve.find(p => p.seconds === 30).watts).toBe(300);
        expect(curve.find(p => p.seconds === 60).watts).toBe(200);
        expect(curve.find(p => p.seconds === 180).watts).toBeNull();
        expect(estimateState([a], profile, start).performanceComparison).toMatch(/not evidence/);
    });
    test('EW load handles days without rides, uses exact exponential coefficients and never mixes units', () => {
        const a = ride({normalizedPower: 250, rpe: 4});
        const s = estimateState([a], profile, start);
        expect(s.chronicLoad).toBeCloseTo(100 * (1 - Math.exp(-1 / 42)));
        expect(s.acuteLoad).toBeCloseTo(100 * (1 - Math.exp(-1 / 7)));
        expect(s.formBalance).toBeCloseTo(s.chronicLoad - s.acuteLoad);
        const mixed = estimateState([a, ride({id: 'other', start: `${addDays(start, -1)}T09:00:00Z`})], profile, start);
        expect(mixed.loadSource).toBe('duration');
        expect(mixed.weeklyLoad).toBe(120);
        expect(mixed.loadExplanation).toMatch(/not direct biological/);
    });
    test('state uses rolling windows, ignores future/noncycling rides, and explains missing metrics', () => {
        const a = ride({start: `${addDays(start, 1)}T09:00:00Z`});
        const s = estimateState([a, ride({id: 'run', sport: 'running'})], profile, start);
        expect(s.activityCount).toBe(0);
        expect(s.chronicLoad).toBeNull();
        expect(s.weeklyLoad).toBeNull();
        expect(s.criticalPower.cp).toBeNull();
        expect(s.maximumAerobicPower.reason).toBeTruthy();
        expect(s.readiness.status).toBe('unknown');
        expect(s.sufficiency).toBe('insufficient');
    });
    test('other-sport load stays separate but its recent high RPE contributes to fatigue caution', () => {
        const run = normalizeActivity({id: 'cross-training', sport: 'running',
            start: `${start}T09:00:00Z`, duration: 3600, distance: 8000, rpe: 9}, profile);
        const state = estimateState([run], profile, start);
        expect(state.activityCount).toBe(0);
        expect(state.weeklyLoad).toBeNull();
        expect(state.readiness.status).toBe('caution');
        expect(state.warnings.join(' ')).toMatch(/Other-sport duration is not combined/);
    });
    test('configurable windows and explicit feedback change readiness', () => {
        const a = ride({feedback: {sleepQuality: 1, muscleSoreness: 5}});
        const s = estimateState([a], profile, start, {longDays: 30, chronicDays: 20});
        expect(s.dailyLoad).toHaveLength(30);
        expect(s.readiness.status).toBe('caution');
        expect(s.readiness.concerns).toHaveLength(3);
        expect(() => estimateState([], profile, start, {chronicDays: 0})).toThrow();
    });
    test('a single poor-sleep report is monitoring only; missing subjective data stays unknown', () => {
        const lowSleep = ride({feedback: {sleepQuality: 1}});
        const monitored = estimateState([lowSleep], profile, start);
        expect(monitored.readiness.status).toBe('monitor');
        expect(monitored.readiness.confidence).toBe('low');
        expect(monitored.readiness.reason).toMatch(/not independently reduce training/);
        expect(estimateState([], profile, start).readiness.status).toBe('unknown');
        expect(estimateState([ride({feedback: {muscleSoreness: 4}})], profile, start)
            .readiness.status).toBe('monitor');
    });
    test('a uniform week raises high monotony as a monitoring-only readiness signal (Foster 1998)', () => {
        const flat = i => normalizeActivity({id: `flat-${i}`, start: `${addDays(start, i - 7)}T09:00:00Z`,
            duration: 3600, normalizedPower: 200, averageHeartRate: 120, rpe: 4}, profile);
        const uniform = estimateState(Array.from({length: 7}, (_, i) => flat(i)), profile, start);
        expect(uniform.readiness.signals.highMonotony).toBe(true);
        expect(uniform.readiness.status).toBe('monitor');
        expect(uniform.readiness.concerns.join(' ')).toMatch(/monitoring signal, not a diagnosis/);
        const minutes = [45, 15, 75, 20, 95, 25, 55];
        const varied = estimateState(minutes.map((m, i) => normalizeActivity({
            id: `varied-${i}`, start: `${addDays(start, i - 7)}T09:00:00Z`, duration: m * 60,
            normalizedPower: 200, rpe: 4}, profile)), profile, start);
        expect(varied.readiness.signals.highMonotony).toBe(false);
        expect(varied.readiness.status).toBe('unknown');
        expect(() => estimateState([], profile, start, {readinessMonotonyThreshold: 0})).toThrow(/configuration/);
        expect(() => estimateState([], profile, start, {readinessMonotonyScore: 11})).toThrow(/configuration/);
    });
    test('running pace load is grade-adjusted (Minetti 2002) while average speed stays measured', () => {
        const runner = {...profile, sport: 'running', ftp: null, thresholdPace: 300, powerMeter: false};
        const run = elevation => normalizeActivity({id: 'run', sport: 'running', start: `${start}T07:00:00Z`,
            duration: 3600, distance: 10000, elevation, rpe: 5}, runner);
        const flat = run(null), hilly = run(500);
        expect(hilly.averageSpeed).toBe(flat.averageSpeed);
        expect(hilly.loadMetrics.pace.value).toBeCloseTo(flat.loadMetrics.pace.value * 1.15 ** 2, 5);
        expect(hilly.loadMetrics.pace.inputs.elevation).toBe(500);
        expect(hilly.loadMetrics.pace.inputs.runGradeAdjustment).toBe(3);
        expect(() => estimateState([], profile, start, {runGradeAdjustment: 21})).toThrow(/configuration/);
    });
    test('heart-rate zones anchor to the threshold heart rate when it is declared', () => {
        const lthrProfile = {...profile, thresholdHeartRate: 168};
        const a = ride({duration: 4, streams: {heartRate: [130, 150, 165, 175]}});
        const zones = intensityDistribution([a], lthrProfile);
        expect(zones.heartRate.reference).toBe(168);
        expect(zones.heartRate.referenceBasis).toBe('thresholdHeartRate');
        expect(zones.heartRate.thresholds).toEqual([0.81, 0.89, 0.95, 1.03]);
        expect(zones.heartRate.seconds).toEqual([1, 0, 1, 1, 1]);
        expect(zones.heartRate.threeZoneSeconds).toEqual([1, 2, 1]);
        expect(intensityDistribution([a], profile).heartRate.referenceBasis).toBe('maxHeartRate');
    });
    test('heart-rate load uses Banister TRIMP and heart rate precedes session RPE as load source', () => {
        const a = ride({averageHeartRate: 120, rpe: 5});
        expect(a.loadMetrics.heartRate.value).toBeCloseTo(60 * 0.5 * 0.64 * Math.exp(1.92 * 0.5));
        expect(a.loadMetrics.heartRate.inputs).toMatchObject({restingHeartRate: 50, maxHeartRate: 190});
        expect(estimateState([a], profile, start).loadSource).toBe('heartRate');
    });
    test('extreme soreness or leg fatigue alone reaches caution; extreme soreness points to pain reporting', () => {
        for(const feedback of [{muscleSoreness: 5}, {legFreshness: 1}]) {
            expect(estimateState([ride({feedback})], profile, start).readiness.status).toBe('caution');
        }
        expect(estimateState([ride({feedback: {muscleSoreness: 5}})], profile, start).readiness.concerns.join(' '))
            .toMatch(/report pain to pause training and seek a qualified assessment/);
    });
    test('data sufficiency does not depend on owning a power meter', () => {
        const unpowered = {...profile, powerMeter: false, ftp: null};
        const rides = Array.from({length: 14}, (_, i) => normalizeActivity({id: `hr-ride-${i}`,
            start: `${addDays(start, -i * 2)}T09:00:00Z`, duration: 3600, averageHeartRate: 130, rpe: 4}, unpowered));
        expect(estimateState(rides, unpowered, start).sufficiency).toBe('supported');
        expect(estimateState(rides.slice(0, 3), unpowered, start).sufficiency).not.toBe('supported');
    });
    test('readiness and CP decision thresholds are configurable and validated', () => {
        const highRpe = ride({rpe: 8});
        expect(estimateState([highRpe], profile, start, {
            readinessHighRpe: 7, readinessCautionScore: 2,
        }).readiness.status)
            .toBe('caution');
        expect(() => estimateState([], profile, start, {weeklyHardTimeShare: 1.2})).toThrow(/configuration/);
        expect(() => estimateState([], profile, start, {
            readinessCautionScore: 1, readinessSleepScore: 1,
        })).toThrow(/configuration/);
    });
    test('RPE after a matched session is judged against the planned effort', () => {
        const hard = ride({rpe: 9, feedback: {legFreshness: 2}});
        const matched = expected => [{date: hard.day, status: 'completed', activityId: hard.id, expectedRpe: expected}];
        expect(estimateState([hard], profile, start).readiness.status).toBe('caution');
        expect(estimateState([hard], profile, start, {}, matched(8)).readiness.status).toBe('monitor');
        expect(estimateState([hard], profile, start, {}, matched(4)).readiness.status).toBe('caution');
        const maximal = ride({rpe: 10, feedback: {legFreshness: 2}});
        expect(estimateState([maximal], profile, start, {},
            [{date: maximal.day, status: 'completed', activityId: maximal.id, expectedRpe: 9}]).readiness.status)
            .toBe('caution');
        const unexpectedlyHard = ride({rpe: 8});
        expect(estimateState([unexpectedlyHard], profile, start, {},
            [{date: unexpectedlyHard.day, status: 'completed', activityId: unexpectedlyHard.id,
                expectedRpe: 3}]).readiness.status).toBe('caution');
        expect(() => estimateState([], profile, start, {readinessRpeMargin: -1})).toThrow(/configuration/);
    });
    test('only successfully completed sessions contribute to family progression history', () => {
        const outcomes = [
            {date: start, family: 'threshold', status: 'completed', quality: 0.9, progressionEligible: true},
            {date: start, family: 'threshold', status: 'substituted', quality: 0.79},
            {date: start, family: 'aerobic', status: 'missed', quality: null},
        ];
        const s = estimateState([], profile, start, {}, outcomes);
        expect(s.successfulSessionsByFamily).toEqual({threshold: 1, aerobic: 0});
    });
    test('power and HR distributions retain separate references and thresholds', () => {
        const a = ride({duration: 3, streams: {power: [100, 250, 300], heartRate: [100, 150, 185]}});
        const zones = intensityDistribution([a], profile);
        expect(zones.power.threeZoneSeconds).toEqual([1, 1, 1]);
        expect(zones.heartRate.threeZoneSeconds).toEqual([1, 1, 1]);
        expect(zones.power.reference).toBe(250);
        expect(zones.heartRate.reference).toBe(190);
    });
    test('durability requires paired steady endurance data and rejects unsuitable rides', () => {
        expect(estimateDurability(history()).value).toBeNull();
        const a = ride({streams: {power: Array(3600).fill(150),
            heartRate: [...Array(2100).fill(120), ...Array(1500).fill(132)]}});
        const observations = estimateDurability([a]).value;
        expect(observations).toHaveLength(1);
        expect(observations[0].decoupling).toBeCloseTo(1 - 120 / 132);
        expect(estimateDurability([ride({streams: {power: Array(3600).fill(300),
            heartRate: Array(3600).fill(120)}})]).value).toBeNull();
    });
});
