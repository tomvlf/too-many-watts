/**
 * Exercises the direct Intervals.icu client with fake fetch responses and fictional credentials; no
 * provider account is contacted. Covers connection identity, profile locking/validation, upload
 * requests, resumable all-sport history imports, optional chart data and competing-tab connection
 * changes.
 */
import intervals from '../../src/models/intervals.js';
import { CoachingService } from '../../src/coaching/service.js';
import { xf } from '../../src/functions.js';

const KEY = 'too-many-watts-intervals-v1';
/**
 * Make the minimal HTTP-response shape these client tests need, with an explicit status and
 * asynchronously readable JSON body.
 */
const response = (data, status = 200) => ({ok: status === 200, status,
    headers: {get: () => null}, json: async () => data});
const textResponse = (data, status = 200) => ({ok: status === 200, status,
    headers: {get: () => null}, text: async () => data});

/** A 429 response whose Retry-After asks for no wait, so retry tests do not actually sleep. */
const rateLimited = () => ({ok: false, status: 429,
    headers: {get: name => name === 'Retry-After' ? '0' : null}, json: async () => ({})});
const stored = () => JSON.parse(localStorage.getItem(KEY));
/**
 * Store a fictional existing connection so a scenario can start at the request/import stage without
 * repeating connection setup.
 */
const seed = oldest => localStorage.setItem(KEY, JSON.stringify({
    apiKey: 'test-key', athleteId: '123', oldest: oldest || '2026-01-01',
}));

beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    global.fetch = jest.fn();
});

test('connection resolves the athlete, persists only locally, and never sends the API key in a URL', async () => {
    fetch.mockResolvedValue(response({id: 123}));
    expect(await intervals.connect({apiKey: 'test-key', oldest: '2026-01-01'}))
        .toEqual(expect.objectContaining({connected: true, status: 'connected'}));
    expect(stored()).toEqual({apiKey: 'test-key', athleteId: '123', oldest: '2026-01-01'});
    expect(intervals.status()).not.toHaveProperty('apiKey');
    expect(fetch).toHaveBeenCalledWith('https://intervals.icu/api/v1/athlete/0', expect.objectContaining({
        credentials: 'omit', headers: {Authorization: `Basic ${btoa('API_KEY:test-key')}`, Accept: 'application/json'},
    }));
    intervals.disconnect();
    expect(localStorage.getItem(KEY)).toBeNull();
});

test('a session-only connection stays out of long-term storage and is removed on disconnect', async () => {
    fetch.mockResolvedValue(response({id: 123}));
    const status = await intervals.connect({apiKey: 'test-key', oldest: '2026-01-01', remember: false});
    expect(status).toEqual(expect.objectContaining({connected: true, remembered: false}));
    expect(localStorage.getItem(KEY)).toBeNull();
    expect(JSON.parse(sessionStorage.getItem(KEY))).toEqual({apiKey: 'test-key', athleteId: '123', oldest: '2026-01-01'});
    intervals.disconnect();
    expect(localStorage.getItem(KEY)).toBeNull();
    expect(sessionStorage.getItem(KEY)).toBeNull();
});

test('planned workouts use the resolved athlete and keep errors explicit', async () => {
    seed();
    fetch.mockResolvedValueOnce(response([{id: 1, workout_file_base64: 'ZWO'}, {id: 2}]));
    expect(await intervals.wod('2026-03-01', '2026-03-31')).toHaveLength(1);
    const url = new URL(fetch.mock.calls[0][0]);
    expect(url.pathname).toBe('/api/v1/athlete/123/events');
    expect(url.searchParams.get('ext')).toBe('zwo');
    expect(url.searchParams.get('oldest')).toBe('2026-03-01');
    fetch.mockResolvedValueOnce(response({}, 401));
    await expect(intervals.wod()).rejects.toThrow('rejected the API key');
});

test('connection accepts prefixed athlete IDs and preserves them in subsequent requests', async () => {
    fetch.mockResolvedValueOnce(response({id: 'i1234567'}))
        .mockResolvedValueOnce(response({id: 'i1234567', weight: 75}));
    expect(await intervals.connect({apiKey: 'test-key', oldest: '2026-01-01'}))
        .toEqual(expect.objectContaining({connected: true, athleteId: 'i1234567'}));
    expect(stored().athleteId).toBe('i1234567');
    expect(await intervals.athlete()).toEqual({id: 'i1234567', weight: 75});
    expect(new URL(fetch.mock.calls[1][0]).pathname).toBe('/api/v1/athlete/i1234567');
});

test.each([undefined, null, '', '../123', '123?other=1', 'invalid', {}])(
    'connection rejects malformed athlete ID %p without saving credentials',
    async id => {
        fetch.mockResolvedValueOnce(response({id}));
        await expect(intervals.connect({apiKey: 'test-key', oldest: '2026-01-01'}))
            .rejects.toThrow('unexpected athlete profile');
        expect(localStorage.getItem(KEY)).toBeNull();
    },
);

test('profile import and FIT upload work directly without an app account', async () => {
    seed();
    fetch.mockResolvedValueOnce(response({weight: 75, sportSettings: [{types: ['VirtualRide'], indoor_ftp: 250}]}))
        .mockResolvedValueOnce(response({id: 'remote-ride'}));
    expect(await intervals.getAthlete()).toEqual({weight: 75, ftp: 250});
    const blob = new Blob(['FIT bytes']);
    expect(await intervals.uploadWorkout({id: 'ride', summary: {name: 'Real ride'}, blob})).toBe(':success');
    const [url, options] = fetch.mock.calls[1];
    expect(new URL(url).pathname).toBe('/api/v1/athlete/123/activities');
    expect(new URL(url).searchParams.get('external_id')).toBe('too-many-watts:ride');
    expect(options.method).toBe('POST');
    expect(options.body.get('file').name).toBe('ride.fit');
});

test('profile sync validates both values and rejects results from a disconnected account', async () => {
    seed();
    const received = jest.fn();
    const handler = xf.sub('intervals:profile', received);
    try {
        fetch.mockResolvedValueOnce(response({weight: 73.5, sportSettings: [{types: ['VirtualRide'], indoor_ftp: 600}]}));
        expect(await intervals.syncProfile()).toEqual({ftp: 600, weight: 73.5});
        expect(received).toHaveBeenCalledWith({ftp: 600, weight: 73.5});
        received.mockClear();
        fetch.mockResolvedValueOnce(response({weight: null, sportSettings: [{types: ['Ride'], ftp: 280}]}));
        await expect(intervals.syncProfile()).rejects.toThrow('valid cycling FTP and body mass');
        expect(received).not.toHaveBeenCalled();
        fetch.mockImplementationOnce(async () => {
            localStorage.removeItem(KEY);
            return response({weight: 75, sportSettings: [{types: ['Ride'], ftp: 280}]});
        });
        await expect(intervals.syncProfile()).rejects.toThrow('connection changed');
        expect(received).not.toHaveBeenCalled();
    } finally { xf.unsub('intervals:profile', handler); }
});

test('history imports all sports into local coaching and resumes a failed date batch', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const oldest = new Date(Date.now() - 40 * 86400000).toISOString().slice(0, 10);
    seed(oldest);
    const values = new Map();
    const service = new CoachingService({
        getItem: key => values.get(key),
        setItem: (key, value) => values.set(key, value),
    });
    fetch.mockResolvedValueOnce(response([{
        id: 'run-1', name: 'Run', start_date: `${oldest}T09:00:00Z`, type: 'Run', moving_time: 600,
        stream_types: [],
    }])).mockResolvedValueOnce(rateLimited()).mockResolvedValueOnce(rateLimited())
        .mockResolvedValueOnce(rateLimited());
    await expect(intervals.sync(service)).rejects.toThrow('rate limit');
    const cursor = stored().nextDate;
    expect(cursor).not.toBeNull();
    expect(service.data.activities[0].sport).toBe('running');
    expect(intervals.status().status).toBe('error');
    fetch.mockResolvedValueOnce(response([{
        id: 'ride-1', name: 'Ride', start_date: `${today}T09:00:00Z`, type: 'VirtualRide',
        moving_time: 600, icu_average_watts: 200, icu_ftp: 250, stream_types: ['watts'],
    }])).mockResolvedValueOnce(response([{type: 'watts', data: [100, 200, 300]}]));
    expect(await intervals.sync(service)).toEqual(expect.objectContaining({status: 'connected'}));
    expect(new URL(fetch.mock.calls[2][0]).searchParams.get('oldest')).toBe(cursor);
    expect(service.data.activities).toHaveLength(2);
    expect(service.data.activities[1].powerProfile).toEqual([100, 200, 300]);
    expect(stored().nextDate).toBeNull();
    expect(intervals.status().status).toBe('connected');
    expect(stored().lastSuccess).toBeTruthy();
});

test('a rate-limited batch request is retried and the import completes', async () => {

    const today = new Date().toISOString().slice(0, 10);
    const oldest = new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10);
    seed(oldest);
    const values = new Map();
    const service = new CoachingService({
        getItem: key => values.get(key), setItem: (key, value) => values.set(key, value),
    });
    fetch.mockResolvedValueOnce(rateLimited())
        .mockResolvedValueOnce(response([{
            id: 'ride-1', name: 'Ride', start_date: `${today}T09:00:00Z`, type: 'Ride',
            moving_time: 600, stream_types: [],
        }]));
    expect(await intervals.sync(service)).toEqual(expect.objectContaining({status: 'connected'}));
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(service.data.activities).toHaveLength(1);
});

test('zone-less start dates and recording-time-only durations are imported, not skipped', async () => {

    const today = new Date().toISOString().slice(0, 10);
    seed(new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10));
    const values = new Map();
    const service = new CoachingService({
        getItem: key => values.get(key), setItem: (key, value) => values.set(key, value),
    });
    fetch.mockResolvedValueOnce(response([{
        id: 'paused-1', name: 'Paused ride', start_date: `${today}T09:00:00`, type: 'Ride',
        icu_recording_time: 600, stream_types: [],
    }]));
    await intervals.sync(service);
    const activity = service.data.activities[0];
    expect(activity.duration).toBe(600);
    expect(activity.start).toBe(new Date(`${today}T09:00:00Z`).toISOString());
    expect(stored().skipped ?? []).toEqual([]);
});

test('missing stream_types still probes streams and map once instead of skipping full data', async () => {

    const today = new Date().toISOString().slice(0, 10);
    seed(new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10));
    const values = new Map();
    const service = new CoachingService({
        getItem: key => values.get(key), setItem: (key, value) => values.set(key, value),
    });
    fetch.mockResolvedValueOnce(response([{
        id: 'ride-7', name: 'Ride', start_date: `${today}T09:00:00Z`, type: 'Ride', moving_time: 600,
    }]))
        .mockResolvedValueOnce(response([{type: 'watts', data: [10, 20, 30]}]))
        .mockResolvedValueOnce(response({}, 404));
    await intervals.sync(service);
    const probe = new URL(fetch.mock.calls[1][0]);
    expect(probe.pathname).toBe('/api/v1/activity/ride-7/streams.json');
    expect(probe.searchParams.has('types')).toBe(false);
    expect(new URL(fetch.mock.calls[2][0]).pathname).toBe('/api/v1/activity/ride-7/map');
    expect(service.data.activities[0].powerProfile).toEqual([10, 20, 30]);
});

test('a sustained rate limit pauses the full-data batch and retries it at lower concurrency', async () => {

    const today = new Date().toISOString().slice(0, 10);
    seed(new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10));
    const values = new Map();
    const service = new CoachingService({
        getItem: key => values.get(key), setItem: (key, value) => values.set(key, value),
    });
    fetch.mockResolvedValueOnce(response([{
        id: 'ride-8', name: 'Ride', start_date: `${today}T09:00:00Z`, type: 'Ride',
        moving_time: 600, stream_types: ['watts'],
    }]))
        // Three attempts exhaust the per-request retries, then the batch pauses and retries once.
        .mockResolvedValueOnce(rateLimited()).mockResolvedValueOnce(rateLimited())
        .mockResolvedValueOnce(rateLimited())
        .mockResolvedValueOnce(response([{type: 'watts', data: [5, 6, 7]}]));
    expect(await intervals.sync(service)).toEqual(expect.objectContaining({status: 'connected'}));
    expect(service.data.activities[0].powerProfile).toEqual([5, 6, 7]);
    expect(intervals.status().status).toBe('connected');
});

test('route and measurement requests use the provider and omit malformed optional streams', async () => {
    seed();
    fetch.mockResolvedValueOnce(response([{type: 'watts', data: [100, 200]}]))
        .mockResolvedValueOnce(response({latlngs: [[50, 4], null]}));
    expect(await intervals.activityData('ride-1')).toEqual({
        streams: {watts: [100, 200]},
        map: {latlngs: [[50, 4]], indexes: [0], altitudes: null},
    });
    fetch.mockResolvedValueOnce(response([{type: 'watts', data: ['invalid']}]))
        .mockResolvedValueOnce(response(null));
    await expect(intervals.activityData('ride-2')).resolves.toEqual({streams: {}, map: null});
});

test('activity data prefers the altitude stream and otherwise falls back to aligned GPX altitude', async () => {
    seed();
    const route = {latlngs: [[52, 4], [52.001, 4], [52.002, 4]]};
    fetch.mockResolvedValueOnce(response([
        {type: 'time', data: [0, 10, 20]},
        {type: 'altitude', data: [100, 110, 120]},
        {type: 'left_right', data: [48, 49, 50], data2: [52, 51, 50]},
    ])).mockResolvedValueOnce(response(route));
    const direct = await intervals.activityData('stream-altitude');
    expect(direct.streams.altitude).toEqual([100, 110, 120]);
    expect(direct.map.altitudes).toEqual([100, 110, 120]);
    expect(direct.streams.left_right_2).toEqual([52, 51, 50]);
    expect(fetch.mock.calls.map(([url]) => new URL(url).pathname)).not.toContain(
        '/api/v1/activity/stream-altitude/gpx-file');

    const gpx = `<?xml version="1.0"?><gpx><trk><trkseg>
        <trkpt lat="52" lon="4"><ele>20</ele></trkpt>
        <trkpt lat="52.001" lon="4"><ele>30</ele></trkpt>
        <trkpt lat="52.002" lon="4"><ele>40</ele></trkpt>
    </trkseg></trk></gpx>`;
    fetch.mockClear();
    fetch.mockResolvedValueOnce(response([{type: 'time', data: [0, 10, 20]}]))
        .mockResolvedValueOnce(response(route))
        .mockResolvedValueOnce(textResponse(gpx));
    const fallback = await intervals.activityData('gpx-altitude');
    expect(fallback.streams.altitude.map(Math.round)).toEqual([20, 30, 40]);
    // GPX altitude is already aligned to the route points, so it is stored per point unchanged.
    expect(fallback.map.altitudes.map(Math.round)).toEqual([20, 30, 40]);
});

test('invalid connections and offline responses do not erase a working local connection', async () => {
    seed();
    await expect(intervals.connect({apiKey: 'bad key', oldest: '2026-01-01'})).rejects.toThrow('personal API key');
    fetch.mockRejectedValue(new TypeError('Offline'));
    await expect(intervals.connect({apiKey: 'new-key', oldest: '2026-01-01'})).rejects.toThrow('could not be reached');
    expect(stored().apiKey).toBe('test-key');
});

test('a connection change in another tab cannot be undone by an in-flight sync', async () => {
    seed();
    const service = {data: {profile: null, activities: []}, importActivities: jest.fn(), advance: jest.fn()};
    let finish;
    fetch.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    const pending = intervals.sync(service);
    localStorage.removeItem(KEY);
    finish(response([]));
    await expect(pending).rejects.toThrow('changed in another tab');
    expect(localStorage.getItem(KEY)).toBeNull();
    expect(service.importActivities).not.toHaveBeenCalled();
});

test('date-ranged resync imports missing summaries and refreshes old full data', async () => {
    seed('2026-01-01');
    const values = new Map();
    const service = new CoachingService({
        getItem: key => values.get(key), setItem: (key, value) => values.set(key, value),
    });
    const item = {id: 'resync-ride', name: 'Recovered ride', start_date: '2026-02-02T09:00:00Z',
        type: 'Ride', moving_time: 1200, stream_types: ['watts']};
    fetch.mockResolvedValueOnce(response([item]))
        .mockResolvedValueOnce(response([{type: 'watts', data: [180, 200]}]));
    const result = await intervals.resync(service, {
        oldest: '2026-02-02', newest: '2026-02-02', forceFullData: true,
    });
    expect(result.lastSyncResult).toMatchObject({
        mode: 'resync', activitiesFound: 1, fullDataFetched: 1,
    });
    expect(new URL(fetch.mock.calls[0][0]).searchParams.get('oldest')).toBe('2026-02-02');
    expect(service.data.activities.some(activity => activity.id === 'intervals:resync-ride')).toBe(true);
    expect(stored().lastResync).toBeTruthy();
});

/**
 * Full-activity sync against fake-indexeddb: streams and the GPS route are downloaded during
 * sync, stored packed with a route signature, reused without re-fetching when the provider has
 * not re-analyzed, and read back by activityData() without any network call.
 */
describe('full activity data sync and local read-through', () => {
    beforeAll(async () => {
        const fakeIdb = (await import('fake-indexeddb')).default;
        const { serialize, deserialize } = await import('node:v8');
        window.indexedDB = fakeIdb;
        if(!globalThis.structuredClone) globalThis.structuredClone = value => deserialize(serialize(value));
        const { idb } = await import('../../src/storage/idb.js');
        await idb.start('store', 4, ['session', 'workouts', 'activity']);
    });

    const today = () => new Date().toISOString().slice(0, 10);
    const memoryService = () => {
        const values = new Map();
        return new CoachingService({getItem: key => values.get(key), setItem: (key, value) => values.set(key, value)});
    };

    test('sync downloads streams and GPS route, stores them packed with a route signature, and reuses them', async () => {
        const { getActivityData, decodeActivityData } = await import('../../src/storage/activity-data.js');
        seed(new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10));
        const item = {id: 'ride-9', name: 'Ride', start_date: `${today()}T09:00:00Z`, type: 'Ride',
            moving_time: 600, stream_types: ['time', 'watts', 'latlng']};
        fetch.mockResolvedValueOnce(response([item]));
        fetch.mockResolvedValueOnce(response([{type: 'time', data: [0, 1, 2]}, {type: 'watts', data: [100, 200, 300]}]));
        fetch.mockResolvedValueOnce(response({latlngs: [[52.37, 4.89], [52.38, 4.90], null]}));
        const service = memoryService();
        await intervals.sync(service);
        const record = await getActivityData('intervals:ride-9');
        expect(record.externalId).toBe('ride-9');
        expect(record.route.count).toBe(2);
        expect(record.signature.cellCount).toBeGreaterThanOrEqual(1);
        expect(record.signature.waypoints.length).toBeGreaterThan(0);
        const decoded = decodeActivityData(record);
        expect(decoded.streams.watts).toEqual([100, 200, 300]);
        expect(decoded.map.latlngs[1][0]).toBeCloseTo(52.38, 6);
        expect(service.data.activities[0].powerProfile).toEqual([100, 200, 300]);

        // A fresh service with an unchanged analyzed flag reuses the stored full data: one list
        // request only, no streams/map fetch.
        fetch.mockClear();
        fetch.mockResolvedValueOnce(response([item]));
        await intervals.sync(memoryService());
        expect(fetch).toHaveBeenCalledTimes(1);
        expect(new URL(fetch.mock.calls[0][0]).pathname).toBe('/api/v1/athlete/123/activities');
    });

    test('a 404 map during sync stores streams without a route or signature', async () => {
        const { getActivityData, decodeActivityData } = await import('../../src/storage/activity-data.js');
        seed(new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10));
        fetch.mockResolvedValueOnce(response([{
            id: 'ride-10', name: 'Ride', start_date: `${today()}T09:00:00Z`, type: 'Ride',
            moving_time: 600, stream_types: ['watts', 'latlng'],
        }]));
        fetch.mockResolvedValueOnce(response([{type: 'watts', data: [50, 60]}]));
        fetch.mockResolvedValueOnce(response({}, 404));
        await intervals.sync(memoryService());
        const record = await getActivityData('intervals:ride-10');
        expect(record).toBeTruthy();
        expect(record.route).toBeUndefined();
        expect(record.signature).toBeUndefined();
        expect(decodeActivityData(record).streams.watts).toEqual([50, 60]);
        expect(decodeActivityData(record).map).toBeNull();
    });

    test('activityData reads synced data locally and only fetches-and-stores on a miss', async () => {
        const { getActivityData } = await import('../../src/storage/activity-data.js');
        seed();
        fetch.mockClear();
        const local = await intervals.activityData('ride-9');
        expect(fetch).not.toHaveBeenCalled();
        expect(local.streams.watts).toEqual([100, 200, 300]);
        expect(local.map.latlngs).toHaveLength(2);

        fetch.mockResolvedValueOnce(response([{type: 'watts', data: [5, 6]}]))
            .mockResolvedValueOnce(response(null));
        const fetched = await intervals.activityData('unknown-1');
        expect(fetched).toEqual({streams: {watts: [5, 6]}, map: null});
        expect(fetch).toHaveBeenCalledTimes(2);
        expect(await getActivityData('intervals:unknown-1')).toBeTruthy();
        fetch.mockClear();
        const again = await intervals.activityData('unknown-1');
        expect(fetch).not.toHaveBeenCalled();
        expect(again.streams.watts).toEqual([5, 6]);
    });
});
