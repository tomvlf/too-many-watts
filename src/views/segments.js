/*
 * segments.js: the Segments page (#/segments) and segment detail view (#/segments/<id>), in the
 * spirit of Dreeve's /segments — a sortable, filterable table of user-defined segments with last
 * effort, best effort, distance, gradient and completion count, plus a per-segment effort history
 * with a route sketch. Row/filter/sort builders are pure and exported for tests; rendering only
 * uses html templates. Manual routes may carry no elevation, so an unavailable gradient renders
 * as "--" and is never fabricated as 0.
 */

import { html, setHTML } from '../html.js';
import { number, time, mobileDetails } from '../platform/format.js';
import { link, stat } from '../platform/markup.js';
import { segmentMetrics, segmentEfforts } from '../analysis/segments.js';
import { activityRoutes } from '../platform/progress-analysis.js';
import { getActivityDataRevision } from '../storage/activity-data.js';
import { getAllSegments, getSegmentsRevision } from '../storage/segments.js';
import { automaticSegmentDiscoveryEnabled } from '../storage/segment-discovery.js';
import { projectRoutes, routePath, sampleRoute } from '../platform/activities.js';
import { initInteractiveMaps } from '../views/interactive-map.js';

export const initialSegmentFilters = () => ({
    search: '', minDistanceKm: '', maxDistanceKm: '', lastFrom: '', lastTo: '',
    effortsOnly: false, sort: 'name', sortDir: 'asc',
});

/** Sortable columns of the overview table, Dreeve-style: Title, Last effort, Best effort, Dist., Grad., # completed. */
export const SEGMENT_SORTS = [
    ['name', 'Title'],
    ['last', 'Last effort'],
    ['best', 'Best effort'],
    ['distance', 'Dist.'],
    ['gradient', 'Grad.'],
    ['count', '# completed'],
];

const dayLabel = day => {
    const date = new Date(`${day}T00:00:00`);
    return Number.isNaN(date.getTime()) ? String(day)
        : date.toLocaleDateString(undefined, {year: 'numeric', month: 'short', day: 'numeric'});
};

const kmh = effort => effort?.duration > 0 && Number.isFinite(effort.distance)
    ? effort.distance / effort.duration * 3.6 : null;

/**
 * One overview row per segment: its own metrics plus every matched effort across activities.
 * Rows keep the segment order of the store; sorting happens in sortSegmentRows.
 */
export function segmentRows(segments, activities) {
    return (Array.isArray(segments) ? segments : []).map(segment => {
        const metrics = segmentMetrics(segment);
        const efforts = segmentEfforts(segment, Array.isArray(activities) ? activities : []);
        const lastDay = efforts.reduce((latest, effort) =>
            !effort.day ? latest : !latest || effort.day > latest ? effort.day : latest, null);
        return {segment, metrics, efforts, best: efforts[0] ?? null, lastDay, count: efforts.length};
    });
}

/**
 * Metrics-only rows for the first paint of the overview: listing segments must not wait for
 * effort matching (segments x activities route matching). The effort columns render as "--"
 * and are filled in place once the background pass finishes.
 */
export function lightSegmentRows(segments) {
    return (Array.isArray(segments) ? segments : []).map(segment => ({
        segment, metrics: segmentMetrics(segment), efforts: [], best: null, lastDay: null, count: 0,
    }));
}

/**
 * Compute full overview rows cooperatively, yielding between segments so the already-painted
 * list stays responsive on a phone while efforts are matched in the background.
 */
async function computeOverviewRowsAsync(segments, activities, {isCurrent = () => true} = {}) {
    const rows = [];
    for(const segment of Array.isArray(segments) ? segments : []) {
        if(!isCurrent()) break;
        rows.push(...segmentRows([segment], activities));
        await new Promise(resolve => setTimeout(resolve, 0));
    }
    return rows;
}

/** Fill the effort cells of an already-rendered overview table in place. */
export function applyEffortCells(container, rows) {
    if(!container) return;
    const byId = new Map((Array.isArray(rows) ? rows : []).map(row => [String(row.segment.id), row]));
    for(const tr of container.querySelectorAll('tr[data-row-id]')) {
        const row = byId.get(tr.dataset.rowId);
        if(!row) continue;
        const last = tr.querySelector('[data-cell="last"]');
        const best = tr.querySelector('[data-cell="best"]');
        const count = tr.querySelector('[data-cell="count"]');
        if(last) last.textContent = row.lastDay ? dayLabel(row.lastDay) : '--';
        if(best) best.textContent = bestEffortText(row.best);
        if(count) count.textContent = number(row.count);
    }
}

const numeric = value => {
    const parsed = Number.parseFloat(String(value ?? ''));
    return Number.isFinite(parsed) ? parsed : null;
};

/** Apply name search, distance range (km), last-effort date range and the efforts-only toggle. */
export function filterSegmentRows(rows, filters) {
    const query = String(filters?.search ?? '').trim().toLowerCase();
    const minKm = numeric(filters?.minDistanceKm);
    const maxKm = numeric(filters?.maxDistanceKm);
    const from = String(filters?.lastFrom ?? '');
    const to = String(filters?.lastTo ?? '');
    return (Array.isArray(rows) ? rows : []).filter(row => {
        if(query && !String(row.segment.name).toLowerCase().includes(query)) return false;
        const km = row.metrics.distanceMeters / 1000;
        if(minKm != null && km < minKm) return false;
        if(maxKm != null && km > maxKm) return false;
        if(filters?.effortsOnly && row.count === 0) return false;
        if(from && (row.lastDay == null || row.lastDay < from)) return false;
        if(to && (row.lastDay == null || row.lastDay > to)) return false;
        return true;
    });
}

const sortValue = (row, key) => {
    switch(key) {
        case 'last': return row.lastDay ?? null;
        case 'best': return row.best?.duration ?? null;
        case 'distance': return row.metrics.distanceMeters;
        case 'gradient': return row.metrics.averageGradientPct;
        case 'count': return row.count;
        default: return String(row.segment.name).toLowerCase();
    }
};

/** Sort a copy of the rows; unavailable measurements (null) always sort last in both directions. */
export function sortSegmentRows(rows, sort, sortDir) {
    const key = SEGMENT_SORTS.some(([name]) => name === sort) ? sort : 'name';
    const factor = sortDir === 'desc' ? -1 : 1;
    return [...(Array.isArray(rows) ? rows : [])].sort((a, b) => {
        const va = sortValue(a, key);
        const vb = sortValue(b, key);
        if(va == null && vb == null) return 0;
        if(va == null) return 1;
        if(vb == null) return -1;
        if(typeof va === 'string') return factor * va.localeCompare(String(vb));
        return factor * (va - vb);
    });
}

const bestEffortText = best => best
    ? `${time(best.duration)} · ${best.averagePower == null ? '--' : `${number(best.averagePower)} W`} · ${kmh(best) == null ? '--' : `${number(kmh(best), 1)} km/h`}`
    : '--';

const sortHeader = (key, label, filters) => {
    const active = filters.sort === key;
    const ariaSort = !active ? 'none' : filters.sortDir === 'desc' ? 'descending' : 'ascending';
    return html`<th scope="col" aria-sort="${ariaSort}"><button type="button" class="segments-sort" data-segment-sort="${key}">${label}<span class="segments-sort-icon" aria-hidden="true">${active ? (filters.sortDir === 'desc' ? '▼' : '▲') : '↕'}</span></button></th>`;
};

/**
 * The Segments overview: toolbar with result count and search, a filter panel, and the sortable
 * table. Each row links to its detail view and keeps the existing delete action.
 */
export function renderSegmentsPage(rows, filters, {discovery = {}} = {}) {
    const filtered = sortSegmentRows(filterSegmentRows(rows, filters), filters.sort, filters.sortDir);
    const body = !rows.length
        ? html`<p class="muted">No segments yet. Open a recorded ride with a GPS route on the ${link('calendar', 'calendar')} and choose "Save route as segment".</p>`
        : !filtered.length
            ? html`<p class="muted">No segments match your filters.</p>`
            : html`<div class="table-scroll"><table class="segments-table">
                <thead><tr>${SEGMENT_SORTS.map(([key, label]) => sortHeader(key, label, filters))}<th scope="col" class="segments-actions-col"><span>Actions</span></th></tr></thead>
                <tbody>${filtered.map(row => html`<tr data-row-id="${row.segment.id}">
                    <td><a href="#/segments/${encodeURIComponent(row.segment.id)}">${row.segment.name}</a>
                        ${row.segment.source === 'auto' ? html`<span class="muted"> · Auto ${row.segment.sport} ${row.segment.classification}${row.segment.enabled === false ? ' · Disabled' : ''}</span>` : ''}</td>
                    <td data-cell="last">${row.lastDay ? dayLabel(row.lastDay) : '--'}</td>
                    <td data-cell="best">${bestEffortText(row.best)}</td>
                    <td>${number(row.metrics.distanceMeters / 1000, 1)} km</td>
                    <td>${row.metrics.averageGradientPct == null ? '--' : `${number(row.metrics.averageGradientPct, 1)}%`}</td>
                    <td data-cell="count">${number(row.count)}</td>
                    <td class="segments-row-actions">
                        <button type="button" class="secondary" data-action="segment-toggle"
                            data-segment-id="${row.segment.id}" data-segment-enabled="${segmentEnabled(row.segment)}">
                            ${segmentEnabled(row.segment) ? 'Disable' : 'Enable'}
                        </button>
                        <button type="button" class="secondary" data-action="segment-delete" data-segment-id="${row.segment.id}">Delete</button>
                    </td>
                </tr>`)}</tbody>
            </table></div>
            <p class="muted">Manual segments without altitude show gradient as --. Automatic segments use their stored altitude profile.</p>`;
    return html`<section class="segments-page">
        <div class="library-toolbar">
            <p class="library-count" role="status" aria-live="polite" aria-atomic="true">Showing ${number(filtered.length)} of ${number(rows.length)} ${rows.length === 1 ? 'segment' : 'segments'}</p>
            <label class="library-keywords">Search<input type="search" id="segment-search" aria-controls="segments-results" placeholder="Segment name" value="${filters.search}"></label>
        </div>
        <div class="panel segments-discovery">
            <div class="segments-discovery-head">
                <div>
                    <h2>Automatic segments</h2>
                    <p class="muted">${automaticSegmentDiscoveryEnabled()
                        ? 'Repeated sprint and climb routes are checked automatically after Intervals.icu sync. A sprint is a flat, straight route class, not proof of a sprint effort.'
                        : 'Automatic checks are disabled. Existing segments remain available.'}</p>
                </div>
                <div class="button-row">
                    <button type="button" data-action="segment-discover" ${discovery.running ? 'disabled' : ''}>
                        ${discovery.running ? 'Discovering segments…' : 'Discover segments now'}
                    </button>
                    ${discovery.running ? html`<button type="button" class="secondary" data-action="segment-discover-cancel">Cancel</button>` : ''}
                </div>
            </div>
            ${discovery.running && discovery.progress != null ? html`
            <div class="discovery-progress" role="progressbar" aria-label="Discovery progress"
                aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(discovery.progress)}">
                <i style="width: ${Math.round(discovery.progress)}%"></i>
            </div>` : ''}
            ${discovery.message ? html`<p class="muted" role="${discovery.error ? 'alert' : 'status'}" data-discovery-message>${discovery.message}</p>` : ''}
        </div>
        <div class="library-layout">
            <aside class="panel library-filters" aria-labelledby="segment-filters-heading">
                <p class="eyebrow">Your segments</p>
                <h2 id="segment-filters-heading">Filter segments</h2>
                ${mobileDetails('segment-filters', 'Filters', html`
                <div class="library-filter-fields">
                    <label>Distance from (km)<input type="number" id="segment-min-distance" min="0" step="0.1" inputmode="decimal" value="${filters.minDistanceKm}"></label>
                    <label>Distance to (km)<input type="number" id="segment-max-distance" min="0" step="0.1" inputmode="decimal" value="${filters.maxDistanceKm}"></label>
                    <label>Last effort from<input type="date" id="segment-last-from" value="${filters.lastFrom}"></label>
                    <label>Last effort to<input type="date" id="segment-last-to" value="${filters.lastTo}"></label>
                    <label class="segments-efforts-only"><input type="checkbox" id="segment-efforts-only" ${filters.effortsOnly ? 'checked' : ''}> Only with recorded efforts</label>
                </div>
                <button class="secondary library-reset" type="button" data-segment-reset>Clear filters</button>`)}
            </aside>
            <div class="library-results" id="segments-results">${body}</div>
        </div>
    </section>`;
}

const segmentEnabled = segment => segment?.enabled !== false;

/** Route sketch: interactive map mount point when enabled, otherwise the offline SVG outline. */
function segmentRouteSketch(segment, maps) {
    const points = Array.isArray(segment?.latlngs) ? segment.latlngs : [];
    if(points.length < 2) return html`<p class="muted">No route is available for this segment.</p>`;
    const sampled = sampleRoute(points);
    const [screenPoints] = projectRoutes([sampled]);
    const path = routePath(screenPoints);
    if(maps?.interactive) {
        const payload = {
            points: sampled,
            tileLayerUrl: typeof maps.tileLayerUrl === 'string' ? maps.tileLayerUrl : '',
            path,
            start: screenPoints[0].map(value => Number(value.toFixed(1))),
            finish: screenPoints.at(-1).map(value => Number(value.toFixed(1))),
            width: 320,
            height: 140,
            pointCount: points.length,
        };
        return html`<figure class="activity-route activity-route--interactive">
            <figcaption>Segment route <span>${number(points.length)} GPS points</span></figcaption>
            <div class="activity-route-map" aria-label="Interactive map of the segment route"
                 data-interactive-map="${JSON.stringify(payload)}"></div>
        </figure>`;
    }
    return html`<figure class="activity-route">
        <figcaption>Segment route <span>${number(points.length)} GPS points</span></figcaption>
        <svg viewBox="0 0 320 140" role="img" aria-label="Map of the segment route">
            <path d="${path}" vector-effect="non-scaling-stroke"></path>
            <circle class="activity-route-start" cx="${screenPoints[0][0].toFixed(1)}" cy="${screenPoints[0][1].toFixed(1)}" r="3"></circle>
            <circle class="activity-route-finish" cx="${screenPoints.at(-1)[0].toFixed(1)}" cy="${screenPoints.at(-1)[1].toFixed(1)}" r="3"></circle>
        </svg>
    </figure>`;
}

/** Segment detail: stats, route sketch and the full effort history, fastest first. */
export function renderSegmentDetail(row, {maps} = {}) {
    const {segment, metrics, efforts, best, lastDay, count} = row;
    return html`<section class="segments-page">
        <p>${link('segments', '← All segments', 'overview-text-link')}</p>
        <div class="panel">
            <h2>${segment.name}</h2>
            ${segment.source === 'auto' ? html`<p class="eyebrow">Automatic ${segment.sport} ${segment.classification} · discovered from ${number(segment.evidenceCount)} activities</p>` : ''}
            <div class="stats">
                ${stat('Distance', number(metrics.distanceMeters / 1000, 1), 'km')}
                ${stat('Avg gradient', metrics.averageGradientPct == null ? '--' : number(metrics.averageGradientPct, 1), '%')}
                ${stat('Times completed', number(count))}
                ${stat('Best effort', best ? time(best.duration) : '--')}
                ${stat('Last effort', lastDay ? dayLabel(lastDay) : '--')}
            </div>
            ${metrics.averageGradientPct == null ? html`<p class="muted">Gradient is unavailable because this segment has no aligned altitude profile.</p>` : ''}
            ${segmentRouteSketch(segment, maps)}
            <details class="segment-management">
                <summary>Rename or ${segmentEnabled(segment) ? 'disable' : 'enable'} segment</summary>
                <div class="button-row">
                    <input type="text" maxlength="80" value="${segment.name}" aria-label="Segment name"
                        data-segment-name-for="${segment.id}">
                    <button type="button" class="secondary" data-action="segment-rename"
                        data-segment-id="${segment.id}">Rename</button>
                    <button type="button" class="secondary" data-action="segment-toggle"
                        data-segment-id="${segment.id}" data-segment-enabled="${segmentEnabled(segment)}">
                        ${segmentEnabled(segment) ? 'Disable' : 'Enable'}
                    </button>
                </div>
            </details>
        </div>
        <div class="panel">
            <h2>Efforts (${number(count)})</h2>
            ${efforts.length ? html`<div class="table-scroll"><table class="segments-table">
                <thead><tr><th scope="col">Date</th><th scope="col">Duration</th><th scope="col">Avg speed</th><th scope="col">Avg power</th></tr></thead>
                <tbody>${efforts.map(effort => html`<tr>
                    <td>${effort.day ? dayLabel(effort.day) : '--'}</td>
                    <td>${time(effort.duration)}</td>
                    <td>${kmh(effort) == null ? '--' : `${number(kmh(effort), 1)} km/h`}</td>
                    <td>${effort.averagePower == null ? '--' : `${number(effort.averagePower)} W`}</td>
                </tr>`)}</tbody>
            </table></div>` : html`<p class="muted">No recorded effort covers this segment yet. Ride its route to set a time.</p>`}
        </div>
    </section>`;
}

const renderSegmentMissing = id => html`<section class="segments-page"><div class="panel">
    <h2>Segment not found</h2>
    <p class="muted">No segment with id "${id}" exists (anymore). ${link('segments', 'Back to all segments')}</p>
</div></section>`;

let fillToken = 0;
// Last fully computed overview, keyed by derived storage revisions and stable activity metadata.
let overviewCache = null;

/**
 * Load stored activity routes and segments, then render the overview or — when selectedId is
 * set — one segment's detail. The overview paints immediately with metrics-only rows and the
 * effort columns fill in from a cooperative background pass (cached, so re-renders are
 * instant); the detail view matches efforts for the selected segment only. Shows a loading
 * state immediately, an explicit error state on failure, and drops stale fills so rapid
 * navigation never paints out of order.
 */
export async function fillSegments(container, data, {
    selectedId = '', maps = null, filters = initialSegmentFilters(), discovery = {},
} = {}) {
    if(!container) return;
    const token = ++fillToken;
    setHTML(container, html`<p role="status" class="muted">Loading segments…</p>`);
    try {
        // Only the GPS route and the power/time streams feed segment matching; decoding every
        // stream of every ride here was a main cause of the slow segments page on phones.
        const [records, segments] = await Promise.all([
            activityRoutes({streams: ['time', 'watts']}),
            getAllSegments(),
        ]);
        if(token !== fillToken || !container.isConnected) return;
        const activities = data?.activities || [];
        // Match efforts over every stored route record, not only the Coach activity list:
        // automatic discovery builds its evidence from the full activity-data store (plus
        // saved local rides), so an evidence activity missing from data.activities would
        // otherwise appear in the header's evidence count but never in the efforts list.
        const summaries = new Map(activities.map(activity => [String(activity.id), activity]));
        const withRoutes = records.flatMap(record => {
            if(!Array.isArray(record.map?.latlngs) || record.map.latlngs.length < 2) return [];
            // Record fields (day, sport, start) fill any gap the Coach summary leaves behind.
            const summary = summaries.get(String(record.id));
            return [{...(summary ? {...record, ...summary} : record), id: String(record.id),
                latlngs: record.map.latlngs,
                streamIndexes: record.map.indexes, streams: record.streams ?? summary?.streams}];
        });
        if(selectedId) {
            // Detail: match efforts for this one segment only instead of every segment.
            const segment = (segments ?? []).find(entry => entry.id === selectedId);
            const row = segment ? segmentRows([segment], withRoutes)[0] : null;
            setHTML(container, row ? renderSegmentDetail(row, {maps}) : renderSegmentMissing(selectedId));
            if(row) initInteractiveMaps(container);
            return;
        }
        const activityKey = activities.map(activity =>
            `${activity.id}:${activity.day ?? ''}:${activity.sport ?? ''}`).join('|');
        const cacheKey = `${getActivityDataRevision()}:${getSegmentsRevision()}:${activityKey}`;
        const cached = overviewCache?.key === cacheKey
            ? overviewCache.rows : null;
        const rows = cached ?? lightSegmentRows(segments ?? []);
        setHTML(container, renderSegmentsPage(rows, filters, {
            discovery: {
                enabled: automaticSegmentDiscoveryEnabled(),
                ...discovery,
            },
        }));
        if(cached) return;
        // Background pass (fire-and-forget, so fillSegments resolves as soon as the list is
        // painted): full effort matching per segment, then fill the painted cells in place.
        void computeOverviewRowsAsync(segments ?? [], withRoutes, {
            isCurrent: () => token === fillToken && container.isConnected,
        }).then(fullRows => {
            if(token !== fillToken || !container.isConnected) return;
            overviewCache = {key: cacheKey, rows: fullRows};
            applyEffortCells(container, fullRows);
        });
    } catch(error) {
        if(token !== fillToken || !container.isConnected) return;
        setHTML(container, html`<p role="alert">Segments could not be loaded. ${error?.message || 'Reload the page to retry.'}</p>`);
    }
}
