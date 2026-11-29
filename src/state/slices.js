/**
 * Read-only state key definitions for the top-level live db object. They document ownership
 * boundaries without replacing the existing xf/Proxy compatibility layer.
 */
export const RIDE_STATE_KEYS = Object.freeze([
    'elapsed', 'lapTime', 'stepTime', 'intervalIndex', 'stepIndex',
    'intervalDuration', 'stepDuration', 'watchStatus', 'workoutStatus',
    'workout', 'workoutTextEvent', 'lapStartTime',
]);

export const DEVICE_STATE_KEYS = Object.freeze([
    'power', 'heartRate', 'cadence', 'speed', 'sources', 'connectedDevices',
    'powerTarget', 'resistanceTarget', 'slopeTarget', 'cadenceTarget', 'mode',
]);

export const ACTIVITY_STATE_KEYS = Object.freeze([
    'activity', 'records', 'lap', 'laps', 'events', 'courseIndex',
]);

export const PROFILE_STATE_KEYS = Object.freeze([
    'ftp', 'weight', 'theme', 'dockMode', 'measurement', 'volume',
    'powerSmoothing', 'dataTileSwitch',
]);

export const COACH_STATE_KEYS = Object.freeze([
    'workouts', 'workout',
]);

/**
 * Gather the ride-related state fields listed above into one plain object, so callers can read a
 * consistent snapshot without touching the whole live db.
 */
export function getRideSlice(db) {
    return Object.fromEntries(RIDE_STATE_KEYS.map(key => [key, db[key]]));
}

/**
 * Gather the device-related state fields listed above into one plain object, the device-side
 * counterpart of getRideSlice.
 */
export function getDeviceSlice(db) {
    return Object.fromEntries(DEVICE_STATE_KEYS.map(key => [key, db[key]]));
}
