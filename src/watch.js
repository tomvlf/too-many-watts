/**
 * Controls ride timing and workout progress, not a wristwatch connection. A worker sends one tick
 * each second; this module advances intervals, announces new trainer targets and records
 * start/stop/lap events through the live state. Ride recording status and workout-player status are
 * separate, allowing free riding before or after a workout.
 */

import { equals, exists, empty, xf, print, } from './functions.js';
import { models } from './models/models.js';
import { idb } from './storage/idb.js';
import { ControlMode, } from './ble/enums.js';
import { EventType, } from './activity/enums.js';
import { stopRide } from './activity/stop.js';
import { confirmStopDialog } from './activity/stop-dialog.js';
import { evaluatePedalState, movementReading } from './activity/pedal.js';
import { isRunWorkout } from './coaching/running.js';
import { stepTargets } from './workouts/target.js';
import { ftpTestKind, RampFailureDetector, analyzeFtpTest, nextRampStep } from './analysis/ftp-test.js';
import { countdownBeep } from './countdown.js';
import { timer } from './timer-worker.js';
import { COACH_EVENTS, DB_EVENTS, MODEL_EVENTS, UI_EVENTS, WATCH_EVENTS } from './state/events.js';

/**
 * Keep the current ride clock, interval position and automatic pause/start counters. Constructor
 * initializes local bookkeeping; the is/status methods only inspect those flags, while actions
 * announce changes through xf.
 */
class Watch {
    constructor(args) {
        this.elapsed          = 0;
        this.lapTime          = 0;
        this.stepTime         = 0;
        this.elapsedBase      = 0;
        this.startStamp       = 0;

        this.intervalIndex    = 0;
        this.stepIndex        = 0;
        this.intervalDuration = 0;
        this.stepDuration     = 0;

        this.state            = 'stopped';
        this.stateWorkout     = 'stopped';

        this.intervalType      = 'duration';

        this.intervals         = [];
        this.textEvents        = [];
        this.textEvent         = '';
        this.workoutType       = "workout";
        this.isRun             = false;
        this.autoStartCounter  = 3;
        this.autoPauseCounter  = 0;
        this.hasBeenAutoPaused = false;
        this.autoPause         = true;
        this.autoStart         = true;
        this.init();
    }
    /**
     * Subscribe to live-state changes, worker ticks and athlete controls. Only one stop
     * confirmation/save decision can run at once.
     */
    init() {
        const self = this;

        // Data subs
        xf.sub(DB_EVENTS.field('elapsed'),       elapsed => {
            self.elapsed = elapsed;
            // While the clock is not running (after a stop or a session restore) the announced
            // value is the accumulated base the wall clock resumes from.
            if(!self.isStarted()) self.elapsedBase = elapsed;
        });
        xf.sub(DB_EVENTS.field('lapTime'),          time => { self.lapTime       = time; });
        xf.sub(DB_EVENTS.field('stepTime'),         time => { self.stepTime      = time; });
        xf.sub(DB_EVENTS.field('intervalDuration'), time => { self.lapDuration   = time; });
        xf.sub(DB_EVENTS.field('stepDuration'),     time => { self.stepDuration  = time; });
        xf.sub(DB_EVENTS.field('intervalIndex'),   index => { self.intervalIndex = index; });
        xf.sub(DB_EVENTS.field('stepIndex'),       index => { self.stepIndex     = index; });
        xf.sub(DB_EVENTS.field('watchStatus'),     state => { self.state         = state; });
        xf.sub(DB_EVENTS.field('workoutStatus'),   state => {
            self.stateWorkout = state;

            if(!self.isWorkoutStarted()) {
                self.dispatchTextEvent();
            }

            if(self.isWorkoutDone()) {
                xf.dispatch(WATCH_EVENTS.lap);
                // reset to slope mode 0% when workout is done
                xf.dispatch(UI_EVENTS.slopeTargetSet, 0);
                xf.dispatch(UI_EVENTS.modeSet, ControlMode.sim);
                print.log(`Workout done!`);
            }
        });
        xf.sub(DB_EVENTS.field('workout'),       workout => {
            self.intervals  = workout.intervals;
            self.isRun      = isRunWorkout(workout);
            self.textEvents = flattenMessages(self.intervals);
            if(workout.meta.category?.toLowerCase().includes("test")) {
                self.workoutType = "test";
                // force turn off auto pausing for Test Category workouts
                xf.dispatch(MODEL_EVENTS.sources, {autoPause: false});
            } else {
                self.workoutType = "workout";
            }
            print.log(`:workout :type ${self.workoutType}`);
            self.dispatchTextEvent();
        });
        xf.sub(DB_EVENTS.field('power1s'), self.onPower1s.bind(this));
        xf.sub(DB_EVENTS.field('speed'), self.onSpeed.bind(this));
        xf.sub(DB_EVENTS.field('sources'), self.onSources.bind(this));
        timer.addEventListener('message', e => {
            // Ticks carry a wall-clock timestamp; fall back to now for a legacy plain tick.
            const ts = (e.data && exists(e.data.ts)) ? e.data.ts : Date.now();
            self.onTick(ts);
        });
        // Resync the wall clock as soon as the tab becomes visible again after throttling.
        if(typeof document !== 'undefined') {
            document.addEventListener('visibilitychange', () => {
                if(document.visibilityState === 'visible' && self.isStarted()) {
                    timer.postMessage('sync');
                }
            });
        }

        // UI subs
        xf.sub(WATCH_EVENTS.workoutStart, e => { self.startWorkout();   });
        xf.sub(WATCH_EVENTS.start,   e => { self.start();          });
        xf.sub(MODEL_EVENTS.restore, e => { self.restoreWorkout(); });
        xf.sub(UI_EVENTS.watchPause,   e => { self.pause();          });
        xf.sub(UI_EVENTS.watchResume,  e => { self.resume();         });
        xf.sub(UI_EVENTS.watchLap,     e => { self.lap();            });
        xf.sub(UI_EVENTS.watchBack,    e => { self.back();           });
        xf.sub(WATCH_EVENTS.stop, async e => {
            if(self.stopping) return;
            self.stopping = true;
            try {
                await stopRide({
                    elapsed: self.elapsed,
                    confirmStop: confirmStopDialog,
                    clearCheckpoint: () => idb.putChecked('session', {id: 0, elapsed: 0}),
                    stop: discard => self.stop(discard),
                });
            } catch(error) {
                xf.dispatch(COACH_EVENTS.error, `Could not discard the ride: ${error.message}`);
            } finally {
                self.stopping = false;
            }
        });
    }
    isStarted()        { return this.state        === 'started'; };
    isPaused()         { return this.state        === 'paused'; };
    isWorkoutStarted() { return this.stateWorkout === 'started'; };
    isWorkoutDone()    { return this.stateWorkout === 'done'; };
    isIntervalType(type) {
        return equals(this.intervalType, type);
    }
    /**
     * Update automatic pause/start preferences while keeping the current value for preferences not
     * included in this update.
     */
    onSources(value) {
        this.autoPause = value.autoPause ?? this.autoPause;
        this.autoStart = value.autoStart ?? this.autoStart;
    }
    /**
     * Use one-second power updates to start/resume immediately when pedaling begins and pause
     * after five consecutive zero-power seconds. Run workouts have no pedal power, so their
     * movement comes from the speed handler below instead.
     */
    onPower1s(power) {
        if(this.isRun) return;
        this.onMovement(power);
    }
    /**
     * GPS speed drives run sessions: a positive speed counts as movement for the same
     * start/resume/pause decisions. Cycling speed never enters this path.
     */
    onSpeed(speed) {
        if(!this.isRun) return;
        this.onMovement(movementReading({runMode: true, speed}));
    }
    onMovement(reading) {
        const next = evaluatePedalState({
            power: reading,
            watchStatus: this.state,
            autoStart: this.autoStart,
            autoPause: this.autoPause,
            idleSeconds: this.autoPauseCounter,
        });
        this.autoPauseCounter = next.idleSeconds;
        if(next.action === 'pause') {
            xf.dispatch(UI_EVENTS.watchPause);
            this.hasBeenAutoPaused = true;
        } else if(next.action === 'resume') {
            xf.dispatch(UI_EVENTS.watchResume);
        } else if(next.action === 'start') {
            this.autoStartCounter = -1;
            xf.dispatch(WATCH_EVENTS.start);
            xf.dispatch(WATCH_EVENTS.workoutStart);
            xf.dispatch(UI_EVENTS.autoStartCounter, -1);
        }
    }
    /**
     * Start the worker clock and record a start event, or treat a repeated start during free riding
     * as pause.
     */
    start() {
        const self = this;
        if(self.isStarted() && !self.isWorkoutStarted()) {
            self.pause();
        } else {
            self.startStamp = Date.now();
            timer.postMessage('start');
            xf.dispatch(WATCH_EVENTS.started);

            xf.dispatch(WATCH_EVENTS.event, {
                timestamp: Date.now(),
                type: EventType.start,
            });
        }
    }
    /**
     * Cancel the automatic countdown, initialize the first interval/step timers, announce workout
     * playback and start recording if needed.
     */
    startWorkout() {
        const self = this;

        // in case of pressing play button during auto start countdown
        this.autoStartCounter = -1;
        xf.dispatch(UI_EVENTS.autoStartCounter, -1);

        if(self.isWorkoutStarted() || (
            // check for intervalIndex allows for multiple workouts in one session
            self.isWorkoutDone() && self.intervalIndex > 0
        )) {
            return;
        }

        let intervalTime = 0;
        let stepTime     = 0;

        if(exists(self.intervals)) {
            intervalTime = self.intervals[0]?.duration ?? 0;
            stepTime     = self.intervals[0]?.steps[0].duration ?? 0;

            xf.dispatch(WATCH_EVENTS.intervalIndex,  0);
            xf.dispatch(WATCH_EVENTS.stepIndex, 0);

            xf.dispatch(MODEL_EVENTS.started);

            xf.dispatch(WATCH_EVENTS.intervalDuration, intervalTime);
            xf.dispatch(WATCH_EVENTS.stepDuration,     stepTime);
            xf.dispatch(WATCH_EVENTS.lapTime,          intervalTime);
            xf.dispatch(WATCH_EVENTS.stepTime,         stepTime);
        }


        if(!self.isStarted()) {
            self.start();
        }

        self.dispatchTextEvent();
    }
    /**
     * Reannounce a restored workout, but pause a restored running clock so reopening the app does
     * not silently resume recording.
     */
    restoreWorkout() {
        const self = this;

        if(self.isWorkoutStarted()) {
            xf.dispatch(MODEL_EVENTS.started);
        }
        if(self.isStarted()) {
            self.pause();
        }
    }
    /**
     * Restart a paused clock with a new start event, preserving elapsed time and clearing the
     * automatic-pause marker.
     */
    resume() {
        const self = this;
        if(!self.isStarted()) {
            self.startStamp = Date.now();
            timer.postMessage('start');
            xf.dispatch(WATCH_EVENTS.started);

            xf.dispatch(WATCH_EVENTS.event, {
                timestamp: Date.now(),
                type: EventType.start,
            });

            this.hasBeenAutoPaused = false;
            this.autoPauseCounter = 0;
        }
    }
    /** Stop ticks and record a stop event without finalizing or deleting the activity. */
    pause() {
        const self = this;
        this.autoPauseCounter = 0;
        // Fold the wall-clock elapsed into the base before the ticks stop.
        this.elapsedBase = this.wallElapsed(Date.now());
        timer.postMessage('pause');
        xf.dispatch(WATCH_EVENTS.paused);

        xf.dispatch(WATCH_EVENTS.event, {
            timestamp: Date.now(),
            type: EventType.stop,
        });
    }
    /**
     * Stop timing, finish lap/event records, then announce save or discard. The order matters
     * because the save handler needs the final records before counters are reset.
     */
    stop(discard = false) {
        const self = this;
        if(self.isStarted() || self.isPaused()) {
            timer.postMessage('stop');
            this.elapsedBase = 0;
            this.startStamp  = 0;

            xf.dispatch(WATCH_EVENTS.event, {
                timestamp: Date.now(),
                type: EventType.stop,
            });


            if(self.isWorkoutStarted()) {
                xf.dispatch(MODEL_EVENTS.stopped);
            }

            self.lap();

            // should be called after event and lap are created
            xf.dispatch(WATCH_EVENTS.stopped, {discard});

            if(exists(self.intervals)) {
                xf.dispatch(WATCH_EVENTS.intervalIndex, 0);
                xf.dispatch(WATCH_EVENTS.stepIndex,     0);
            }
            xf.dispatch(WATCH_EVENTS.elapsed, 0);
            xf.dispatch(WATCH_EVENTS.lapTime, 0);
            this.autoPauseCounter = 0;
            this.autoStartCounter = 3;
            this.hasBeenAutoPaused = false;
        }
    }
    /**
     * Wall-clock elapsed seconds: the accumulated base plus the whole seconds since the clock
     * (re)started. Ticks only trigger this calculation; they never add time themselves, so a
     * throttled or hidden tab cannot make the ride clock lag behind real time.
     */
    wallElapsed(ts) {
        if(!this.isStarted()) return this.elapsed;
        return this.elapsedBase + Math.max(0, Math.floor((ts - this.startStamp) / 1000));
    }
    /**
     * Replay every whole elapsed second up to the tick's wall-clock timestamp. Normally that is
     * one second; after a throttled or hidden tab it is a burst, and each second runs the regular
     * per-second update so records, countdowns and step transitions stay exact.
     */
    onTick(ts = Date.now()) {
        const self = this;
        const wall = self.wallElapsed(ts);
        for(let elapsed = self.elapsed + 1; elapsed <= wall; elapsed++) {
            self.advanceSecond(elapsed);
        }
    }
    /**
     * Advance one elapsed second: countdowns, the interval warning beep, the elapsed announcement
     * and the step change when the current step's time is used up.
     */
    advanceSecond(elapsed) {
        const self   = this;
        let lapTime  = self.lapTime;
        let stepTime = self.stepTime;

        if(self.isWorkoutStarted() && !equals(self.stepTime, 0)) {
            lapTime  -= 1;
            stepTime -= 1;
        } else {
            lapTime  += 1;
        }

        // Announce the final three seconds of the step with count beeps, and the change itself
        // with a distinct end tone; unsupported interval shapes never reach a step change.
        const stepChange = self.isWorkoutStarted() && stepTime <= 0 && this.isIntervalType('duration');
        const beep = countdownBeep({workoutStarted: self.isWorkoutStarted(), stepTime, stepChange});
        if(beep) xf.dispatch(WATCH_EVENTS.beep, beep);
        xf.dispatch(WATCH_EVENTS.elapsed,  elapsed);
        xf.dispatch(WATCH_EVENTS.lapTime,  lapTime);
        xf.dispatch(WATCH_EVENTS.stepTime, stepTime);

        if(stepChange) {

            self.step();
        }

        // stepTime is written before stepIndex, so choose the message after step()
        self.dispatchTextEvent();
    }
    /**
     * Find the message at the current workout position, including after skipped intervals, and
     * announce it only when the displayed text changes.
     */
    dispatchTextEvent() {
        let message = '';

        if(this.isWorkoutStarted() && exists(this.intervals) && !empty(this.intervals)) {
            const second = workoutSecond(
                this.intervals,
                this.intervalIndex,
                this.stepIndex,
                this.stepDuration,
                this.stepTime,
            );
            message = messageAt(this.textEvents, second);
        }

        if(equals(message, this.textEvent)) return;

        this.textEvent = message;
        xf.dispatch(WATCH_EVENTS.workoutTextEvent, message);
    }
    /**
     * During a workout, skip to the next interval or finish playback; during free riding, mark a
     * lap and restart its timer.
     */
    lap() {
        const self = this;

        if(self.isWorkoutStarted()) {
            let i             = self.intervalIndex;
            let s             = self.stepIndex;
            let intervals     = self.intervals;
            let moreIntervals = i < (intervals.length - 1);

            if(moreIntervals) {
                i += 1;
                s  = 0;

                self.nextInterval(intervals, i, s);
                self.nextStep(intervals, i, s);
            } else {
                xf.dispatch(MODEL_EVENTS.done);
            }
        } else {
            xf.dispatch(WATCH_EVENTS.lap);
            xf.dispatch(WATCH_EVENTS.lapTime, 0);
        }
    }
    /**
     * Advance within the interval, then into the next interval, or mark the workout done when no
     * steps remain.
     */
    step() {
        const self        = this;
        let i             = self.intervalIndex;
        let s             = self.stepIndex;
        let intervals     = self.intervals;
        let steps         = intervals[i].steps;
        let moreIntervals = i < (intervals.length  - 1);
        let moreSteps     = s < (steps.length - 1);

        if(moreSteps) {
            s += 1;
            self.nextStep(intervals, i, s);
        } else if (moreIntervals) {
            i += 1;
            s  = 0;

            self.nextInterval(intervals, i, s);
            self.nextStep(intervals, i, s);
        } else {
            // The payload marks the natural end of the scripted steps; a ramp test extends from
            // here instead of finishing (see the done reg below).
            xf.dispatch(MODEL_EVENTS.done, {stepsExhausted: true});
        }
    }
    /**
     * Start a duration-based interval when it supplies a duration; unsupported interval shapes do
     * not advance through this path.
     */
    nextInterval(intervals, intervalIndex, stepIndex) {
        if(exists(intervals[intervalIndex].duration)) {
            return this.nextDurationInterval(intervals, intervalIndex, stepIndex);
        }
        return undefined;
    }
    /** Select duration-based timing for a step and announce its new countdown when supported. */
    nextStep(intervals, intervalIndex, stepIndex) {
        if(this.isDurationStep(intervals, intervalIndex, stepIndex)) {
            this.intervalType = 'duration';
            return this.nextDurationStep(intervals, intervalIndex, stepIndex);
        }
        return undefined;
    }
    /**
     * Move to the previous workout interval, never before the first; in free riding, create a new
     * lap instead.
     */
    back() {
        const self = this;

        if(self.isWorkoutStarted()) {
            let i             = self.intervalIndex;
            let s             = self.stepIndex;
            let intervals     = self.intervals;
            let lessIntervals = (i - 1) >= 0;

            if(lessIntervals) {
                i -= 1;
                s  = 0;

                self.nextInterval(intervals, i, s);
                self.nextStep(intervals, i, s);
            }
        } else {
            xf.dispatch(WATCH_EVENTS.lap);
            xf.dispatch(WATCH_EVENTS.lapTime, 0);
        }
    }

    isDurationStep(intervals, intervalIndex, stepIndex) {
        return exists(intervals[intervalIndex].steps[stepIndex].duration);
    }
    nextDurationInterval(intervals, intervalIndex, stepIndex) {
        const intervalDuration = this.intervalsToDuration(intervals, intervalIndex);
        const stepDuration     = this.intervalsToStepDuration(intervals, intervalIndex, stepIndex);
        this.dispatchInterval(intervalDuration, intervalIndex);
    }
    nextDurationStep(intervals, intervalIndex, stepIndex) {
        const stepDuration = this.intervalsToStepDuration(intervals, intervalIndex, stepIndex);
        this.dispatchStep(stepDuration, stepIndex);
    }
    intervalsToDuration(intervals, intervalIndex) {
        return intervals[intervalIndex].duration;
    }
    intervalsToStepDuration(intervals, intervalIndex, stepIndex) {
        const steps = intervals[intervalIndex].steps;
        return steps[stepIndex].duration;
    }
    /**
     * Announce interval length, remaining time and index before recording the lap boundary, keeping
     * timing and recording listeners aligned.
     */
    dispatchInterval(intervalDuration, intervalIndex) {
        xf.dispatch(WATCH_EVENTS.intervalDuration, intervalDuration);
        xf.dispatch(WATCH_EVENTS.lapTime,          intervalDuration);
        xf.dispatch(WATCH_EVENTS.intervalIndex,    intervalIndex);
        xf.dispatch(WATCH_EVENTS.lap);
    }
    /**
     * Announce step length and countdown before its index, since index listeners immediately choose
     * the next trainer targets.
     */
    dispatchStep(stepDuration, stepIndex) {
        xf.dispatch(WATCH_EVENTS.stepDuration, stepDuration);
        xf.dispatch(WATCH_EVENTS.stepTime,     stepDuration);
        xf.dispatch(WATCH_EVENTS.stepIndex,    stepIndex);
        xf.dispatch(WATCH_EVENTS.step);
    }
}

// These regs have access to the global db state and can mutate it
xf.reg(WATCH_EVENTS.lapDuration,    (time, db) => db.intervalDuration = time);
xf.reg(WATCH_EVENTS.stepDuration,   (time, db) => db.stepDuration     = time);
xf.reg(WATCH_EVENTS.lapTime,        (time, db) => db.lapTime          = time);
xf.reg(WATCH_EVENTS.stepTime,       (time, db) => db.stepTime         = time);
xf.reg(WATCH_EVENTS.workoutTextEvent, (message, db) => {
    db.workoutTextEvent = message;
});
xf.reg(WATCH_EVENTS.intervalIndex, (index, db) => db.intervalIndex    = index);
/**
 * Translate the chosen step into trainer commands. The pure target computation
 * lives in src/workouts/target.js; this handler only dispatches its result. Slope
 * takes simulation mode; power without slope takes ERG mode. Absent cadence and
 * power targets are cleared so the previous step cannot leak into this one.
 */
xf.reg(WATCH_EVENTS.stepIndex,     (index, db) => {
    db.stepIndex        = index;
    const step          = db.workout.intervals[db.intervalIndex].steps[index];
    const targets       = stepTargets(step, {
        ftp:        db.ftp,
        bias:       db.workoutBias,
        toAbsolute: (fraction, ftp) => models.ftp.toAbsolute(fraction, ftp),
    });

    if(exists(targets.slopeTarget)) {
        xf.dispatch(UI_EVENTS.slopeTargetSet, targets.slopeTarget);
    }
    if(exists(targets.distanceTarget)) {
        xf.dispatch(UI_EVENTS.distanceTargetSet, targets.distanceTarget);
    }
    xf.dispatch(UI_EVENTS.cadenceTargetSet, targets.cadenceTarget);
    xf.dispatch(UI_EVENTS.powerTargetSet, targets.powerTarget);
    if(exists(targets.mode) && !equals(db.mode, targets.mode)) {
        xf.dispatch(UI_EVENTS.modeSet, targets.mode);
    }
});
xf.reg(MODEL_EVENTS.started, (x, db) => db.workoutStatus = 'started');
xf.reg(MODEL_EVENTS.stopped, (x, db) => db.workoutStatus = 'stopped');
// The workout-done reg, including the guided-test result, lives next to the other watch regs below.
// The guided test of the current ride, or null for every other ride (see analysis/ftp-test.js).
let ftpTest = null;

xf.reg(WATCH_EVENTS.started,   (x, db) => {
    db.watchStatus = 'started';
    if(db.lapStartTime === false) {
        db.lapStartTime = Date.now(); // if first lap
    }
    // A guided test ride gets its failure detector: the ramp tests end themselves
    // when the athlete can no longer hold the target. The all-out tests ride free-ride
    // efforts without ERG targets, so a detector could only misfire on their easy
    // segments; they end by workout completion instead.
    const kind = ftpTestKind(db.workout?.meta);
    ftpTest = kind
        ? {kind, detector: (kind === 'ramp' || kind === 'ramp-lite') ? RampFailureDetector() : null}
        : null;
});
xf.reg(WATCH_EVENTS.paused,  (x, db) => db.watchStatus = 'paused');
xf.reg(WATCH_EVENTS.stopped, (x, db) => {
    db.watchStatus = 'stopped';
    // The workout bias is ride-scoped: a new ride starts from the prescribed targets.
    db.workoutBias = 0;
});

xf.reg(WATCH_EVENTS.elapsed, models.session.elapsed);
xf.reg(WATCH_EVENTS.lap, models.session.lap);
xf.reg(WATCH_EVENTS.event, models.session.event);

/**
 * Feed a guided ramp test's failure detector once per second. When the athlete can no
 * longer hold the target the workout ends itself, exactly like a athlete-driven
 * completion. Tests without a detector (the all-out kinds) skip this path.
 */
xf.reg(WATCH_EVENTS.elapsed, (_, db) => {
    if(ftpTest == null || ftpTest.detector == null) return;

    const failed = ftpTest.detector.sample({
        power:       db.power1s,
        powerTarget: db.powerTarget,
        cadence:     db.cadence,
    });
    if(failed) {
        xf.dispatch(MODEL_EVENTS.done);
    }
});

/**
 * Append the next escalated step to a ramp test whose scripted steps have run out, so the ride
 * continues until failure detection, the trainer power cap or the athlete's stop. The live workout
 * is replaced with a copy so the scripted library entry stays untouched, and playback resumes
 * through the player's own interval and step paths. Returns false when the ramp cannot escalate
 * further and the test should finish instead.
 */
function extendRampTest(db) {
    const step = nextRampStep(db.workout?.intervals, {ftp: db.ftp, bias: db.workoutBias});
    if(step == null) return false;

    db.workout = {
        ...db.workout,
        intervals: [...db.workout.intervals, {duration: step.duration, steps: [step]}],
    };

    const intervalIndex = db.workout.intervals.length - 1;
    watch.nextInterval(db.workout.intervals, intervalIndex, 0);
    watch.nextStep(db.workout.intervals, intervalIndex, 0);
    return true;
}

/**
 * A finished workout announces the guided test's result on the ride's message line and as an
 * event for later UI; setting the profile FTP stays the athlete's own decision.
 */
xf.reg(MODEL_EVENTS.done, (x, db) => {
    // A ramp test runs until failure: when its last scripted step ends without one, append the
    // next escalated step instead of finishing. Athlete-driven completions (a lap skip, failure
    // detection) and a ramp at the trainer cap fall through and finalize below.
    if(x?.stepsExhausted && ftpTest?.kind === 'ramp' && extendRampTest(db)) return;

    db.workoutStatus = 'done';

    const test = ftpTest;
    ftpTest = null;
    if(test == null) return;

    const result = analyzeFtpTest(test.kind, db.records);
    if(result == null) return;

    xf.dispatch(WATCH_EVENTS.ftpTestResult, {...result, kind: test.kind});
    xf.dispatch(WATCH_EVENTS.workoutTextEvent,
        `FTP test result: ${result.ftp} W — ${Math.round(result.share * 100)}% of your best ${result.window} seconds.`);
});

const defaultDuration = 10;

/**
 * Convert step-relative text-message offsets into positions along the whole workout. Messages
 * without an explicit display length use the default duration.
 */
function flattenMessages(intervals) {
    const textEvents = [];

    if(!exists(intervals) || empty(intervals)) return textEvents;

    let cursor = 0;

    for(let i = 0; i < intervals.length; i++) {
        const steps = intervals[i].steps ?? [];

        for(let s = 0; s < steps.length; s++) {
            const step = steps[s];

            if(!exists(step.duration)) continue;

            const messages = step.messages ?? [];

            for(let m = 0; m < messages.length; m++) {
                const textEvent = messages[m];

                if(!exists(textEvent.offset)) continue;

                const start    = cursor + textEvent.offset;
                const duration = exists(textEvent.duration) ? textEvent.duration : defaultDuration;

                textEvents.push({
                    start,
                    end: start + duration,
                    message: textEvent.message,
                });
            }

            cursor += step.duration;
        }
    }

    return textEvents;
}


/**
 * Calculate playback position from completed intervals/steps plus time spent in the current step,
 * not from ride elapsed time, which may include free riding.
 */
function workoutSecond(intervals, intervalIndex, stepIndex, stepDuration, stepTime) {
    if(!exists(intervals) || empty(intervals)) return 0;

    let cursor = 0;

    for(let i = 0; i < intervalIndex; i++) {
        const steps = intervals[i]?.steps ?? [];

        for(let s = 0; s < steps.length; s++) {
            if(exists(steps[s].duration)) cursor += steps[s].duration;
        }
    }

    const steps = intervals[intervalIndex]?.steps ?? [];

    for(let s = 0; s < stepIndex; s++) {
        if(exists(steps[s]) && exists(steps[s].duration)) {
            cursor += steps[s].duration;
        }
    }

    if(exists(stepDuration)) {
        cursor += stepDuration - stepTime;
    }

    return cursor;
}

/**
 * Return the last matching message at this second. The start is included and the end is excluded;
 * no active message returns empty text.
 */
function messageAt(textEvents, second) {
    let message = '';

    if(!exists(textEvents) || empty(textEvents)) return message;

    for(let i = 0; i < textEvents.length; i++) {
        const textEvent = textEvents[i];

        if(second >= textEvent.start && second < textEvent.end) {
            message = textEvent.message;
        }
    }

    return message;
}

const watch = new Watch();

export { watch };
