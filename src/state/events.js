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

export const COACH_EVENTS = Object.freeze({
    changed: 'coaching:changed',
    error: 'coaching:error',
});

export const ACTIVITY_EVENTS = Object.freeze({
    add: 'activity:add',
    saving: 'activity:saving',
    discarded: 'activity:discarded',
    saveSuccess: 'activity:save:success',
    saveFail: 'activity:save:fail',
    retrySave: 'activity:retry-save',
    restore: 'activity:restore',
});

export const WATCH_EVENTS = Object.freeze({
    start: 'ui:watchStart',
    stop: 'ui:watchStop',
    workoutStart: 'ui:workoutStart',
});

export const UI_EVENTS = Object.freeze({
    pageSet: 'ui:page-set',
    moreMenuClose: 'ui:more-menu-close',
    mapsSettingsSet: 'ui:maps-settings-set',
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
 * Legacy event names still passed as string literals in src/, not yet moved into a group above.
 * This list only shrinks: migrate an entry into a group, update its call sites, and remove it
 * here in the same change. The contract test fails on unregistered names and on entries that are
 * no longer used anywhere.
 */
export const UNMIGRATED_EVENTS = Object.freeze([
    'action:athlete', 'action:nav', 'action:oauth', 'action:planned',
    'altitude', 'ant:driver:closed', 'ant:driver:connected', 'ant:driver:connecting',
    'ant:driver:disable', 'ant:driver:enable', 'ant:driver:error', 'ant:driver:ready',
    'ant:driver:tx', 'ant:request:cancel', 'ant:request:pair', 'ant:search:cancel',
    'ant:search:found', 'ant:search:pair', 'ant:search:start', 'ant:search:started',
    'ant:search:stopped', 'ascent', 'auth', 'ble:openBikeControl:buttonState',
    'cadence', 'coreBodyTemperature', 'course:index', 'course:position',
    'db:activity', 'db:antDeviceId', 'db:antSearchList', 'db:colorScheme',
    'db:courseIndex', 'db:distance', 'db:elapsed', 'db:ftp',
    'db:intervalDuration', 'db:intervalIndex', 'db:lapTime', 'db:lock',
    'db:measurement', 'db:mode', 'db:page', 'db:power1s',
    'db:powerTarget', 'db:resistanceTarget', 'db:services', 'db:slopeTarget',
    'db:sources', 'db:speed', 'db:speedVirtual', 'db:stepDuration',
    'db:stepIndex', 'db:stepTime', 'db:volume', 'db:watchStatus',
    'db:weight', 'db:workout', 'db:workoutStatus', 'db:workouts',
    'distance', 'heartRate', 'intervals:profile', 'key:down',
    'key:e', 'key:l', 'key:r', 'key:s',
    'key:space', 'key:up', 'lock:beforeunload', 'lock:release',
    'power', 'power1s', 'power3s', 'powerInZone',
    'rrInterval', 'services', 'skinTemperature', 'smo2',
    'sources', 'speed', 'speedVirtual', 'thb',
    'ui:activity:retry-save', 'ui:activity:save', 'ui:activity:upload:by:id', 'ui:ant:driver:switch',
    'ui:ant:request:selected', 'ui:autoStartCounter', 'ui:cadence-target-set', 'ui:coaching:select',
    'ui:color-scheme', 'ui:data-tile-switch-set', 'ui:distance-target-set', 'ui:dock-mode-switch',
    'ui:ftp-set', 'ui:lock-set', 'ui:lock-toggle', 'ui:measurement-switch',
    'ui:modal:error:open', 'ui:mode-set', 'ui:page-set', 'ui:planned:select',
    'ui:power-target-dec', 'ui:power-target-inc', 'ui:power-target-set', 'ui:resistance-target-dec',
    'ui:resistance-target-inc', 'ui:resistance-target-set', 'ui:slope-target-dec', 'ui:slope-target-inc',
    'ui:slope-target-set', 'ui:theme-switch', 'ui:trainer:reset', 'ui:volume-down',
    'ui:volume-mute', 'ui:volume-up', 'ui:watchBack', 'ui:watchLap',
    'ui:watchPause', 'ui:watchResume', 'ui:weight-set', 'ui:workout:remove',
    'ui:workout:select', 'ui:workout:upload', 'watch:beep', 'watch:elapsed',
    'watch:event', 'watch:intervalDuration', 'watch:intervalIndex', 'watch:lap',
    'watch:lapDuration', 'watch:lapTime', 'watch:paused', 'watch:started',
    'watch:step', 'watch:stepDuration', 'watch:stepIndex', 'watch:stepTime',
    'watch:stopped', 'watch:workoutTextEvent', 'workout', 'workout:done',
    'workout:restore', 'workout:started', 'workout:stopped',
]);
