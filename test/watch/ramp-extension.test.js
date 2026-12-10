/**
 * Ramp-test extension through the live watch: a ramp test runs until failure, not until its
 * scripted steps end. When the last scripted step completes without a failure, the watch
 * appends the next escalated step (the workout's own progression, capped at the trainer power
 * limit) and playback continues, so the end-of-test estimate covers the extended steps too.
 * Every other workout, and every athlete-driven completion, finishes unchanged. The worker is
 * replaced by a fake that emits ticks with chosen timestamps; IndexedDB is mocked because the
 * checkpoint backup is not under test here.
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

// Three scripted 30 s steps climbing +0.06 FTP, the built-in ramp test's own progression.
const rampTest = (powers) => ({
    meta: {name: 'Ramp Test', category: 'Test', sportType: 'bike'},
    intervals: powers.map(power => ({duration: 30, steps: [{duration: 30, power}]})),
});

function freshDb(workout) {
    return {
        elapsed: 0, lapTime: 0, stepTime: 0, intervalDuration: 0, stepDuration: 0,
        intervalIndex: 0, stepIndex: 0, watchStatus: 'stopped', workoutStatus: 'stopped',
        workout,
        records: [], lap: [], laps: [], events: [],
        sources: {virtualState: 'speed'}, connectedDevices: {},
        // A strong athlete: 200 W against every target, pedalling at 90 rpm.
        power1s: 200, cadence: 90, powerTarget: 100, workoutBias: 0,
        speed: 0, speedVirtual: 0, heartRate: 0,
        distance: 0, slopeTarget: 0, altitude: 0, position_lat: 0, position_long: 0,
        smo2: 0, thb: 0, coreBodyTemperature: 0, skinTemperature: 0, rrInterval: [],
        lapStartTime: false, mode: 'erg', ftp: 250,
    };
}

let db;
const results = [];
xf.sub('watch:ftpTestResult', result => results.push(result));

beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(T0);
    db = freshDb(rampTest([0.5, 0.56, 0.62]));
    xf.create(db);
    results.length = 0;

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
    xf.dispatch('ui:workoutStart');
}

test('a ramp test appends the next escalated step instead of finishing', () => {
    xf.dispatch('db:workout', db);
    startRide();

    worker().tick(T0 + 90000);

    // The scripted 90 s ran out without a failure: the ramp continues at 0.62 + 0.06 FTP.
    expect(db.workoutStatus).toBe('started');
    expect(db.workout.intervals).toHaveLength(4);
    expect(db.workout.intervals[3]).toEqual({duration: 30, steps: [{duration: 30, power: 0.68}]});
    expect(db.intervalIndex).toBe(3);
    expect(db.stepIndex).toBe(0);
    expect(db.stepDuration).toBe(30);
    expect(db.stepTime).toBe(30);
    expect(db.lapTime).toBe(30);
    expect(db.records).toHaveLength(90);
});

test('the ramp escalates step over step until the trainer power cap ends it', () => {
    // ftp 250 W: 7.96 FTP is 1990 W, one more progression reaches 2005 W, past the 2000 W cap.
    db.workout = rampTest([7.84, 7.9]);
    db.workout.intervals.forEach(interval => {
        interval.duration = 10;
        interval.steps[0].duration = 10;
    });
    xf.dispatch('db:workout', db);
    startRide();

    // The last scripted step ends at 20 s without a failure: the ramp continues below the cap.
    worker().tick(T0 + 20000);
    expect(db.workoutStatus).toBe('started');
    expect(db.workout.intervals).toHaveLength(3);
    expect(db.workout.intervals[2].steps[0].power).toBe(7.96);

    // The appended step ends without a failure and no further step fits below the cap.
    worker().tick(T0 + 30000);
    expect(db.workoutStatus).toBe('done');
    expect(db.workout.intervals).toHaveLength(3);
});

test('failure during an extended step ends the test with an estimate over the extended seconds', () => {
    xf.dispatch('db:workout', db);
    startRide();
    worker().tick(T0 + 90000);
    expect(db.workout.intervals).toHaveLength(4);

    // The athlete collapses: ten seconds below 80% of the target fails the test.
    db.power1s = 0;
    worker().tick(T0 + 100000);

    expect(db.workoutStatus).toBe('done');
    // 90 s at 200 W plus the 10 failing seconds; the best rolling minute is 200 W, 75% of it 150 W.
    expect(db.records).toHaveLength(100);
    expect(results).toEqual([{ftp: 150, share: 0.75, window: 60, kind: 'ramp'}]);
});

test('a athlete-driven lap skip ends a ramp test without extending it', () => {
    xf.dispatch('db:workout', db);
    startRide();
    worker().tick(T0 + 35000);

    xf.dispatch('ui:watchLap'); // skip into the last interval
    expect(db.workoutStatus).toBe('started');

    xf.dispatch('ui:watchLap'); // skip again on the last interval: the athlete ends the test
    expect(db.workoutStatus).toBe('done');
    expect(db.workout.intervals).toHaveLength(3);
});

test('a non-test workout finishes at its scripted end unchanged', () => {
    db.workout = {meta: {name: 'Tempo Ride', category: 'Tempo', sportType: 'bike'},
        intervals: [{duration: 10, steps: [{duration: 5, power: 0.8}, {duration: 5, power: 0.9}]}]};
    xf.dispatch('db:workout', db);
    startRide();

    worker().tick(T0 + 10000);

    expect(db.workoutStatus).toBe('done');
    expect(db.workout.intervals).toHaveLength(1);
    expect(results).toEqual([]);
});

test('a twenty-minute test finishes at its scripted end without extending', () => {
    db.workout = {meta: {name: '20 Minute FTP Test', category: 'Test', sportType: 'bike'},
        intervals: [{duration: 10, steps: [{duration: 10, power: 0.9}]}]};
    xf.dispatch('db:workout', db);
    startRide();

    worker().tick(T0 + 10000);

    expect(db.workoutStatus).toBe('done');
    expect(db.workout.intervals).toHaveLength(1);
});
