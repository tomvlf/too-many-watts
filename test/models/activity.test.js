/**
 * Checks recording preservation: pending rides survive cache limits, missing sensors stay
 * distinguishable from zero, and a failed write can retry the same FIT recording and identity.
 * IndexedDB methods are replaced with test doubles so failures can be injected. Older test names
 * say "server"; pendingSync now means the local Coach hand-off.
 */

/** @jest-environment jsdom */
import { models } from '../../src/models/models.js';
import { idb } from '../../src/storage/idb.js';
import { ACTIVITY_EVENTS } from '../../src/state/events.js';

jest.mock('../../src/storage/idb.js', () => ({idb: {
    remove: jest.fn(), removeChecked: jest.fn(), get: jest.fn(), getChecked: jest.fn(),
    getAll: jest.fn(), getAllChecked: jest.fn(), put: jest.fn(), putChecked: jest.fn(),
    putManyChecked: jest.fn(),
}}));
beforeEach(() => {
    jest.clearAllMocks();
    models.activity.pendingRecording = null;
});
afterEach(() => jest.restoreAllMocks());

test('recording cache evicts completed rides, never recordings awaiting server acknowledgement', () => {
    const pending = Array.from({length: 8}, (_, id) => ({id: `pending-${id}`, pendingSync: true}));
    const list = [...pending, {id: 'completed', pendingSync: false}];
    models.activity.add({id: 'new', pendingSync: true}, list);
    expect(list).toHaveLength(9);
    expect(list.every(activity => activity.pendingSync)).toBe(true);
    expect(idb.remove).toHaveBeenCalledTimes(1);
    expect(idb.remove).toHaveBeenCalledWith('activity', 'completed');
});

test('pending recordings count toward cache capacity without being evicted', () => {
    const list = [{id: 'pending', pendingSync: true},
        ...Array.from({length: 6}, (_, id) => ({id: `completed-${id}`}))];
    models.activity.add({id: 'new', pendingSync: true}, list);
    expect(list).toHaveLength(7);
    expect(list.some(activity => activity.id === 'pending')).toBe(true);
    expect(idb.remove).toHaveBeenCalledWith('activity', 'completed-5');
});

test('activity restoration surfaces checked-read failures', async () => {
    idb.getAllChecked.mockRejectedValue(new Error('Storage unavailable'));
    await expect(models.activity.restore()).rejects.toThrow('Storage unavailable');
});

test('restoring local activity summaries preserves durable outbox status', async () => {
    idb.getAllChecked.mockResolvedValue([
        {id: 'pending', pendingSync: true, summary: {id: 'pending', timestamp: 2, status: {}}},
        {id: 'synced', pendingSync: false, summary: {id: 'synced', timestamp: 1, status: {}}},
    ]);
    expect(await models.activity.restore()).toEqual([
        expect.objectContaining({id: 'pending', pendingSync: true}),
        expect.objectContaining({id: 'synced', pendingSync: false}),
    ]);
});

test('restored power profiles are downsampled and retain their ride shape', async () => {
    const power = Array.from({length: 128}, (_, index) => index + 1);
    idb.getAllChecked.mockResolvedValue([{
        id: 'ride',
        pendingSync: false,
        summary: {id: 'ride', timestamp: 1, status: {}},
        ride: {start: '2026-03-01T23:30:00.000Z', ftp: 240, streams: {power}},
    }]);

    const [activity] = await models.activity.restore();

    expect(activity.ftp).toBe(240);
    expect(activity.start).toBe('2026-03-01T23:30:00.000Z');
    expect(activity.powerProfile).toHaveLength(64);
    expect(activity.powerProfile[0]).toBe(1.5);
    expect(activity.powerProfile.at(-1)).toBe(127.5);
});

test('sensor connection state is attached to each sample without discarding real zero readings', () => {
    const db = {watchStatus: 'started', elapsed: 0, sources: {
        power: 'ble:controllable', heartRate: 'ble:heartRateMonitor', virtualState: 'speed'},
    connectedDevices: {'ble:controllable': true}, power1s: 0, heartRate: 0,
    records: [], lap: [], rrInterval: []};
    models.session.elapsed(1, db);
    expect(db.records[0]).toMatchObject({power: 0, powerValid: true, heartRateValid: false});
    db.connectedDevices['ble:controllable'] = false;
    models.session.elapsed(2, db);
    expect(db.records[1].powerValid).toBe(false);
});

test('local write failure retains the complete recording and retries the same identity after clocks reset', async () => {
    jest.spyOn(models.activity, 'encode').mockReturnValue(new Uint8Array([1, 2, 3]));
    idb.putManyChecked.mockRejectedValueOnce(new Error('Quota exceeded'));
    const db = {activity: [], elapsed: 60, records: [], ftp: 250,
        workout: {meta: {name: 'Preserved ride'}}};
    await expect(models.activity.createFromCurrent(db)).rejects.toThrow('Quota exceeded');
    const retained = models.activity.pendingRecording;
    expect(retained.ride.duration).toBe(60);
    expect(retained.blob).toBeInstanceOf(Blob);
    expect(db.activity).toEqual([]);
    db.elapsed = 0;
    idb.putManyChecked.mockResolvedValueOnce();
    const saved = await models.activity.retrySave(db);
    expect(saved).toBe(retained);
    expect(saved.summary.pendingSync).toBe(true);
    expect(saved.summary.duration).toBe(60);
    expect(saved.summary.start).toBe(saved.ride.start);
    expect(models.activity.pendingRecording).toBeNull();
    expect(db.activity).toEqual([saved.summary]);
    expect(idb.putManyChecked.mock.calls[0][0][0][1].id).toBe(idb.putManyChecked.mock.calls[1][0][0][1].id);
    expect(idb.putManyChecked).toHaveBeenLastCalledWith([
        ['activity', retained], ['session', {id: 0, elapsed: 0}],
    ]);
});

test('session restore resumes only a compatible checkpoint and clears stale empty data', async () => {
    const restored = {elapsed: 0, records: [], laps: [], events: [], lap: []};
    const db = {};
    idb.getAllChecked.mockResolvedValueOnce([{id: 0, elapsed: 45, records: [{power: 100}],
        laps: [], events: [], lap: []}]);
    await models.session.restore(db);
    expect(db).toMatchObject({elapsed: 45, records: [{power: 100}]});

    idb.getAllChecked.mockResolvedValueOnce([{id: 0, ...restored}]);
    await models.session.restore({});
    expect(idb.removeChecked).toHaveBeenCalledWith('session', 0);
});

test('session restore reports corrupt checkpoints without blocking the rest of the app', async () => {
    idb.getAllChecked.mockResolvedValue([{id: 0, elapsed: 30, records: 'corrupt'}]);
    const recoveryError = jest.fn();
    window.addEventListener(ACTIVITY_EVENTS.recoveryError, recoveryError);
    const db = {};

    await expect(models.session.restore(db)).resolves.toBeUndefined();

    expect(db).toEqual({});
    expect(recoveryError).toHaveBeenCalledWith(expect.objectContaining({
        detail: {data: expect.stringContaining('invalid or incompatible')},
    }));
    expect(idb.removeChecked).not.toHaveBeenCalled();
    window.removeEventListener(ACTIVITY_EVENTS.recoveryError, recoveryError);
});

test('provider upload status uses a checked write', async () => {
    const record = {
        id: 'ride',
        summary: {id: 'ride', status: {intervals: 'none'}},
    };
    idb.getChecked.mockResolvedValue(record);
    const originalApi = models.activity.api;
    models.activity.api = {intervals: {uploadWorkout: jest.fn().mockResolvedValue(':success')}};

    await models.activity.upload('intervals', 'ride');
    models.activity.api = originalApi;

    expect(idb.putChecked).toHaveBeenCalledWith('activity', expect.objectContaining({
        id: 'ride',
        summary: expect.objectContaining({
            status: expect.objectContaining({intervals: 'success'}),
        }),
    }));
});

test('provider success is not reported when persisting the local upload status fails', async () => {
    const record = {
        id: 'ride',
        summary: {id: 'ride', status: {intervals: 'none'}},
    };
    idb.getChecked.mockResolvedValue(record);
    idb.putChecked.mockRejectedValue(new Error('Local storage unavailable'));
    const uploaded = jest.fn().mockResolvedValue(':success');
    const originalApi = models.activity.api;
    models.activity.api = {intervals: {uploadWorkout: uploaded}};
    const announced = jest.fn();
    window.addEventListener('action:activity:ride', announced);

    await expect(models.activity.upload('intervals', 'ride')).rejects.toThrow('Local storage unavailable');
    expect(uploaded).toHaveBeenCalledWith(record);
    expect(announced).not.toHaveBeenCalled();

    window.removeEventListener('action:activity:ride', announced);
    models.activity.api = originalApi;
});
