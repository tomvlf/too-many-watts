import {html, setHTML} from '../html.js';
import {number, time} from '../platform/format.js';
import {link, stat} from '../platform/markup.js';
import {createSegmentEffortMatcher, segmentEfforts, segmentMetrics, sortSegmentEfforts}
    from '../analysis/segments.js';
import {getAllSegments} from '../storage/segments.js';
import {decodeActivityData, getActivityData, getAllActivityDataKeys} from '../storage/activity-data.js';
import {CLIMB_CATEGORY_MARKERS, initClimbMaps, initInteractiveMaps} from './interactive-map.js';
import {CLIMB_CATEGORIES} from '../analysis/climbs.js';
import {projectRoutes, routePath, sampleRoute} from '../platform/activities.js';

const CATEGORY_ORDER = ['hc', 'cat-1', 'cat-2', 'cat-3', 'cat-4',
    'mountain-pass', 'standard-climb', 'short-hill', 'unclassified'];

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

export function climbRows(segments, activities) {
    return (Array.isArray(segments) ? segments : [])
        .filter(segment => segment.classification === 'climb')
        .map(segment => {
            const metrics = segmentMetrics(segment);
            const efforts = segmentEfforts(segment, Array.isArray(activities) ? activities : []);
            return {
                segment, metrics, efforts, count: efforts.length,
                best: efforts[0] ?? null, gainMeters: positiveGain(segment),
                last: efforts.reduce((day, effort) => !day || effort.day > day ? effort.day : day, null),
            };
        })
        .sort((a, b) => Number(Boolean(b.segment.europeanClimb)) -
                Number(Boolean(a.segment.europeanClimb)) ||
            CATEGORY_ORDER.indexOf(a.segment.climbCategory ?? 'unclassified') -
                CATEGORY_ORDER.indexOf(b.segment.climbCategory ?? 'unclassified') ||
            b.metrics.distanceMeters - a.metrics.distanceMeters);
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
    <td><span class="climb-category-badge">${categoryName(row.segment)}</span></td>
    <td>${number(row.metrics.distanceMeters / 1000, 2)} km</td>
    <td>${row.gainMeters == null ? '--' : `${number(row.gainMeters)} m`}</td>
    <td>${row.metrics.averageGradientPct == null ? '--' : `${number(row.metrics.averageGradientPct, 1)}%`}</td>
    <td data-cell="climb-count">${number(row.count)}</td>
    <td data-cell="climb-best">${row.best ? time(row.best.duration) : '--'}</td>
</tr>`;

export function renderClimbsPage(rows, {
    maps = null, discovery = {},
} = {}) {
    const climbs = (Array.isArray(rows) ? rows : []).filter(Boolean);
    const mapPayload = {
        climbs: climbs.filter(row => row.segment.latlngs?.length)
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
        ${climbs.length ? html`
            <div class="panel climbs-map-panel">
                <div class="climbs-map-head"><h3>Climb map</h3><p class="muted">Marker labels match the linked list.</p></div>
                ${maps?.interactive
                    ? html`<div class="climbs-map" data-climb-map="${JSON.stringify(mapPayload)}"></div>`
                    : html`<div class="climbs-map climbs-map--static">${climbMapSvg(climbs)}
                        <p class="muted">Enable Interactive maps in Settings to add street tiles.</p></div>`}
                ${markerLegend(climbs)}
            </div>
            <div class="panel table-scroll">
                <table class="segments-table climbs-table">
                    <thead><tr><th>Climb</th><th>Category</th><th>Distance</th><th>Gain</th><th>Grade</th><th>Times climbed</th><th>Best time</th></tr></thead>
                    <tbody>${climbs.map(climbTableRow)}</tbody>
                </table>
            </div>
            ${climbs.some(row => row.segment.europeanClimb) ? europeanAttribution() : ''}`
            : html`<div class="panel climbs-empty"><h3>No climbs found yet</h3>
                <p class="muted">Record or import an outdoor activity with GPS and altitude. A reliable 200 m ascent at 4% or more becomes a provisional climb after the first ride.</p>
                <p>${link('settings', 'Open Integrations')}</p></div>`}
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
            ${efforts.length ? html`<div class="table-scroll"><table class="segments-table">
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

const EFFORT_BATCH_SIZE = 4;
const EFFORT_CLIMB_BATCH_SIZE = 4;

async function activityRouteBatch(keys, start, activities) {
    const summaries = new Map((Array.isArray(activities) ? activities : [])
        .map(activity => [String(activity.id), activity]));
    const records = await Promise.all(keys.slice(start, start + EFFORT_BATCH_SIZE)
        .map(key => getActivityData(key)));
    return records.flatMap(record => {
        const decoded = decodeActivityData(record, {
            streams: ['time', 'watts'], includeSignature: false,
        });
        if(!decoded?.map?.latlngs) return [];
        const summary = summaries.get(String(record.id));
        return [{
            ...(summary ?? decoded),
            id: String(record.id),
            latlngs: decoded.map.latlngs,
            streamIndexes: decoded.map.indexes,
            streams: decoded.streams,
        }];
    });
}

async function climbEfforts(climb, activities, keys, {isCurrent = () => true} = {}) {
    const matcher = createSegmentEffortMatcher(climb);
    const efforts = [];
    for(let start = 0; start < keys.length; start += EFFORT_BATCH_SIZE) {
        if(!isCurrent()) break;
        efforts.push(...matcher(await activityRouteBatch(keys, start, activities)));
        await new Promise(resolve => setTimeout(resolve, 0));
    }
    return sortSegmentEfforts(efforts);
}

async function fillEffortRows(container, climbs, activities, keys, {
    isCurrent = () => true,
} = {}) {
    for(let climbStart = 0; climbStart < climbs.length && isCurrent();
        climbStart += EFFORT_CLIMB_BATCH_SIZE) {
        const states = climbs.slice(
            climbStart, climbStart + EFFORT_CLIMB_BATCH_SIZE).map(climb => ({
            climb,
            matcher: createSegmentEffortMatcher(climb),
            count: 0,
            best: null,
        }));
        for(let start = 0; start < keys.length && isCurrent(); start += EFFORT_BATCH_SIZE) {
            const routes = await activityRouteBatch(keys, start, activities);
            for(const state of states) {
                const found = state.matcher(routes);
                state.count += found.length;
                if(found.length) {
                    state.best = sortSegmentEfforts([state.best, ...found].filter(Boolean))[0];
                }
            }
            await new Promise(resolve => setTimeout(resolve, 0));
        }
        for(const state of states) {
            if(!isCurrent()) break;
            const tr = [...container.querySelectorAll('[data-climb-id]')]
                .find(element => element.dataset.climbId === String(state.climb.id));
            if(!tr) continue;
            tr.querySelector('[data-cell="climb-count"]').textContent = number(state.count);
            tr.querySelector('[data-cell="climb-best"]').textContent =
                state.best ? time(state.best.duration) : '--';
            await new Promise(resolve => setTimeout(resolve, 0));
        }
    }
}

let fillToken = 0;

export async function fillClimbs(container, data, {
    selectedId = '', maps = null, discovery = {},
} = {}) {
    if(!container) return;
    const token = ++fillToken;
    setHTML(container, html`<p class="muted" role="status">Loading climbs…</p>`);
    try {
        const [keys, segments] = await Promise.all([
            getAllActivityDataKeys(),
            getAllSegments(),
        ]);
        if(token !== fillToken || !container.isConnected) return;
        const summaries = new Map((data?.activities ?? []).map(activity =>
            [String(activity.id), activity]));
        const activitySummaries = [...summaries.values()];
        const climbs = await withEuropeanClimbs(
            (segments ?? []).filter(segment => segment.classification === 'climb'));
        if(token !== fillToken || !container.isConnected) return;
        if(selectedId) {
            const selected = climbs.find(climb => climb.id === selectedId);
            const [row] = climbRows(selected ? [selected] : [], []);
            if(row) {
                row.efforts = await climbEfforts(selected, activitySummaries, keys,
                    {isCurrent: () => token === fillToken && container.isConnected});
                row.count = row.efforts.length;
                row.best = row.efforts[0] ?? null;
            }
            if(token !== fillToken || !container.isConnected) return;
            setHTML(container, row ? renderClimbDetail(row, {maps})
                : html`<p role="alert">Climb not found. ${link('climbs', 'Back to all climbs')}</p>`);
            initInteractiveMaps(container);
            return;
        }
        const initial = climbs.map(segment => ({
            segment, metrics: segmentMetrics(segment), gainMeters: positiveGain(segment),
            efforts: [], count: 0, best: null,
        }));
        setHTML(container, renderClimbsPage(initial, {maps, discovery}));
        if(maps?.interactive) initClimbMaps(container);
        await new Promise(resolve => setTimeout(resolve, 0));
        if(token === fillToken && container.isConnected) await fillEffortRows(
            container, climbs, activitySummaries, keys,
            {isCurrent: () => token === fillToken && container.isConnected});
    } catch(error) {
        if(token !== fillToken || !container.isConnected) return;
        setHTML(container, html`<p role="alert">Climbs could not be loaded. ${error?.message ?? 'Reload to retry.'}</p>`);
    }
}
