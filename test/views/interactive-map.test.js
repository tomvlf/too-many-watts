/**
 * @jest-environment jsdom
 *
 * Tests for the opt-in interactive Leaflet map (src/views/interactive-map.js). Leaflet is
 * mocked because jsdom has no layout engine; the invariants under test are which Leaflet calls
 * the module makes — above all that no tile layer (and so no network request) is created unless
 * the stored tile URL is a valid https: URL on this origin or an OpenStreetMap tile host — plus
 * the SVG fallback when the chunk cannot load.
 */
import {
    isValidTileLayerUrl, isOpenStreetMapHost, attributionForTileUrl, mapInitOptions,
    sanitizeRoutePoints, mountInteractiveMap, mountClimbOverviewMap, renderRouteFallback,
    initInteractiveMaps, initClimbMaps,
    DEFAULT_TILE_LAYER_URL,
} from '../../src/views/interactive-map.js';

const mockMapInstance = {fitBounds: jest.fn(), zoomIn: jest.fn(), zoomOut: jest.fn()};
const mockMap = jest.fn(() => mockMapInstance);
const layerWithAddTo = extra => {
    const layer = {addTo: jest.fn(), on: jest.fn(), ...extra};
    layer.addTo.mockReturnValue(layer);
    layer.on.mockReturnValue(layer);
    return layer;
};
const mockPolyline = jest.fn(() => layerWithAddTo({getBounds: () => 'BOUNDS'}));
const mockCircleMarker = jest.fn(() => layerWithAddTo());
const mockMarker = jest.fn(() => layerWithAddTo());
const mockIcon = jest.fn(options => options);
const mockTileLayer = jest.fn(() => layerWithAddTo());

jest.mock('../../src/vendor/leaflet-src.js', () => ({
    __esModule: true,
    default: {map: mockMap, polyline: mockPolyline, circleMarker: mockCircleMarker,
        marker: mockMarker, icon: mockIcon, tileLayer: mockTileLayer,
        latLngBounds: values => values},
}));

const PAYLOAD = {
    points: [[52.1, 5.1], [52.2, 5.2], [52.15, 5.3]],
    tileLayerUrl: '',
    path: 'M 10 10 L 100 100 L 50 120',
    start: [10, 10],
    finish: [50, 120],
    width: 320,
    height: 140,
    pointCount: 3,
};

const settle = async () => { for(let i = 0; i < 20; i++) await Promise.resolve(); };

beforeEach(() => {
    jest.clearAllMocks();
});

describe('isValidTileLayerUrl', () => {
    test('accepts same-origin URLs and OpenStreetMap tile hosts over https (or localhost in dev)', () => {
        // The production CSP allows img-src 'self' plus the openstreetmap.org tile hosts.
        expect(isValidTileLayerUrl(`${location.origin}/tiles/{z}/{x}/{y}.png`)).toBe(true);
        expect(isValidTileLayerUrl('/tiles/{z}/{x}/{y}.png')).toBe(true);
        expect(isValidTileLayerUrl('  /tiles/{z}/{x}/{y}.png  ')).toBe(true);
        expect(isValidTileLayerUrl('http://localhost:1234/tiles/{z}/{x}/{y}.png')).toBe(location.origin === 'http://localhost:1234');
        expect(isValidTileLayerUrl(DEFAULT_TILE_LAYER_URL)).toBe(true);
        expect(isValidTileLayerUrl('https://tile.openstreetmap.org/{z}/{x}/{y}.png')).toBe(true);
        expect(isValidTileLayerUrl('https://a.tile.openstreetmap.org/{z}/{x}/{y}.png')).toBe(true);
        expect(isValidTileLayerUrl('https://tiles.example.org/{z}/{x}/{y}.png')).toBe(false);
        expect(isValidTileLayerUrl('')).toBe(false);
        expect(isValidTileLayerUrl('   ')).toBe(false);
        expect(isValidTileLayerUrl(undefined)).toBe(false);
        expect(isValidTileLayerUrl(42)).toBe(false);
        expect(isValidTileLayerUrl('http://tile.openstreetmap.org/{z}/{x}/{y}.png')).toBe(false);
        expect(isValidTileLayerUrl('javascript:alert(1)')).toBe(false);
        expect(isValidTileLayerUrl('not a url')).toBe(false);
        // A malformed absolute URL makes the URL constructor itself throw.
        expect(isValidTileLayerUrl('http://[/{z}')).toBe(false);
        expect(isValidTileLayerUrl('/tiles/no-template.png')).toBe(false);
        expect(isValidTileLayerUrl('//tile.example.org/{z}/{x}/{y}.png')).toBe(false);
        // Look-alike hosts must never pass the openstreetmap.org allowlist.
        expect(isValidTileLayerUrl('https://evilopenstreetmap.org/{z}/{x}/{y}.png')).toBe(false);
        expect(isValidTileLayerUrl('https://tile.openstreetmap.org.evil.example/{z}/{x}/{y}.png')).toBe(false);
    });
});

describe('isOpenStreetMapHost', () => {
    test('matches only exact openstreetmap.org hosts', () => {
        expect(isOpenStreetMapHost('openstreetmap.org')).toBe(true);
        expect(isOpenStreetMapHost('tile.openstreetmap.org')).toBe(true);
        expect(isOpenStreetMapHost('TILE.OpenStreetMap.ORG')).toBe(true);
        expect(isOpenStreetMapHost('evilopenstreetmap.org')).toBe(false);
        expect(isOpenStreetMapHost('openstreetmap.org.evil.example')).toBe(false);
    });
});

describe('attributionForTileUrl', () => {
    test('names the provider, with the OSM wording only for exact openstreetmap hosts', () => {
        expect(attributionForTileUrl('https://tile.openstreetmap.org/{z}/{x}/{y}.png')).toBe('© OpenStreetMap contributors');
        expect(attributionForTileUrl('https://openstreetmap.org/{z}')).toBe('© OpenStreetMap contributors');
        // A suffix match must not fire on look-alike hosts (CodeQL: incomplete URL substring sanitization).
        expect(attributionForTileUrl('https://evilopenstreetmap.org/{z}')).toBe('Map tiles: evilopenstreetmap.org');
        expect(attributionForTileUrl('https://openstreetmap.org.evil.example/{z}')).toBe('Map tiles: openstreetmap.org.evil.example');
        expect(attributionForTileUrl('https://tiles.example.org/{z}')).toBe('Map tiles: tiles.example.org');
        expect(attributionForTileUrl('nonsense')).toBe('');
    });
});

describe('mapInitOptions', () => {
    test('disables the built-in controls that assign innerHTML (Trusted Types) and uses canvas', () => {
        const options = mapInitOptions();
        expect(options.zoomControl).toBe(false);
        expect(options.attributionControl).toBe(false);
        expect(options.preferCanvas).toBe(true);
    });
});

describe('sanitizeRoutePoints', () => {
    test('keeps only finite latlng pairs and bounds the count', () => {
        expect(sanitizeRoutePoints(null)).toEqual([]);
        expect(sanitizeRoutePoints([[1, 2], ['x', 2], [3], [4, 5, 6], [6, 7]]))
            .toEqual([[1, 2], [4, 5, 6], [6, 7]]);
        const many = Array.from({length: 6000}, (_, i) => [i, i]);
        expect(sanitizeRoutePoints(many)).toHaveLength(5000);
    });
});

describe('mountInteractiveMap', () => {
    test('draws the route without any tile layer when the tile URL is empty', async () => {
        const container = document.createElement('div');
        const map = await mountInteractiveMap(container, {...PAYLOAD});
        expect(map).toBe(mockMapInstance);
        expect(mockMap).toHaveBeenCalledWith(container, expect.objectContaining({zoomControl: false, attributionControl: false}));
        expect(mockPolyline).toHaveBeenCalledWith([[52.1, 5.1], [52.2, 5.2], [52.15, 5.3]], expect.objectContaining({color: expect.any(String)}));
        expect(mockCircleMarker).toHaveBeenCalledTimes(2);
        expect(mockTileLayer).not.toHaveBeenCalled();
        expect(mockMapInstance.fitBounds).toHaveBeenCalledWith('BOUNDS', expect.anything());
        expect(container.querySelector('[data-map-zoom="in"]')).not.toBeNull();
        expect(container.querySelector('.interactive-map-attribution')).toBeNull();
    });

    describe('mountClimbOverviewMap', () => {
        test('draws bounded category markers without HTML marker sinks', async () => {
            const container = document.createElement('div');
            await mountClimbOverviewMap(container, {
                climbs: [
                    {id: 'hc', category: 'hc', point: [52, 4]},
                    {id: 'hill', category: 'short-hill', point: [52.1, 4.1]},
                ],
                tileLayerUrl: '',
            });
            expect(mockMarker).toHaveBeenCalledTimes(2);
            expect(mockMarker.mock.calls[0][1]).toMatchObject({
                keyboard: true, title: expect.stringContaining('category'),
            });
            expect(mockMarker.mock.calls[0][1].icon.iconUrl)
                .toContain('data:image/svg+xml');
            expect(mockMapInstance.fitBounds).toHaveBeenCalled();
            expect(container.querySelector('.interactive-map-controls')).not.toBeNull();
        });

        test('rejects malformed climb locations', async () => {
            const container = document.createElement('div');
            await expect(mountClimbOverviewMap(container, {climbs: [{id: 'x', point: [1]}]}))
                .rejects.toThrow('No climb locations');
        });

        test('marker clicks navigate to the climb page and unknown categories fall back', async () => {
            const container = document.createElement('div');
            await mountClimbOverviewMap(container, {
                climbs: [{id: 'hc 1', category: 'mystery', point: [52, 4]}],
                tileLayerUrl: '',
            });
            // An unknown category uses the unclassified marker shape, not undefined.
            expect(mockIcon.mock.calls[0][0].iconUrl).toContain('%239aa6b2');
            const markerLayer = mockMarker.mock.results[0].value;
            const click = markerLayer.on.mock.calls.find(([event]) => event === 'click');
            click[1]();
            expect(globalThis.location.hash).toBe('#/climbs/hc%201');
        });

        test('adds a tile layer with a referrer policy only for cross-origin tile URLs', async () => {
            const container = document.createElement('div');
            await mountClimbOverviewMap(container, {
                climbs: [{id: 'x', category: 'cat-1', point: [52, 4]}],
                tileLayerUrl: DEFAULT_TILE_LAYER_URL,
            });
            expect(mockTileLayer).toHaveBeenCalledTimes(1);
            expect(mockTileLayer.mock.calls[0][1].referrerPolicy).toBe('origin');
            const sameOrigin = document.createElement('div');
            await mountClimbOverviewMap(sameOrigin, {
                climbs: [{id: 'x', category: 'cat-1', point: [52, 4]}],
                tileLayerUrl: `${location.origin}/tiles/{z}/{x}/{y}.png`,
            });
            expect(mockTileLayer).toHaveBeenCalledTimes(2);
            expect(mockTileLayer.mock.calls[1][1].referrerPolicy).toBeUndefined();
            expect(sameOrigin.querySelector('.interactive-map-attribution')).not.toBeNull();
        });
    });

    test('adds a tile layer only for a valid same-origin URL and shows its attribution', async () => {
        const container = document.createElement('div');
        const url = `${location.origin}/tiles/{z}/{x}/{y}.png`;
        await mountInteractiveMap(container, {...PAYLOAD, tileLayerUrl: url});
        expect(mockTileLayer).toHaveBeenCalledTimes(1);
        expect(mockTileLayer.mock.calls[0][0]).toBe(url);
        expect(mockTileLayer.mock.calls[0][1].referrerPolicy).toBeUndefined();
        expect(container.querySelector('.interactive-map-attribution').textContent).toBe(`Map tiles: ${location.host}`);
    });

    test('adds an OpenStreetMap tile layer for the default OSM URL and links the OSM attribution', async () => {
        const container = document.createElement('div');
        await mountInteractiveMap(container, {...PAYLOAD, tileLayerUrl: DEFAULT_TILE_LAYER_URL});
        expect(mockTileLayer).toHaveBeenCalledTimes(1);
        expect(mockTileLayer.mock.calls[0][0]).toBe(DEFAULT_TILE_LAYER_URL);
        expect(mockTileLayer.mock.calls[0][1]).toMatchObject({attribution: '© OpenStreetMap contributors'});
        // OSM's tile usage policy blocks requests without a valid Referer, and the app's
        // document-wide policy is no-referrer — so the OSM layer must opt into 'origin'.
        expect(mockTileLayer.mock.calls[0][1].referrerPolicy).toBe('origin');
        const attribution = container.querySelector('.interactive-map-attribution');
        expect(attribution.textContent).toBe('© OpenStreetMap contributors');
        expect(attribution.querySelector('a').getAttribute('href')).toBe('https://www.openstreetmap.org/copyright');
    });

    test('never creates a tile layer for other third-party, http or malformed URLs', async () => {
        for(const tileLayerUrl of ['https://tiles.example.org/{z}/{x}/{y}.png', 'http://tile.openstreetmap.org/{z}/{x}/{y}.png', 'https://tile.openstreetmap.org.evil.example/{z}/{x}/{y}.png', 'http://tiles.example.org/{z}/{x}/{y}.png', 'javascript:alert(1)', 'nope', '//cdn.example.org/{z}/{x}/{y}.png', '/tiles/missing-template.png']) {
            jest.clearAllMocks();
            const container = document.createElement('div');
            await mountInteractiveMap(container, {...PAYLOAD, tileLayerUrl});
            expect(mockTileLayer).not.toHaveBeenCalled();
        }
    });

    test('zoom buttons drive the map', async () => {
        const container = document.createElement('div');
        document.body.append(container);
        await mountInteractiveMap(container, {...PAYLOAD});
        container.querySelector('[data-map-zoom="in"]').click();
        container.querySelector('[data-map-zoom="out"]').click();
        expect(mockMapInstance.zoomIn).toHaveBeenCalledTimes(1);
        expect(mockMapInstance.zoomOut).toHaveBeenCalledTimes(1);
        container.remove();
    });

    test('rejects when fewer than two usable points remain', async () => {
        const container = document.createElement('div');
        await expect(mountInteractiveMap(container, {...PAYLOAD, points: [[1, 2]]})).rejects.toThrow('Not enough route points');
        await expect(mountInteractiveMap(container, {...PAYLOAD, points: 'junk'})).rejects.toThrow('Not enough route points');
    });
});

describe('renderRouteFallback', () => {
    test('re-renders the precomputed SVG sketch into the container', () => {
        const container = document.createElement('div');
        renderRouteFallback(container, PAYLOAD);
        const svg = container.querySelector('svg.activity-route-svg');
        expect(svg).not.toBeNull();
        expect(svg.querySelector('path').getAttribute('d')).toBe(PAYLOAD.path);
        expect(container.querySelector('.activity-route-start')).not.toBeNull();
        expect(container.querySelector('.activity-route-finish')).not.toBeNull();
    });

    test('leaves the container alone when the payload has no path', () => {
        const container = document.createElement('div');
        renderRouteFallback(container, {points: []});
        expect(container.innerHTML).toBe('');
    });
});

describe('initInteractiveMaps', () => {
    test('mounts every [data-interactive-map] container and ignores other nodes', async () => {
        const root = document.createElement('div');
        const a = document.createElement('div');
        a.setAttribute('data-interactive-map', JSON.stringify(PAYLOAD));
        const plain = document.createElement('div');
        root.append(a, plain);
        initInteractiveMaps(root);
        await settle();
        expect(mockMap).toHaveBeenCalledTimes(1);
        expect(mockMap.mock.calls[0][0]).toBe(a);
    });

    test('falls back to the SVG sketch when the mount fails', async () => {
        const root = document.createElement('div');
        const node = document.createElement('div');
        node.setAttribute('data-interactive-map', JSON.stringify({...PAYLOAD, points: [[1, 2]]}));
        root.append(node);
        initInteractiveMaps(root);
        await settle();
        expect(node.querySelector('svg.activity-route-svg')).not.toBeNull();
    });

    test('renders a note instead of an empty box when the payload is not valid JSON', async () => {
        const root = document.createElement('div');
        const node = document.createElement('div');
        node.setAttribute('data-interactive-map', '{not json');
        root.append(node);
        initInteractiveMaps(root);
        await settle();
        expect(mockMap).not.toHaveBeenCalled();
        expect(node.textContent).toContain('Map unavailable');
    });
});

describe('initClimbMaps', () => {
    test('ignores roots without querySelectorAll', () => {
        expect(() => initClimbMaps(null)).not.toThrow();
    });

    test('mounts every [data-climb-map] container and removes the loading note', async () => {
        const root = document.createElement('div');
        const node = document.createElement('div');
        node.setAttribute('data-climb-map', JSON.stringify({
            climbs: [{id: 'hc', category: 'hc', point: [52, 4]}], tileLayerUrl: '',
        }));
        root.append(node);
        initClimbMaps(root);
        expect(node.querySelector('[data-map-loading]')).not.toBeNull();
        await settle();
        expect(mockMap).toHaveBeenCalledTimes(1);
        expect(mockMap.mock.calls[0][0]).toBe(node);
        expect(node.querySelector('[data-map-loading]')).toBeNull();
    });

    test('renders a note when the payload is not valid JSON', async () => {
        const root = document.createElement('div');
        const node = document.createElement('div');
        node.setAttribute('data-climb-map', '{not json');
        root.append(node);
        initClimbMaps(root);
        await settle();
        expect(mockMap).not.toHaveBeenCalled();
        expect(node.textContent).toContain('Climb map unavailable');
    });

    test('falls back to the climb list note when the mount fails', async () => {
        const root = document.createElement('div');
        const node = document.createElement('div');
        node.setAttribute('data-climb-map', JSON.stringify({
            climbs: [{id: 'x', point: [1]}], tileLayerUrl: '',
        }));
        root.append(node);
        initClimbMaps(root);
        await settle();
        expect(node.textContent).toContain('Map unavailable. Use the climb list below.');
    });
});
