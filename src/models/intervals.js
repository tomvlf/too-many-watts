/**
 * The optional direct connection from this browser to Intervals.icu. It keeps the API key and
 * import progress locally, fetches profiles/history/planned workouts and uploads FIT files.
 * Requests go only to the fixed provider address, not an Too Many Watts server. Full synchronization runs
 * only while the page is open; completed batches provide restart points.
 */
import { xf } from '../functions.js';
import { isoDate } from '../utils.js';
import { addDays, date } from '../coaching/domain.js';
import { normalizeActivity } from '../coaching/normalizer.js';
import { intervalsActivity, compactProfile } from './intervals-data.js';
import { ACTIVITY_DATA_FORMAT_VERSION, encodeActivityData, decodeActivityData,
    evictActivityData, getActivityData, putActivityData } from '../storage/activity-data.js';
import { signatureFor } from '../activity/route-signature.js';
import { alignGpxAltitude } from './gpx.js';
import { terrainElevationIfAllowed } from './elevation.js';
import { ACTION_EVENTS, INTERVALS_EVENTS, MODEL_EVENTS, UI_EVENTS } from '../state/events.js';

const API = 'https://intervals.icu/api/v1';
const KEY = 'too-many-watts-intervals-v1';
const validAthleteId = id => /^(?:i)?\d{1,20}$/.test(String(id));
let syncing = false;

/**
 * Find the saved connection. A remembered connection lives in localStorage; a session-only one
 * lives in sessionStorage and disappears when the tab closes. Return the store too so progress
 * updates stay in the same place and a remembered key is never silently recreated.
 */
function storedEntry() {
    for(const store of [window.localStorage, window.sessionStorage]) {
        const value = store.getItem(KEY);
        if(value) return {value, store};
    }
    return {value: null, store: null};
}

/**
 * Read and validate the saved connection. Return null only when disconnected; malformed stored
 * settings produce an actionable error instead of pretending the user is disconnected.
 */
function saved() {
    const {value} = storedEntry();
    if(!value) return null;
    let result;
    try {
        result = JSON.parse(value);
    } catch {
        // A raw SyntaxError message can quote the stored JSON, which contains the API key.
        throw new Error('Stored Intervals.icu connection is invalid. Disconnect and reconnect in Settings.');
    }
    if(typeof result.apiKey !== 'string' || !result.apiKey || !validAthleteId(result.athleteId)) {
        throw new Error('Stored Intervals.icu connection is invalid. Disconnect and reconnect in Settings.');
    }
    date(result.oldest);
    return result;
}

/** The store currently holding this tab's connection, preferring a remembered connection. */
function connectionStore() {
    return window.localStorage.getItem(KEY) ? window.localStorage : window.sessionStorage;
}

/**
 * Expose connection/progress information for screens without returning the API key. configured
 * means the integration is available, not that an account is connected.
 */
function status() {
    const connection = saved();
    return {configured: true, connected: Boolean(connection),
        remembered: Boolean(window.localStorage.getItem(KEY)),
        status: syncing ? 'running' : connection?.error ? 'error' : connection ? 'connected' : 'disconnected',
        athleteId: connection?.athleteId, oldest: connection?.oldest,
        lastSuccess: connection?.lastSuccess, nextDate: connection?.nextDate,
        through: connection?.through, lastResync: connection?.lastResync,
        error: connection?.error, skipped: connection?.skipped || [],
        lastSyncResult: connection?.lastSyncResult || null};
}

/** Default per-request timeout; large stream/map downloads pass a longer one. */
const REQUEST_TIMEOUT_MS = 25000;

/**
 * Send one provider request with the API key in the Authorization header, never the URL. Omit
 * cookies, reject redirects, time out stalled requests and translate provider/network/JSON failures
 * into user-facing errors. Rate-limit responses carry the provider's Retry-After hint, when given.
 */
async function request(path, {query, body, method = 'GET', connection = saved(), timeout = REQUEST_TIMEOUT_MS,
    responseType = 'json'} = {}) {
    if(!connection) throw new Error('Connect Intervals.icu in Settings first.');
    let response;
    try {
        response = await fetch(`${API}${path}${query ? `?${new URLSearchParams(query)}` : ''}`, {
            method, ...(body ? {body} : {}),
            headers: {Authorization: `Basic ${btoa(`API_KEY:${connection.apiKey}`)}`,
                Accept: responseType === 'text' ? 'application/gpx+xml' : 'application/json'},
            credentials: 'omit', cache: 'no-store', redirect: 'error',
            signal: AbortSignal.timeout(timeout),
        });
    } catch {
        throw new Error('Intervals.icu could not be reached. Check your connection and browser access to Intervals.icu, then retry.');
    }
    if(!response.ok) {
        const error = new Error(response.status === 401 || response.status === 403
            ? 'Intervals.icu rejected the API key. Reconnect in Settings.'
            : response.status === 429 ? 'Intervals.icu rate limit reached. Wait before retrying.'
                : 'Intervals.icu could not complete the request. Please retry.');
        error.status = response.status;
        if(response.status === 429) {
            const header = response.headers?.get?.('Retry-After');
            const retryAfter = header == null ? NaN : Number(header);
            if(Number.isFinite(retryAfter) && retryAfter >= 0) error.retryAfterSeconds = retryAfter;
        }
        throw error;
    }
    try {
        if(responseType === 'text') return await response.text();
        return await response.json();
    } catch { throw new Error('Intervals.icu returned an unreadable response. Please retry.'); }
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/** Backoff between attempts of one request: network errors and 5xx retry, 429 waits for Retry-After. */
const RETRY_DELAYS_MS = [500, 2000, 8000];

const retryDelayMs = (error, attempt) =>
    error.status === 429 && Number.isFinite(error.retryAfterSeconds)
        ? error.retryAfterSeconds * 1000
        : RETRY_DELAYS_MS[Math.min(attempt - 1, RETRY_DELAYS_MS.length - 1)];

// Network failures carry no status; 401/403/400/404 are permanent and never retried.
const retryable = error => error.status == null || error.status === 429 ||
    (error.status >= 500 && error.status !== 501);

/**
 * Send one provider request, retrying transient failures (network errors, 429, 5xx) with backoff
 * so a single hiccup does not abort a whole import. Permanent failures and exhausted retries throw.
 */
async function requestWithRetry(path, options = {}, attempts = 3) {
    let lastError;
    for(let attempt = 1; attempt <= attempts; attempt++) {
        try { return await request(path, options); }
        catch(error) {
            lastError = error;
            if(attempt === attempts || !retryable(error)) throw error;
            await sleep(retryDelayMs(error, attempt));
        }
    }
    throw lastError;
}

/**
 * Treat provider 400/404 responses as an unavailable optional resource, while propagating
 * authentication, rate-limit and network failures.
 */
const optionalRequest = async (path, options = {}) => {
    try { return await requestWithRetry(path, options); }
    catch(error) {
        if([400, 404].includes(error.status)) return null;
        throw error;
    }
};

/** Validate and pick the sensor streams out of a streams.json response; nulls stay null. */
function parseStreams(received) {
    if(!Array.isArray(received)) throw new Error('Intervals.icu returned invalid activity streams.');
    const streams = {};
    const unavailable = [];
    for(const stream of received) {
        let type = typeof stream?.type === 'string' ? stream.type : '';
        if(type === 'raw_watts' && !received.some(entry => entry?.type === 'watts')) type = 'watts';
        if(type === 'latlng') continue;
        for(const [suffix, values] of [['', stream?.data], ['_2', stream?.data2]]) {
            const name = `${type}${suffix}`;
            if(values == null) continue;
            if(!/^[a-z][a-z0-9_-]{0,63}$/.test(name) || !Array.isArray(values) ||
                values.length > 200000 || values.some(value => value != null && !Number.isFinite(value))) {
                unavailable.push(`stream:${name}`);
                continue;
            }
            streams[name] = values;
        }
    }
    return {streams, unavailable};
}

/** Validate a /map response into null-free latlng/source-index lists; null/invalid when unavailable. */
function parseMap(map) {
    if(!map) return null;
    const points = map.latlngs;
    if(!Array.isArray(points) || points.length > 200000 || points.some(point => point !== null &&
        (!Array.isArray(point) || point.length < 2 || !Number.isFinite(point[0]) || !Number.isFinite(point[1]) ||
            Math.abs(point[0]) > 90 || Math.abs(point[1]) > 180))) {
        return 'invalid';
    }
    const entries = points.flatMap((point, index) => point === null ? [] : [{point, index}]);
    return {latlngs: entries.map(entry => entry.point), indexes: entries.map(entry => entry.index)};
}

/** Stream and route downloads can be large; they get a longer timeout than list/profile calls. */
const FULL_DATA_TIMEOUT_MS = 120000;

/**
 * Fetch the full sensor streams and optional GPS route of one activity. Requested stream types
 * are limited to what the activity advertises in stream_types. Returns streams, route points and
 * their original stream indexes; latlngs is null when there is no usable route.
 */
async function fetchFullActivityData(providerId, {types = null, wantMap = false, connection} = {}) {
    const id = encodeURIComponent(providerId);
    const hasTypes = Array.isArray(types) && types.length > 0;
    const [received, map] = await Promise.all([
        types === null || types.length > 0 ? optionalRequest(`/activity/${id}/streams.json`,
            {connection, ...(hasTypes ? {query: {types: types.join(',')}} : {}),
                timeout: FULL_DATA_TIMEOUT_MS}) : null,
        wantMap ? optionalRequest(`/activity/${id}/map`, {connection, timeout: FULL_DATA_TIMEOUT_MS}) : null,
    ]);
    const parsed = received ? parseStreams(received) : {streams: {}, unavailable: []};
    const streams = parsed.streams;
    const parsedMap = parseMap(map);
    const latlngs = parsedMap === 'invalid' ? 'invalid' : parsedMap?.latlngs ?? null;
    const routeIndexes = parsedMap === 'invalid' ? null : parsedMap?.indexes ?? null;
    const requestedTypes = Array.isArray(types) ? types.filter(type => type !== 'latlng') : [];
    let altitudeSource = usableAltitude(streams.altitude, latlngs === 'invalid' ? [] : latlngs)
        ? 'intervals-altitude' : null;
    const unavailableResources = [...parsed.unavailable];
    if((types === null || types.length > 0) && !received) unavailableResources.push('streams');
    for(const type of requestedTypes) {
        if(!Object.prototype.hasOwnProperty.call(streams, type === 'raw_watts' ? 'watts' : type)) {
            unavailableResources.push(`stream:${type}`);
        }
    }
    if(!altitudeSource && Array.isArray(latlngs) && latlngs.length >= 2) {
        try {
            const gpx = await optionalRequest(`/activity/${id}/gpx-file`,
                {connection, responseType: 'text', timeout: FULL_DATA_TIMEOUT_MS});
            if(gpx) {
                streams.altitude = alignGpxAltitude(gpx, latlngs).altitude;
                altitudeSource = 'gpx-altitude';
                const altitudeIndex = unavailableResources.indexOf('stream:altitude');
                if(altitudeIndex >= 0) unavailableResources.splice(altitudeIndex, 1);
            } else unavailableResources.push('gpx');
        } catch(error) {
            if(error.status === 429 || error.status === 401 || error.status === 403) throw error;
            unavailableResources.push(`gpx:${error.message}`);
        }
    }
    if(!altitudeSource && Array.isArray(latlngs) && latlngs.length >= 2) {
        try {
            const elevation = await terrainElevationIfAllowed(latlngs);
            if(elevation) {
                streams.altitude = elevation;
                altitudeSource = 'dem-altitude';
                const altitudeIndex = unavailableResources.indexOf('stream:altitude');
                if(altitudeIndex >= 0) unavailableResources.splice(altitudeIndex, 1);
            }
        } catch(error) {
            unavailableResources.push(`dem:${error.message}`);
        }
    }
    if(!Array.isArray(latlngs) && wantMap) unavailableResources.push('map');
    // Altitude resampled to one value per route point: the only altitude form climb
    // detection consumes. Provider-sample altitude lands on the route through the map's
    // stream indexes; the GPX and DEM fallbacks are already aligned to the route points.
    const routeAltitudes = !Array.isArray(latlngs) || latlngs.length < 2 ? null
        : altitudeSource === 'intervals-altitude' && Array.isArray(streams.altitude) &&
            Array.isArray(routeIndexes)
            ? routeIndexes.map(index => streams.altitude[index] ?? null)
            : Array.isArray(streams.altitude) && streams.altitude.length === latlngs.length
                ? [...streams.altitude] : null;
    return {streams, latlngs: latlngs === 'invalid' ? null : latlngs, routeIndexes, routeAltitudes, altitudeSource,
        unavailableResources, routeError: latlngs === 'invalid'
            ? 'The route contains invalid locations. Activity measurements are still available.' : undefined};
}

const usableAltitude = (values, latlngs) => Array.isArray(values) &&
    values.length >= 2 && (!Array.isArray(latlngs) || latlngs.length < 2 ||
        values.length >= latlngs.length * 0.8) &&
    values.filter(Number.isFinite).length / values.length >= 0.95 &&
    values.every(value => value == null || (value >= -500 && value <= 10000));

// Full-data fetches run a few at a time so a large import does not hit the provider rate limit.
const FULL_SYNC_CONCURRENCY = 4;

/**
 * Download and locally store the full data of one activity during sync, including the GPS route
 * and its route signature for "Similar efforts". Storage failures only warn: the summary import
 * must complete regardless. Rate limits propagate so the batch can resume later.
 */
async function syncFullActivityData(item, activity, connection) {
    const providerId = String(item.id);
    // Missing stream_types means unknown, not empty: probe once for all sensor streams and the map.
    const streamTypes = Array.isArray(item.stream_types) ? item.stream_types : null;
    const types = streamTypes === null ? null : streamTypes.filter(type =>
        typeof type === 'string' && /^[a-z][a-z0-9_-]{0,63}$/.test(type));
    const wantMap = streamTypes === null ? true : streamTypes.includes('latlng');
    if(types?.length === 0 && !wantMap) return null;
    const {streams, latlngs, routeIndexes, routeAltitudes, altitudeSource, unavailableResources, routeError} =
        await fetchFullActivityData(providerId, {types, wantMap, connection});
    let storageError = null;
    try {
        await putActivityData(encodeActivityData({
            id: activity.id,
            externalId: providerId,
            analyzed: activity.details?.analyzed ?? null,
            start: typeof activity.start === 'string' ? activity.start : null,
            day: activity.day,
            sport: activity.sport,
            indoor: activity.indoor,
            timeZone: activity.timeZone,
            streams,
            advertisedStreamTypes: streamTypes ?? [],
            altitudeSource,
            unavailableResources,
            route: latlngs ? {latlngs, indexes: routeIndexes, altitudes: routeAltitudes} : undefined,
            signature: latlngs ? signatureFor(latlngs) : undefined,
        }), {evict: false});
    } catch(error) {
        storageError = error.message;
    }
    return {streams, latlngs, altitudeSource, unavailableResources, routeError, storageError};
}

/**
 * Use the verified athlete ID from the saved connection for subsequent requests, refusing calls
 * made before connecting.
 */
const athletePath = (connection = saved()) => {
    if(!connection) throw new Error('Connect Intervals.icu in Settings first.');
    return `/athlete/${connection.athleteId}`;
};

/**
 * Validate the key and import date, test them by resolving /athlete/0, then save the real athlete
 * ID. With no key argument, open Settings instead. Do not overwrite a connection changed by another
 * tab during the test.
 */
async function connect({apiKey, oldest, remember = true} = {}) {
    if(apiKey === undefined) {
        window.location.hash = '/settings';
        xf.dispatch(UI_EVENTS.pageSet, 'settings');
        return;
    }
    if(syncing) throw new Error('Wait for the current import before reconnecting.');
    if(typeof apiKey !== 'string' || !/^[\x21-\x7e]{1,1024}$/.test(apiKey.trim())) {
        throw new Error('Enter your Intervals.icu personal API key.');
    }
    date(oldest);
    if(oldest > isoDate() || oldest < addDays(isoDate(), -3660)) {
        throw new Error('Choose an import date within the last ten years.');
    }
    // A remembered connection survives a tab close; a session-only one does not.
    const target = remember ? window.localStorage : window.sessionStorage;
    const other  = remember ? window.sessionStorage : window.localStorage;
    const previous = window.localStorage.getItem(KEY);
    const connection = {apiKey: apiKey.trim(), athleteId: '0', oldest};
    const athlete = await request('/athlete/0', {connection});
    const id = athlete?.id ?? athlete?.athlete?.id ?? athlete?.user_id ?? athlete?.athleteId;
    if(!validAthleteId(id)) throw new Error('Intervals.icu returned an unexpected athlete profile.');
    if(window.localStorage.getItem(KEY) !== previous) throw new Error('The Intervals.icu connection changed in another tab. Retry.');
    connection.athleteId = String(id);
    target.setItem(KEY, JSON.stringify(connection));
    other.removeItem(KEY);
    xf.dispatch(MODEL_EVENTS.services, {intervals: true});
    return status();
}

/**
 * Remove saved credentials and connection progress, not imported training history. Refuse while
 * this page's import is running.
 */
function disconnect() {
    if(syncing) throw new Error('Wait for the current import before disconnecting.');
    window.localStorage.removeItem(KEY);
    window.sessionStorage.removeItem(KEY);
    xf.dispatch(MODEL_EVENTS.services, {intervals: false});
    return status();
}

/**
 * Fetch the profile of the athlete resolved during connection, rather than assuming the athlete/0
 * alias for later calls.
 */
async function athlete() {
    return request(athletePath());
}

/**
 * Fetch dated workout events for up to 63 days and keep those containing a ZWO file. Announce
 * success/failure for the calendar and surface errors to the athlete.
 */
async function wod(oldest = isoDate(), newest = isoDate()) {
    try {
        date(oldest);
        date(newest);
        if(oldest > newest || newest > addDays(oldest, 62)) throw new Error('Request at most 63 days of planned workouts.');
        const events = await request(`${athletePath()}/events`, {
            query: {oldest, newest, category: 'WORKOUT', ext: 'zwo', resolve: 'true'},
        });
        if(!Array.isArray(events)) throw new Error('Intervals.icu returned an unexpected event list.');
        xf.dispatch(ACTION_EVENTS.planned, ':intervals:wod:success');
        return events.filter(event => event.workout_file_base64);
    } catch(error) {
        xf.dispatch(ACTION_EVENTS.planned, ':intervals:wod:fail');
        xf.dispatch(UI_EVENTS.modalErrorOpen, error.message);
        throw error;
    }
}

/**
 * Upload a saved FIT file with a stable too-many-watts:<record-id> label so importing it later can
 * recognize the original recording. Return the existing success/fail status string and show upload
 * errors.
 */
async function uploadWorkout(record) {
    try {
        if(!record?.blob || !/^[\w-]{1,100}$/.test(record.id)) throw new Error('Choose a valid FIT recording.');
        const form = new FormData();
        form.append('file', record.blob, `${record.id}.fit`);
        await request(`${athletePath()}/activities`, {method: 'POST', body: form,
            query: {name: record.summary?.name || 'Too Many Watts workout', external_id: `too-many-watts:${record.id}`}});
        return ':success';
    } catch(error) {
        xf.dispatch(UI_EVENTS.modalErrorOpen, error.message);
        return ':fail';
    }
}

/**
 * Extract body mass and cycling FTP, preferring indoor/VirtualRide settings when supplied. This
 * mapping does not yet validate the profile.
 */
function athleteToSettings(athlete = {}, defaults = {weight: 0, ftp: 0}) {
    const settings = athlete.sportSettings || [];
    const selected = settings.find(setting => setting.types?.includes('VirtualRide')) ||
        settings.find(setting => setting.types?.includes('Ride'));
    return {weight: athlete.weight ?? athlete.icu_weight ?? defaults.weight,
        ftp: selected?.indoor_ftp ?? selected?.ftp ?? defaults.ftp};
}

/** Fetch and map the provider profile while announcing a result to the existing settings listeners. */
async function getAthlete() {
    try {
        const result = athleteToSettings(await athlete());
        xf.dispatch(ACTION_EVENTS.athlete, ':intervals:athlete:success');
        return result;
    } catch(error) {
        xf.dispatch(ACTION_EVENTS.athlete, ':intervals:athlete:fail');
        xf.dispatch(UI_EVENTS.modalErrorOpen, error.message);
        throw error;
    }
}

/**
 * Validate both FTP and body mass, confirm the connection did not change mid-request, then announce
 * them together. Invalid responses must not partly replace the cached profile.
 */
async function syncProfile() {
    const connection = saved();
    if(!connection) throw new Error('Connect Intervals.icu in Settings first.');
    const profile = await getAthlete();
    if(!Number.isInteger(profile.ftp) || profile.ftp < 1 || profile.ftp > 1500 ||
        !Number.isFinite(profile.weight) || profile.weight < 1 || profile.weight > 500) {
        throw new Error('Set a valid cycling FTP and body mass in Intervals.icu, then retry profile sync.');
    }
    const current = saved();
    if(current?.apiKey !== connection.apiKey || current?.athleteId !== connection.athleteId) {
        throw new Error('The Intervals.icu connection changed while syncing your profile. Retry.');
    }
    xf.dispatch(INTERVALS_EVENTS.profile, profile);
    return profile;
}

/**
 * Import history in 31-day batches, validating activities and reporting skipped records. Save
 * progress after each batch; on later syncs recheck a recent overlap. Review overdue sessions after
 * the final batch so imported completions can match first.
 */
async function sync(service, onProgress = () => {}, options = {}) {
    if(syncing) throw new Error('An Intervals.icu import is already running.');
    const resync = Boolean(options.resync);
    if(resync) {
        date(options.oldest);
        date(options.newest);
        if(options.oldest > options.newest || options.newest > isoDate()) {
            throw new Error('Choose a resync range ending today or earlier, with the start before the end.');
        }
    }
    const connection = saved();
    if(!connection) throw new Error('Connect Intervals.icu first.');
    const store = connectionStore();
    let persisted = store.getItem(KEY);
    /**
     * Detect another tab changing connection settings before importing or recording progress under
     * the wrong account.
     */
    const checkConnection = () => {
        if(store.getItem(KEY) !== persisted) {
            throw new Error('The Intervals.icu connection changed in another tab. Retry with the current settings.');
        }
    };
    /**
     * Persist the batch checkpoint only while the saved connection still matches the one this
     * import started with.
     */
    const saveProgress = () => {
        checkConnection();
        const next = JSON.stringify(connection);
        store.setItem(KEY, next);
        persisted = next;
    };
    const through = resync ? options.newest : isoDate();
    let cursor = resync ? options.oldest : connection.nextDate || (connection.lastSuccess
        ? [connection.oldest, addDays(connection.lastSuccess.slice(0, 10), -7)].sort().at(-1) : connection.oldest);
    connection.error = null;
    if(!connection.nextDate) connection.skipped = [];
    const result = {mode: resync ? 'resync' : 'sync', oldest: cursor, newest: through,
        activitiesFound: 0, summariesUpdated: 0, fullDataFetched: 0, fullDataUpdated: 0,
        optionalResourcesUnavailable: 0, failures: 0};
    let activityDataStored = false;
    syncing = true;
    try {
        while(cursor <= through) {
            const newest = [addDays(cursor, 30), through].sort()[0];
            const received = await requestWithRetry(`${athletePath(connection)}/activities`, {
                connection, query: {oldest: cursor, newest},
            });
            if(!Array.isArray(received)) throw new Error('Intervals.icu returned an unexpected activity list.');
            const raw = [];
            const pendingFull = [];
            result.activitiesFound += received.length;
            for(const item of received) {
                let activity;
                try {
                    activity = intervalsActivity(item, new Date().toISOString());
                    if(!activity) throw new Error('Missing activity ID, start time or duration.');
                    normalizeActivity(activity, service.data.profile || undefined);
                } catch(error) {
                    console.warn('Skipping invalid Intervals.icu activity:', error.message);
                    connection.skipped = [...(connection.skipped || []),
                        `${item?.start_date || 'undated'} ${item?.name || item?.id || 'activity'}`].slice(-50);
                    continue;
                }
                // Missing stream_types means unknown: probe for full data instead of skipping it forever.
                const streamTypes = Array.isArray(item.stream_types) ? item.stream_types : null;
                const hasSensorData = streamTypes === null || streamTypes.length > 0;
                const storedFull = hasSensorData ? await getActivityData(activity.id) : null;
                const previous = service.data.activities.find(entry => entry.id === activity.id);
                if(previous) result.summariesUpdated++;
                activity.powerProfile = previous?.powerProfile ?? undefined;
                activity.heartRateProfile = previous?.heartRateProfile ?? undefined;
                activity.maximumPower = previous?.original?.maximumPower;
                const requestedTypes = Array.isArray(streamTypes) ? streamTypes : [];
                const completeAdvertisedData = !resync || (
                    storedFull?.unavailableResources?.length === 0 &&
                    requestedTypes.every(type => !type || ['latlng'].includes(type) ||
                        storedFull?.advertisedStreamTypes?.includes(type)));
                if(!options.forceFullData && completeAdvertisedData && storedFull &&
                    storedFull.formatVersion === ACTIVITY_DATA_FORMAT_VERSION &&
                    (storedFull.analyzed ?? null) === (activity.details?.analyzed ?? null) &&
                    (storedFull.streams && Object.keys(storedFull.streams).length || !hasSensorData)) {
                    // Full data was synced before and the provider has not re-analyzed: reuse it.
                    const decoded = decodeActivityData(storedFull);
                    activity.powerProfile = compactProfile(decoded?.streams?.watts) ?? undefined;
                    activity.heartRateProfile = compactProfile(decoded?.streams?.heartrate) ?? undefined;
                    if(Array.isArray(decoded?.streams?.watts)) activity.maximumPower = decoded.streams.watts.reduce((max, value) =>
                        Number.isFinite(value) && value <= 3000 ? Math.max(max, value) : max, 0) || undefined;
                } else if(hasSensorData) {
                    pendingFull.push({item, activity});
                }
                raw.push(activity);
            }
            // Download full streams + GPS route (and store the route signature) a few at a time.
            // A rate limit that survives the per-request retries pauses the batch and retries it at
            // concurrency 1; after two such pauses the run aborts and resumes from nextDate later.
            let concurrency = FULL_SYNC_CONCURRENCY;
            let rateLimitPauses = 0;
            for(let i = 0; i < pendingFull.length;) {
                const slice = pendingFull.slice(i, i + concurrency);
                const outcomes = await Promise.allSettled(slice.map(async ({item, activity}) => {
                    try {
                        const full = await syncFullActivityData(item, activity, connection);
                        if(!full) return;
                        result.fullDataFetched++;
                        if(full.storageError) {
                            result.failures++;
                            connection.skipped = [...(connection.skipped || []),
                                `${item?.start_date || 'undated'} ${item?.name || item?.id || 'activity'} (full data not cached: ${full.storageError})`].slice(-50);
                        } else {
                            result.fullDataUpdated++;
                            activityDataStored = true;
                        }
                        result.optionalResourcesUnavailable += full.unavailableResources.length;
                        activity.powerProfile ??= compactProfile(full.streams.watts) ?? undefined;
                        activity.heartRateProfile ??= compactProfile(full.streams.heartrate) ?? undefined;
                        if(Array.isArray(full.streams.watts)) activity.maximumPower = full.streams.watts.reduce((max, value) =>
                            Number.isFinite(value) && value <= 3000 ? Math.max(max, value) : max, 0) || undefined;
                    } catch(error) {
                        if(error.status === 429) throw error;
                        console.warn('Intervals.icu has no accessible full data for this activity:', item?.id, error.message);
                        connection.skipped = [...(connection.skipped || []),
                            `${item?.start_date || 'undated'} ${item?.name || item?.id || 'activity'} (full data)`].slice(-50);
                        result.failures++;
                    }
                }));
                const limited = outcomes.find(outcome =>
                    outcome.status === 'rejected' && outcome.reason?.status === 429);
                if(!limited) { i += slice.length; continue; }
                rateLimitPauses++;
                if(rateLimitPauses > 2) throw limited.reason;
                concurrency = 1;
                await sleep(Number.isFinite(limited.reason.retryAfterSeconds)
                    ? limited.reason.retryAfterSeconds * 1000 : 60000);
            }
            checkConnection();
            await service.importActivities(raw);
            cursor = addDays(newest, 1);
            if(!resync) {
                connection.nextDate = cursor <= through ? cursor : null;
                connection.through = through;
                saveProgress();
                onProgress(status());
            } else {
                onProgress({...status(), lastSyncResult: result});
            }
        }
        await service.advance();
        if(resync) connection.lastResync = new Date().toISOString();
        else {
            connection.lastSuccess = new Date().toISOString();
            connection.nextDate = null;
        }
        connection.lastSyncResult = result;
        saveProgress();
    } catch(error) {
        connection.error = error.message;
        if(store.getItem(KEY) === persisted) saveProgress();
        throw error;
    } finally {
        if(activityDataStored) {
            try {
                await evictActivityData();
            } catch(error) {
                console.warn('Activity data budget cleanup failed:', error.message);
            }
        }
        syncing = false;
    }
    return {...status(), lastSyncResult: result};
}

function resync(service, {oldest, newest, forceFullData = false}, onProgress = () => {}) {
    return sync(service, onProgress, {resync: true, oldest, newest, forceFullData});
}

/**
 * Fetch detailed measurements and an optional route on demand, reading the locally synced full
 * data first and only hitting the provider when nothing is stored. Validate shapes and bounds; an
 * invalid route can be omitted with an explanation while valid measurements remain usable. A fresh
 * network result is persisted (with its route signature) so later lookups stay offline.
 */
async function activityData(activityId) {
    if(typeof activityId !== 'string' || !/^[\w-]{1,100}$/.test(activityId)) throw new Error('Invalid Intervals.icu activity ID.');
    const stored = await getActivityData(`intervals:${activityId}`) ?? await getActivityData(activityId);
    if(stored) {
        const decoded = decodeActivityData(stored);
        if(decoded && (Object.keys(decoded.streams).length || decoded.map)) {
            return {streams: decoded.streams, map: decoded.map};
        }
    }
    const {streams, latlngs, routeIndexes, routeAltitudes, routeError, altitudeSource, unavailableResources} =
        await fetchFullActivityData(activityId, {types: null, wantMap: true});
    const result = {streams, map: latlngs ? {latlngs, indexes: routeIndexes, altitudes: routeAltitudes} : null};
    if(routeError) result.routeError = routeError;
    try {
        await putActivityData(encodeActivityData({
            id: `intervals:${activityId}`,
            externalId: activityId,
            analyzed: null,
            start: null,
            streams,
            altitudeSource,
            unavailableResources,
            route: latlngs ? {latlngs, indexes: routeIndexes, altitudes: routeAltitudes} : undefined,
            signature: latlngs ? signatureFor(latlngs) : undefined,
        }));
    } catch(error) {
        console.warn('Could not store full activity data for activity', activityId, error.message);
    }
    return result;
}

export default Object.freeze({connect, disconnect, status, sync, resync, athlete, activityData,
    wod, uploadWorkout, getAthlete, syncProfile, athleteToSettings});
