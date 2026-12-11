/**
 * Checks the live page-state wiring in src/db.js: xf.reg handlers update the exported db proxy,
 * top-level assignments announce db:<field> events, and controls such as the mode lock, target
 * clamping and the distance gate behave as documented. The real module is imported (as in
 * test/coaching/ui.test.js); assertions read observable state and dispatched events, and a
 * stopped watch never accepts distance, so unavailable progress is not fabricated.
 */

/**
 * @jest-environment jsdom
 */

import { xf } from '../../src/functions.js';
import { db } from '../../src/db.js';

/** Record every payload sent to an app event; subscriptions are removed after each test. */
const record = event => {
    const seen = [];
    const wrapper = xf.sub(event, value => seen.push(value));
    subscriptions.push([event, wrapper]);
    return seen;
};

let subscriptions = [];

afterEach(() => {
    for(const [event, wrapper] of subscriptions) xf.unsub(event, wrapper);
    subscriptions = [];
});

test('ui:lock-set and ui:lock-toggle flip db.lock and announce db:lock', () => {
    const locks = record('db:lock');
    expect(db.lock).toBe(false);
    xf.dispatch('ui:lock-set');
    expect(db.lock).toBe(true);
    xf.dispatch('ui:lock-toggle');
    expect(db.lock).toBe(false);
    expect(locks).toEqual([true, false]);
});

test('ui:mode-set is ignored while locked and resends the matching target when unlocked', () => {    const powerTargets = record('ui:power-target-set');
    const resistanceTargets = record('ui:resistance-target-set');
    const slopeTargets = record('ui:slope-target-set');
    xf.dispatch('ui:lock-set');
    xf.dispatch('ui:mode-set', 'sim');
    expect(db.mode).toBe('erg');
    expect(powerTargets).toHaveLength(0);
    expect(resistanceTargets).toHaveLength(0);
    expect(slopeTargets).toHaveLength(0);
    xf.dispatch('ui:lock-set');
    xf.dispatch('ui:mode-set', 'sim');
    expect(db.mode).toBe('sim');
    expect(slopeTargets).toEqual([db.slopeTarget]);
    xf.dispatch('ui:mode-set', 'erg');
    expect(powerTargets).toEqual([db.powerTarget]);
    xf.dispatch('ui:mode-set', 'resistance');
    expect(resistanceTargets).toEqual([db.resistanceTarget]);
    xf.dispatch('ui:mode-set', 'erg');
});

test('target set/inc/dec clamp to the configured range and reject non-numeric input with the default', () => {
    xf.dispatch('ui:power-target-set', 250);
    expect(db.powerTarget).toBe(250);
    xf.dispatch('ui:power-target-inc');
    expect(db.powerTarget).toBe(260);
    xf.dispatch('ui:power-target-dec');
    expect(db.powerTarget).toBe(250);
    xf.dispatch('ui:power-target-set', 99999);
    expect(db.powerTarget).toBe(4000);
    xf.dispatch('ui:power-target-set', 'not-a-number');
    expect(db.powerTarget).toBe(0);

    xf.dispatch('ui:slope-target-set', '2.75');
    expect(db.slopeTarget).toBe(2.75);
    xf.dispatch('ui:slope-target-inc');
    expect(db.slopeTarget).toBe(3.25);
    xf.dispatch('ui:slope-target-set', 50);
    expect(db.slopeTarget).toBe(40);
    xf.dispatch('ui:slope-target-set', -50);
    expect(db.slopeTarget).toBe(-40);

    xf.dispatch('ui:resistance-target-set', 55);
    expect(db.resistanceTarget).toBe(55);
    xf.dispatch('ui:resistance-target-inc');
    expect(db.resistanceTarget).toBe(65);
    xf.dispatch('ui:resistance-target-set', 200);
    expect(db.resistanceTarget).toBe(100);

    xf.dispatch('ui:cadence-target-set', 90);
    expect(db.cadenceTarget).toBe(90);
    xf.dispatch('ui:cadence-target-set', 999);
    expect(db.cadenceTarget).toBe(255);
    xf.dispatch('ui:cadence-target-set', 90);
});

test('distance is only accepted while the watch is started', () => {
    expect(db.watchStatus).toBe('stopped');
    xf.dispatch('distance', 1000);
    expect(db.distance).toBe(0);
    db.watchStatus = 'started';
    xf.dispatch('distance', 1000);
    expect(db.distance).toBe(1000);
    db.watchStatus = 'stopped';
    xf.dispatch('distance', 5000);
    expect(db.distance).toBe(1000);
});

test('heart rate updates the live value, lap/average state and the ride maximum', () => {
    xf.dispatch('heartRate', 150);
    expect(db.heartRate).toBe(150);
    expect(db.heartRateMax).toBe(150);
    expect(db.heartRateLap).toBeDefined();
    expect(db.heartRateAvg).toBeDefined();
    xf.dispatch('heartRate', 140);
    expect(db.heartRate).toBe(140);
    expect(db.heartRateMax).toBe(150);
});

test('device connection events update connectedDevices', () => {
    xf.dispatch('ble:controllable:connected', {});
    expect(db.connectedDevices['ble:controllable']).toBe(true);
    xf.dispatch('ant:hrm:connected', {});
    expect(db.connectedDevices['ant:hrm']).toBe(true);
    xf.dispatch('ble:controllable:disconnected', {});
    expect(db.connectedDevices['ble:controllable']).toBe(false);
});

test('ant scan list deduplicates device numbers and clears on stop', () => {
    const found = record('db:antSearchList');
    xf.dispatch('ant:search:found', {deviceNumber: 1234, name: 'HRM'});
    xf.dispatch('ant:search:found', {deviceNumber: 1234, name: 'HRM'});
    xf.dispatch('ant:search:found', {deviceNumber: undefined});
    expect(db.antSearchList).toEqual([{deviceNumber: 1234, name: 'HRM'}]);
    xf.dispatch('ant:search:found', {deviceNumber: 5678});
    expect(db.antSearchList).toHaveLength(2);
    // In-place pushes announce the field (subscribers receive the live array);
    // duplicates and invalid discoveries do not announce.
    expect(found).toHaveLength(2);
    expect(found[0]).toHaveLength(2);
    xf.dispatch('ant:search:stopped');
    expect(db.antSearchList).toEqual([]);
    expect(found).toHaveLength(3);
    expect(found[2]).toEqual([]);
});

test('services merge into the stored provider flags', () => {
    xf.dispatch('services', {intervals: true});
    expect(db.services.intervals).toBe(true);
    expect(db.services.strava).toBe(false);
    xf.dispatch('services', {strava: true});
    expect(db.services.strava).toBe(true);
    expect(db.services.intervals).toBe(true);
    xf.dispatch('services', {intervals: false, strava: false});
});

test('volume controls step, mute and clamp within 0..100', () => {
    xf.dispatch('ui:volume-mute');
    expect(db.volume).toBe(0);
    xf.dispatch('ui:volume-up');
    expect(db.volume).toBe(10);
    xf.dispatch('ui:volume-up');
    expect(db.volume).toBe(20);
    xf.dispatch('ui:volume-down');
    expect(db.volume).toBe(10);
    xf.dispatch('ui:volume-mute');
    xf.dispatch('ui:volume-down');
    expect(db.volume).toBe(0);
});

test('page, data-tile, course and profile fields follow their ui events', () => {
    xf.dispatch('ui:page-set', 'workouts');
    expect(db.page).toBe('workouts');
    xf.dispatch('ui:data-tile-switch-set', 2);
    expect(db.dataTileSwitch).toBe(2);
    xf.dispatch('course:index', 3);
    expect(db.courseIndex).toBe(3);
    xf.dispatch('course:position', {position_lat: 52.1, position_long: 5.1});
    expect(db.position_lat).toBe(52.1);
    expect(db.position_long).toBe(5.1);
    // Intervals.icu is not connected in this simulated page, so manual FTP edits are allowed.
    xf.dispatch('ui:ftp-set', 300);
    expect(db.ftp).toBe(300);
    xf.dispatch('ui:ftp-set', 250);
});

test('course:position with a GPS fix records the position and keeps only finite altitude values', () => {
    xf.dispatch('course:position', {gps: true, position_lat: 52.2, position_long: 5.2,
        gps_altitude: 12.5, gps_altitude_accuracy: 4});
    expect(db.gpsPositionValid).toBe(true);
    expect(db.gpsPositionLat).toBe(52.2);
    expect(db.gpsPositionLong).toBe(5.2);
    expect(db.gpsAltitude).toBe(12.5);
    expect(db.gpsAltitudeAccuracy).toBe(4);
    // A missing or non-finite altitude is stored as null, never as a fabricated value.
    xf.dispatch('course:position', {gps: true, position_lat: 52.3, position_long: 5.3,
        gps_altitude: Number.NaN, gps_altitude_accuracy: Number.POSITIVE_INFINITY});
    expect(db.gpsPositionLat).toBe(52.3);
    expect(db.gpsAltitude).toBe(null);
    expect(db.gpsAltitudeAccuracy).toBe(null);
});


test('a new activity auto-detects FTP and threshold pace, applying only improvements', async () => {
    const {initializeCoaching, coachingService} = require('../../src/coaching/service.js');
    const service = await initializeCoaching(new (require('fake-indexeddb').IDBFactory)());
    // Let the fire-and-forget device-FTP follow finish before asserting the coach profile.
    const settle = async () => { for(let i = 0; i < 30; i++) await new Promise(resolve => setTimeout(resolve, 0)); };
    const now = Date.now();
    const power = new Array(1200).fill(400);
    // Cycling profile first: the 20-minute estimate must reach the device profile.
    service.data.profile = {id: 'athlete', sport: 'cycling', ftp: 250, weight: 70,
        experience: 'intermediate', typicalWeeklyHours: 6, maxWeeklyHours: 10,
        timeZone: 'UTC', availableDays: [1, 2, 3], maxSessionMinutes: {1: 60, 2: 60, 3: 60}};
    service.data.activities = [{id: 'ride-1', sport: 'cycling', start: new Date(now - 86400000).toISOString(),
        day: '2026-12-01', duration: 3600, streams: {power}}];
    xf.dispatch('coaching:changed');
    await settle();
    expect(db.ftp).toBe(380);
    expect(service.data.profile.ftp).toBe(380);
    // A weaker ride keeps the detected FTP.
    service.data.activities.push({id: 'ride-2', sport: 'cycling', start: new Date(now).toISOString(),
        day: '2026-12-02', duration: 3600, streams: {power: new Array(1200).fill(300)}});
    xf.dispatch('coaching:changed');
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(db.ftp).toBe(380);
    expect(service.data.profile.ftp).toBe(380);
    // A stronger ride replaces it and replans the active plan.
    service.data.activities.push({id: 'ride-3', sport: 'cycling', start: new Date(now + 86400000).toISOString(),
        day: '2026-12-03', duration: 3600, streams: {power: new Array(1200).fill(450)}});
    xf.dispatch('coaching:changed');
    await settle();
    expect(db.ftp).toBe(428);
    expect(service.data.profile.ftp).toBe(428);
    // Running: switching the profile sport and adding runs detects the faster pace.
    service.data.profile = {...service.data.profile, sport: 'running', thresholdPace: 400};
    service.data.activities.push(...[1, 2, 3].map(i => ({id: `run-${i}`, sport: 'running',
        start: new Date(now - i * 86400000).toISOString(), day: '2026-12-01',
        duration: 3000, distance: 10000})));
    xf.dispatch('coaching:changed');
    await settle();
    expect(service.data.profile.thresholdPace).toBeGreaterThan(300);
    expect(service.data.profile.thresholdPace).toBeLessThan(400);
    expect(service.data.profile.thresholdPaceSource).toBe('history-estimate');
    // Pace detection also works without Coach and while a cycling Coach is active.
    service.data.profile = null;
    await service.setThresholdPace(400, 'declared');
    service.data.activities.push({id: 'run-4', sport: 'running',
        start: new Date(now - 4 * 86400000).toISOString(), duration: 3000, distance: 10000});
    xf.dispatch('coaching:changed');
    await settle();
    expect(service.data.profile).toBeNull();
    expect(service.data.runningThresholdPace).toMatchObject({pace: 303, source: 'history-estimate'});

    service.data.profile = {id: 'athlete', sport: 'cycling', ftp: 250, weight: 70,
        experience: 'intermediate', typicalWeeklyHours: 6, maxWeeklyHours: 10,
        timeZone: 'UTC', availableDays: [1, 2, 3], maxSessionMinutes: {1: 60, 2: 60, 3: 60}};
    await service.setThresholdPace(400, 'declared');
    service.data.activities.push({id: 'run-5', sport: 'running',
        start: new Date(now - 5 * 86400000).toISOString(), duration: 3000, distance: 10000});
    xf.dispatch('coaching:changed');
    await settle();
    expect(service.data.profile.sport).toBe('cycling');
    expect(service.data.runningThresholdPace).toMatchObject({pace: 303, source: 'history-estimate'});
}, 20000);

test('automatic pace detection waits for an in-flight coaching save', async () => {
    const {initializeCoaching} = require('../../src/coaching/service.js');
    const service = await initializeCoaching(new (require('fake-indexeddb').IDBFactory)());
    service.data.profile = null;
    await service.setThresholdPace(400, 'declared');
    service.data.activities.push(...[1, 2, 3].map(i => ({id: `run-during-save-${i}`, sport: 'running',
        start: new Date().toISOString(), duration: 3000, distance: 10000})));
    const errors = record('coaching:error');
    const originalSet = service.storage.setItem.bind(service.storage);
    let release;
    const write = jest.spyOn(service.storage, 'setItem').mockImplementationOnce((key, value) =>
        new Promise((resolve, reject) => {
            release = () => originalSet(key, value).then(resolve, reject);
        }));
    try {
        const pending = service.commit(JSON.parse(JSON.stringify(service.data)));
        xf.dispatch('coaching:changed');
        await Promise.resolve();
        await Promise.resolve();
        release();
        await pending;
        for(let i = 0; i < 30 && service.data.runningThresholdPace.pace === 400; i++) {
            await new Promise(resolve => setTimeout(resolve, 0));
        }
        expect(errors).toEqual([]);
        expect(service.data.runningThresholdPace).toMatchObject({pace: 303, source: 'history-estimate'});
    } finally {
        write.mockRestore();
    }
}, 20000);
