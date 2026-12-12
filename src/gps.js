/*
 * Outdoor GPS source for recorded sessions. A thin geolocation wrapper turns each browser fix into
 * live-state updates through applyFix (pure and testable): distance, smoothed speed in metres
 * per second, GPS quality and the FIT semicircle position. Quality stays explicit (waiting,
 * active, weak, denied, unavailable, timeout) instead of inventing positions, and a missing fix never
 * becomes a fabricated zero speed. During free runs each covered kilometre marks an automatic
 * split; structured run workouts split on their intervals. GPS owns distance while a run
 * session records, so the movement model must not be fed from a speed source at the same time.
 */

import { xf } from './functions.js';
import { db } from './db.js';
import { haversineDistance } from './activity/route-signature.js';
import { isRunWorkout } from './coaching/running.js';
import { GPS_EVENTS, MODEL_EVENTS, WATCH_EVENTS } from './state/events.js';

/** Fixes coarser than this many metres report a weak signal instead of a confident position. */
export const WEAK_ACCURACY_METRES = 50;
/** Free-run splits land every full kilometre of covered ground. */
export const SPLIT_METRES = 1000;
/** Browser fixes older than this are not reliable for elapsed-time or distance calculations. */
export const STALE_FIX_MAX_AGE_MS = 30000;
/** Small clock differences between device and browser are tolerated for future fix timestamps. */
export const FUTURE_FIX_TOLERANCE_MS = 5000;
/** Stable watch options keep cold-start and cache behavior explicit and testable. */
export const GPS_WATCH_OPTIONS = Object.freeze({
    enableHighAccuracy: true,
    maximumAge: 1000,
    timeout: 20000,
});

/** FIT positions are sint32 semicircles: 2^31 semicircles span 180 degrees. */
export const toSemicircles = degrees => Math.round(degrees * (2 ** 31) / 180);

/**
 * Metres covered between two [lat, lng] fixes. Missing or identical points travel zero
 * metres, and a move smaller than the fix's own accuracy radius is jitter, not movement.
 */
export function fixDistance(previous, current, accuracy = 0) {
    if(!previous || !current) return 0;
    if(previous[0] === current[0] && previous[1] === current[1]) return 0;
    const metres = haversineDistance(previous[0], previous[1], current[0], current[1]);
    if(!Number.isFinite(metres) || metres < 0) return 0;
    if(accuracy > 0 && metres < accuracy) return 0;
    return metres;
}

/** Seconds per kilometre for covered metres over elapsed seconds; null when either is missing. */
export const paceFor = (metres, seconds) =>
    metres > 0 && Number.isFinite(seconds) && seconds > 0 ? seconds / (metres / 1000) : null;

/**
 * Smoothed metres-per-second estimate: a positive reading moves the estimate a third of the
 * way to the new value, a standing reading is exactly zero, and the first reading stands
 * alone. GPS jitter must not keep a standing runner "moving".
 */
export const smoothSpeed = (previous, instant) => {
    if(!Number.isFinite(instant) || instant <= 0) return 0;
    return Number.isFinite(previous) && previous > 0 ? previous + (instant - previous) / 3 : instant;
};

/**
 * Accept a finite browser timestamp close to the callback wall clock. The fix timestamp
 * remains authoritative for elapsed speed; missing timestamps fall back to callback time.
 * Stale and clearly future timestamps are rejected so cached or delayed callbacks cannot
 * advance distance or start artificial movement.
 */
export function usableFixTimestamp(timestamp, now) {
    if(timestamp == null) return now;
    if(!Number.isFinite(timestamp) || timestamp <= 0 || !Number.isFinite(now)) return null;
    const age = now - timestamp;
    if(age > STALE_FIX_MAX_AGE_MS || age < -FUTURE_FIX_TOLERANCE_MS) return null;
    return timestamp;
}

/**
 * Apply one GPS fix to the live state. Speed and quality update from every fix so a paused
 * runner still sees the signal state and resumes on movement; distance, the recorded position
 * and the split decision only advance while the watch is started. Returns the semicircle
 * position to record (or null) and whether the covered distance crossed the next automatic
 * split boundary of a free run.
 */
export function applyFix(liveDb, fix, state, {
    now = Date.now(), movementAuthoritative = true,
} = {}) {
    if(!fix || !Number.isFinite(fix.latitude) || !Number.isFinite(fix.longitude)) {
        return {position: null, split: false};
    }
    const fixAt = usableFixTimestamp(fix.timestamp, now);
    if(fixAt == null) return {position: null, split: false};
    const point = [fix.latitude, fix.longitude];
    liveDb.gpsAccuracy = Number.isFinite(fix.accuracy) && fix.accuracy >= 0
        ? Math.round(fix.accuracy) : null;
    const weak = liveDb.gpsAccuracy == null || liveDb.gpsAccuracy > WEAK_ACCURACY_METRES;
    liveDb.gpsStatus = weak ? 'weak' : 'active';
    if(liveDb.watchStatus !== 'started') return {position: null, split: false};
    const currentRoute = Array.isArray(liveDb.gpsRoute) ? liveDb.gpsRoute : [];
    const nextRoute = [...currentRoute, point];
    liveDb.gpsRoute = nextRoute.length > 6000 ? nextRoute.slice(-6000) : nextRoute;
    if(weak) return {position: null, split: false};
    const moved = fixDistance(state.lastPoint, point, fix.accuracy);
    const elapsed = state.lastFixAt > 0 ? Math.max(0, (fixAt - state.lastFixAt) / 1000) : 0;
    // The platform's own speed is authoritative; otherwise derive it from the covered ground.
    const instant = Number.isFinite(fix.speed) && fix.speed >= 0 ? fix.speed
        : elapsed > 0 ? moved / elapsed : null;
    state.lastPoint = point;
    state.lastFixAt = fixAt;
    state.speed = instant == null ? state.speed : smoothSpeed(state.speed, instant);
    if(movementAuthoritative && Number.isFinite(state.speed)) liveDb.speed = Math.round(state.speed * 10) / 10;
    if(movementAuthoritative && moved > 0) liveDb.distance = (liveDb.distance ?? 0) + moved;
    const position = {
        position_lat: toSemicircles(fix.latitude),
        position_long: toSemicircles(fix.longitude),
        gps: true,
        gps_altitude: Number.isFinite(fix.altitude) ? fix.altitude : null,
        gps_altitude_accuracy: Number.isFinite(fix.altitudeAccuracy) ? fix.altitudeAccuracy : null,
    };
    if(!movementAuthoritative) return {position, split: false};
    const freeRun = liveDb.workoutStatus !== 'started';
    if(freeRun && liveDb.distance >= state.nextSplit) {
        state.nextSplit += SPLIT_METRES;
        return {position, split: true};
    }
    return {position, split: false};
}

/** Session-local tracker state: the previous fix, the smoothed speed and the next split boundary. */
const freshState = () => ({watchId: null, lastPoint: null, lastFixAt: 0, speed: 0,
    nextSplit: SPLIT_METRES});
const session = freshState();

function onFix(position) {
    const {latitude, longitude, accuracy, speed, altitude, altitudeAccuracy} = position?.coords ?? {};
    if(!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
        xf.dispatch(GPS_EVENTS.status, 'unavailable');
        return;
    }
    const result = applyFix(db, {latitude, longitude, accuracy, speed, altitude, altitudeAccuracy,
        timestamp: position?.timestamp},
        session, {movementAuthoritative: isRunWorkout(db.workout) ||
            db.workout?.meta?.outdoor === true});
    if(result.position) xf.dispatch(MODEL_EVENTS.position, result.position);
    if(result.split) {
        // The lap timer held the seconds of the covered kilometre; keep it as the split pace.
        db.lastSplitSeconds = db.lapTime;
        xf.dispatch(WATCH_EVENTS.lap);
        xf.dispatch(WATCH_EVENTS.lapTime, 0);
        xf.dispatch(GPS_EVENTS.split, db.lastSplitSeconds);
    }
}

export function mapGpsError(error) {
    if(error?.code === 1) return 'denied';
    if(error?.code === 3) return 'timeout';
    return 'unavailable';
}

function onGpsError(error) {
    xf.dispatch(GPS_EVENTS.status, mapGpsError(error));
}

/**
 * Watch the device's GPS while a run session records. The browser requires a secure context
 * and a user grant; without the API the status reports unavailable rather than a fake fix.
 */
export function startGps({geolocation = navigator?.geolocation,
    options = GPS_WATCH_OPTIONS} = {}) {
    if(!geolocation) {
        xf.dispatch(GPS_EVENTS.status, 'unavailable');
        return;
    }
    if(session.watchId != null) return;
    db.gpsRoute = [];
    session.watchId = geolocation.watchPosition(onFix, onGpsError,
        options);
    xf.dispatch(GPS_EVENTS.status, 'waiting');
}

/** Stop watching and forget the previous fix so the next session starts from a clean slate. */
export function stopGps({geolocation = navigator?.geolocation} = {}) {
    if(session.watchId != null && geolocation) geolocation.clearWatch(session.watchId);
    Object.assign(session, freshState());
    xf.dispatch(GPS_EVENTS.status, 'off');
}

xf.sub(GPS_EVENTS.status, status => {
    db.gpsStatus = status;
});
// A started session may collect GPS without changing trainer-authoritative cycling metrics.
xf.sub(WATCH_EVENTS.started, () => {
    startGps();
});
xf.sub(WATCH_EVENTS.stopped, () => {
    stopGps();
});
