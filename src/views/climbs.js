import {html, setHTML} from '../html.js';
import {number, time, mobileDetails} from '../platform/format.js';
import {link, stat} from '../platform/markup.js';
import {segmentMetrics} from '../analysis/segments.js';
import {getAllSegments, getSegmentsRevision} from '../storage/segments.js';
import {getAllSegmentEfforts, getSegmentEfforts, getSegmentEffortsRevision,
    refreshSegmentEfforts} from '../storage/segment-efforts.js';
import {CLIMB_CATEGORY_MARKERS, initClimbMaps, initInteractiveMaps} from './interactive-map.js';
import {CLIMB_CATEGORIES} from '../analysis/climbs.js';
import {climbRideCount} from '../analysis/climb-evidence.js';
import {projectRoutes, routePath, sampleRoute} from '../platform/activities.js';
import {haversineDistance} from '../activity/route-signature.js';

const CATEGORY_ORDER = ['hc', 'cat-1', 'cat-2', 'cat-3', 'cat-4',
    'mountain-pass', 'standard-climb', 'short-hill', 'unclassified'];

const CLIMB_GRADE_BANDS = [
    {max: 3, color: '#53687a', label: 'Below 3%'},
    {max: 6, color: '#2f9f62', label: '3–6%'},
    {max: 9, color: '#e2ae19', label: '6–9%'},
    {max: 12, color: '#f27b31', label: '9–12%'},
    {max: 16, color: '#d94f4f', label: '12–16%'},
    {max: Infinity, color: '#9f2c46', label: '16% and above'},
];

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
 * (store) order; the overview sorts them via sortClimbRows. Discovery evidence supplies the
 * ride count while the ledger supplies timing details. Counts are unavailable only when neither
 * source has evidence. A disabled climb mirrors the live matcher and reports no new efforts.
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
                count: climbRideCount(segment, efforts),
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

/** Category pill carrying the exact map marker color for the same category, without the icon. */
const categoryBadge = segment => {
    const marker = CLIMB_CATEGORY_MARKERS[segment.climbCategory ?? 'unclassified'] ??
        CLIMB_CATEGORY_MARKERS.unclassified;
    return html`<span class="climb-category-badge"
        style="--climb-marker:${marker.color}">${categoryName(segment)}</span>`;
};

const climbSortHeader = (key, label, filters) => {
    const active = filters?.sort === key;
    const ariaSort = !active ? 'none' : filters.sortDir === 'desc' ? 'descending' : 'ascending';
    return html`<th scope="col" aria-sort="${ariaSort}"><button type="button" class="segments-sort" data-climb-sort="${key}">${label}<span class="segments-sort-icon" aria-hidden="true">${active ? (filters.sortDir === 'desc' ? '▼' : '▲') : '↕'}</span></button></th>`;
};

export function renderClimbsPage(rows, {
    maps = null, filters = initialClimbFilters(),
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
    if(points.length < 2) {
        return html`<figure class="climb-detail-route climb-detail-empty">
            <figcaption><span>Route</span></figcaption>
            <p class="muted">Route geometry is unavailable for this climb.</p>
        </figure>`;
    }
    const sampled = sampleRoute(points);
    const [screenPoints] = projectRoutes([sampled]);
    const path = routePath(screenPoints);
    const chart = maps?.interactive
        ? html`<div class="activity-route-map"
            data-interactive-map="${JSON.stringify({
                points: sampled, tileLayerUrl: maps.tileLayerUrl ?? '', path,
                start: screenPoints[0].map(value => Number(value.toFixed(1))),
                finish: screenPoints.at(-1).map(value => Number(value.toFixed(1))),
                width: 320, height: 140, pointCount: points.length,
            })}"></div>`
        : html`<svg viewBox="0 0 320 140" role="img" aria-labelledby="climb-route-title climb-route-description">
            <title id="climb-route-title">Climb route</title>
            <desc id="climb-route-description">A route sketch from the start to the summit.</desc>
            <path d="${path}" vector-effect="non-scaling-stroke"></path>
            <circle class="climb-route-start" cx="${screenPoints[0][0]}" cy="${screenPoints[0][1]}" r="4"></circle>
            <circle class="climb-route-finish" cx="${screenPoints.at(-1)[0]}" cy="${screenPoints.at(-1)[1]}" r="4"></circle>
        </svg>`;
    return html`<figure class="climb-detail-route">
        <figcaption><span>Route</span><span>${maps?.interactive ? 'Interactive map' : 'Start to summit'}</span></figcaption>
        ${chart}
        <div class="climb-route-key" aria-hidden="true"><span><i class="climb-route-start"></i>Start</span>
            <span><i class="climb-route-finish"></i>Summit</span></div>
    </figure>`;
}

const gradeBand = gradePct => CLIMB_GRADE_BANDS.find(band =>
    Math.abs(gradePct) < band.max) ?? CLIMB_GRADE_BANDS.at(-1);

/**
 * Create a bounded profile from the persisted route and altitude streams. The sampled points
 * keep detail rendering inexpensive even for unusually dense imported climb geometry.
 */
export function climbProfile(segment, maxPoints = 180) {
    const points = Array.isArray(segment?.latlngs) ? segment.latlngs : [];
    const altitude = Array.isArray(segment?.altitude) ? segment.altitude : [];
    if(points.length < 2 || altitude.length !== points.length ||
        points.some(point => !Array.isArray(point) || point.length < 2 ||
            !point.every(Number.isFinite)) || altitude.some(value => !Number.isFinite(value))) {
        return null;
    }
    const distances = [0];
    for(let index = 1; index < points.length; index++) {
        distances.push(distances[index - 1] + haversineDistance(
            ...points[index - 1], ...points[index]));
    }
    if(!(distances.at(-1) > 0)) return null;
    const requestedLimit = Number.isFinite(maxPoints) ? Math.floor(maxPoints) : 180;
    const limit = Math.min(points.length, Math.max(2, requestedLimit));
    const indices = Array.from({length: limit}, (_, index) =>
        Math.round(index * (points.length - 1) / (limit - 1)));
    const sampled = indices.map(index => ({
            distanceMeters: distances[index],
            altitudeMeters: altitude[index],
        })).filter((point, index, all) =>
            index === 0 || point.distanceMeters > all[index - 1].distanceMeters);
    return {
        points: sampled,
        distanceMeters: distances.at(-1),
        startElevationMeters: altitude[0],
        finishElevationMeters: altitude.at(-1),
        minElevationMeters: Math.min(...altitude),
        maxElevationMeters: Math.max(...altitude),
    };
}

const profileSvg = profile => {
    const width = 720, height = 260;
    const left = 46, right = 14, top = 16, bottom = 34;
    const plotWidth = width - left - right, plotHeight = height - top - bottom;
    const elevationRange = Math.max(20, profile.maxElevationMeters - profile.minElevationMeters);
    const elevationMin = profile.minElevationMeters - elevationRange * 0.08;
    const elevationMax = profile.maxElevationMeters + elevationRange * 0.08;
    const x = meters => left + meters / profile.distanceMeters * plotWidth;
    const y = elevation => top + (elevationMax - elevation) / (elevationMax - elevationMin) * plotHeight;
    const line = profile.points.map(point =>
        `${x(point.distanceMeters).toFixed(2)},${y(point.altitudeMeters).toFixed(2)}`).join(' ');
    const gridElevations = [
        profile.minElevationMeters,
        profile.minElevationMeters + elevationRange / 2,
        profile.maxElevationMeters,
    ];
    const distanceLabels = [0, profile.distanceMeters / 2, profile.distanceMeters];
    return html`<svg class="climb-profile-svg" viewBox="0 0 ${width} ${height}" role="img"
        aria-labelledby="climb-profile-title climb-profile-description" data-climb-profile>
        <title id="climb-profile-title">Elevation profile</title>
        <desc id="climb-profile-description">${number(profile.distanceMeters / 1000, 2)} kilometres,
            from ${number(profile.startElevationMeters)} to ${number(profile.finishElevationMeters)} metres.
            The profile fill is grouped by average grade.</desc>
        ${gridElevations.map(elevation => html`<line class="climb-profile-grid"
            x1="${left}" x2="${width - right}" y1="${y(elevation)}" y2="${y(elevation)}"></line>
            <text class="climb-profile-axis" x="${left - 8}" y="${y(elevation) + 4}"
                text-anchor="end">${number(elevation, 0)}</text>`)}
        ${profile.points.slice(0, -1).map((point, index) => {
            const next = profile.points[index + 1];
            const gradePct = (next.altitudeMeters - point.altitudeMeters) /
                (next.distanceMeters - point.distanceMeters) * 100;
            const band = gradeBand(gradePct);
            return html`<polygon class="climb-profile-grade"
                fill="${band.color}" points="${x(point.distanceMeters)},${height - bottom}
                    ${x(point.distanceMeters)},${y(point.altitudeMeters)}
                    ${x(next.distanceMeters)},${y(next.altitudeMeters)}
                    ${x(next.distanceMeters)},${height - bottom}">
                <title>${number(point.distanceMeters / 1000, 2)}–${number(next.distanceMeters / 1000, 2)} km:
                    ${number(gradePct, 1)}% average grade</title>
            </polygon>`;
        })}
        <polyline class="climb-profile-line" points="${line}"></polyline>
        <circle class="climb-profile-endpoint climb-profile-endpoint--start"
            cx="${x(0)}" cy="${y(profile.startElevationMeters)}" r="4"></circle>
        <circle class="climb-profile-endpoint climb-profile-endpoint--finish"
            cx="${x(profile.distanceMeters)}" cy="${y(profile.finishElevationMeters)}" r="4"></circle>
        ${distanceLabels.map((distance, index) => html`<text class="climb-profile-axis"
            x="${x(distance)}" y="${height - 10}"
            text-anchor="${index === 0 ? 'start' : index === 2 ? 'end' : 'middle'}">
            ${number(distance / 1000, index === 1 ? 1 : 0)} km</text>`)}
    </svg>`;
};

const climbProfilePanel = profile => html`<section class="panel climb-detail-profile"
    aria-labelledby="climb-profile-heading">
    <div class="climb-detail-panel-head">
        <div><p class="eyebrow">Gradient at a glance</p>
            <h3 id="climb-profile-heading">Elevation profile</h3></div>
        <span class="climb-detail-elevation">${profile
            ? `${number(profile.startElevationMeters)} → ${number(profile.finishElevationMeters)} m`
            : 'Altitude unavailable'}</span>
    </div>
    ${profile ? html`${profileSvg(profile)}
        <ul class="climb-grade-legend" aria-label="Average grade bands">
            ${CLIMB_GRADE_BANDS.map(band => html`<li><i style="background:${band.color}"></i>${band.label}</li>`)}
        </ul>`
        : html`<p class="muted climb-detail-profile-empty">Altitude data is unavailable for this climb.
            Record or import a route with elevation to show its profile.</p>`}
</section>`;

const climbMetric = (label, value, unit, explanation) => html`<div class="stat climb-detail-metric"
    tabindex="0" data-tooltip="${explanation}" aria-label="${label}: ${value}${unit ? ` ${unit}` : ''}. ${explanation}">
    <span>${label}</span><strong>${value}${unit ? html`<small>${unit}</small>` : ''}</strong>
</div>`;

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
    const {segment, metrics, efforts, best, count, gainMeters, last} = row;
    const profile = climbProfile(segment);
    const categoryMarker = CLIMB_CATEGORY_MARKERS[segment.climbCategory ?? 'unclassified'] ??
        CLIMB_CATEGORY_MARKERS.unclassified;
    const confidence = confidenceName(segment.climbConfidence);
    return html`<section class="climbs-page climb-detail">
        <p>${link('climbs', '← All climbs', 'overview-text-link')}</p>
        <div class="panel climb-detail-hero">
            <div class="climb-detail-heading">
                <div>
                    <p class="eyebrow">Your recorded ascent</p>
                    <h2>${segment.name}</h2>
                    <p class="muted">${last ? `Last climbed ${last}` : confidence}</p>
                </div>
                <div class="climb-detail-badges">
                    <span class="climb-category-badge" style="--climb-marker:${categoryMarker.color}">
                        ${categoryName(segment)}</span>
                    <span class="climb-detail-status" tabindex="0"
                        data-tooltip="${confidence === 'Automatic' ?
                            'This climb has been confirmed by repeated route evidence.' :
                            confidence === 'Suggested' ?
                                'This climb has supporting route evidence but has not been confirmed.' :
                                confidence === 'Seen once' ?
                                    'This climb is provisional and was detected in one recorded ride.' :
                                    'There is not enough evidence to confirm this climb yet.'}">
                        ${confidence}</span>
                </div>
            </div>
            <div class="stats climb-detail-metrics">
                ${climbMetric('Distance', number(metrics.distanceMeters / 1000, 2), 'km',
                    'Distance follows the stored climb route geometry.')}
                ${climbMetric('Elevation gain', gainMeters == null ? '--' : number(gainMeters), 'm',
                    'The sum of every positive elevation change on the climb.')}
                ${climbMetric('Average grade', metrics.averageGradientPct == null ? '--' :
                    number(metrics.averageGradientPct, 1), '%',
                    'Net elevation gain divided by climb distance.')}
                ${climbMetric('Maximum grade', metrics.maxGradientPct == null ? '--' :
                    number(metrics.maxGradientPct, 1), '%',
                    'The steepest grade between adjacent stored route points.')}
                ${climbMetric('Elevation range', profile
                    ? `${number(profile.minElevationMeters)}–${number(profile.maxElevationMeters)}` : '--', 'm',
                    'The lowest and highest stored altitudes on this climb.')}
                ${climbMetric('Times climbed', number(count), '',
                    'Unique recorded rides found through discovery evidence and matched efforts.')}
                ${climbMetric('Best time', best ? time(best.duration) : '--', '',
                    'The fastest fully matched recorded effort.')}
            </div>
        </div>
        <div class="climb-detail-visuals">
            ${climbProfilePanel(profile)}
            <div class="panel climb-detail-route-panel">${routeSketch(segment, maps)}</div>
        </div>
        ${segment.europeanClimb ? europeanDetailPanel(segment.europeanClimb) : ''}
        <div class="panel climb-detail-efforts">
            <div class="climb-detail-panel-head">
                <div><p class="eyebrow">Your history</p><h3>Efforts (${number(efforts?.length)})</h3></div>
                ${best ? html`<span class="climb-detail-best">Best ${time(best.duration)}</span>` : ''}
            </div>
            ${efforts == null ? html`<p class="muted" role="status">Effort history is being calculated from your recorded rides…</p>`
                : efforts.length ? html`<div class="table-scroll"><table class="segments-table">
                <thead><tr><th>Rank</th><th>Date</th><th>Time</th><th>Average power</th></tr></thead>
                <tbody>${efforts.map((effort, index) => html`<tr class="${index === 0 ? 'climb-effort-best' : ''}">
                    <td><span class="climb-effort-rank">${index + 1}</span>${index === 0
                        ? html`<span class="climb-effort-best-label">Best</span>` : ''}</td>
                    <td>${effort.day ?? '--'}</td><td>${time(effort.duration)}</td>
                    <td>${effort.averagePower == null ? '--' : `${number(effort.averagePower)} W`}</td>
                </tr>`)}</tbody>
            </table></div>` : count > 0
                ? html`<p class="muted">${number(count)} recorded
                    ${count === 1 ? 'ride established' : 'rides established'} this climb, but no
                    timed effort could be matched yet.</p>`
                : html`<p class="muted">No matched ride covers this climb yet.</p>`}
            <p class="muted">Elevation data: ${segment.altitudeSource === 'dem-altitude'
                ? 'Copernicus DEM GLO-90 via Open-Meteo' : 'recorded provider/GPS altitude'}.</p>
        </div>
    </section>`;
}

let fillToken = 0;

/**
 * Render the climbs overview or, when selectedId is set, one climb's detail. Discovery evidence
 * provides known ride IDs; the persisted effort ledger supplies optional timing details. No route
 * is decoded here. When the ledger is behind, one background refresh runs and the page repaints
 * when it changed. Unknown timing remains unavailable, and rapid navigation drops stale fills.
 */
export async function fillClimbs(container, data, {
    selectedId = '', maps = null, filters = initialClimbFilters(),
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
                void fillClimbs(container, data, {selectedId, maps, filters});
            }
        };
        const refresh = () => {
            void refreshSegmentEfforts({
                isCurrent: () => token === fillToken && container.isConnected,
            }).then(changed => { if(changed) repaint(); })
                .catch(() => {}); // Existing evidence stays visible; the next visit retries.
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
        setHTML(container, renderClimbsPage(rows, {maps, filters}));
        if(maps?.interactive) initClimbMaps(container);
        refresh();
    } catch(error) {
        if(token !== fillToken || !container.isConnected) return;
        setHTML(container, html`<p role="alert">Climbs could not be loaded. ${error?.message ?? 'Reload to retry.'}</p>`);
    }
}
