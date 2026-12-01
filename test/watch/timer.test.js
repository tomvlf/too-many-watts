/**
 * Ride-clock tests: elapsed time must follow the wall-clock timestamp carried by worker ticks,
 * not the tick count, so a throttled or hidden tab cannot make workout steps, records or the
 * saved duration lag behind real time. The worker is replaced by a fake that emits ticks with
 * chosen timestamps; IndexedDB is replaced by a mock because the checkpoint backup is not under
 * test here.
 *
 * @jest-environment jsdom
 */

import { xf } from '../../src/functions.js';

jest.mock('../../src/storage/idb.js', () => ({idb: {
    put: jest.fn(async () => {}),
    putChecked: jest.fn(async () => {}),
    getAllChecked: jest.fn(async () => []),
    clear: jest.fn(async () => {}),
    setId: value => value,
}}));

import { FakeWorker } from './fake-worker.js';
import { watch } from '../../src/watch.js';

jest.mock('../../src/timer-worker.js', () => {
    const { FakeWorker: Fake } = jest.requireActual('./fake-worker.js');
    return { timer: new Fake() };
});

const T0 = 1_800_000_000_000; // fixed wall-clock origin

function freshDb() {
    return {
        elapsed: 0, lapTime: 0, stepTime: 0, intervalDuration: 0, stepDuration: 0,
        intervalIndex: 0, stepIndex: 0, watchStatus: 'stopped', workoutStatus: 'stopped',
        workout: {meta: {name: 'Test', category: 'Tempo'},
            intervals: [{duration: 10, steps: [{duration: 5, power: 0.8}, {duration: 5, power: 0.9}]}]},
        records: [], lap: [], laps: [], events: [],
        sources: {virtualState: 'speed'}, connectedDevices: {},
        power1s: 0, cadence: 0, speed: 0, speedVirtual: 0, heartRate: 0,
        distance: 0, slopeTarget: 0, altitude: 0, position_lat: 0, position_long: 0,
        smo2: 0, thb: 0, coreBodyTemperature: 0, skinTemperature: 0, rrInterval: [],
        lapStartTime: false, mode: 'erg', ftp: 250,
    };
}

let db;

beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(T0);
    db = freshDb();
    xf.create(db);
    watch.elapsed = 0;
    watch.elapsedBase = 0;
    watch.startStamp = 0;
    watch.lapTime = 0;
    watch.stepTime = 0;
    watch.intervalIndex = 0;
    watch.stepIndex = 0;
    watch.intervalDuration = 0;
    watch.stepDuration = 0;
    watch.state = 'stopped';
    watch.stateWorkout = 'stopped';
    watch.intervals = [];
    FakeWorker.instance.sent.length = 0;
});

afterEach(() => {
    jest.useRealTimers();
});

const worker = () => FakeWorker.instance;

function startRide() {
    xf.dispatch('ui:watchStart');
}

test('each tick advances elapsed by the wall-clock seconds since the clock started', () => {
    startRide();
    expect(worker().sent).toContain('start');
    worker().tick(T0 + 1000);
    expect(db.elapsed).toBe(1);
    worker().tick(T0 + 2000);
    expect(db.elapsed).toBe(2);
    expect(db.records).toHaveLength(2);
});

test('a legacy plain tick falls back to the current time', () => {
    startRide();
    jest.setSystemTime(T0 + 1000);
    worker().emit('tick');
    expect(db.elapsed).toBe(1);
});

test('a late tick replays every missed wall-clock second at once', () => {
    startRide();
    worker().tick(T0 + 5000);
    expect(db.elapsed).toBe(5);
    expect(db.records).toHaveLength(5);
});

test('a burst after a throttled gap advances workout steps by wall clock and finishes the workout', () => {
    xf.dispatch('db:workout', db); // announce the loaded workout through the db event
    startRide();
    xf.dispatch('ui:workoutStart');
    expect(db.stepTime).toBe(5);
    expect(db.workoutStatus).toBe('started');

    // 12 wall-clock seconds pass while the tab is hidden: one burst tick.
    worker().tick(T0 + 12000);

    expect(db.elapsed).toBe(12);
    expect(db.records).toHaveLength(12);
    // 5 s step used up -> second step; 10 s interval used up -> workout done.
    expect(db.workoutStatus).toBe('done');
});

test('pause folds the wall clock into the base and resume continues without double counting', () => {
    startRide();
    worker().tick(T0 + 3000);
    expect(db.elapsed).toBe(3);

    // The tab is hidden for 7 more wall-clock seconds, then paused at T0+10s.
    jest.setSystemTime(T0 + 10000);
    xf.dispatch('ui:watchPause');
    expect(worker().sent).toContain('pause');
    expect(db.watchStatus).toBe('paused');
    expect(watch.elapsedBase).toBe(10);

    // A stray tick while paused changes nothing; the folded base is what resume continues from.
    worker().tick(T0 + 11000);
    expect(db.elapsed).toBe(3);
    expect(watch.elapsedBase).toBe(10);

    jest.setSystemTime(T0 + 20000);
    xf.dispatch('ui:watchResume');
    worker().tick(T0 + 25000);
    expect(db.elapsed).toBe(15);
    expect(db.records).toHaveLength(15);
});

test('a restored session resumes from the checkpointed elapsed base', () => {
    // Simulate the restore path: clock stopped, checkpoint announces elapsed 42.
    xf.dispatch('db:elapsed', Object.assign(db, {elapsed: 42}));
    expect(watch.elapsed).toBe(42);
    expect(watch.elapsedBase).toBe(42);

    jest.setSystemTime(T0);
    xf.dispatch('ui:watchResume');
    worker().tick(T0 + 3000);
    expect(db.elapsed).toBe(45);
});

test('stop resets the wall-clock base so the next ride starts at zero', () => {
    startRide();
    worker().tick(T0 + 7000);
    expect(db.elapsed).toBe(7);
    watch.stop(true);
    expect(worker().sent).toContain('stop');
    expect(watch.elapsedBase).toBe(0);
    expect(watch.startStamp).toBe(0);
    expect(db.elapsed).toBe(0);
});

test('becoming visible while riding asks the worker for an immediate resync tick', () => {
    startRide();
    const setVisibility = value =>
        Object.defineProperty(document, 'visibilityState', {value, configurable: true});

    setVisibility('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(worker().sent).not.toContain('sync');

    setVisibility('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(worker().sent).toContain('sync');
});

test('no resync is requested while the clock is stopped', () => {
    Object.defineProperty(document, 'visibilityState', {value: 'visible', configurable: true});
    document.dispatchEvent(new Event('visibilitychange'));
    expect(worker().sent).not.toContain('sync');
});
