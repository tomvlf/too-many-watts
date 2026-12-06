import {accountStorage} from '../storage/account.js';

export const EXTERNAL_ELEVATION_SETTING = 'externalElevationLookup';
export const ELEVATION_API_URL = 'https://api.open-meteo.com/v1/elevation';
export const ELEVATION_ATTRIBUTION =
    'Elevation data: Copernicus DEM GLO-90 via Open-Meteo';
const MAX_BATCH_POINTS = 100;
const MAX_ROUTE_POINTS = 50000;
const MAX_DEM_SAMPLES = 1000;
const REQUEST_TIMEOUT_MS = 30000;

export function externalElevationEnabled() {
    return accountStorage.getItem(EXTERNAL_ELEVATION_SETTING) === 'true';
}

export function setExternalElevationEnabled(enabled) {
    accountStorage.setItem(EXTERNAL_ELEVATION_SETTING, String(Boolean(enabled)));
}

const validPoint = point => Array.isArray(point) && point.length >= 2 &&
    Number.isFinite(point[0]) && Number.isFinite(point[1]) &&
    Math.abs(point[0]) <= 90 && Math.abs(point[1]) <= 180;

export async function terrainElevation(points, {
    fetchImpl = globalThis.fetch,
    signal = null,
} = {}) {
    if(!Array.isArray(points) || points.length < 2 || points.length > MAX_ROUTE_POINTS ||
        points.some(point => !validPoint(point))) {
        throw new Error('A valid route is required for external elevation.');
    }
    if(typeof fetchImpl !== 'function') throw new Error('External elevation is unavailable.');
    const step = Math.max(1, Math.ceil(points.length / MAX_DEM_SAMPLES));
    const indexes = points.map((_, index) => index).filter(index =>
        index % step === 0 || index === points.length - 1);
    const sampled = indexes.map(index => points[index]);
    const sampledElevations = [];
    for(let offset = 0; offset < sampled.length; offset += MAX_BATCH_POINTS) {
        if(signal?.aborted) throw new DOMException('Elevation lookup was cancelled.', 'AbortError');
        const batch = sampled.slice(offset, offset + MAX_BATCH_POINTS);
        const url = new URL(ELEVATION_API_URL);
        url.searchParams.set('latitude', batch.map(point => point[0]).join(','));
        url.searchParams.set('longitude', batch.map(point => point[1]).join(','));
        const controller = new AbortController();
        const cancel = () => controller.abort(signal?.reason);
        signal?.addEventListener('abort', cancel, {once: true});
        const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
        try {
            const response = await fetchImpl(url, {method: 'GET', signal: controller.signal});
            if(!response?.ok) throw new Error(`Elevation service request failed (${response?.status ?? 'unknown'}).`);
            const body = await response.json();
            if(!Array.isArray(body?.elevation) || body.elevation.length !== batch.length ||
                body.elevation.some(value => !Number.isFinite(value))) {
                throw new Error('Elevation service returned invalid data.');
            }
            sampledElevations.push(...body.elevation);
        } finally {
            clearTimeout(timeout);
            signal?.removeEventListener('abort', cancel);
        }
    }
    const elevations = [];
    let sampleIndex = 0;
    for(let index = 0; index < points.length; index++) {
        if(index === indexes.at(-1)) {
            elevations.push(sampledElevations.at(-1));
            continue;
        }
        while(sampleIndex < indexes.length - 2 && indexes[sampleIndex + 1] < index) sampleIndex++;
        const leftIndex = indexes[sampleIndex];
        const rightIndex = indexes[sampleIndex + 1] ?? leftIndex;
        const span = rightIndex - leftIndex;
        const ratio = span > 0 ? (index - leftIndex) / span : 0;
        elevations.push(sampledElevations[sampleIndex] +
            (sampledElevations[sampleIndex + 1] - sampledElevations[sampleIndex]) * ratio);
    }
    return elevations;
}

export async function terrainElevationIfAllowed(points, options) {
    if(!externalElevationEnabled()) return null;
    return terrainElevation(points, options);
}
