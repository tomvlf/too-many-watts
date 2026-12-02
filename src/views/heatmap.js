/*
 * heatmap.js: the dedicated Route heatmap page (#/heatmap), ported from Dreeve's /heatmap
 * geography view. All recorded GPS routes are aggregated into route-grid cells
 * (src/analysis/heatmap.js); with the opt-in interactive-map setting enabled the cells render
 * as Leaflet rectangles on a pannable map, otherwise as the inline SVG sketch (which also
 * serves as the offline fallback when the Leaflet chunk cannot load). Pure aggregation stays
 * in src/analysis/heatmap.js; this module owns DOM and the Leaflet mount.
 */
import { html, setHTML } from '../html.js';
import { card, stat } from '../platform/markup.js';
import { number } from '../platform/format.js';
import { aggregateCells, cellBounds, heatmapView, summarizeCells } from '../analysis/heatmap.js';
import { heatmapSvg } from './analysis.js';
import { routeHeatmapRecords } from '../storage/heatmap-cache.js';
import { loadLeaflet, mapInitOptions, isValidTileLayerUrl, addMapChrome } from './interactive-map.js';

const HEAT_COLOR = '#fc6719'; // same route orange as the activity map
const MAX_HEATMAP_CELLS = 5000; // cap rendered rectangles, top cells by visits first

/** Fill opacity for one cell on the shared less→more ramp (matches the SVG card). */
export function heatOpacity(count, max) {
    return 0.15 + 0.85 * (Number.isInteger(count) && max > 0 ? count / max : 0);
}

/**
 * Aggregate stored route signatures into per-cell visit counts. records are decoded
 * activity-data rows; activities (Coach history) only supply the sport filter, so a record
 * without history still counts when no sport filter is active.
 */
export function heatmapModel(records, activities = [], sport = 'all') {
    const sportById = new Map((activities || []).map(a => [String(a.id), a.sport]));
    const signatures = [];
    let routes = 0;
    for(const record of records || []) {
        const signature = record?.signature;
        if(!Array.isArray(signature?.cells) || !signature.cells.length) continue;
        if(sport !== 'all' && sportById.get(String(record.id)) !== sport) continue;
        signatures.push(signature);
        routes += 1;
    }
    const counts = aggregateCells(signatures);
    const sports = [...new Set((activities || []).map(a => a?.sport).filter(Boolean))]
        .sort((a, b) => String(a).localeCompare(String(b)));
    return {routes, counts, stats: summarizeCells(counts), sports, sport};
}

/** Sport filter select; "all" keeps every recorded route. */
export function heatmapSportSelect(model) {
    return html`<label class="analysis-period">Sport
        <select data-action="heatmap-sport" aria-label="Filter heatmap by sport">
            <option value="all" ${model.sport === 'all' ? 'selected' : ''}>All sports</option>
            ${model.sports.map(sport =>
                html`<option value="${sport}" ${sport === model.sport ? 'selected' : ''}>${sport}</option>`)}
        </select></label>`;
}

/** Less→more legend with the same opacity ramp the cells use. */
export function heatmapLegend(max) {
    const stops = [0.2, 0.4, 0.6, 0.8, 1];
    return html`<p class="heatmap-legend" role="img"
        aria-label="Heat legend: less ridden cells are fainter, the most-ridden cell was ridden ${max} times">
        <span>Less</span>${stops.map(stop =>
            html`<i class="zone-swatch heatmap-swatch" style="background:${HEAT_COLOR};opacity:${stop}"></i>`)}<span>More · ${number(max)} rides</span></p>`;
}

/** Stats row for the filtered heatmap. */
export function heatmapStats(model) {
    return html`<div class="stats">
        ${stat('Routes with GPS', number(model.routes))}
        ${stat('Route cells covered', number(model.stats.cells))}
        ${stat('Most-ridden cell', number(model.stats.max), 'rides')}
    </div>`;
}

/** Keep only integer [cell, count] pairs, capped to the most-ridden cells. */
export function heatmapEntries(counts, maxCells = MAX_HEATMAP_CELLS) {
    const entries = [...(counts?.entries?.() ?? [])]
        .filter(([cell, count]) => Number.isInteger(cell) && Number.isInteger(count) && count > 0);
    entries.sort((a, b) => b[1] - a[1] || a[0] - b[0]);
    return entries.slice(0, maxCells);
}

/** Render the SVG fallback (no Leaflet, no tiles) into a container. */
export function renderHeatmapFallback(container, counts) {
    setHTML(container, html`${heatmapSvg(heatmapView(counts))}`);
}

/**
 * Mount the interactive Leaflet heatmap: one rectangle per visited route cell, fill opacity on
 * the shared ramp, plus the validated tile layer. Throws when Leaflet or the cells are
 * unavailable so the caller can fall back to the SVG sketch.
 */
export async function mountHeatmapMap(container, counts, tileLayerUrl) {
    const L = await loadLeaflet();
    const entries = heatmapEntries(counts);
    if(!entries.length) throw new Error('No heatmap cells to show.');
    container.setAttribute('role', 'region');
    container.setAttribute('aria-label',
        'Interactive heatmap of your recorded routes; use arrow keys to pan, plus and minus buttons to zoom');
    const map = L.map(container, mapInitOptions());
    const max = entries[0][1];
    const bounds = [];
    for(const [cell, count] of entries) {
        const cellBoundsLatLng = cellBounds(cell);
        bounds.push(cellBoundsLatLng);
        L.rectangle(cellBoundsLatLng, {
            color: HEAT_COLOR,
            weight: 0,
            fillColor: HEAT_COLOR,
            fillOpacity: heatOpacity(count, max),
            interactive: false,
        }).addTo(map);
    }
    const tileUrl = isValidTileLayerUrl(tileLayerUrl) ? String(tileLayerUrl).trim() : '';
    if(tileUrl) {
        const crossOrigin = new URL(tileUrl, globalThis.location?.href).origin !== globalThis.location?.origin;
        L.tileLayer(tileUrl, {
            maxZoom: 19,
            attribution: '© OpenStreetMap contributors',
            ...(crossOrigin ? {referrerPolicy: 'origin'} : {}),
        }).addTo(map);
    }
    map.fitBounds(L.latLngBounds(bounds.flat()), {padding: [20, 20]});
    addMapChrome(container, map, tileUrl);
    return map;
}

/** Full page body: filter, stats, legend and the map/fallback container. */
export function renderHeatmap(model, maps) {
    if(!model.stats.cells) {
        return card('Route heatmap', html`${heatmapSportSelect(model)}
            <p class="muted">No recorded GPS routes yet. Save an outdoor ride with a GPS route and it will show up here.</p>`,
            'heatmap-page');
    }
    const interactive = Boolean(maps?.interactive);
    return card('Route heatmap', html`
        <div class="heatmap-toolbar">${heatmapSportSelect(model)}${heatmapStats(model)}</div>
        ${heatmapLegend(model.stats.max)}
        <div class="heatmap-map" data-heatmap-map></div>
        ${interactive ? '' : html`<p class="muted">Enable "Interactive maps" in Settings for a pannable map with map tiles; this sketch uses only your local GPS data.</p>`}`,
        'heatmap-page');
}

let fillToken = 0;

/**
 * Load the cached route signatures and render the heatmap page into the container. The cache is
 * updated when activity data is synced/imported, so a visit only aggregates the small cached map;
 * the full activity-data store is read just once, when the cache has to be rebuilt. With
 * interactive maps enabled the Leaflet map mounts into [data-heatmap-map]; when that fails
 * (offline chunk) or the setting is off, the SVG sketch renders instead. A newer call drops
 * stale fills.
 */
export async function fillHeatmap(container, data, maps, sport = 'all') {
    if(!container) return;
    const token = ++fillToken;
    setHTML(container, html`<p role="status" class="muted">Loading heatmap…</p>`);
    try {
        // The heatmap only aggregates route signatures; the cache holds them per activity id.
        const records = await routeHeatmapRecords();
        if(token !== fillToken || !container.isConnected) return;
        const model = heatmapModel(records, data?.activities, sport);
        setHTML(container, renderHeatmap(model, maps));
        const mapHost = container.querySelector('[data-heatmap-map]');
        if(!mapHost || !model.stats.cells) return;
        if(maps?.interactive) {
            mountHeatmapMap(mapHost, model.counts, maps.tileLayerUrl)
                .catch(() => { if(container.isConnected) renderHeatmapFallback(mapHost, model.counts); });
        } else {
            renderHeatmapFallback(mapHost, model.counts);
        }
    } catch(error) {
        if(token !== fillToken || !container.isConnected) return;
        setHTML(container, html`<p role="alert">Heatmap could not be loaded. ${error?.message || 'Reload the page to retry.'}</p>`);
    }
}
