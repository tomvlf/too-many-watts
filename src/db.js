/**
 * Connects live ride data, button actions, models and browser storage. Despite the name, db here is
 * the in-memory state of the open page, not an online database. xf.reg handlers update that state;
 * top-level updates notify screens through db:<field> events. Persistence is explicit in
 * model/storage calls, so changing a live reading alone does not save it.
 */

import { print,  xf, equals } from './functions.js';
import { models } from './models/models.js';
import { Sound } from './sound.js';
import { idb } from './storage/idb.js';
import { MAIN_DB_VERSION } from './storage/migrations.js';
import { ControlMode, } from './ble/enums.js';
import { TimerStatus, } from './activity/enums.js';
import { coachingService, initializeCoaching } from './coaching/service.js';
import { localDay } from './coaching/domain.js';
import { toAppWorkout } from './coaching/workouts.js';
import { estimateFtp } from './analysis/ftp.js';
import { runningPaceReference, thresholdPaceFromHistory } from './coaching/running.js';
import { getAllActivityData } from './storage/activity-data.js';
import { powerBestEffort } from './storage/activity-data-codec.js';
import { accountDatabase } from './storage/account.js';
import { refreshSegmentEfforts } from './storage/segment-efforts.js';
import intervals from './models/intervals.js';
import { syncRecordedRides } from './storage/ride-sync.js';
import { ACTIVITY_EVENTS, ANT_EVENTS, APP_EVENTS, BLE_EVENTS, COACH_EVENTS, DB_EVENTS, INTERVALS_EVENTS, LOCK_EVENTS, MODEL_EVENTS, UI_EVENTS, WATCH_EVENTS } from './state/events.js';


let db = {
    // Data Screen
    power: models.power.default,
    heartRate: models.heartRate.default,
    rrInterval: [],
    cadence: models.cadence.default,
    speed: models.speed.default,
    sources: models.sources.default,
    connectedDevices: {},
    smo2: models.smo2.default,
    thb: models.thb.default,
    coreBodyTemperature: 0,
    skinTemperature: 0,
    position_lat: 0,
    position_long: 0,
    gpsPositionValid: false,
    gpsPositionLat: 0,
    gpsPositionLong: 0,
    gpsAltitude: null,
    gpsAltitudeAccuracy: null,
    gpsStatus: 'off',
    gpsAccuracy: null,
    gpsRoute: [],
    lastSplitSeconds: 0,

    speedVirtual: models.virtualState.speed,
    altitude: models.virtualState.altitude,
    distance: models.virtualState.distance,
    ascent: models.virtualState.ascent,

    power1s: models.power1s.default,
    power3s: models.power3s.default,
    powerInZone: models.powerInZone.default,

    powerLap: models.powerLap.default,
    heartRateLap: models.heartRateLap.default,
    cadenceLap: models.cadenceLap.default,
    kcal: models.kcal.default,
    powerAvg: models.powerAvg.default,
    virtualGear: models.virtualGear.default,
    cadenceAvg: models.cadenceAvg.default,
    heartRateAvg: models.heartRateAvg.default,

    powerLapCount: models.powerLap.count,
    heartRateLapCount: models.heartRateLap.count,
    cadenceLapCount: models.cadenceLap.count,
    powerAvgCount: models.powerAvg.count,
    cadenceAvgCount: models.cadenceAvg.count,
    heartRateAvgCount: models.heartRateAvg.count,

    heartRateMax: 0,

    // Targets
    powerTarget: models.powerTarget.default,
    resistanceTarget: models.resistanceTarget.default,
    slopeTarget: models.slopeTarget.default,
    cadenceTarget: models.cadenceTarget.default,

    mode: models.mode.default,
    page: models.page.default,
    lock: false,

    // Profile
    ftp: models.ftp.default,
    weight: models.weight.default,
    theme: models.theme.default,
    colorScheme: models.colorScheme.default,
    dockMode: models.dockMode.default,
    measurement: models.measurement.default,
    volume: models.volume.default,

    // UI options
    powerSmoothing: 0,
    dataTileSwitch: models.dataTileSwitch.default,
    maps: models.maps.default,

    // Workouts
    workouts: [],
    workout: models.workout.default,
    workoutTextEvent: "",

    // Activities
    activity: models.activity.default,

    // Recording
    records: [],
    lap: [],
    laps: [],
    events: [],
    lapStartTime: false,

    // Watch
    elapsed: 0,
    lapTime: 0,
    stepTime: 0,
    intervalIndex: 0,
    stepIndex: 0,
    intervalDuration: 0,
    stepDuration: 0,
    watchStatus: TimerStatus.stopped,
    workoutStatus: TimerStatus.stopped,

    // Course
    courseIndex: 0,

    // Request ANT+ Device
    antSearchList: [],
    antDeviceId: {},

    // Services
    services: {strava: false, intervals: false, trainingPeaks: false},
};



xf.create(db);

for(const source of ['ble:controllable', 'ble:powerMeter', 'ble:speedCadenceSensor',
    'ble:heartRateMonitor', 'ant:controllable', 'ant:hrm']) {
    xf.reg(`${source}:connected`, (_, state) => { state.connectedDevices[source] = true; });
    xf.reg(`${source}:disconnected`, (_, state) => { state.connectedDevices[source] = false; });
}

// Data Screen
xf.reg(models.heartRate.prop, (heartRate, db) => {
    db.heartRate = heartRate;
    db.heartRateLap = models.heartRateLap.setState(heartRate);
    db.heartRateAvg = models.heartRateAvg.setState(heartRate);
    db.heartRateLapCount = models.heartRateLap.count;
    db.heartRateAvgCount = models.heartRateAvg.count;

    if(heartRate > db.heartRateMax) {
        db.heartRateMax = heartRate;
    }
});

xf.reg(MODEL_EVENTS.rrInterval, (rrInterval, db) => {
    db.rrInterval = rrInterval;
});

xf.reg(models.power.prop, (power, db) => {
    db.power = power;
});

xf.reg(models.cadence.prop, (cadence, db) => {
    db.cadence = cadence;
    db.cadenceLap = models.cadenceLap.setState(cadence);
    db.cadenceAvg = models.cadenceAvg.setState(cadence);
    db.cadenceLapCount = models.cadenceLap.count;
    db.cadenceAvgCount = models.cadenceAvg.count;
});

xf.reg(models.speed.prop, (speed, db) => {
    db.speed = speed;
});

xf.reg(models.smo2.prop, (smo2, db) => {
    db.smo2 = smo2;
});

xf.reg(models.thb.prop, (thb, db) => {
    db.thb = thb;
});

xf.reg(MODEL_EVENTS.coreBodyTemperature, (coreBodyTemperature, db) => {
    db.coreBodyTemperature = coreBodyTemperature;
});

xf.reg(MODEL_EVENTS.skinTemperature, (skinTemperature, db) => {
    db.skinTemperature = skinTemperature;
});

xf.reg(BLE_EVENTS.openBikeControlButtonState, (messages, db) => {
    db.virtualGear = models.virtualGear.apply(db.virtualGear, messages);
});

xf.reg(models.sources.prop, (sources, db) => {
    db.sources = models.sources.set(db.sources, sources);
    models.sources.backup(db.sources);
    print.log(db.sources);
});

xf.reg(models.dockMode.prop, (value, db) => {
    db.dockMode = models.dockMode.set(value);
    models.dockMode.backup(db.dockMode);
});

xf.reg(MODEL_EVENTS.power1s, (power, db) => {
    db.power1s = power;

    db.powerLap = models.powerLap.setState(power);
    db.powerAvg = models.powerAvg.setState(power);
    db.kcal = models.kcal.setState(power);

    db.powerLapCount = models.powerLap.count;
    db.powerAvgCount = models.powerAvg.count;
});

xf.reg(MODEL_EVENTS.power3s, (power, db) => {
    db.power3s = power;
});

xf.reg(MODEL_EVENTS.powerInZone, (powerInZone, db) => {
    db.powerInZone = powerInZone;
});

xf.reg(MODEL_EVENTS.speedVirtual, (speedVirtual, db) => {
    db.speedVirtual = speedVirtual;
});

xf.reg(MODEL_EVENTS.altitude, (altitude, db) => {
    db.altitude = altitude;
});

xf.reg(MODEL_EVENTS.ascent, (ascent, db) => {
    db.ascent = ascent;
});

xf.reg(MODEL_EVENTS.distance, (distance, db) => {
    if(equals(db.watchStatus, 'started')) {
        db.distance = distance;
    };
});

// Pages
xf.reg(UI_EVENTS.pageSet, (page, db) => {
    db.page = models.page.set(page);
});

// Modes
/**
 * Switch trainer-control mode only when controls are unlocked, then resend the matching power,
 * resistance or slope target.
 */
xf.reg(UI_EVENTS.modeSet, (mode, db) => {
    if(db.lock) return;

    db.mode = models.mode.set(mode);

    if(equals(mode, ControlMode.erg)) {
        xf.dispatch(UI_EVENTS.powerTargetSet, db.powerTarget);
    }
    if(equals(mode, ControlMode.resistance)) {
        xf.dispatch(UI_EVENTS.resistanceTargetSet, db.resistanceTarget);
    }
    if(equals(mode, ControlMode.sim)) {
        xf.dispatch(UI_EVENTS.slopeTargetSet, db.slopeTarget);
    }
});

xf.reg(UI_EVENTS.lockSet, (_, db) => {
    db.lock = !db.lock;
});

xf.reg(UI_EVENTS.lockToggle, (_, db) => {
    db.lock = !db.lock;
});


// UI options
xf.reg(UI_EVENTS.dataTileSwitchSet, (index, db) => {
    db.dataTileSwitch = index;
    models.dataTileSwitch.backup(db.dataTileSwitch);
});

// Targets
xf.reg(UI_EVENTS.powerTargetSet, (powerTarget, db) => {
    db.powerTarget = models.powerTarget.set(powerTarget);
});
xf.reg(UI_EVENTS.powerTargetInc, (_, db) => {
    db.powerTarget = models.powerTarget.inc(db.powerTarget);
});
xf.reg(UI_EVENTS.powerTargetDec, (_, db) => {
    db.powerTarget = models.powerTarget.dec(db.powerTarget);
});
xf.reg(UI_EVENTS.cadenceTargetSet, (cadenceTarget, db) => {
    db.cadenceTarget = models.cadenceTarget.set(cadenceTarget);
});

xf.reg(UI_EVENTS.resistanceTargetSet, (resistanceTarget, db) => {
    db.resistanceTarget = models.resistanceTarget.set(resistanceTarget);
});
xf.reg(UI_EVENTS.resistanceTargetInc, (_, db) => {
    db.resistanceTarget = models.resistanceTarget.inc(db.resistanceTarget);
});
xf.reg(UI_EVENTS.resistanceTargetDec, (_, db) => {
    db.resistanceTarget = models.resistanceTarget.dec(db.resistanceTarget);
});

xf.reg(UI_EVENTS.slopeTargetSet, (slopeTarget, db) => {
    db.slopeTarget = models.slopeTarget.set(slopeTarget);
});
xf.reg(UI_EVENTS.slopeTargetInc, (_, db) => {
    db.slopeTarget = models.slopeTarget.inc(db.slopeTarget);
});
xf.reg(UI_EVENTS.slopeTargetDec, (_, db) => {
    db.slopeTarget = models.slopeTarget.dec(db.slopeTarget);
});

// Profile
/**
 * Allow manual FTP/body-mass changes only when Intervals.icu is disconnected. Connection errors and
 * provider-owned values produce a visible message rather than silently enabling an override.
 */
function canEditProfile() {
    try {
        if(!intervals.status().connected) return true;
    } catch(error) {
        xf.dispatch(UI_EVENTS.modalErrorOpen, error.message);
        return false;
    }
    xf.dispatch(UI_EVENTS.modalErrorOpen, 'FTP and body mass are managed by Intervals.icu. Change them there, or disconnect first.');
    return false;
}
xf.reg(UI_EVENTS.ftpSet, (ftp, db) => {
    if(!canEditProfile()) return;
    db.ftp = models.ftp.set(ftp);
    models.ftp.backup(db.ftp);
    // The Coach profile follows the device FTP and the active plan recalculates automatically.
    followDeviceFtp(db.ftp);
});
xf.reg(UI_EVENTS.weightSet, (weight, db) => {
    if(!canEditProfile()) return;
    db.weight = models.weight.set(weight);
    models.weight.backup(db.weight);
});
xf.reg(INTERVALS_EVENTS.profile, (profile, db) => {
    db.ftp = models.ftp.set(profile.ftp);
    db.weight = models.weight.set(profile.weight);
    models.ftp.backup(db.ftp);
    models.weight.backup(db.weight);
    // A provider-side FTP change flows into the Coach profile and replans automatically.
    followDeviceFtp(db.ftp);
});

/**
 * Push a device FTP change into the loaded Coach (when one exists) so the profile follows the
 * device and the active plan is recalculated. No-op before coaching storage has loaded.
 */
function followDeviceFtp(ftp) {
    try {
        if(!coachingService().data.profile) return;
        void coachingService().syncDeviceFtp(ftp)
            .catch(error => xf.dispatch(COACH_EVENTS.error, error.message));
    } catch {
        // Coaching storage not initialized yet; the next sync picks the device FTP up anyway.
    }
}

/**
 * Auto-detect FTP and threshold pace from the recorded activity history, then apply improvements.
 * A cycling activity offers 95% of its best 20-minute power as the FTP candidate (the classic
 * estimate); running activities offer the Riegel 60-minute median as the pace candidate. Only an
 * improvement over the currently known value is applied: a higher FTP updates the device profile
 * through the usual ui:ftp-set path (which recalculates an active bike plan), a faster pace saves
 * through the Coach service (which recalculates an active run plan). Detection runs when the
 * coaching history gains activities, never on ordinary plan updates.
 */
const referenceDetection = {activityCount: null};

async function autoDetectReferences() {
    let service;
    try { service = coachingService(); } catch { return; }
    if(!service?.data) return;
    const activities = service.data.activities || [];
    if(referenceDetection.activityCount != null && activities.length <= referenceDetection.activityCount) return;
    const previousCount = referenceDetection.activityCount;
    referenceDetection.activityCount = activities.length;
    try {
        // Stored one-second streams live outside the coach summaries; join them in so rides
        // recorded or imported without inline streams still feed the best-effort curve.
        const records = service.data.profile ? await getAllActivityData() : [];
        const byId = new Map(records.map(record => [String(record.id), record]));
        const considered = activities.map(activity => {
            if(Array.isArray(activity.streams?.power)) return activity;
            const record = byId.get(String(activity.id));
            if(!record) return activity;
            const watts = powerBestEffort(record);
            return watts != null ? {...activity, bestEfforts: [
                ...(Array.isArray(activity.bestEfforts) ? activity.bestEfforts : []),
                {seconds: 1200, watts, maximal: false},
            ]} : activity;
        });
        // Cycling: a higher 20-minute estimate replaces the known FTP. The ui:ftp-set handler
        // updates the device profile, backs it up and follows it into the Coach (which
        // recalculates an active plan); while Intervals.icu manages the profile it refuses the
        // change with a readable error, exactly like a manual edit.
        const ftpEstimate = service.data.profile ? estimateFtp(considered) : null;
        if(ftpEstimate && !intervals.status().connected) {
            const watts = Math.round(ftpEstimate.watts);
            if(db.ftp == null || watts > db.ftp) {
                xf.dispatch(UI_EVENTS.ftpSet, watts);
            }
        }
        // Running: a faster threshold-pace estimate replaces the known pace.
        while(service.saving) await service.whenIdle();
        const paceEstimate = thresholdPaceFromHistory(service.data.activities);
        const currentPace = runningPaceReference(service.data)?.pace;
        if(paceEstimate && (!(currentPace > 0) || paceEstimate.pace < currentPace)) {
            await service.setThresholdPace(paceEstimate.pace, 'history-estimate');
            xf.dispatch(COACH_EVENTS.changed);
        }
    } catch(error) {
        referenceDetection.activityCount = previousCount;
        console.warn('Auto-detecting FTP and threshold pace failed:', error.message);
        xf.dispatch(COACH_EVENTS.error, `Automatic FTP or pace detection failed: ${error.message}`);
    }
}

xf.sub(COACH_EVENTS.changed, () => { void autoDetectReferences(); });
xf.reg(UI_EVENTS.themeSwitch, (_, db) => {
    db.theme = models.theme.switch(db.theme);
    models.theme.backup(db.theme);
});

xf.reg(UI_EVENTS.colorScheme, (scheme, db) => {
    db.colorScheme = models.colorScheme.set(scheme);
    models.colorScheme.backup(db.colorScheme);
});

xf.reg(UI_EVENTS.mapsSettingsSet, (payload, db) => {
    const current = db.maps ?? models.maps.default;
    const next = models.maps.set({
        interactive: typeof payload?.interactive === 'boolean' ? payload.interactive : current.interactive,
        tileLayerUrl: typeof payload?.tileLayerUrl === 'string' ? payload.tileLayerUrl.slice(0, 512) : current.tileLayerUrl,
    });
    db.maps = next;
    models.maps.backup(next);
});

xf.reg(UI_EVENTS.dockModeSwitch, (_, db) => {
    db.theme = models.dockMode.switch(db.dockMode);
    models.dockMode.backup(db.dockMode);
});
xf.reg(UI_EVENTS.measurementSwitch, (_, db) => {
    db.measurement = models.measurement.switch(db.measurement);
    models.measurement.backup(db.measurement);
});

xf.reg(UI_EVENTS.volumeMute, (_, db) => {
    db.volume = models.volume.mute();
    models.volume.backup(db.volume);
});
xf.reg(UI_EVENTS.volumeDown, (_, db) => {
    db.volume = models.volume.dec(db.volume);
    models.volume.backup(db.volume);
});
xf.reg(UI_EVENTS.volumeUp, (_, db) => {
    db.volume = models.volume.inc(db.volume);
    models.volume.backup(db.volume);
});

// Workouts
xf.reg(MODEL_EVENTS.workout, (workout, db) => {
    db.workout = models.workout.set(workout);
});
/**
 * Recheck a coaching start at the final entry point: current plan, today's unresolved session
 * and adult confirmation. A stale calendar selection must not bypass these checks.
 */
xf.reg(UI_EVENTS.coachingSelect, (workout, db) => {
    try {
        const data = coachingService().data, profile = data.profile;
        const current = data.plan?.workouts.find(w => w.id === workout.coachingWorkoutId);
        if(profile?.adultAthleteConfirmed !== true) {
            throw new Error('Confirm that the athlete is 18 or older by reconfiguring the plan before starting it.');
        }
        if(data.plan?.status !== 'active' || data.profile?.adultAthleteConfirmed !== true || !current || current.status !== 'scheduled' ||
           current.date !== localDay(new Date().toISOString(), profile.timeZone)) {
            throw new Error('Only unresolved workouts scheduled for today in the active coaching plan can be started.');
        }
        if(current.sport !== 'running' && profile.ftp == null) {
            throw new Error('FTP is unavailable. Use duration/RPE guidance, or set FTP and regenerate for power-based execution.');
        }
        db.workout = models.workout.set(toAppWorkout(current));
        xf.dispatch(UI_EVENTS.pageSet, 'home');
    } catch(error) {
        console.error('Unable to start coaching workout:', error);
        xf.dispatch(COACH_EVENTS.error, error.message);
    }
});
xf.reg(UI_EVENTS.workoutSelect, (id, db) => {
    db.workout = models.workouts.get(db.workouts, id);
});
xf.reg(UI_EVENTS.plannedSelect, (id, db) => {
    db.workout = models.planned.get(id);
});
xf.reg(UI_EVENTS.workoutRemove, (id, db) => {
    db.workouts = models.workouts.remove(db.workouts, id);
});
xf.reg(UI_EVENTS.workoutUpload, async function(files, db) {
    for(let file of Object.values(files)) {
        const { result, name } = await models.workout.readFromFile(file);
        const workout = models.workout.parse(result, name);
        models.workouts.add(db.workouts, workout);
        xf.dispatch(DB_EVENTS.field('workouts'), db);
    }

});
/**
 * Save or retry the FIT recording first, then hand pending recordings to the local Coach. A
 * coaching failure leaves the recording saved and marked for retry; a file-save failure keeps the
 * session available for retry.
 */
let stoppedRideSave;
async function saveStoppedRide(_, db) {
    if(stoppedRideSave) return stoppedRideSave;
    const operation = persistStoppedRide(db);
    stoppedRideSave = operation;
    try {
        return await operation;
    } finally {
        if(stoppedRideSave === operation) stoppedRideSave = null;
    }
}

async function persistStoppedRide(db) {
    try {
        xf.dispatch(ACTIVITY_EVENTS.saving);
        const recording = models.activity.pendingRecording ? models.activity.retrySave(db)
            : models.activity.createFromCurrent(db);
        const record = await recording;
        try {
            const coach = coachingService();
            const sync = await syncRecordedRides(coach);
            db.activity = await models.activity.restore();
            if(!coach.syncPending && sync.planReviewRequired) await coach.advance();
            xf.dispatch(COACH_EVENTS.changed);
        } catch(error) {
            console.error('Ride saved, but coaching could not be updated:', error);
            xf.dispatch(COACH_EVENTS.error, `Ride saved on this device; the local coaching update is pending and will retry on reload: ${error.message}`);
        }
        xf.dispatch(ACTIVITY_EVENTS.saveSuccess, record.ride);
    } catch (err) {
        console.error(`Error on activity save: `, err);
        stoppedRideSave = null;
        xf.dispatch(ACTIVITY_EVENTS.saveFail);
    }
}
/**
 * Discard and save are distinct paths. A discard resets the live session without creating a new
 * activity; successful saves reset it only after persistence succeeds.
 */
xf.reg(WATCH_EVENTS.stopped, (event, db) => {
    if(event?.discard) {
        models.session.reset(db);
        xf.dispatch(ACTIVITY_EVENTS.discarded);
    } else {
        void saveStoppedRide(event, db);
    }
});
xf.reg(UI_EVENTS.activityRetrySave, saveStoppedRide);
xf.reg(ACTIVITY_EVENTS.saveSuccess, (e, db) => {
    models.session.reset(db);
});
xf.sub(UI_EVENTS.activityUploadById, (id) => {
    models.activity.upload(id);
});
xf.reg(UI_EVENTS.activitySave, (_, db) => {
    xf.dispatch(UI_EVENTS.pageSet, 'workouts');
});

xf.reg(MODEL_EVENTS.index, (index, db) => {
    db.courseIndex = index;
});

xf.reg(MODEL_EVENTS.position, (position, db) => {
    db.position_lat = position.position_lat;
    db.position_long = position.position_long;
    if(position.gps === true) {
        db.gpsPositionValid = true;
        db.gpsPositionLat = position.position_lat;
        db.gpsPositionLong = position.position_long;
        db.gpsAltitude = Number.isFinite(position.gps_altitude) ? position.gps_altitude : null;
        db.gpsAltitudeAccuracy = Number.isFinite(position.gps_altitude_accuracy)
            ? position.gps_altitude_accuracy : null;
    }
});

// Wake Lock
xf.reg(LOCK_EVENTS.beforeunload, (e, db) => {
    models.session.backup(db);
});
xf.reg(LOCK_EVENTS.release, (e, db) => {
    models.session.backup(db);
});

// Request ANT+ Device
xf.reg(UI_EVENTS.antRequestSelected, (x, db) => {
    db.antDeviceId = db.antSearchList.filter(d => {
        return d.deviceNumber === parseInt(x);
    })[0];
});
/** Avoid showing the same discovered ANT+ device number more than once in the scan list. */
function includesDevice(devices, id) {
    return devices.some(d => d.deviceNumber === id.deviceNumber);
}
xf.reg(ANT_EVENTS.searchFound, (x, db) => {
    if(!x || x.deviceNumber === undefined) return;
    if(includesDevice(db.antSearchList, x)) return;
    db.antSearchList.push(x);
    // push mutates the array in place, so the Proxy emits nothing; announce the change like other list updates.
    xf.dispatch(DB_EVENTS.field('antSearchList'), db);
});
xf.reg(ANT_EVENTS.searchStopped, (x, db) => {
    db.antSearchList = [];
});

xf.reg(MODEL_EVENTS.services, (x, db) => {
    db.services = Object.assign(db.services, x);
});


//
/**
 * Restore settings, open local storage, load history, retry saved-ride hand-offs and restore any
 * unfinished session. Announce app:ready only after this sequence; errors become app:error.
 */
xf.reg(APP_EVENTS.start, async function(_, db) {
    try {

    db.dockMode = models.dockMode.set(models.dockMode.restore());
    models.dockMode.apply(db.dockMode);

    db.ftp = models.ftp.set(models.ftp.restore());
    db.weight = models.weight.set(models.weight.restore());
    db.theme = models.theme.set(models.theme.restore());
    db.colorScheme = models.colorScheme.set(models.colorScheme.restore());
    db.measurement = models.measurement.set(models.measurement.restore());
    db.volume = models.volume.set(models.volume.restore());
    db.dataTileSwitch = models.dataTileSwitch.set(models.dataTileSwitch.restore()),
    db.maps = models.maps.set(models.maps.restore());

    db.sources = models.sources.set(models.sources.restore());

    // Open the main database at the shared schema version (v4 adds the activity-data store,
    // v5 adds the segments store); backup.js opens the same database at MAIN_DB_VERSION.
    await idb.start(accountDatabase(), MAIN_DB_VERSION, ['session', 'workouts', 'activity']);
    db.workouts = await models.workouts.restore();
    db.activity = await models.activity.restore();
    try {
        await initializeCoaching();
        // Surface an automatic-replan failure to the athlete instead of only logging it.
        coachingService().onReplanFailure = message => xf.dispatch(COACH_EVENTS.error, message);
        // A device/provider FTP restored from settings must reach the Coach profile even when no
        // FTP change event fired this session; the removed mismatch guard relied on this sync.
        followDeviceFtp(db.ftp);
        const sync = await syncRecordedRides(coachingService());
        coachingService().syncPending = intervals.status().connected;
        if(!coachingService().syncPending && sync.planReviewRequired) await coachingService().advance();
        xf.dispatch(COACH_EVENTS.changed);
    } catch(error) {
        console.error('Unable to review coaching plan:', error);
        xf.dispatch(COACH_EVENTS.error, error.message);
    }
    db.workout = models.workout.restore(db);
    models.planned.restore();

    await models.session.restore(db);
    xf.dispatch(MODEL_EVENTS.restore);
    xf.dispatch(ACTIVITY_EVENTS.restore);

    models.kcal.restore(db);
    models.powerLap.restore(db);
    models.powerAvg.restore(db);
    models.cadenceLap.restore(db);
    models.cadenceAvg.restore(db);
    models.heartRateLap.restore(db);
    models.heartRateAvg.restore(db);

    const sound = Sound({volume: db.volume, voiceCues: db.sources?.voiceCues === true});
    sound.start();

    xf.dispatch(APP_EVENTS.ready);
    // Take the effort-matching hit after startup instead of on the segments and climbs pages:
    // bring the persisted effort ledger up to date in the background (new activities, changed
    // segments). Pages repaint from it when it changed; a failure just keeps the last ledger.
    void refreshSegmentEfforts()
        .catch(error => console.error('Segment effort ledger refresh failed:', error));
    // TODO: remove
    // xf.dispatch(UI_EVENTS.pageSet, 'workouts');

    } catch(error) {
        console.error('Application startup failed:', error);
        xf.dispatch(APP_EVENTS.error, error.message);
    }
});

/**
 * Announce that the state/event wiring module has loaded. Actual storage restoration occurs later
 * in the app:start handler.
 */
function start () {
    print.log('start db');
    xf.dispatch(DB_EVENTS.field('start'));

}

start();

export { db };
