/*
 * segments.js: the Segments page (#/segments) and segment detail view (#/segments/<id>), in the
 * spirit of Dreeve's /segments — a sortable, filterable table of user-defined segments with last
 * effort, best effort, distance, gradient and completion count, plus a per-segment effort history
 * with a route sketch. Row/filter/sort builders are pure and exported for tests; rendering only
 * uses html templates. Effort counts come from the persisted effort ledger
 * (src/storage/segment-efforts.js), which takes the route-matching hit when activities are
 * stored, so this page never decodes activity routes: a ledger entry that has not been computed
 * yet renders as "--" and is filled by a background ledger refresh, never fabricated as 0.
 */

import { html, setHTML } from '../html.js';
import { number, time, mobileDetails } from '../platform/format.js';
import { link, stat } from '../platform/markup.js';
import { segmentMetrics } from '../analysis/segments.js';
import { getAllSegments, getSegmentsRevision } from '../storage/segments.js';
import { automaticSegmentDiscoveryEnabled } from '../storage/segment-discovery.js';
import { getAllSegmentEfforts, getSegmentEfforts, getSegmentEffortsRevision,
    refreshSegmentEfforts } from '../storage/segment-efforts.js';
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
 * One overview row per segment: its own metrics plus its ledger efforts. Rows keep the segment
 * order of the store; sorting happens in sortSegmentRows. A segment without a ledger entry yet
 * has `efforts: null` (not yet calculated: never rendered as a zero count). A disabled segment
 * mirrors the live matcher and reports no efforts while keeping its stored history.
 */
export function segmentRows(segments, effortRecords) {
    const bySegment = new Map((Array.isArray(effortRecords) ? effortRecords : [])
        .map(record => [String(record.segmentId), record.efforts]));
    return (Array.isArray(segments) ? segments : []).map(segment => {
        const metrics = segmentMetrics(segment);
        const stored = bySegment.get(String(segment.id)) ?? null;
        const efforts = segment.enabled === false ? [] : stored;
        const lastDay = (efforts ?? []).reduce((latest, effort) =>
            !effort.day ? latest : !latest || effort.day > latest ? effort.day : latest, null);
        return {
            segment, metrics, efforts,
            best: efforts?.[0] ?? null, lastDay, count: efforts == null ? null : efforts.length,
        };
    });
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
        if(filters?.effortsOnly && !(row.count > 0)) return false;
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
            ${efforts == null ? html`<p class="muted" role="status">Effort history is being calculated from your recorded rides…</p>`
                : efforts.length ? html`<div class="table-scroll"><table class="segments-table">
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
// Last painted overview, keyed by the segments and effort-ledger revisions: reshowing the page
// with unchanged data repaints instantly without re-reading anything from IndexedDB.
let overviewCache = null;

/**
 * Render the overview or — when selectedId is set — one segment's detail from the persisted
 * effort ledger. No activity route is decoded here: the ledger takes the route-matching hit
 * when activities are stored. When the ledger is behind (new activities, changed segments), a
 * single background ledger refresh runs and the page repaints when it changed. A ledger entry
 * that has not been computed yet renders as "--", never as a fabricated zero. Shows a loading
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
        const isCurrent = () => token === fillToken && container.isConnected;
        const refresh = () => {
            void refreshSegmentEfforts({isCurrent})
                .then(changed => {
                    if(!changed) return;
                    overviewCache = null;
                    if(isCurrent()) {
                        void fillSegments(container, data, {selectedId, maps, filters, discovery});
                    }
                })
                .catch(() => {}); // Stale ledger counts stay visible; the next visit retries.
        };
        // Reshow with unchanged revisions repaints the cached rows without touching IndexedDB.
        const cacheKey = `${getSegmentsRevision()}:${getSegmentEffortsRevision()}`;
        const cached = !selectedId && overviewCache?.key === cacheKey ? overviewCache.rows : null;
        if(cached) {
            setHTML(container, renderSegmentsPage(cached, filters, {
                discovery: {enabled: automaticSegmentDiscoveryEnabled(), ...discovery},
            }));
            refresh();
            return;
        }
        const [segments, effortRecords] = await Promise.all([
            getAllSegments(),
            selectedId ? Promise.resolve([]) : getAllSegmentEfforts(),
        ]);
        if(!isCurrent()) return;
        if(selectedId) {
            const segment = (segments ?? []).find(entry => entry.id === selectedId);
            const efforts = segment ? await getSegmentEfforts(segment.id) : null;
            if(!isCurrent()) return;
            const row = segment
                ? segmentRows([segment], efforts == null ? [] : [{segmentId: segment.id, efforts}])[0]
                : null;
            setHTML(container, row ? renderSegmentDetail(row, {maps}) : renderSegmentMissing(selectedId));
            if(row) initInteractiveMaps(container);
            refresh();
            return;
        }
        const rows = segmentRows(segments ?? [], effortRecords);
        setHTML(container, renderSegmentsPage(rows, filters, {
            discovery: {
                enabled: automaticSegmentDiscoveryEnabled(),
                ...discovery,
            },
        }));
        refresh();
        overviewCache = {key: cacheKey, rows};
    } catch(error) {
        if(token !== fillToken || !container.isConnected) return;
        setHTML(container, html`<p role="alert">Segments could not be loaded. ${error?.message || 'Reload the page to retry.'}</p>`);
    }
}
