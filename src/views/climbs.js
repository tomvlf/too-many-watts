import {html, setHTML} from '../html.js';
import {number, time, mobileDetails} from '../platform/format.js';
import {link, stat} from '../platform/markup.js';
import {segmentMetrics} from '../analysis/segments.js';
import {getAllSegments, getSegmentsRevision} from '../storage/segments.js';
import {getAllSegmentEfforts, getSegmentEfforts, getSegmentEffortsRevision,
    refreshSegmentEfforts} from '../storage/segment-efforts.js';
import {CLIMB_CATEGORY_MARKERS, initClimbMaps, initInteractiveMaps} from './interactive-map.js';
import {CLIMB_CATEGORIES} from '../analysis/climbs.js';
import {projectRoutes, routePath, sampleRoute} from '../platform/activities.js';

const CATEGORY_ORDER = ['hc', 'cat-1', 'cat-2', 'cat-3', 'cat-4',
    'mountain-pass', 'standard-climb', 'short-hill', 'unclassified'];

export const initialClimbFilters = () => ({
    search: '', category: 'all', minDistanceKm: '', maxDistanceKm: '',
    sort: '', sortDir: 'asc',
});

/** Sortable columns of the overview table. The empty default sort keeps the store order:
 * named European climbs first, then category severity, then longest distance. */
export const CLIMB_SORTS = [
    ['name', 'Climb'],
    ['category', 'Category'],
    ['distance', 'Distance'],
    ['gain', 'Gain'],
    ['grade', 'Grade'],
    ['count', 'Times climbed'],
    ['best', 'Best time'],
];

const categoryName = climb => CLIMB_CATEGORIES[climb.climbCategory] ??
    'Unclassified climb';

const confidenceName = confidence => ({
    provisional: 'Seen once', suggested: 'Suggested', automatic: 'Automatic',
})[confidence] ?? 'Evidence unavailable';

/**
 * Replace auto names with the real climb name where the vendored European climbs dataset
 * (CycleTrip, CC BY 4.0) recognizes the route, and attach the full dataset record as
 * `europeanClimb` for the detail view. The dataset chunk loads lazily once per page and is
 * a display enhancement only: when it cannot load, climbs keep their auto names.
 */
let europeanIndex = null;
const loadEuropeanIndex = () => europeanIndex ??= import('../analysis/european-climbs.js')
    .then(({buildEuropeanClimbIndex}) => buildEuropeanClimbIndex())
    .catch(error => {
        europeanIndex = null;
        throw error;
    });

async function withEuropeanClimbs(segments) {
    if(!segments.length) return segments;
    try {
        const {matchEuropeanClimb} = await import('../analysis/european-climbs.js');
        const index = await loadEuropeanIndex();
        return segments.map(segment => {
            const match = matchEuropeanClimb(index, segment);
            return match ? {...segment, name: match.name, europeanClimb: match} : segment;
        });
    } catch {
        return segments;
    }
}

const europeanAttribution = () => html`<p class="muted">Climb names and reference data:
    <a href="https://cycletrip.pro" target="_blank" rel="noopener noreferrer">CycleTrip</a>,
    CC BY 4.0 · road geometry
    <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a>.</p>`;

function positiveGain(segment) {
    if(!Array.isArray(segment?.altitude) || segment.altitude.length !== segment.latlngs?.length) {
        return null;
    }
    let gain = 0;
    for(let index = 1; index < segment.altitude.length; index++) {
        const delta = segment.altitude[index] - segment.altitude[index - 1];
        if(delta > 0 && Number.isFinite(delta)) gain += delta;
    }
    return gain;
}

/** Default overview order: named European climbs first, then category severity, then distance. */
const climbRowOrder = (a, b) => Number(Boolean(b.segment.europeanClimb)) -
        Number(Boolean(a.segment.europeanClimb)) ||
    CATEGORY_ORDER.indexOf(a.segment.climbCategory ?? 'unclassified') -
        CATEGORY_ORDER.indexOf(b.segment.climbCategory ?? 'unclassified') ||
    b.metrics.distanceMeters - a.metrics.distanceMeters;

/**
 * One row per climb segment: its own metrics plus its ledger efforts. Rows keep the given
 * (store) order; the overview sorts them via sortClimbRows. A climb without a ledger entry yet
 * has `efforts: null` (not yet calculated: count renders as "--", never a fabricated zero). A
 * disabled climb mirrors the live matcher and reports no efforts while keeping its history.
 */
export function climbRows(segments, effortRecords) {
    const bySegment = new Map((Array.isArray(effortRecords) ? effortRecords : [])
        .map(record => [String(record.segmentId), record.efforts]));
    return (Array.isArray(segments) ? segments : [])
        .filter(segment => segment.classification === 'climb')
        .map(segment => {
            const metrics = segmentMetrics(segment);
            const stored = bySegment.get(String(segment.id)) ?? null;
            const efforts = segment.enabled === false ? [] : stored;
            return {
                segment, metrics, efforts,
                count: efforts == null ? null : efforts.length,
                best: efforts?.[0] ?? null, gainMeters: positiveGain(segment),
                last: (efforts ?? []).reduce((day, effort) =>
                    !day || effort.day > day ? effort.day : day, null),
            };
        })
        .sort(climbRowOrder);
}

const numeric = value => {
    const parsed = Number.parseFloat(String(value ?? ''));
    return Number.isFinite(parsed) ? parsed : null;
};

/** Apply name search, category selection and the distance range (km). */
export function filterClimbRows(rows, filters) {
    const query = String(filters?.search ?? '').trim().toLowerCase();
    const category = String(filters?.category ?? 'all');
    const minKm = numeric(filters?.minDistanceKm);
    const maxKm = numeric(filters?.maxDistanceKm);
    return (Array.isArray(rows) ? rows : []).filter(row => {
        if(query && !String(row.segment.name).toLowerCase().includes(query)) return false;
        if(category !== 'all' && (row.segment.climbCategory ?? 'unclassified') !== category) return false;
        const km = row.metrics.distanceMeters / 1000;
        if(minKm != null && km < minKm) return false;
        if(maxKm != null && km > maxKm) return false;
        return true;
    });
}

const climbSortValue = (row, key) => {
    switch(key) {
        case 'category': return CATEGORY_ORDER.indexOf(row.segment.climbCategory ?? 'unclassified');
        case 'distance': return row.metrics.distanceMeters;
        case 'gain': return row.gainMeters;
        case 'grade': return row.metrics.averageGradientPct;
        case 'count': return row.count;
        case 'best': return row.best?.duration ?? null;
        default: return String(row.segment.name).toLowerCase();
    }
};

/**
 * Sort a copy of the rows; unavailable measurements (null) always sort last in both directions.
 * An unknown or empty sort keeps the incoming (store) order untouched.
 */
export function sortClimbRows(rows, sort, sortDir) {
    const list = [...(Array.isArray(rows) ? rows : [])];
    if(!CLIMB_SORTS.some(([name]) => name === sort)) return list;
    const factor = sortDir === 'desc' ? -1 : 1;
    return list.sort((a, b) => {
        const va = climbSortValue(a, sort);
        const vb = climbSortValue(b, sort);
        if(va == null && vb == null) return 0;
        if(va == null) return 1;
        if(vb == null) return -1;
        if(typeof va === 'string') return factor * va.localeCompare(String(vb));
        return factor * (va - vb);
    });
}

const markerLegend = climbs => {
    const counts = new Map();
    for(const climb of climbs) {
        const key = climb.segment.climbCategory ?? 'unclassified';
        counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return html`<ul class="climb-map-legend">${CATEGORY_ORDER.filter(key => counts.has(key))
        .map(key => {
            const marker = CLIMB_CATEGORY_MARKERS[key];
            return html`<li><span class="climb-category-marker"
                style="--climb-marker:${marker.color}">${marker.label}</span>
                <span>${CLIMB_CATEGORIES[key] ?? 'Unclassified'} · ${number(counts.get(key))}</span></li>`;
        })}</ul>`;
};

const climbMapSvg = climbs => {
    const points = climbs.filter(row => row.segment.latlngs?.length)
        .map(row => ({row, point: row.segment.latlngs[0]}));
    if(!points.length) return '';
    const lats = points.map(({point}) => point[0]);
    const lons = points.map(({point}) => point[1]);
    const minLat = Math.min(...lats), maxLat = Math.max(...lats);
    const minLon = Math.min(...lons), maxLon = Math.max(...lons);
    const x = lon => 24 + (maxLon === minLon ? 0.5 : (lon - minLon) / (maxLon - minLon)) * 472;
    const y = lat => 216 - (maxLat === minLat ? 0.5 : (lat - minLat) / (maxLat - minLat)) * 192;
    return html`<svg class="climbs-map-static" viewBox="0 0 520 240" role="img"
        aria-label="Overview of climb locations. Use the linked climb list for full details.">
        ${points.map(({row, point}) => {
            const category = row.segment.climbCategory ?? 'unclassified';
            const marker = CLIMB_CATEGORY_MARKERS[category];
            return html`<a href="#/climbs/${encodeURIComponent(row.segment.id)}">
                <circle cx="${x(point[1])}" cy="${y(point[0])}" r="${marker.radius + 2}"
                    style="fill:${marker.color};stroke:#101820;stroke-width:2"></circle>
                <text x="${x(point[1])}" y="${y(point[0]) + 4}" text-anchor="middle"
                    class="climbs-map-marker">${marker.label}</text>
                <title>${row.segment.name}: ${categoryName(row.segment)}</title>
            </a>`;
        })}
    </svg>`;
};

const climbTableRow = row => html`<tr data-climb-id="${row.segment.id}">
    <td><a href="#/climbs/${encodeURIComponent(row.segment.id)}">${row.segment.name}</a>
        <span class="muted"> · ${[
            row.segment.europeanClimb?.side,
            row.segment.enabled === false ? 'Disabled' : confidenceName(row.segment.climbConfidence),
        ].filter(Boolean).join(' · ')}</span></td>
    <td>${categoryBadge(row.segment)}</td>
    <td>${number(row.metrics.distanceMeters / 1000, 2)} km</td>
    <td>${row.gainMeters == null ? '--' : `${number(row.gainMeters)} m`}</td>
    <td>${row.metrics.averageGradientPct == null ? '--' : `${number(row.metrics.averageGradientPct, 1)}%`}</td>
    <td data-cell="climb-count">${number(row.count)}</td>
    <td data-cell="climb-best">${row.best ? time(row.best.duration) : '--'}</td>
</tr>`;

/** Category pill reusing the exact map marker color and label for the same category. */
const categoryBadge = segment => {
    const marker = CLIMB_CATEGORY_MARKERS[segment.climbCategory ?? 'unclassified'] ??
        CLIMB_CATEGORY_MARKERS.unclassified;
    return html`<span class="climb-category-badge"><span class="climb-category-marker"
        style="--climb-marker:${marker.color}">${marker.label}</span>${categoryName(segment)}</span>`;
};

const climbSortHeader = (key, label, filters) => {
    const active = filters?.sort === key;
    const ariaSort = !active ? 'none' : filters.sortDir === 'desc' ? 'descending' : 'ascending';
    return html`<th scope="col" aria-sort="${ariaSort}"><button type="button" class="segments-sort" data-climb-sort="${key}">${label}<span class="segments-sort-icon" aria-hidden="true">${active ? (filters.sortDir === 'desc' ? '▼' : '▲') : '↕'}</span></button></th>`;
};

export function renderClimbsPage(rows, {
    maps = null, discovery = {}, filters = initialClimbFilters(),
} = {}) {
    const climbs = (Array.isArray(rows) ? rows : []).filter(Boolean);
    const filtered = sortClimbRows(filterClimbRows(climbs, filters), filters.sort, filters.sortDir);
    const mapPayload = {
        climbs: filtered.filter(row => row.segment.latlngs?.length)
            .map(row => ({
                id: row.segment.id,
                name: row.segment.name,
                category: row.segment.climbCategory ?? 'unclassified',
                point: row.segment.latlngs[0],
            })),
        tileLayerUrl: maps?.tileLayerUrl ?? '',
    };
    return html`<section class="climbs-page">
        <div class="panel climbs-intro">
            <div>
                <p class="eyebrow">Your recorded ascents</p>
                <h2>Climbs</h2>
                <p class="muted">Repeated and one-off climbs are merged by their route, with effort history from your local activity data.</p>
            </div>
            <div class="button-row"><button type="button" data-action="segment-discover"
                ${discovery.running ? 'disabled' : ''}>${discovery.running ? 'Discovering climbs…' : 'Discover climbs now'}</button></div>
            ${discovery.running && discovery.progress != null ? html`
            <div class="discovery-progress" role="progressbar" aria-label="Discovery progress"
                aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(discovery.progress)}">
                <i style="width: ${Math.round(discovery.progress)}%"></i>
            </div>` : ''}
            ${discovery.message ? html`<p class="muted" role="${discovery.error ? 'alert' : 'status'}" data-discovery-message>${discovery.message}</p>` : ''}
        </div>
        ${!climbs.length ? html`<div class="panel climbs-empty"><h3>No climbs found yet</h3>
                <p class="muted">Record or import an outdoor activity with GPS and altitude. A reliable 200 m ascent at 4% or more becomes a provisional climb after the first ride.</p>
                <p>${link('settings', 'Open Integrations')}</p></div>`
            : html`<div class="library-toolbar">
            <p class="library-count" role="status" aria-live="polite" aria-atomic="true">Showing ${number(filtered.length)} of ${number(climbs.length)} ${climbs.length === 1 ? 'climb' : 'climbs'}</p>
            <label class="library-keywords">Search<input type="search" id="climb-search" aria-controls="climbs-results" placeholder="Climb name" value="${filters.search}"></label>
        </div>
        <div class="library-layout">
            <aside class="panel library-filters" aria-labelledby="climb-filters-heading">
                <p class="eyebrow">Your climbs</p>
                <h2 id="climb-filters-heading">Filter climbs</h2>
                ${mobileDetails('climb-filters', 'Filters', html`
                <div class="library-filter-fields">
                    <label>Category<select id="climb-category">
                        <option value="all" ${filters.category === 'all' ? 'selected' : ''}>All categories</option>
                        ${CATEGORY_ORDER.map(key => html`<option value="${key}"
                            ${filters.category === key ? 'selected' : ''}>${CLIMB_CATEGORIES[key] ?? 'Unclassified'}</option>`)}
                    </select></label>
                    <label>Distance from (km)<input type="number" id="climb-min-distance" min="0" step="0.1" inputmode="decimal" value="${filters.minDistanceKm}"></label>
                    <label>Distance to (km)<input type="number" id="climb-max-distance" min="0" step="0.1" inputmode="decimal" value="${filters.maxDistanceKm}"></label>
                </div>
                <button class="secondary library-reset" type="button" data-climb-reset>Clear filters</button>`)}
            </aside>
            <div class="library-results" id="climbs-results">
                ${filtered.length ? html`
                <div class="panel climbs-map-panel">
                    <div class="climbs-map-head"><h3>Climb map</h3><p class="muted">Marker labels match the linked list.</p></div>
                    ${maps?.interactive
                        ? html`<div class="climbs-map" data-climb-map="${JSON.stringify(mapPayload)}"></div>`
                        : html`<div class="climbs-map climbs-map--static">${climbMapSvg(filtered)}
                            <p class="muted">Enable Interactive maps in Settings to add street tiles.</p></div>`}
                    ${markerLegend(filtered)}
                </div>
                <div class="panel table-scroll">
                    <table class="segments-table climbs-table">
                        <thead><tr>${CLIMB_SORTS.map(([key, label]) => climbSortHeader(key, label, filters))}</tr></thead>
                        <tbody>${filtered.map(climbTableRow)}</tbody>
                    </table>
                </div>
                ${filtered.some(row => row.segment.europeanClimb) ? europeanAttribution() : ''}`
                    : html`<div class="panel climbs-empty"><h3>No climbs match your filters</h3>
                        <p class="muted">Adjust or clear the filters to see your climbs.</p></div>`}
            </div>
        </div>`}
    </section>`;
}

function routeSketch(segment, maps) {
    const points = segment?.latlngs ?? [];
    if(points.length < 2) return '';
    const sampled = sampleRoute(points);
    const [screenPoints] = projectRoutes([sampled]);
    const path = routePath(screenPoints);
    return maps?.interactive
        ? html`<div class="activity-route-map"
            data-interactive-map="${JSON.stringify({
                points: sampled, tileLayerUrl: maps.tileLayerUrl ?? '', path,
                start: screenPoints[0].map(value => Number(value.toFixed(1))),
                finish: screenPoints.at(-1).map(value => Number(value.toFixed(1))),
                width: 320, height: 140, pointCount: points.length,
            })}"></div>`
        : html`<svg viewBox="0 0 320 140" role="img" aria-label="Climb route">
            <path d="${path}" vector-effect="non-scaling-stroke"></path>
        </svg>`;
}

const europeanDetailPanel = euro => html`<div class="panel">
    <h3>European climbs dataset</h3>
    <p class="muted">This route matches <strong>${euro.name}</strong> (${euro.side}) in the
        vendored CycleTrip European climbs dataset.</p>
    <div class="stats">
        ${stat('Dataset category', euro.category ?? '--')}
        ${stat('Reference length', euro.lengthKm == null ? '--' : number(euro.lengthKm, 1), 'km')}
        ${stat('Reference gain', euro.gainM == null ? '--' : number(euro.gainM), 'm')}
        ${stat('Reference average grade', euro.avgGradePct == null ? '--' : number(euro.avgGradePct, 1), '%')}
        ${stat('Reference maximum grade', euro.maxGradePct == null ? '--' : number(euro.maxGradePct, 1), '%')}
        ${stat('Summit elevation', euro.summitElevationM == null ? '--' : number(euro.summitElevationM), 'm')}
    </div>
    <p class="muted">Country: ${euro.country} · Region: ${euro.region} · Side: ${euro.side}.</p>
    <p>${euro.url ? html`<a href="${euro.url}" target="_blank" rel="noopener noreferrer">Climb page on CycleTrip</a>` : ''}
        ${euro.wikidataId ? html` · <a href="https://www.wikidata.org/wiki/${euro.wikidataId}"
            target="_blank" rel="noopener noreferrer">Wikidata item</a>` : ''}</p>
    ${europeanAttribution()}
</div>`;

export function renderClimbDetail(row, {maps = null} = {}) {
    const {segment, metrics, efforts, best, count, gainMeters} = row;
    return html`<section class="climbs-page climb-detail">
        <p>${link('climbs', '← All climbs', 'overview-text-link')}</p>
        <div class="panel">
            <p class="eyebrow">${categoryName(segment)} · ${confidenceName(segment.climbConfidence)}</p>
            <h2>${segment.name}</h2>
            <div class="stats">
                ${stat('Distance', number(metrics.distanceMeters / 1000, 2), 'km')}
                ${stat('Elevation gain', gainMeters == null ? '--' : number(gainMeters), 'm')}
                ${stat('Average grade', metrics.averageGradientPct == null ? '--' : number(metrics.averageGradientPct, 1), '%')}
                ${stat('Times climbed', number(count))}
                ${stat('Best time', best ? time(best.duration) : '--')}
            </div>
            ${routeSketch(segment, maps)}
        </div>
        ${segment.europeanClimb ? europeanDetailPanel(segment.europeanClimb) : ''}
        <div class="panel">
            <h3>Efforts (${number(count)})</h3>
            ${efforts == null ? html`<p class="muted" role="status">Effort history is being calculated from your recorded rides…</p>`
                : efforts.length ? html`<div class="table-scroll"><table class="segments-table">
                <thead><tr><th>Date</th><th>Time</th><th>Average power</th></tr></thead>
                <tbody>${efforts.map(effort => html`<tr>
                    <td>${effort.day ?? '--'}</td><td>${time(effort.duration)}</td>
                    <td>${effort.averagePower == null ? '--' : `${number(effort.averagePower)} W`}</td>
                </tr>`)}</tbody>
            </table></div>` : html`<p class="muted">No matched ride covers this climb yet.</p>`}
            <p class="muted">Elevation data: ${segment.altitudeSource === 'dem-altitude'
                ? 'Copernicus DEM GLO-90 via Open-Meteo' : 'recorded provider/GPS altitude'}.</p>
        </div>
    </section>`;
}

let fillToken = 0;

/**
 * Render the climbs overview or — when selectedId is set — one climb's detail from the persisted
 * effort ledger. No activity route is decoded here: the ledger takes the route-matching hit when
 * activities are stored. When the ledger is behind (new activities, new climbs), a single
 * background ledger refresh runs and the page repaints when it changed. A ledger entry that has
 * not been computed yet renders as "--", never as a fabricated zero. Shows a loading state
 * immediately, an explicit error state on failure, and drops stale fills so rapid navigation
 * never paints out of order.
 */
export async function fillClimbs(container, data, {
    selectedId = '', maps = null, discovery = {}, filters = initialClimbFilters(),
} = {}) {
    if(!container) return;
    const token = ++fillToken;
    setHTML(container, html`<p class="muted" role="status">Loading climbs…</p>`);
    try {
        const segments = await getAllSegments();
        if(token !== fillToken || !container.isConnected) return;
        const climbs = await withEuropeanClimbs(
            (segments ?? []).filter(segment => segment.classification === 'climb'));
        if(token !== fillToken || !container.isConnected) return;
        const repaint = () => {
            if(token === fillToken && container.isConnected) {
                void fillClimbs(container, data, {selectedId, maps, discovery, filters});
            }
        };
        const refresh = () => {
            void refreshSegmentEfforts({
                isCurrent: () => token === fillToken && container.isConnected,
            }).then(changed => { if(changed) repaint(); })
                .catch(() => {}); // Stale ledger counts stay visible; the next visit retries.
        };
        if(selectedId) {
            const selected = climbs.find(climb => climb.id === selectedId);
            const efforts = selected ? await getSegmentEfforts(selected.id) : null;
            if(token !== fillToken || !container.isConnected) return;
            const [row] = climbRows(selected ? [selected] : [],
                efforts == null ? [] : [{segmentId: selected.id, efforts}]);
            setHTML(container, row ? renderClimbDetail(row, {maps})
                : html`<p role="alert">Climb not found. ${link('climbs', 'Back to all climbs')}</p>`);
            initInteractiveMaps(container);
            refresh();
            return;
        }
        const effortRecords = await getAllSegmentEfforts();
        if(token !== fillToken || !container.isConnected) return;
        const rows = climbRows(climbs, effortRecords);
        setHTML(container, renderClimbsPage(rows, {maps, discovery, filters}));
        if(maps?.interactive) initClimbMaps(container);
        refresh();
    } catch(error) {
        if(token !== fillToken || !container.isConnected) return;
        setHTML(container, html`<p role="alert">Climbs could not be loaded. ${error?.message ?? 'Reload to retry.'}</p>`);
    }
}
