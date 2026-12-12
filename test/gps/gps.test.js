/**
 * Pure GPS math for outdoor run sessions: semicircle conversion for the FIT position, the
 * distance between fixes (with the accuracy jitter gate), pace, speed smoothing and the
 * per-fix state application that decides distance, quality and the free-run kilometre split.
 * Browser callback and watch lifecycle behavior is mocked here; real hardware remains a browser
 * journey check.
 */

/** @jest-environment jsdom */
jest.mock('../../src/db.js', () => ({db: {}}));

import { db } from '../../src/db.js';
import { applyFix, fixDistance, mapGpsError, paceFor, smoothSpeed, startGps, stopGps,
    toSemicircles, GPS_WATCH_OPTIONS, SPLIT_METRES, STALE_FIX_MAX_AGE_MS,
    WEAK_ACCURACY_METRES } from '../../src/gps.js';

const freshState = () => ({watchId: null, lastPoint: null, lastFixAt: 0, speed: 0,
    nextSplit: SPLIT_METRES});

test('FIT semicircles convert from degrees', () => {
    expect(toSemicircles(0)).toBe(0);
    expect(toSemicircles(90)).toBe(2 ** 30);
    expect(toSemicircles(-90)).toBe(-(2 ** 30));
    expect(toSemicircles(45)).toBe(Math.round(45 * 2 ** 31 / 180));
});

test('fix distance ignores missing points, repeats and accuracy-sized jitter', () => {
    const here = [51.5, -0.12];
    expect(fixDistance(null, here)).toBe(0);
    expect(fixDistance(here, here)).toBe(0);
    expect(fixDistance(here, [here[0], here[1] + 0.000001], 50)).toBe(0);
    // One thousandth of a degree of longitude at the equator is about 111 metres.
    const metres = fixDistance([0, 0], [0, 0.001], 0);
    expect(metres).toBeGreaterThan(100);
    expect(metres).toBeLessThan(125);
    expect(fixDistance(here, null)).toBe(0);
});

test('pace is seconds per kilometre and missing input decides nothing', () => {
    expect(paceFor(1000, 300)).toBe(300);
    expect(paceFor(5000, 1500)).toBe(300);
    expect(paceFor(0, 300)).toBe(null);
    expect(paceFor(1000, 0)).toBe(null);
    expect(paceFor(null, 300)).toBe(null);
});

test('speed smoothing tracks movement and floors standing at exactly zero', () => {
    expect(smoothSpeed(0, 3)).toBe(3);
    expect(smoothSpeed(3, 6)).toBe(4);
    expect(smoothSpeed(4, 0)).toBe(0);
    expect(smoothSpeed(4, undefined)).toBe(0);
});

test('a first fix reports quality and speed but covers no ground', () => {
    const live = {watchStatus: 'started', workoutStatus: 'started', distance: 0};
    const state = freshState();
    const result = applyFix(live, {latitude: 51.5, longitude: -0.12, accuracy: 10, speed: 3},
        state, {now: 1000});
    expect(result.split).toBe(false);
    expect(result.position).toEqual({position_lat: toSemicircles(51.5),
        position_long: toSemicircles(-0.12), gps: true,
        gps_altitude: null, gps_altitude_accuracy: null});
    expect(live.gpsStatus).toBe('active');
    expect(live.gpsAccuracy).toBe(10);
    expect(live.speed).toBe(3);
    expect(live.distance).toBe(0);
    expect(live.gpsRoute).toEqual([[51.5, -0.12]]);
});

test('distance and position only advance while the watch is started', () => {
    // A separate tracker state per scenario: a stopped watch has no GPS watch active at all
    // (stopGps resets the tracker), so fixes never bridge two sessions.
    const stoppedState = freshState();
    const stopped = {watchStatus: 'stopped', workoutStatus: 'started', distance: 0};
    expect(applyFix(stopped, {latitude: 51.5, longitude: -0.12, accuracy: 10, speed: 3},
        stoppedState, {now: 1000}).position).toBe(null);

    const state = freshState();
    const live = {watchStatus: 'started', workoutStatus: 'started', distance: 0};
    const first = applyFix(live, {latitude: 0, longitude: 0, accuracy: 10, speed: null},
        state, {now: 1000});
    expect(first.position).not.toBe(null);
    expect(live.distance).toBe(0);
    // 0.01 degrees of longitude at the equator is about 1112 metres.
    applyFix(live, {latitude: 0, longitude: 0.01, accuracy: 10, speed: null},
        state, {now: 61000});
    expect(live.distance).toBeGreaterThan(1000);
    expect(live.speed).toBeGreaterThan(0);
});

test('a free run marks a split at every covered kilometre', () => {
    const live = {watchStatus: 'started', workoutStatus: 'stopped', distance: 0};
    const state = freshState();
    applyFix(live, {latitude: 0, longitude: 0, accuracy: 10, speed: null}, state, {now: 1000});
    const result = applyFix(live, {latitude: 0, longitude: 0.01, accuracy: 10, speed: null},
        state, {now: 61000});
    expect(result.split).toBe(true);
    expect(live.distance).toBeGreaterThan(SPLIT_METRES);
    // The next split only lands after another full kilometre.
    const second = applyFix(live, {latitude: 0, longitude: 0.0101, accuracy: 10, speed: null},
        state, {now: 121000});
    expect(second.split).toBe(false);
});

test('weak fixes report a weak signal and standing fixes report exactly zero speed', () => {
    const live = {watchStatus: 'started', workoutStatus: 'started', distance: 0};
    const state = freshState();
    const weak = applyFix(live, {latitude: 51.5, longitude: -0.12,
        accuracy: WEAK_ACCURACY_METRES + 1, speed: 3}, state, {now: 1000});
    expect(weak).toEqual({position: null, split: false});
    expect(live.gpsStatus).toBe('weak');
    expect(live.distance).toBe(0);
    expect(live.speed).toBeUndefined();
    expect(live.gpsRoute).toEqual([[51.5, -0.12]]);
    applyFix(live, {latitude: 51.5, longitude: -0.12, accuracy: 10, speed: 0},
        state, {now: 2000});
    expect(live.speed).toBe(0);
    expect(live.gpsStatus).toBe('active');
});

test('missing accuracy is weak rather than a confident GPS fix', () => {
    const live = {watchStatus: 'started', workoutStatus: 'started', distance: 0};
    const state = freshState();
    const result = applyFix(live, {latitude: 51.5, longitude: -0.12,
        accuracy: undefined, speed: 3}, state, {now: 1000});
    expect(result).toEqual({position: null, split: false});
    expect(live).toMatchObject({gpsStatus: 'weak', gpsAccuracy: null, distance: 0});
});

test('browser timestamps drive elapsed speed instead of callback wall time', () => {
    const live = {watchStatus: 'started', workoutStatus: 'started', distance: 0};
    const state = freshState();
    applyFix(live, {latitude: 0, longitude: 0, accuracy: 10, timestamp: 1000},
        state, {now: 1000});
    const result = applyFix(live, {latitude: 0, longitude: 0.01, accuracy: 10,
        timestamp: 61000}, state, {now: 61000});
    expect(result.position).not.toBe(null);
    expect(live.distance).toBeGreaterThan(1000);
    expect(live.speed).toBeGreaterThan(0);
});

test('stale and future-dated fixes are rejected without changing live state', () => {
    const live = {watchStatus: 'started', workoutStatus: 'started', distance: 25,
        gpsStatus: 'active', gpsAccuracy: 10};
    const state = freshState();
    const stale = applyFix(live, {latitude: 0, longitude: 0.01, accuracy: 10,
        timestamp: 1000}, state, {now: 1000 + STALE_FIX_MAX_AGE_MS + 1});
    expect(stale).toEqual({position: null, split: false});
    expect(live).toMatchObject({distance: 25, gpsStatus: 'active', gpsAccuracy: 10});
    expect(state.lastPoint).toBe(null);

    const future = applyFix(live, {latitude: 0, longitude: 0.01, accuracy: 10,
        timestamp: 6001}, state, {now: 1000});
    expect(future).toEqual({position: null, split: false});
    expect(live).toMatchObject({distance: 25, gpsStatus: 'active', gpsAccuracy: 10});
});

test('invalid fixes change nothing', () => {
    const live = {watchStatus: 'started', workoutStatus: 'started', distance: 0};
    const state = freshState();
    expect(applyFix(live, null, state)).toEqual({position: null, split: false});
    expect(applyFix(live, {latitude: NaN, longitude: 0, accuracy: 10}, state))
        .toEqual({position: null, split: false});
    expect(live.distance).toBe(0);
});

test('cycling GPS capture records position and altitude without changing trainer metrics', () => {
    const state = freshState();
    const live = {watchStatus: 'started', workoutStatus: 'started',
        distance: 25, speed: 8};
    applyFix(live, {latitude: 0, longitude: 0, accuracy: 8,
        altitude: 120, altitudeAccuracy: 4, speed: 8},
    state, {now: 1000, movementAuthoritative: false});
    const result = applyFix(live, {latitude: 0, longitude: 0.001, accuracy: 8,
        altitude: 125, altitudeAccuracy: 4, speed: 8},
    state, {now: 2000, movementAuthoritative: false});
    expect(live).toMatchObject({distance: 25, speed: 8});
    expect(result).toMatchObject({split: false, position: {
        gps_altitude: 125, gps_altitude_accuracy: 4, gps: true,
    }});
});

test('GPS errors map permission, timeout and positioning failures distinctly', () => {
    expect(mapGpsError({code: 1})).toBe('denied');
    expect(mapGpsError({code: 2})).toBe('unavailable');
    expect(mapGpsError({code: 3})).toBe('timeout');
    expect(mapGpsError({code: 99})).toBe('unavailable');
    expect(mapGpsError(null)).toBe('unavailable');
});

test('GPS watch starts with high accuracy and clears its session watch on stop', () => {
    stopGps({geolocation: null});
    const geolocation = {
        watchPosition: jest.fn(() => 42),
        clearWatch: jest.fn(),
    };
    startGps({geolocation});
    expect(geolocation.watchPosition).toHaveBeenCalledWith(expect.any(Function),
        expect.any(Function), GPS_WATCH_OPTIONS);
    stopGps({geolocation});
    expect(geolocation.clearWatch).toHaveBeenCalledWith(42);
    expect(db.gpsStatus).toBe('off');
});

test('GPS callbacks apply weak-fix and timeout states through the live watch', () => {
    stopGps({geolocation: null});
    db.watchStatus = 'started';
    db.workoutStatus = 'started';
    db.workout = {meta: {outdoor: true}};
    db.distance = 0;
    db.gpsRoute = [];
    let success;
    let error;
    const geolocation = {
        watchPosition: jest.fn((onSuccess, onError) => {
            success = onSuccess;
            error = onError;
            return 73;
        }),
        clearWatch: jest.fn(),
    };
    startGps({geolocation});
    success({timestamp: Date.now(), coords: {
        latitude: 51.5, longitude: -0.12, accuracy: 60,
        altitude: 100, altitudeAccuracy: 5, speed: 3,
    }});
    expect(db.gpsStatus).toBe('weak');
    expect(db.gpsAccuracy).toBe(60);
    expect(db.distance).toBe(0);
    expect(db.gpsRoute).toEqual([[51.5, -0.12]]);
    error({code: 3});
    expect(db.gpsStatus).toBe('timeout');
    stopGps({geolocation});
    expect(db.gpsStatus).toBe('off');
    expect(geolocation.clearWatch).toHaveBeenCalledWith(73);
});
