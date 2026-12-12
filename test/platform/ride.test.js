/**
 * Checks the ride profile independently of sensors: prescribed steps determine watts and duration,
 * while interval/countdown state determines position through pauses and skips. Free rides and
 * distance-only courses must not gain an invented timed power chart.
 */
import { ridePowerZone, rideTimeline, ridePosition, rideProfile, runTimeline, runProfile,
    runProfileZone, sessionStatus, describeNextStep } from '../../src/platform/ride.js';

const watts = (power, ftp) => power < 9 ? Math.round(power * ftp) : power;
const workout = {intervals: [
    {duration: 120, steps: [{duration: 60, power: .5, cadence: 80}, {duration: 60, power: .75, cadence: 90}]},
    {duration: 60, steps: [{duration: 60, power: 300}]},
]};

test('power timeline uses exact timed steps, absolute watts and cadence rather than sensor readings', () => {
    const timeline = rideTimeline(workout, 200, watts);
    expect(timeline.duration).toBe(180);
    expect(timeline.maximumPower).toBe(300);
    expect(timeline.intervals.map(interval => interval.start)).toEqual([0, 120]);
    expect(timeline.intervals.flatMap(interval => interval.steps.map(step => step.power))).toEqual([100, 150, 300]);
    const graph = String(rideProfile(timeline));
    expect(graph).toContain('1:00 / 150 W / Z3 · Tempo / 90 rpm');
    expect(graph).toContain('Z1 · Recovery');
    expect(graph).toContain('data-zone="Z7 · Neuromuscular"');
    expect(graph).toContain('id="ride-profile-cursor"');
    expect(graph).not.toMatch(/NaN|Infinity|undefined/);
});

test('classifies absolute power against the athlete FTP', () => {
    expect(ridePowerZone(100, 200).name).toBe('Z1 · Recovery');
    expect(ridePowerZone(200, 200).name).toBe('Z5 · VO2');
    expect(ridePowerZone(300, 200).name).toBe('Z7 · Neuromuscular');
    expect(ridePowerZone(200, null)).toBeNull();
});

test('position follows the workout timeline through steps, pause, skip, recovery and completion', () => {
    const timeline = rideTimeline(workout, 200, watts);
    expect(ridePosition(timeline, {workoutStatus: 'stopped', elapsed: 900})).toBe(0);
    expect(ridePosition(timeline, {workoutStatus: 'started', intervalIndex: 0, stepIndex: 1, lapTime: 30})).toBe(90);
    expect(ridePosition(timeline, {workoutStatus: 'started', watchStatus: 'paused', intervalIndex: 0, lapTime: 30})).toBe(90);
    expect(ridePosition(timeline, {workoutStatus: 'started', intervalIndex: 1, lapTime: 60, elapsed: 5})).toBe(120);
    expect(ridePosition(timeline, {workoutStatus: 'started', intervalIndex: 1, lapTime: -5})).toBe(180);
    expect(ridePosition(timeline, {workoutStatus: 'started', intervalIndex: 1, lapTime: 100})).toBe(120);
    expect(ridePosition(timeline, {workoutStatus: 'done'})).toBe(180);
});

test('free rides and distance-based courses do not invent a timed power profile', () => {
    expect(rideTimeline({}, 200, watts)).toBeNull();
    expect(rideTimeline({intervals: [{steps: [{distance: 100, slope: 3}]}]}, 200, watts)).toBeNull();
    expect(rideTimeline({intervals: [{steps: [{duration: NaN, power: 1}]}]}, 200, watts)).toBeNull();
    expect(ridePosition(null, {})).toBe(0);
    expect(String(rideProfile(null))).toContain('No timed power profile');
    const withoutPower = rideTimeline({intervals: [{steps: [{duration: 60, slope: 3}]}]}, 200, watts);
    expect(String(rideProfile(withoutPower))).toContain('No power target');
    const unavailableFtp = rideTimeline({intervals: [{steps: [{duration: 60, power: .5}]}]}, undefined, watts);
    expect(String(rideProfile(unavailableFtp))).not.toMatch(/NaN|Infinity|undefined/);
});

test('run timeline keeps threshold-speed fractions and derives paces only with a threshold pace', () => {
    const runWorkout = {meta: {sportType: 'run'}, intervals: [
        {duration: 120, steps: [{duration: 60, power: .8}, {duration: 60, power: 1.05}]},
        {duration: 60, steps: [{duration: 60, power: .7}]},
    ]};
    const timeline = runTimeline(runWorkout, 300); // 5:00/km threshold
    expect(timeline.duration).toBe(180);
    expect(timeline.intervals.map(interval => interval.start)).toEqual([0, 120]);
    expect(timeline.intervals.flatMap(interval => interval.steps.map(step => step.speed))).toEqual([.8, 1.05, .7]);
    expect(timeline.intervals.flatMap(interval => interval.steps.map(step => step.pace))).toEqual([300 / .8, 300 / 1.05, 300 / .7]);
    const graph = String(runProfile(timeline, 'metric'));
    expect(graph).toContain('0:00 / 6:15/km');
    expect(graph).toContain('1:00 / 4:46/km');
    expect(graph).not.toMatch(/NaN|Infinity|undefined/);
    // Imperial display converts to per-mile.
    expect(String(runProfile(timeline, 'imperial'))).toContain('10:04/mi');
    // Without a threshold pace the raw speed fraction is shown instead of a fabricated pace.
    const noPace = runTimeline(runWorkout, null);
    expect(noPace.thresholdPace).toBeNull();
    expect(noPace.intervals.flatMap(interval => interval.steps.map(step => step.pace))).toEqual([null, null, null]);
    expect(String(runProfile(noPace))).toContain('105% of threshold speed');
    expect(runTimeline({}, 300)).toBeNull();
    expect(runTimeline({intervals: [{steps: [{duration: 0, power: 1}]}]}, 300)).toBeNull();
    expect(String(runProfile(null))).toContain('No timed pace profile');
});

test('session status names the sport, GPS quality and watch state', () => {
    expect(sessionStatus({run: false, watchStatus: 'started', workoutStatus: 'started'})).toBe('Riding');
    expect(sessionStatus({run: true, watchStatus: 'started', workoutStatus: 'started'})).toBe('Running');
    expect(sessionStatus({run: true, watchStatus: 'started', workoutStatus: 'started', gpsStatus: 'waiting'}))
        .toBe('Running · waiting for GPS');
    expect(sessionStatus({run: true, watchStatus: 'started', workoutStatus: 'started', gpsStatus: 'denied'}))
        .toBe('Running · location access denied');
    expect(sessionStatus({run: true, watchStatus: 'started', workoutStatus: 'started', gpsStatus: 'unavailable'}))
        .toBe('Running · GPS unavailable');
    expect(sessionStatus({run: true, watchStatus: 'started', workoutStatus: 'started', gpsStatus: 'timeout'}))
        .toBe('Running · GPS timeout');
    expect(sessionStatus({run: true, watchStatus: 'started', workoutStatus: 'started', gpsStatus: 'weak'}))
        .toBe('Running · weak GPS signal');
    expect(sessionStatus({run: true, watchStatus: 'paused', workoutStatus: 'started'})).toBe('Paused · run to resume');
    expect(sessionStatus({run: false, watchStatus: 'paused', workoutStatus: 'started'})).toBe('Paused · pedal to resume');
    expect(sessionStatus({run: true, watchStatus: 'stopped', workoutStatus: 'stopped'})).toBe('Run to start');
    expect(sessionStatus({run: false, watchStatus: 'stopped', workoutStatus: 'stopped'})).toBe('Pedal to start');
    expect(sessionStatus({run: false, watchStatus: 'stopped', workoutStatus: 'done'}))
        .toBe('Workout complete - finish to save');
});

test('describeNextStep formats duration, pace or power and cadence per sport', () => {
    const toAbsolute = (fraction, ftp) => Math.round(fraction * ftp);
    expect(describeNextStep({run: false, nextStep: {power: .85, cadence: 90}, nextDuration: 300,
        ftp: 250, toAbsolute})).toBe('Next: 5:00 / 213 W / 90 rpm');
    expect(describeNextStep({run: false, nextStep: {power: null}, nextDuration: 300,
        ftp: 250, toAbsolute})).toBe('Next: 5:00 / No power target');
    expect(describeNextStep({run: true, nextStep: {power: 1.0}, nextDuration: 600,
        thresholdPace: 300})).toBe('Next: 10:00 / 5:00/km');
    expect(describeNextStep({run: true, nextStep: {power: 1.0}, nextDuration: 600,
        thresholdPace: 0})).toBe('Next: 10:00 / 100% of threshold speed');
    expect(describeNextStep({run: true, nextStep: {power: null}, nextDuration: 60, thresholdPace: 300}))
        .toBe('Next: 1:00 / No pace target');
    expect(describeNextStep({run: true, nextStep: null, nextDuration: 60, thresholdPace: 300}))
        .toBe('No next interval');
});

test('run profile colours steps by effort band and keeps walking muted', () => {
    expect(runProfileZone(.5)?.name).toBe('Walk or jog');
    expect(runProfileZone(.8)?.name).toBe('Easy');
    expect(runProfileZone(1.0)?.name).toBe('Threshold');
    expect(runProfileZone(1.1)?.name).toBe('Intervals');
    expect(runProfileZone(1.2)?.name).toBe('Repetitions');
    expect(runProfileZone(undefined)).toBe(null);
    const runWorkout = {meta: {sportType: 'run'}, intervals: [{duration: 120,
        steps: [{duration: 60, power: .5}, {duration: 60, power: 1.2}]}]};
    const graph = String(runProfile(runTimeline(runWorkout, 300), 'metric'));
    expect(graph).toContain('Walk or jog');
    expect(graph).toContain('Repetitions');
    expect(graph).toContain('fill="#526276"');
    expect(graph).toContain('fill="#FF663A"');
});
