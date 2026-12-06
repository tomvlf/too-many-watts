/**
 * interactive-map.js: opt-in interactive Leaflet map for recorded GPS routes, using a
 * `data-leaflet` contract. Leaflet is a dynamic import, so neither the library nor its CSS
 * reach the browser unless a map is actually mounted; with an empty tile URL the map makes
 * zero network requests.
 *
 * Invariants this module must keep:
 * - Trusted Types: production CSP allows only the `too-many-watts` policy, and stock Leaflet
 *   assigns innerHTML both at module scope and in its built-in controls. The import therefore
 *   targets the vendored, patched src/vendor/leaflet-src.js (one change: the module-scope SVG
 *   detection no longer uses innerHTML) instead of the npm package, and the map additionally
 *   disables both built-in controls and uses the canvas renderer, polylines and circle markers
 *   only; the zoom buttons and attribution line are built with `html`/`insertHTML` from
 *   src/html.js. The leaflet npm dependency stays pinned for leaflet.css and re-vendoring.
 * - Transport/privacy: tile layers are added only for same-origin URLs or the allowlisted
 *   OpenStreetMap tile hosts (isValidTileLayerUrl), which the production CSP permits in img-src
 *   alongside 'self'. Every other third-party host is blocked by both the validator and the CSP.
 *   Cross-origin tile layers opt into referrerPolicy 'origin' because OSM's tile usage policy
 *   blocks requests without a valid Referer; the app otherwise sends no Referer at all.
 * - Offline: if the Leaflet chunk cannot load, the container falls back to the SVG route
 *   sketch computed by src/platform/activities.js and carried in the data attribute.
 * - Untrusted input: route points and the tile URL in the data attribute are re-validated
 *   here; malformed payloads render the fallback, never invented data.
 */
import { html, setHTML, insertHTML } from '../html.js';
import { DEFAULT_TILE_LAYER_URL } from '../models/models.js';

export { DEFAULT_TILE_LAYER_URL };

const ROUTE_COLOR = '#fc6719';
const MAX_ROUTE_POINTS = 5000;
const MAX_CLIMB_MARKERS = 500;
const MAX_ZOOM = 19;

export const CLIMB_CATEGORY_MARKERS = Object.freeze({
    hc: {label: 'HC', color: '#f7d046', radius: 10},
    'cat-1': {label: '1', color: '#d33cff', radius: 9},
    'cat-2': {label: '2', color: '#00c7d9', radius: 8},
    'cat-3': {label: '3', color: '#f0a13a', radius: 7},
    'cat-4': {label: '4', color: '#fc6719', radius: 6},
    'mountain-pass': {label: 'M', color: '#65a4ff', radius: 9},
    'standard-climb': {label: 'S', color: '#65a4ff', radius: 7},
    'short-hill': {label: 'H', color: '#7edc8a', radius: 6},
    unclassified: {label: '?', color: '#9aa6b2', radius: 6},
});

/** True only for exact openstreetmap.org hosts (apex or subdomains), never look-alikes. */
export function isOpenStreetMapHost(hostname) {
    const host = String(hostname).toLowerCase();
    return host === 'openstreetmap.org' || host.endsWith('.openstreetmap.org');
}

/**
 * True for tile URLs on this app's own origin (absolute or relative) or on an OpenStreetMap
 * tile host, always over https except in localhost development. The production CSP permits
 * img-src 'self' plus the openstreetmap.org tile hosts and nothing else, so a stored URL can
 * never cause a request to any other third-party host.
 */
export function isValidTileLayerUrl(value) {
    if(typeof value !== 'string' || !value.trim() || !value.includes('{z}')) return false;
    try {
        const url = new URL(value.trim(), globalThis.location?.href);
        if(url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname)) return false;
        return url.origin === globalThis.location?.origin || isOpenStreetMapHost(url.hostname);
    } catch {
        return false;
    }
}

/** Human-readable tile attribution shown outside the map (Leaflet's own control is off). */
export function attributionForTileUrl(value) {
    try {
        const {hostname} = new URL(String(value).trim());
        return isOpenStreetMapHost(hostname) ? '© OpenStreetMap contributors' : `Map tiles: ${hostname.toLowerCase()}`;
    } catch {
        return '';
    }
}

/**
 * Map options that stay inside the Trusted Types policy: no built-in controls (they assign
 * innerHTML), canvas rendering so routes draw without SVG/HTML sinks.
 */
export function mapInitOptions() {
    return {
        zoomControl: false,
        attributionControl: false,
        preferCanvas: true,
        scrollWheelZoom: true,
        doubleClickZoom: true,
        touchZoom: true,
        boxZoom: false,
        keyboard: true,
        zoomSnap: 0.5,
        zoomDelta: 0.5,
        minZoom: 2,
        maxZoom: MAX_ZOOM,
    };
}

/** Keep only finite [lat, lng] pairs, bounded so a hostile payload cannot exhaust memory. */
export function sanitizeRoutePoints(points) {
    if(!Array.isArray(points)) return [];
    return points
        .filter(point => Array.isArray(point) && point.length >= 2 &&
            Number.isFinite(point[0]) && Number.isFinite(point[1]))
        .slice(0, MAX_ROUTE_POINTS);
}

/**
 * Load the vendored, Trusted-Types-patched Leaflet (src/vendor/leaflet-src.js — the npm package
 * itself assigns innerHTML at module scope, which the production CSP forbids) and its stylesheet
 * lazily; throws when the chunk is unavailable (offline).
 */
export async function loadLeaflet() {
    await import('leaflet/dist/leaflet.css');
    const mod = await import('../vendor/leaflet-src.js');
    const L = mod.default ?? mod;
    if(!L || typeof L.map !== 'function') throw new Error('Leaflet failed to load.');
    return L;
}

/** Zoom buttons and tile attribution, built through the html helpers outside Leaflet's DOM. */
export function addMapChrome(container, map, tileLayerUrl) {
    insertHTML(container, 'beforeend', html`<div class="interactive-map-controls">
        <button type="button" class="interactive-map-zoom" data-map-zoom="in" aria-label="Zoom in">+</button>
        <button type="button" class="interactive-map-zoom" data-map-zoom="out" aria-label="Zoom out">−</button>
    </div>`);
    container.querySelector('[data-map-zoom="in"]')?.addEventListener('click', () => map.zoomIn());
    container.querySelector('[data-map-zoom="out"]')?.addEventListener('click', () => map.zoomOut());
    if(tileLayerUrl) {
        // OSM's attribution guidelines ask for a link to the copyright page.
        const isOsm = isOpenStreetMapHost(new URL(tileLayerUrl, globalThis.location?.href).hostname);
        const attribution = isOsm
            ? html`<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>`
            : attributionForTileUrl(tileLayerUrl);
        insertHTML(container, 'beforeend', html`<div class="interactive-map-attribution">${attribution}</div>`);
    }
}

/**
 * Mount an interactive map into a container carrying a data-interactive-map payload:
 * {points, tileLayerUrl, path, start, finish, width, height}. No tile layer is added unless
 * tileLayerUrl is a valid same-origin or OpenStreetMap URL. Resolves with the Leaflet map.
 */
export async function mountInteractiveMap(container, payload) {
    const L = await loadLeaflet();
    // The container hosts focusable controls, so it is a labelled region, not a static image
    // (role="img" would make the zoom buttons presentational to assistive technology).
    container.setAttribute('role', 'region');
    container.setAttribute('aria-label',
        'Interactive map of the recorded activity route; use arrow keys to pan, plus and minus buttons to zoom');
    const points = sanitizeRoutePoints(payload?.points);
    if(points.length < 2) throw new Error('Not enough route points for an interactive map.');

    const map = L.map(container, mapInitOptions());
    const latlngs = points.map(([lat, lng]) => [lat, lng]);
    const line = L.polyline(latlngs, {color: ROUTE_COLOR, weight: 3, opacity: 0.9, lineJoin: 'round'}).addTo(map);
    L.circleMarker(latlngs[0], {radius: 5, weight: 1, color: '#1a7f37', fillColor: '#2da44e', fillOpacity: 1}).addTo(map);
    L.circleMarker(latlngs.at(-1), {radius: 5, weight: 1, color: '#b02a2a', fillColor: '#e05252', fillOpacity: 1}).addTo(map);

    const tileLayerUrl = isValidTileLayerUrl(payload?.tileLayerUrl) ? String(payload.tileLayerUrl).trim() : '';
    if(tileLayerUrl) {
        // The app serves Referrer-Policy: no-referrer, but OSM's tile usage policy blocks
        // requests without a valid Referer. Opt cross-origin (OSM) tile layers into sending
        // just the app origin; same-origin tiles keep the document default.
        const crossOrigin = new URL(tileLayerUrl, globalThis.location?.href).origin !== globalThis.location?.origin;
        L.tileLayer(tileLayerUrl, {
            maxZoom: MAX_ZOOM,
            attribution: attributionForTileUrl(tileLayerUrl),
            ...(crossOrigin ? {referrerPolicy: 'origin'} : {}),
        }).addTo(map);
    }

    map.fitBounds(line.getBounds(), {padding: [20, 20]});
    addMapChrome(container, map, tileLayerUrl);
    return map;
}

/** Mount a privacy-safe category overview map; markers link back to accessible climb list rows. */
export async function mountClimbOverviewMap(container, payload) {
    const climbs = (Array.isArray(payload?.climbs) ? payload.climbs : [])
        .filter(climb => Array.isArray(climb?.point) && climb.point.length >= 2 &&
            Number.isFinite(climb.point[0]) && Number.isFinite(climb.point[1]))
        .slice(0, MAX_CLIMB_MARKERS);
    if(!climbs.length) throw new Error('No climb locations are available.');
    const L = await loadLeaflet();
    container.setAttribute('role', 'region');
    container.setAttribute('aria-label',
        'Map of discovered climbs by category; use the linked climb list for full keyboard access');
    const map = L.map(container, mapInitOptions());
    const bounds = [];
    for(const climb of climbs) {
        const marker = CLIMB_CATEGORY_MARKERS[climb.category] ??
            CLIMB_CATEGORY_MARKERS.unclassified;
        bounds.push(climb.point);
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">` +
            `<circle cx="16" cy="16" r="${marker.radius + 4}" fill="${marker.color}" ` +
            'stroke="#101820" stroke-width="2"/>' +
            `<text x="16" y="20" text-anchor="middle" font-size="11" ` +
            'font-family="sans-serif" font-weight="700" fill="#101820">' +
            `${marker.label}</text></svg>`;
        const icon = L.icon({
            iconUrl: `data:image/svg+xml,${encodeURIComponent(svg)}`,
            iconSize: [32, 32],
            iconAnchor: [16, 16],
        });
        L.marker(climb.point, {
            icon, keyboard: true,
            title: `${climb.name ?? 'Climb'}: category ${marker.label}`,
            alt: `${climb.name ?? 'Climb'}, category ${marker.label}`,
        }).addTo(map).on('click', () => {
            globalThis.location.hash = `/climbs/${encodeURIComponent(String(climb.id))}`;
        });
    }
    const tileLayerUrl = isValidTileLayerUrl(payload?.tileLayerUrl)
        ? String(payload.tileLayerUrl).trim() : '';
    if(tileLayerUrl) {
        const crossOrigin = new URL(tileLayerUrl, globalThis.location?.href).origin !==
            globalThis.location?.origin;
        L.tileLayer(tileLayerUrl, {
            maxZoom: MAX_ZOOM,
            attribution: attributionForTileUrl(tileLayerUrl),
            ...(crossOrigin ? {referrerPolicy: 'origin'} : {}),
        }).addTo(map);
    }
    map.fitBounds(L.latLngBounds(bounds), {padding: [28, 28]});
    addMapChrome(container, map, tileLayerUrl);
    return map;
}

/** Re-render the precomputed SVG route sketch into the container (offline/disabled fallback). */
export function renderRouteFallback(container, payload) {
    const {path, start, finish, width = 320, height = 140} = payload ?? {};
    if(!path || !Array.isArray(start) || !Array.isArray(finish)) return;
    container.setAttribute('role', 'img');
    container.setAttribute('aria-label', 'Map of the recorded activity route');
    setHTML(container, html`<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Map of the recorded activity route" class="activity-route-svg">
        <path d="${path}" vector-effect="non-scaling-stroke"></path>
        <circle class="activity-route-start" cx="${start[0]}" cy="${start[1]}" r="3"></circle>
        <circle class="activity-route-finish" cx="${finish[0]}" cy="${finish[1]}" r="3"></circle>
    </svg>`);
}

/**
 * Find [data-interactive-map] containers under root and mount a map in each. A failed mount
 * (missing chunk, too few points) leaves the SVG fallback in place instead of an empty box.
 */
export function initInteractiveMaps(root) {
    if(!root || typeof root.querySelectorAll !== 'function') return;
    for(const node of root.querySelectorAll('[data-interactive-map]')) {
        let payload = null;
        try {
            payload = JSON.parse(node.getAttribute('data-interactive-map'));
        } catch {
            payload = null;
        }

        if(!payload) {
            insertHTML(node, 'beforeend', html`<p class="muted" role="status">Map unavailable for this activity.</p>`);
            continue;
        }
        insertHTML(node, 'beforeend', html`<p class="muted" role="status" data-map-loading>Loading map…</p>`);
        mountInteractiveMap(node, payload)
            .then(() => { node.querySelector('[data-map-loading]')?.remove(); })
            .catch(() => renderRouteFallback(node, payload));
    }
}

export function initClimbMaps(root) {
    if(!root || typeof root.querySelectorAll !== 'function') return;
    for(const node of root.querySelectorAll('[data-climb-map]')) {
        let payload = null;
        try {
            payload = JSON.parse(node.getAttribute('data-climb-map'));
        } catch {
            payload = null;
        }
        if(!payload) {
            insertHTML(node, 'beforeend',
                html`<p class="muted" role="status">Climb map unavailable.</p>`);
            continue;
        }
        insertHTML(node, 'beforeend',
            html`<p class="muted" role="status" data-map-loading>Loading climbs…</p>`);
        mountClimbOverviewMap(node, payload)
            .then(() => node.querySelector('[data-map-loading]')?.remove())
            .catch(() => {
                setHTML(node, html`<p class="muted" role="status">Map unavailable. Use the climb list below.</p>`);
            });
    }
}
