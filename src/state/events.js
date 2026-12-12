/**
 * Repository-owned event names used across startup, ride, Coach, activity, UI and provider flows.
 * Keep this list centralized so modules do not invent incompatible spellings.
 *
 * Contract (enforced by test/state/events.test.js): every event name passed as a string literal
 * to xf.dispatch/xf.sub/xf.reg in src/ must appear in one of the groups below or in
 * UNMIGRATED_EVENTS, and every dynamic template name must match DYNAMIC_EVENT_PATTERNS or be a
 * single interpolated expression. Add new event names to a group here before using them; use
 * DB_EVENTS.field(name) for new db:<field> subscriptions. When migrating a legacy literal into a
 * group, update its call sites and remove it from UNMIGRATED_EVENTS in the same change.
 */
export const APP_EVENTS = Object.freeze({
    start: 'app:start',
    ready: 'app:ready',
    error: 'app:error',
    stop: 'app:stop',
});

export const DB_EVENTS = Object.freeze({
    start: 'db:start',
    field: field => `db:${field}`,
});

export const GPS_EVENTS = Object.freeze({
    fix: 'gps:fix',
    split: 'gps:split',
    status: 'gps:status',
});

export const COACH_EVENTS = Object.freeze({
    changed: 'coaching:changed',
    error: 'coaching:error',
});

export const AI_EVENTS = Object.freeze({
    changed: 'ai:changed',
    chatChanged: 'ai:chat:changed',
});

export const ACTIVITY_EVENTS = Object.freeze({
    add: 'activity:add',
    saving: 'activity:saving',
    discarded: 'activity:discarded',
    saveSuccess: 'activity:save:success',
    saveFail: 'activity:save:fail',
    retrySave: 'activity:retry-save',
    restore: 'activity:restore',
    recoveryError: 'activity:recovery:error',
});

export const WATCH_EVENTS = Object.freeze({
    start: 'ui:watchStart',
    stop: 'ui:watchStop',
    workoutStart: 'ui:workoutStart',
    beep: 'watch:beep',
    elapsed: 'watch:elapsed',
    event: 'watch:event',
    ftpTestResult: 'watch:ftpTestResult',
    intervalDuration: 'watch:intervalDuration',
    intervalIndex: 'watch:intervalIndex',
    lap: 'watch:lap',
    lapDuration: 'watch:lapDuration',
    lapTime: 'watch:lapTime',
    paused: 'watch:paused',
    started: 'watch:started',
    step: 'watch:step',
    stepDuration: 'watch:stepDuration',
    stepIndex: 'watch:stepIndex',
    stepTime: 'watch:stepTime',
    stopped: 'watch:stopped',
    workoutTextEvent: 'watch:workoutTextEvent',
});

export const UI_EVENTS = Object.freeze({
    pageSet: 'ui:page-set',
    moreMenuClose: 'ui:more-menu-close',
    mapsSettingsSet: 'ui:maps-settings-set',
    activityRetrySave: 'ui:activity:retry-save',
    activitySave: 'ui:activity:save',
    activityUploadById: 'ui:activity:upload:by:id',
    antDriverSwitch: 'ui:ant:driver:switch',
    antRequestSelected: 'ui:ant:request:selected',
    autoStartCounter: 'ui:autoStartCounter',
    cadenceTargetSet: 'ui:cadence-target-set',
    coachingSelect: 'ui:coaching:select',
    colorScheme: 'ui:color-scheme',
    dataTileSwitchSet: 'ui:data-tile-switch-set',
    distanceTargetSet: 'ui:distance-target-set',
    dockModeSwitch: 'ui:dock-mode-switch',
    ftpSet: 'ui:ftp-set',
    lockSet: 'ui:lock-set',
    lockToggle: 'ui:lock-toggle',
    measurementSwitch: 'ui:measurement-switch',
    modalErrorOpen: 'ui:modal:error:open',
    modeSet: 'ui:mode-set',
    plannedSelect: 'ui:planned:select',
    powerTargetDec: 'ui:power-target-dec',
    powerTargetInc: 'ui:power-target-inc',
    powerTargetSet: 'ui:power-target-set',
    resistanceTargetDec: 'ui:resistance-target-dec',
    resistanceTargetInc: 'ui:resistance-target-inc',
    resistanceTargetSet: 'ui:resistance-target-set',
    slopeTargetDec: 'ui:slope-target-dec',
    slopeTargetInc: 'ui:slope-target-inc',
    slopeTargetSet: 'ui:slope-target-set',
    themeSwitch: 'ui:theme-switch',
    trainerReset: 'ui:trainer:reset',
    volumeDown: 'ui:volume-down',
    volumeMute: 'ui:volume-mute',
    volumeUp: 'ui:volume-up',
    watchBack: 'ui:watchBack',
    watchLap: 'ui:watchLap',
    watchPause: 'ui:watchPause',
    watchResume: 'ui:watchResume',
    weightSet: 'ui:weight-set',
    workoutRemove: 'ui:workout:remove',
    workoutSelect: 'ui:workout:select',
    workoutUpload: 'ui:workout:upload',
});

export const ANT_EVENTS = Object.freeze({
    driverClosed: 'ant:driver:closed',
    driverConnected: 'ant:driver:connected',
    driverConnecting: 'ant:driver:connecting',
    driverDisable: 'ant:driver:disable',
    driverEnable: 'ant:driver:enable',
    driverError: 'ant:driver:error',
    driverReady: 'ant:driver:ready',
    driverTx: 'ant:driver:tx',
    requestCancel: 'ant:request:cancel',
    requestPair: 'ant:request:pair',
    searchCancel: 'ant:search:cancel',
    searchFound: 'ant:search:found',
    searchPair: 'ant:search:pair',
    searchStart: 'ant:search:start',
    searchStarted: 'ant:search:started',
    searchStopped: 'ant:search:stopped',
});

export const BLE_EVENTS = Object.freeze({
    openBikeControlButtonState: 'ble:openBikeControl:buttonState',
});

export const KEY_EVENTS = Object.freeze({
    down: 'key:down',
    e: 'key:e',
    l: 'key:l',
    r: 'key:r',
    s: 'key:s',
    space: 'key:space',
    up: 'key:up',
});

export const ACTION_EVENTS = Object.freeze({
    athlete: 'action:athlete',
    nav: 'action:nav',
    oauth: 'action:oauth',
    planned: 'action:planned',
});

export const INTERVALS_EVENTS = Object.freeze({
    profile: 'intervals:profile',
});

export const LOCK_EVENTS = Object.freeze({
    beforeunload: 'lock:beforeunload',
    release: 'lock:release',
});

export const MODEL_EVENTS = Object.freeze({
    altitude: 'altitude',
    ascent: 'ascent',
    cadence: 'cadence',
    coreBodyTemperature: 'coreBodyTemperature',
    index: 'course:index',
    position: 'course:position',
    distance: 'distance',
    heartRate: 'heartRate',
    power: 'power',
    power1s: 'power1s',
    power3s: 'power3s',
    powerInZone: 'powerInZone',
    rrInterval: 'rrInterval',
    services: 'services',
    skinTemperature: 'skinTemperature',
    smo2: 'smo2',
    sources: 'sources',
    speed: 'speed',
    speedVirtual: 'speedVirtual',
    thb: 'thb',
    workout: 'workout',
    done: 'workout:done',
    restore: 'workout:restore',
    started: 'workout:started',
    stopped: 'workout:stopped',
});

/**
 * Glob patterns for dynamic event names built from template literals (device identifiers, db
 * fields, component props). A template matches when each `${...}` is read as `*` and the result
 * matches one of these globs; a template that is exactly one `${...}` expression is always
 * allowed. Add a pattern here only for a genuinely dynamic family.
 */
export const DYNAMIC_EVENT_PATTERNS = Object.freeze([
    'db:*',
    'ant:*',
    'ble:*:*',
    'ui:*',
    'action*',
    '*:connected',
    '*:connecting',
    '*:disconnected',
    '*:name',
    '*:batteryLevel',
    '*:buttonState',
    '*:restore',
]);

/**
 * Legacy allowlist, now empty: every event literal lives in a group above. New event names
 * must be added to a group here before use; the contract test fails on unregistered names.
 */
export const UNMIGRATED_EVENTS = Object.freeze([]);
