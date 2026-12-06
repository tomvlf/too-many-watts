import {accountStorage} from '../../src/storage/account.js';
import {ELEVATION_API_URL, externalElevationEnabled, setExternalElevationEnabled,
    terrainElevation, terrainElevationIfAllowed} from '../../src/models/elevation.js';

const route = [[52, 4], [52.001, 4.001], [52.002, 4.002]];

beforeEach(() => accountStorage.removeItem('externalElevationLookup'));

test('external elevation is default-off and makes no request until consented', async () => {
    const fetchImpl = jest.fn();
    expect(externalElevationEnabled()).toBe(false);
    await expect(terrainElevationIfAllowed(route, {fetchImpl})).resolves.toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
    setExternalElevationEnabled(true);
    expect(externalElevationEnabled()).toBe(true);
});

test('terrain elevation requests and validates the exact response shape', async () => {
    const fetchImpl = jest.fn().mockResolvedValue({
        ok: true, status: 200, json: async () => ({elevation: [10, 11, 12]}),
    });
    await expect(terrainElevation(route, {fetchImpl})).resolves.toEqual([10, 11, 12]);
    const request = fetchImpl.mock.calls[0][0];
    expect(request.origin + request.pathname).toBe(ELEVATION_API_URL);
    expect(request.searchParams.get('latitude')).toBe('52,52.001,52.002');

    fetchImpl.mockResolvedValueOnce({ok: true, status: 200,
        json: async () => ({elevation: [10]})});
    await expect(terrainElevation(route, {fetchImpl}))
        .rejects.toThrow('invalid data');
});

test('terrain elevation batches at 100 points and reports unavailable responses', async () => {
    const points = Array.from({length: 205}, (_, index) => [52, 4 + index / 10000]);
    const fetchImpl = jest.fn().mockImplementation(async url => ({
        ok: true, status: 200,
        json: async () => ({elevation: Array.from(
            {length: url.searchParams.get('latitude').split(',').length}, () => 10)}),
    }));
    expect(await terrainElevation(points, {fetchImpl})).toHaveLength(205);
    expect(fetchImpl).toHaveBeenCalledTimes(3);

    await expect(terrainElevation(route, {fetchImpl: async () =>
        ({ok: false, status: 429})})).rejects.toThrow('(429)');
});

test('large routes are downsampled for bounded DEM requests then interpolated', async () => {
    const points = Array.from({length: 1101}, (_, index) => [52, 4 + index / 10000]);
    const fetchImpl = jest.fn().mockImplementation(async url => ({
        ok: true, status: 200,
        json: async () => ({elevation: Array.from(
            {length: url.searchParams.get('latitude').split(',').length},
            (_, index) => index + 10)}),
    }));
    const values = await terrainElevation(points, {fetchImpl});
    expect(values).toHaveLength(points.length);
    expect(fetchImpl.mock.calls.length).toBeLessThanOrEqual(10);
    expect(values.every(Number.isFinite)).toBe(true);
});
