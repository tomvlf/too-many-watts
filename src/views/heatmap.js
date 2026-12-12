/*
 * heatmap.js: the dedicated Route heatmap page (#/heatmap), ported from Dreeve's /heatmap
 * geography view. All recorded GPS routes are aggregated into route-grid cells and simplified
 * track lines (src/analysis/heatmap.js); with the opt-in interactive-map setting enabled the
 * routes render on a pannable Leaflet map as thin heat-colored consensus edges — all rides of
 * the same stretch of road merge into one line, like Strava's and Komoot's heatmaps. Close
 * zooms use a coarser consensus grid so GPS jitter does not fan out into spaghetti. Otherwise
 * routes render as the inline SVG sketch (which also serves as the offline fallback when the
 * Leaflet chunk cannot load). Records whose signature has no cached track line keep the cell
 * rectangles, merged into power-of-two blocks when zoomed out so their heat also stays visible
 * (blockFactor/aggregateBlocks in src/analysis/heatmap.js). Pure aggregation stays in
 * src/analysis/heatmap.js; this module owns DOM and the Leaflet mount.
 */
import { html, setHTML } from '../html.js';
import { card, stat } from '../platform/markup.js';
import { number } from '../platform/format.js';
import { aggregateCells, aggregateBlocks, blockBounds, blockFactor, cellBounds, heatmapView,
    heatmapLinesView, mergedHeatEdges, summarizeCells, heatColor, heatOpacity,
    heatRampColor, HEAT_MIN_OPACITY, HEAT_STEPS } from '../analysis/heatmap.js';
import { heatmapSvg } from './analysis.js';
import { routeHeatmapRecords } from '../storage/heatmap-cache.js';
import { loadLeaflet, mapInitOptions, isValidTileLayerUrl, addMapChrome } from './interactive-map.js';

export { heatColor, heatOpacity } from '../analysis/heatmap.js';

const MAX_HEATMAP_CELLS = 5000; // cap rendered rectangles, top cells by visits first

// Canvas-rendered polylines redraw on every pan, so the total number of rendered line vertices
// is bounded; the longest routes are kept first so a big course never loses its track.
const MAX_HEATMAP_LINE_POINTS = 60_000;

/** True for a decoded track line: at least two finite [lat, lng] vertices. */
function isTrackLine(line) {
    return Array.isArray(line) && line.length >= 2 &&
        line.every(point => Array.isArray(point) && point.length >= 2 &&
            Number.isFinite(point[0]) && Number.isFinite(point[1]));
}

/**
 * Aggregate stored route signatures into per-cell visit counts, and collect the cached track
 * lines for the fine-grained rendering. records are decoded activity-data rows; activities
 * (Coach history) only supply the sport filter, so a record without history still counts when
 * no sport filter is active. Records without a cached line (older cache entries) keep their
 * cells in linelessCounts, so they still render as rectangles instead of disappearing.
 */
export function heatmapModel(records, activities = [], sport = 'all', filters = {}, now = new Date()) {
    const activityById = new Map((activities || []).map(a => [String(a.id), a]));
    const dateRange = filters?.dateRange || 'all';
    const distanceRange = filters?.distanceRange || 'all';
    const nowTime = now instanceof Date && Number.isFinite(now.getTime()) ? now.getTime() : Date.now();
    const dateWindows = {'30d': 30, '90d': 90, '365d': 365};
    const distanceMinimum = {'25km': 25_000, '50km': 50_000, '100km': 100_000};
    const signatures = [];
    const lineless = [];
    const lines = [];
    let routes = 0;
    for(const record of records || []) {
        const signature = record?.signature;
        if(!Array.isArray(signature?.cells) || !signature.cells.length) continue;
        const activity = activityById.get(String(record.id));
        if(sport !== 'all' && activity?.sport !== sport) continue;
        if(dateWindows[dateRange]) {
            const timestamp = activity?.start ?? activity?.timestamp;
            const activityTime = timestamp == null ? NaN : Date.parse(timestamp);
            if(!Number.isFinite(activityTime) ||
                activityTime < nowTime - dateWindows[dateRange] * 24 * 60 * 60 * 1000 ||
                activityTime > nowTime) continue;
        }
        if(distanceMinimum[distanceRange]) {
            const distance = activity?.distance;
            if(!Number.isFinite(distance) || distance < distanceMinimum[distanceRange]) continue;
        }
        signatures.push(signature);
        routes += 1;
        if(isTrackLine(record?.line)) lines.push(record.line);
        else lineless.push(signature);
    }
    const counts = aggregateCells(signatures);
    const sports = [...new Set((activities || []).map(a => a?.sport).filter(Boolean))]
        .sort((a, b) => String(a).localeCompare(String(b)));
    return {routes, counts, stats: summarizeCells(counts), sports, sport,
        dateRange, distanceRange, lines,
        linelessCounts: aggregateCells(lineless)};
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

/** Compact date/distance/sport filters used by the route heatmap toolbar. */
export function heatmapFilterControls(model) {
    return html`<div class="heatmap-filters">
        <label>Period
            <select data-action="heatmap-date" aria-label="Filter heatmap by date">
                <option value="all" ${model.dateRange === 'all' ? 'selected' : ''}>All time</option>
                <option value="30d" ${model.dateRange === '30d' ? 'selected' : ''}>Last 30 days</option>
                <option value="90d" ${model.dateRange === '90d' ? 'selected' : ''}>Last 90 days</option>
                <option value="365d" ${model.dateRange === '365d' ? 'selected' : ''}>Last 12 months</option>
            </select>
        </label>
        ${heatmapSportSelect(model)}
        <label>Distance
            <select data-action="heatmap-distance" aria-label="Filter heatmap by distance">
                <option value="all" ${model.distanceRange === 'all' ? 'selected' : ''}>Any distance</option>
                <option value="25km" ${model.distanceRange === '25km' ? 'selected' : ''}>25 km+</option>
                <option value="50km" ${model.distanceRange === '50km' ? 'selected' : ''}>50 km+</option>
                <option value="100km" ${model.distanceRange === '100km' ? 'selected' : ''}>100 km+</option>
            </select>
        </label>
    </div>`;
}

/** Less→more legend with the same color+opacity ramp the cells use. */
export function heatmapLegend(max) {
    const stops = [0, 0.25, 0.5, 0.75, 1];
    return html`<p class="heatmap-legend" role="img"
        aria-label="Heat legend: less ridden cells are paler, the most-ridden cell was ridden ${max} times">
        <span>Less</span>${stops.map(stop =>
            html`<i class="zone-swatch heatmap-swatch" style="background:${heatRampColor(stop)};opacity:${(HEAT_MIN_OPACITY + (1 - HEAT_MIN_OPACITY) * stop).toFixed(2)}"></i>`)}<span>More · ${number(max)} rides</span></p>`;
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

/**
 * Keep valid track lines, longest routes first, until the point budget is spent. Big courses
 * keep their full track; beyond the budget the shortest routes drop out first.
 */
export function heatmapLines(lines, budget = MAX_HEATMAP_LINE_POINTS) {
    const valid = (Array.isArray(lines) ? lines : []).filter(isTrackLine);
    valid.sort((a, b) => b.length - a.length);
    const kept = [];
    let points = 0;
    for(const line of valid) {
        if(points + line.length > budget && kept.length) break;
        kept.push(line);
        points += line.length;
        if(points >= budget) break;
    }
    return kept;
}

/**
 * Merged track lines for the SVG fallback: one multi-subpath SVG path per heat group, drawn
 * exactly like the map's consensus edges.
 */
export function heatmapLinesSvg(view) {
    const paths = view?.paths || [];
    if(!paths.length) return '';
    return html`<div class="analysis-chart" role="img"
        aria-label="Heatmap of recorded routes: ${paths.length} heat levels, most-ridden cell ${Math.max(view.max, 0)} times">
        <svg viewBox="0 0 ${view.width} ${view.height}" aria-hidden="true">${paths.map(path =>
            html`<path d="${path.d}" fill="none" stroke="${heatRampColor(path.t)}"
                stroke-width="2" stroke-linecap="round" stroke-linejoin="round"
                opacity="${(HEAT_MIN_OPACITY + (1 - HEAT_MIN_OPACITY) * path.t).toFixed(2)}"
                vector-effect="non-scaling-stroke"></path>`)}</svg></div>`;
}

/** Render the SVG fallback (no Leaflet, no tiles): track lines when available, else cell rects. */
export function renderHeatmapFallback(container, model) {
    const lines = heatmapLines(model?.lines);
    if(lines.length) {
        setHTML(container, html`${heatmapLinesSvg(heatmapLinesView(lines, model?.counts, model?.stats?.max))}`);
    } else {
        setHTML(container, html`${heatmapSvg(heatmapView(model?.counts))}`);
    }
}

/**
 * Mount the interactive Leaflet heatmap. The recorded routes render like Strava's and Komoot's
 * heatmaps: the segments of all routes merge into one consensus road edge per stretch of road
 * and chain into continuous lines (mergedHeatEdges in src/analysis/heatmap.js), so a road
 * ridden many times draws as one crisp unbroken line, not a bundle of jittered traces. The
 * chained runs group by heat bucket into at most one multipolyline per ramp color, colored on
 * the shared log-scaled ramp by the visit count of the underlying cell. Consensus lines remain
 * visible at every zoom tier so close-up road structure does not disappear. Records without a
 * cached track line fall back to per-cell rectangles merged by blockFactor. Throws when Leaflet
 * or the route data is unavailable so the caller can fall back to the SVG sketch.
 */
export async function mountHeatmapMap(container, model, tileLayerUrl) {
    const L = await loadLeaflet();
    const lines = heatmapLines(model?.lines);
    const entries = heatmapEntries(model?.linelessCounts);
    if(!lines.length && !entries.length) throw new Error('No heatmap cells to show.');
    container.setAttribute('role', 'region');
    container.setAttribute('aria-label',
        'Interactive heatmap of your recorded routes; use arrow keys to pan, plus and minus buttons to zoom');
    const map = L.map(container, mapInitOptions());
    const rectangles = [];
    const polylines = [];
    let drawnLineFactor = 0;
    let drawnFactor = 0;
    const max = model?.stats?.max || 0;
    const drawLines = () => {
        // Consensus lines stay visible at every zoom tier; coarsening the line grid made the
        // map lose the road structure that is the defining Strava/Komoot heatmap behavior.
        const factor = 1;
        if(factor === drawnLineFactor || !lines.length) return;
        drawnLineFactor = factor;
        while(polylines.length) polylines.pop().remove();
        // One multipolyline per heat bucket: every chained road run of that heat stays crisp
        // and continuous instead of becoming a field of blocks or a bundle of per-route strokes.
        for(const group of mergedHeatEdges(lines, model?.counts, max, HEAT_STEPS, factor)) {
            polylines.push(L.polyline(group.paths, {
                color: heatRampColor(group.t),
                opacity: 0.72 + 0.28 * group.t,
                weight: 3.5,
                lineCap: 'round',
                lineJoin: 'round',
                interactive: false,
            }).addTo(map));
        }
    };
    const drawCells = () => {
        // Only legacy records without a cached track line draw cells. They merge into
        // screen-sized blocks so a zoomed-out cell never fades to sub-pixel dots.
        if(!entries.length) return;
        const factor = blockFactor(map.getZoom());
        if(factor === drawnFactor) return; // only zoom steps that change the block size redraw
        drawnFactor = factor;
        while(rectangles.length) rectangles.pop().remove();
        const blocks = heatmapEntries(aggregateBlocks(model.linelessCounts, factor));
        for(const [block, count] of blocks) {
            rectangles.push(L.rectangle(blockBounds(block, factor), {
                weight: 0,
                fillColor: heatColor(count, max),
                fillOpacity: heatOpacity(count, max),
                interactive: false,
            }).addTo(map));
        }
    };
    const tileUrl = isValidTileLayerUrl(tileLayerUrl) ? String(tileLayerUrl).trim() : '';
    if(tileUrl) {
        const crossOrigin = new URL(tileUrl, globalThis.location?.href).origin !== globalThis.location?.origin;
        L.tileLayer(tileUrl, {
            maxZoom: 19,
            attribution: '© OpenStreetMap contributors',
            ...(crossOrigin ? {referrerPolicy: 'origin'} : {}),
        }).addTo(map);
    }
    // fitBounds sets the initial zoom (getZoom is undefined before it), so draw afterwards.
    const bounds = lines.length
        ? lines.flat()
        : entries.map(([cell]) => cellBounds(cell)).flat();
    map.fitBounds(L.latLngBounds(bounds), {padding: [20, 20]});
    const redraw = () => {
        drawLines();
        drawCells();
    };
    map.on('zoomend', redraw);
    redraw();
    addMapChrome(container, map, tileUrl);
    return map;
}

/** Full page body: filter, stats, legend and the map/fallback container. */
export function renderHeatmap(model, maps) {
    if(!model.stats.cells) {
        return card('Route heatmap', html`${heatmapFilterControls(model)}
            <p class="muted">No recorded GPS routes yet. Save an outdoor ride with a GPS route and it will show up here.</p>`,
            'heatmap-page');
    }
    const interactive = Boolean(maps?.interactive);
    return card('Route heatmap', html`
        <div class="heatmap-toolbar">
            ${heatmapFilterControls(model)}
            ${heatmapStats(model)}
        </div>
        <div class="heatmap-summary">
            ${heatmapLegend(model.stats.max)}
            ${interactive ? '' : html`<p class="muted heatmap-map-note">Enable "Interactive maps" in Settings for a pannable map with map tiles.</p>`}
        </div>
        <div class="heatmap-map" data-heatmap-map aria-label="Recorded route heatmap"></div>`,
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
export async function fillHeatmap(container, data, maps, sport = 'all', filters = {}) {
    if(!container) return;
    const token = ++fillToken;
    setHTML(container, html`<p role="status" class="muted">Loading heatmap…</p>`);
    try {
        // The heatmap only aggregates route signatures; the cache holds them per activity id.
        const records = await routeHeatmapRecords();
        if(token !== fillToken || !container.isConnected) return;
        const model = heatmapModel(records, data?.activities, sport, {
            dateRange: filters?.dateRange || 'all',
            distanceRange: filters?.distanceRange || 'all',
        });
        setHTML(container, renderHeatmap(model, maps));
        const mapHost = container.querySelector('[data-heatmap-map]');
        if(!mapHost || !model.stats.cells) return;
        if(maps?.interactive) {
            try {
                const map = await mountHeatmapMap(mapHost, model, maps.tileLayerUrl);
                if(token !== fillToken || !container.isConnected) map?.remove?.();
            } catch {
                if(token === fillToken && container.isConnected) renderHeatmapFallback(mapHost, model);
            }
        } else {
            renderHeatmapFallback(mapHost, model);
        }
    } catch(error) {
        if(token !== fillToken || !container.isConnected) return;
        setHTML(container, html`<p role="alert">Heatmap could not be loaded. ${error?.message || 'Reload the page to retry.'}</p>`);
    }
}
