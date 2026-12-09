/**
 * Prepares the Activities page from Coach history and locally cached FIT recordings. Merge by
 * stable ID to avoid showing one ride twice. Totals include dated activities across sports; missing
 * measurements remain visibly incomplete. Detailed charts/routes are rendered from data fetched
 * elsewhere and do not themselves contact a service. Imported activity names, descriptions and
 * provider values are interpolated as text.
 */
import { addDays, localDay, weekday } from '../coaching/domain.js';
import { renderPowerProfile } from '../views/power-profile.js';
import { activityIcon, activityTypeLabel } from '../views/activity-icon.js';
import { renderActivityDetails } from '../views/activity-details.js';
import { renderRideVerdict, trainingImpact, renderTrainingImpact } from '../views/activity-report.js';
import { number, time, mobileDetails } from './format.js';
import { card, empty, link, stat } from './markup.js';
import { html } from '../html.js';

export const loadLabels = {
    power: 'Power load',
    sessionRpe: 'Session RPE load',
    heartRate: 'Heart-rate load',
    duration: 'Training minutes',
};

/**
 * Match local summaries to history, filling only missing display fields. Separate unmatched
 * recordings into pending Coach hand-offs and cached device-only rides; keep unavailable history
 * distinct from an empty history.
 */
export function activityLists(data, localActivities, authenticated) {
    const historyAvailable = Array.isArray(data?.activities);
    const localById = new Map(localActivities.map(activity => [String(activity.id), activity]));
    const history = historyAvailable ? data.activities.map(activity => {
        const local = localById.get(String(activity.id));
        if(!local) return activity;
        const combined = {...activity};
        for(const key of ['distance', 'averagePower', 'averageHeartRate', 'ftp']) {
            if(combined[key] == null && local[key] != null) combined[key] = local[key];
        }
        return combined;
    }).sort((a, b) => b.start.localeCompare(a.start)) : [];
    const historyIds = new Set(history.map(activity => String(activity.id)));
    const deviceOnly = [...localById.values()].filter(activity => !historyIds.has(String(activity.id)));
    return {
        historyAvailable,
        history,
        localById,
        pending: deviceOnly.filter(activity => activity.pendingSync),
        cached: authenticated ? [] : deviceOnly.filter(activity => !activity.pendingSync),
    };
}

/**
 * Use a valid saved local calendar day, otherwise derive it from the activity timestamp in the
 * requested time zone. Return null for undated/unreadable records.
 */
function activityDay(activity, timeZone) {
    if(typeof activity.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(activity.day)) {
        const parsed = Date.parse(`${activity.day}T00:00:00Z`);
        if(Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === activity.day) return activity.day;
    }
    const timestamp = activity.start ?? activity.timestamp;
    if(timestamp == null || timestamp === '') return null;
    const instant = new Date(timestamp);
    return Number.isFinite(instant.getTime()) ? localDay(instant, timeZone) : null;
}

/**
 * Add known nonnegative measurements and mark whether every record supplied a value. No records is
 * a complete zero; records with no usable measurements are unknown.
 */
function total(values) {
    if(!values.length) return {value: 0, complete: true};
    const known = values.filter(value => Number.isFinite(value) && value >= 0);
    return {
        value: known.length ? known.reduce((sum, value) => sum + value, 0) : null,
        complete: known.length === values.length,
    };
}

/**
 * Calculate count, duration, distance and one chosen load scale for a group, carrying completeness
 * information with each sum.
 */
function periodTotals(activities, loadSource) {
    return {
        count: activities.length,
        duration: total(activities.map(activity => activity.duration)),
        distance: total(activities.map(activity => activity.distance)),
        load: total(activities.map(activity => loadSource === 'duration'
            ? Number.isFinite(activity.duration) ? activity.duration / 60 : null
            : activity.loadMetrics?.[loadSource]?.value)),
    };
}

/**
 * Compute Monday-to-today and month-to-today totals from all displayed dated activities. Count
 * undated records separately instead of assigning them an invented date.
 */
export function summarizeActivityPeriods(lists, {day, timeZone, loadSource = 'power'}) {
    const weekStart = addDays(day, -((weekday(day) + 6) % 7));
    const monthStart = `${day.slice(0, 7)}-01`;
    const rides = [...lists.history, ...lists.pending, ...lists.cached]
        .map(activity => ({activity, day: activityDay(activity, timeZone)}));
    const inRange = start => rides.filter(ride => ride.day && ride.day >= start && ride.day <= day)
        .map(ride => ride.activity);
    return {
        week: periodTotals(inRange(weekStart), loadSource),
        month: periodTotals(inRange(monthStart), loadSource),
        undated: rides.filter(ride => !ride.day).length,
    };
}

/** Present a duration in whole hours and minutes, for example 1h 5m. */
function durationLabel(seconds) {
    const minutes = Math.round(seconds / 60);
    const hours = Math.floor(minutes / 60);
    return hours ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
}

/** Label a partial sum as "Known ..." so it cannot be mistaken for a complete total. */
function totalMetric(label, metric, format) {
    const title = metric.complete ? label : `Known ${label[0].toLowerCase()}${label.slice(1)}`;
    return html`<div><dt>${title}</dt><dd>${metric.value == null ? '--' : format(metric.value)}</dd></div>`;
}

/** Build one week/month totals panel using already-calculated values and the selected load label. */
function periodMarkup(label, values, loadSource) {
    return html`<section class="activity-period" aria-label="${label} activity totals">
        <h3>${label}</h3>
        <dl class="activity-period-metrics">
            <div><dt>Activities</dt><dd>${values.count}</dd></div>
            ${totalMetric('Time', values.duration, durationLabel)}
            ${totalMetric('Distance', values.distance, value => `${number(value / 1000, 1)} km`)}
            ${totalMetric(loadLabels[loadSource], values.load, value => number(value, 1))}
        </dl>
    </section>`;
}

/**
 * Choose the current day and a compatible display load scale, then render totals and only current,
 * complete state estimates. Do not show zero totals when history could not be loaded.
 */
export function renderActivityOverview(data, lists, state, now = Date.now()) {
    if(!lists.historyAvailable) {
        return html`<section class="activity-overview"><p role="status" class="muted">
            Activity history is unavailable, so weekly and monthly totals cannot be calculated.</p></section>`;
    }
    const timeZone = data?.profile?.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone;
    const day = localDay(now, timeZone);
    const currentState = state?.date === day ? state : null;
    const weekStart = addDays(day, -((weekday(day) + 6) % 7));
    const monthStart = `${day.slice(0, 7)}-01`;
    const start = weekStart < monthStart ? weekStart : monthStart;
    const currentRides = [...lists.history, ...lists.pending, ...lists.cached].filter(activity => {
        const recordedDay = activityDay(activity, timeZone);
        return recordedDay && recordedDay >= start && recordedDay <= day;
    });
    const availableSource = ['power', 'sessionRpe', 'heartRate'].find(source =>
        currentRides.some(activity => Number.isFinite(activity.loadMetrics?.[source]?.value)));
    const loadSource = Object.hasOwn(loadLabels, currentState?.loadSource)
        ? currentState.loadSource : availableSource || 'power';
    const periods = summarizeActivityPeriods(lists, {day, timeZone, loadSource});
    const hasState = currentState && [currentState.chronicLoad, currentState.acuteLoad,
        currentState.formBalance, currentState.rampRate].every(Number.isFinite);
    const deviceOnly = lists.pending.length + lists.cached.length;
    return html`<section class="activity-overview" aria-label="Activity overview">
        <div class="activity-periods">
            ${periodMarkup('This week', periods.week, loadSource)}
            ${mobileDetails('activity-month', 'This month', periodMarkup('This month', periods.month, loadSource))}
        </div>
        ${hasState ? html`<div class="activity-load-state" aria-label="Current training load">
            <span>Fitness <strong>${number(currentState.chronicLoad)}</strong></span>
            <span>Fatigue <strong>${number(currentState.acuteLoad)}</strong></span>
            <span>Form <strong>${number(currentState.formBalance)}</strong></span>
            <span>Ramp <strong>${number(currentState.rampRate, 1)}</strong></span>
        </div>
        <p class="muted activity-overview-note">Modelled from coaching history using ${loadLabels[loadSource]};
            these are not direct measurements. Only cycling activities are modelled.${deviceOnly ? ' Device-only rides are not included in the model.' : ''}</p>` : ''}
        ${mobileDetails('activity-totals-notes', 'About these totals', html`<p class="muted activity-overview-note">The week starts on Monday. Totals include all dated activities${deviceOnly ? ' and device-only recordings' : ''}.
            ${periods.undated ? `${periods.undated} undated ${periods.undated === 1 ? 'activity is' : 'activities are'} excluded.` : ''}</p>`)}
    </section>`;
}

/**
 * Prefer a local power preview, then an imported preview, then available full samples. Show an
 * explicit no-profile message if none is usable.
 */
function profileMarkup(activity, local) {
    const samples = [local?.powerProfile, activity.powerProfile, activity.streams?.power]
        .find(values => Array.isArray(values) && values.filter(value => Number.isFinite(value) && value >= 0).length >= 2);
    return renderPowerProfile({
        samples: samples || [],
        ftp: activity.ftp ?? local?.ftp,
        label: activity.name || 'Activity',
    }) || html`<small class="activity-no-profile">No recorded power profile</small>`;
}

/**
 * Display a valid nonnegative measurement with units, otherwise --; a missing value is not a
 * measured zero.
 */
function measurement(value, unit, digits = 0) {
    return Number.isFinite(value) && value >= 0 ? `${number(value, digits)} ${unit}` : '--';
}

/**
 * Display the first available supported load estimate alongside reported effort, naming its scale
 * rather than adding incompatible scores.
 */
function loadAndFeedback(activity) {
    const source = ['power', 'sessionRpe', 'heartRate']
        .find(key => Number.isFinite(activity.loadMetrics?.[key]?.value));
    const values = [];
    if(source) values.push(`${loadLabels[source]} ${number(activity.loadMetrics[source].value, 1)}`);
    if(Number.isFinite(activity.rpe)) values.push(`RPE ${number(activity.rpe, 1)}`);
    return values.length ? values.join(' / ') : '--';
}

/**
 * Describe a device-only recording with its locally available measurements, preview and
 * download/delete controls.
 */
export function localActivityRow(activity, timeZone) {
    const day = activityDay(activity, timeZone);
    return html`<li class="session-row activity-local">
        <div class="activity-local-details"><span class="activity-heading">${activityIcon(activity)}<strong>${activity.name || 'Recorded ride'}</strong></span>
            <span>${day ? `${day} / ` : ''}${time(activity.duration)} / ${measurement(activity.distance == null ? null : activity.distance / 1000, 'km', 1)}</span>
            <span>${measurement(activity.averagePower, 'W')} / ${measurement(activity.averageHeartRate, 'bpm')}</span>
            ${profileMarkup(activity)}
        </div>
        <div class="button-row"><button class="secondary" data-download="${activity.id}">Download FIT</button>
        <button class="secondary" data-delete-ride="${activity.id}">Delete</button></div>
    </li>`;
}

/**
 * Describe a history entry and offer only applicable file/provider actions. A history record can
 * outlive its locally cached FIT file.
 */
function activityFileActions(activity, local, connected, deviceOnly = false) {
    const intervalsId = activity.source === 'intervals' ? activity.externalId : null;
    return local || activity.source === 'too-many-watts' || (connected && intervalsId) ? html`<div class="button-row activity-file-actions">
        ${local ? html`<button class="secondary" data-download="${activity.id}">FIT</button>` : ''}
        ${local && connected ? html`<button class="secondary" data-upload-ride="${activity.id}">Send to Intervals.icu</button>` : ''}
        ${connected && intervalsId ? html`<button class="secondary" data-load-activity="${intervalsId}" aria-expanded="false">Route &amp; data</button>` : ''}
        ${connected && intervalsId ? html`<button class="secondary" data-load-similar="${activity.id}" aria-expanded="false">Similar efforts</button>` : ''}
        ${deviceOnly || activity.source === 'too-many-watts' ? html`<button class="secondary" data-delete-ride="${activity.id}">Delete</button>` : ''}
    </div>` : '--';
}

export function historyActivityRow(activity, local, connected, profile = null) {
    const intervalsId = activity.source === 'intervals' ? activity.externalId : null;
    const actions = activityFileActions(activity, local, connected);
    return html`<tr>
        <td data-label="Activity" class="activity-title"><span class="activity-heading">${activityIcon(activity)}
            <strong>${activity.name || 'Activity'}</strong></span>
            <small>${activity.day} · ${activityTypeLabel(activity.activityType, activity.sport || 'cycling')}</small>
            ${profileMarkup(activity, local)}${renderActivityDetails(activity, profile)}
            ${connected && intervalsId ? html`<div class="activity-stream-panel" hidden></div>` : ''}
            ${connected && intervalsId ? html`<div class="activity-similar-panel" hidden></div>` : ''}</td>
        <td data-label="Duration">${time(activity.duration)}</td>
        <td data-label="Distance">${measurement(activity.distance == null ? null : activity.distance / 1000, 'km', 1)}</td>
        <td data-label="Avg power">${measurement(activity.averagePower, 'W')}</td>
        <td data-label="Avg HR">${measurement(activity.averageHeartRate, 'bpm')}</td>
        <td data-label="Load / feedback">${loadAndFeedback(activity)}</td>
        <td data-label="Source">${activity.source}<small>${activity.externalId}</small></td>
        <td data-label="File">${actions}</td>
    </tr>`;
}

/**
 * Draw a sampled preview of the available measurements. Break the line at missing values instead of
 * connecting across gaps; the full values remain available for CSV export.
 */
function renderStreamChart(label, unit, values, className) {
    if(!Array.isArray(values)) return '';
    const valid = values.filter(value => Number.isFinite(value) && value >= 0);
    if(valid.length < 2) return '';
    const width = 640, height = 150, pad = 8;
    const max = Math.max(1, valid.reduce((result, value) => Math.max(result, value), 0));
    const step = Math.max(1, Math.ceil(values.length / 600));
    const sampled = Array.from({length: Math.ceil(values.length / step)}, (_, index) => values[index * step]);
    if((values.length - 1) % step) sampled.push(values.at(-1));
    let path = '', drawing = false;
    sampled.forEach((value, index) => {
        if(!Number.isFinite(value) || value < 0) { drawing = false; return; }
        const x = pad + index / Math.max(1, sampled.length - 1) * (width - 2 * pad);
        const y = height - pad - value / max * (height - 2 * pad);
        path += `${drawing ? ' L' : ' M'}${x.toFixed(1)} ${y.toFixed(1)}`;
        drawing = true;
    });
    return html`<figure class="activity-stream-chart ${className}">
        <figcaption>${label} <span>max ${Math.round(max)} ${unit}</span></figcaption>
        <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${label} per-second values across the activity">
            <path d="${path.trim()}" vector-effect="non-scaling-stroke"></path>
        </svg><small>${values.length.toLocaleString()} full-resolution samples</small>
    </figure>`;
}

/**
 * Project one or more latlng routes into a shared SVG viewBox with an equirectangular
 * approximation around their common center. Returns one screen-point list per route, so several
 * routes (for example "Similar efforts") can be overlaid on the same sketch.
 */
export function projectRoutes(routes, width = 320, height = 140) {
    const all = routes.flat();
    const latitudes = all.map(point => point[0]);
    const longitudes = all.map(point => point[1]);
    const midLat = (Math.min(...latitudes) + Math.max(...latitudes)) / 2;
    const midLon = (Math.min(...longitudes) + Math.max(...longitudes)) / 2;
    const cosLat = Math.cos(midLat * Math.PI / 180);
    const projected = all.map(([lat, lon]) => [(lon - midLon) * cosLat, midLat - lat]);
    const minX = Math.min(...projected.map(point => point[0]));
    const maxX = Math.max(...projected.map(point => point[0]));
    const minY = Math.min(...projected.map(point => point[1]));
    const maxY = Math.max(...projected.map(point => point[1]));
    const scale = Math.min((width - 36) / Math.max(maxX - minX, 0.00001),
        (height - 16) / Math.max(maxY - minY, 0.00001));
    let offset = 0;
    return routes.map(points => {
        const screenPoints = projected.slice(offset, offset + points.length).map(([x, y]) =>
            [width / 2 + (x - (minX + maxX) / 2) * scale, height / 2 + (y - (minY + maxY) / 2) * scale]);
        offset += points.length;
        return screenPoints;
    });
}

/** Turn screen points into an SVG path string. */
export function routePath(screenPoints) {
    return screenPoints.map(([x, y], index) =>
        `${index ? 'L' : 'M'} ${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
}

/** Downsample a route to at most maxPoints, always keeping the last point. */
export function sampleRoute(points, maxPoints = 1000) {
    const stride = Math.max(1, Math.ceil(points.length / maxPoints));
    const sampled = points.filter((_, index) => index % stride === 0);
    if(sampled.at(-1) !== points.at(-1)) sampled.push(points.at(-1));
    return sampled;
}

/**
 * Draw a simplified, locally projected route outline with start/finish markers. It uses supplied
 * GPS coordinates, not a map-tile service or live location tracking. When the opt-in interactive
 * map is enabled (options.maps.interactive), render a mount point for src/views/interactive-map.js
 * instead; the SVG path is carried along so that module can fall back to it offline. The hero
 * variant renders the same data at a larger size.
 */
function renderActivityRoute(map, options, {width = 320, height = 140, markerRadius = 3} = {}) {
    const points = map?.latlngs;
    if(!Array.isArray(points) || points.length < 2) {
        return html`<p class="activity-route-empty">No route is available for this activity.</p>`;
    }
    const sampled = sampleRoute(points, width >= 900 ? 2000 : 1000);
    const [screenPoints] = projectRoutes([sampled], width, height);
    const path = routePath(screenPoints);
    const maps = options?.maps;
    if(maps?.interactive) {
        const payload = {
            points: sampled,
            tileLayerUrl: typeof maps.tileLayerUrl === 'string' ? maps.tileLayerUrl : '',
            path,
            start: screenPoints[0].map(value => Number(value.toFixed(1))),
            finish: screenPoints.at(-1).map(value => Number(value.toFixed(1))),
            width,
            height,
            pointCount: points.length,
        };
        return html`<figure class="activity-route activity-route--interactive">
            <figcaption>Activity route <span>${points.length.toLocaleString()} GPS points</span></figcaption>
            <div class="activity-route-map" aria-label="Interactive map of the recorded activity route"
                 data-interactive-map="${JSON.stringify(payload)}"></div>
        </figure>`;
    }
    return html`<figure class="activity-route">
        <figcaption>Activity route <span>${points.length.toLocaleString()} GPS points</span></figcaption>
        <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Map of the recorded activity route">
            <path d="${path}" vector-effect="non-scaling-stroke"></path>
            <circle class="activity-route-start" cx="${screenPoints[0][0].toFixed(1)}" cy="${screenPoints[0][1].toFixed(1)}" r="${markerRadius}"></circle>
            <circle class="activity-route-finish" cx="${screenPoints.at(-1)[0].toFixed(1)}" cy="${screenPoints.at(-1)[1].toFixed(1)}" r="${markerRadius}"></circle>
        </svg>
    </figure>`;
}

/** Large hero variant of the route sketch or interactive map for the activity detail page. */
export function renderActivityRouteLarge(map, options) {
    return renderActivityRoute(map, options, {width: 900, height: 420, markerRadius: 4});
}

/**
 * Combine optional route and sensor charts with the CSV action, explaining when data is unavailable
 * or a route was rejected. options.maps is the persisted maps setting; interactive maps are opt-in.
 */
export function renderActivityStreamData(data, options) {
    const streams = data?.streams || {};
    const charts = [
        renderStreamChart('Power', 'W', streams.watts, 'activity-stream-chart--power'),
        renderStreamChart('Heart rate', 'bpm', streams.heartrate, 'activity-stream-chart--heart-rate'),
        renderStreamChart('Cadence', 'rpm', streams.cadence, 'activity-stream-chart--cadence'),
    ].filter(Boolean);
    const sampleCount = Math.max(0, ...Object.values(streams).filter(Array.isArray).map(values => values.length));
    return html`<section class="activity-stream-data" aria-label="Full activity data">
        ${data?.routeError ? html`<p role="alert">${data.routeError}</p>` : renderActivityRoute(data?.map, options)}
        ${charts.length ? html`<div class="activity-stream-charts">${charts}</div>` :
            html`<p class="activity-route-empty">No power, heart-rate or cadence streams are available.</p>`}
        <p class="activity-stream-note">Full-resolution streams are loaded on demand and held only in this browser session.
            ${sampleCount.toLocaleString()} samples are available for CSV export.</p>
        <button type="button" class="secondary" data-download-activity-csv>Download full streams as CSV</button>
    </section>`;
}

/**
 * Compose the full activity list page: the just-saved ride, weekly and monthly totals, pending
 * and device-only recordings with their recovery actions, and the normalized history table.
 * The calendar's List view renders this; unavailable history stays distinct from empty history.
 */
export function renderActivityPage(data, lists, {timeZone, connected = false, state = null, lastRide = null, overview = true} = {}) {
    return html`${lastRide ? card('Ride saved', html`<div class="stats">${stat('Duration', time(lastRide.duration))}
        ${stat('Average power', number(lastRide.averagePower), 'W')}${stat('Average HR', number(lastRide.averageHeartRate), 'bpm')}</div>
        <p>Saved on this device. No account or upload is required.
        Add session feedback in Coach to inform your next session.</p>${link('dashboard', 'Add feedback', 'button secondary')}`) : ''}
        ${overview ? renderActivityOverview(data, lists, state) : ''}
        ${lists.pending.length ? card('Awaiting local coaching update', html`<p>Your recordings are safely stored on this device.</p>
            <ul class="session-list">${lists.pending.map(activity => localActivityRow(activity, timeZone))}</ul><button data-action="retry-rides">Retry synchronization</button>`) : ''}
        ${lists.cached.length ? card('Device recordings', html`<p>Earlier recordings are still available on this device.</p>
            <ul class="session-list">${lists.cached.map(activity => localActivityRow(activity, timeZone))}</ul>`) : ''}
        ${card('Activity history', !lists.historyAvailable ? html`<p role="status">Activity history is currently unavailable.</p>` :
            lists.history.length ? html`<div class="table-scroll"><table><thead><tr><th>Activity</th><th>Duration</th><th>Distance</th>
            <th>Avg power</th><th>Avg HR</th><th>Load / feedback</th><th>Source</th><th>File</th></tr></thead><tbody>${lists.history.map(activity =>
            historyActivityRow(activity, lists.localById.get(String(activity.id)), connected, data?.profile))}</tbody></table></div>` :
            empty('Your activities will appear here after you finish a workout or connect Intervals.icu.', 'settings', 'Connect an integration'), 'activity-history')}
        <p class="muted">Missing measurements are shown as --, not estimated. FIT downloads are retained locally for the most recent seven rides.</p>`;
}

/** Short scale label for the hero load stat, or null when no load estimate is available. */
const LOAD_SCALE_LABELS = {power: 'power', sessionRpe: 'RPE', heartRate: 'HR', duration: 'min'};

function heroLoad(activity) {
    const source = ['power', 'sessionRpe', 'heartRate', 'duration']
        .find(key => Number.isFinite(activity.loadMetrics?.[key]?.value));
    return source ? {value: activity.loadMetrics[source].value, label: LOAD_SCALE_LABELS[source]} : null;
}

/**
 * Compose the standalone activity page (#/activity/<id>): a map-first hero (the route sketch or,
 * for indoor rides, the power profile takes its slot), a stat grid, the heuristic verdict line,
 * the training impact card, the recorded power profile, every available metric, and the ride file
 * actions. The ride report/zones/splits panel is computed from the recorded streams and filled by
 * the shared data-load handlers, which find the panels inside the list item via closest('tr, li').
 */
export function renderActivityDetailPage(activity, local, {connected = false, profile = null, timeZone, state = null} = {}) {
    if(!activity) return '';
    const intervalsId = activity.source === 'intervals' ? activity.externalId : null;
    const day = activityDay(activity, timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone);
    const dateLabel = day
        ? new Date(`${day}T12:00:00`).toLocaleDateString(undefined,
            {weekday: 'long', month: 'long', day: 'numeric', year: 'numeric'})
        : '';
    const source = activity.source === 'intervals' ? 'Intervals.icu'
        : activity.source === 'too-many-watts' ? 'Local recording'
        : activity.source === 'strava' ? 'Strava archive' : String(activity.source || 'Recording');
    const load = heroLoad(activity);
    // Indoor rides have no route: the power profile takes the hero's map slot (chart first).
    const indoor = activity.indoor === true;
    const impact = trainingImpact(activity, day, state, {loadLabel: state ? loadLabels[state.loadSource] : null});
    return html`<article class="activity-page">
        <header class="activity-page--hero">
            <span class="activity-heading">${activityIcon(activity)}<h2>${activity.name || 'Activity'}</h2></span>
            <p class="muted">${[dateLabel, activityTypeLabel(activity.activityType, activity.sport || 'cycling'), source]
                .filter(Boolean).join(' · ')}</p>
            ${renderRideVerdict(activity)}
            <div class="activity-page--grid">
                ${indoor ? profileMarkup(activity, local)
                    : html`<div class="activity-hero-map" data-hero-map="${activity.id}">
                        <p class="muted activity-route-empty">Loading route…</p></div>`}
                <dl class="hero-stats">
                    <div class="hero-primary"><dt>Duration</dt><dd>${time(activity.duration)}</dd></div>
                    <div><dt>Distance</dt><dd>${measurement(activity.distance == null ? null : activity.distance / 1000, 'km', 1)}</dd></div>
                    <div><dt>Elevation</dt><dd>${measurement(activity.elevation, 'm')}</dd></div>
                    <div><dt>Avg power</dt><dd>${measurement(activity.averagePower, 'W')}</dd></div>
                    <div><dt>Avg HR</dt><dd>${measurement(activity.averageHeartRate, 'bpm')}</dd></div>
                    <div><dt>Load</dt><dd>${load ? html`${number(load.value, 1)} <small>${load.label}</small>` : '--'}</dd></div>
                </dl>
            </div>
            <div class="button-row">${link('calendar', 'Back to calendar', 'button secondary')}</div>
        </header>
        <ul class="activity-page--body"><li>
            <div class="activity-analysis-panel" data-analysis-panel="${activity.id}">
                <p class="muted">Loading ride report, zones and splits…</p>
            </div>
            ${renderTrainingImpact(impact)}
            ${indoor ? '' : profileMarkup(activity, local)}
            ${renderActivityDetails(activity, profile)}
            <div class="button-row activity-file-actions">
                ${local ? html`<button class="secondary" data-download="${activity.id}">Download FIT</button>` : ''}
                ${local ? html`<button class="secondary" data-download-zip="${activity.id}" title="The COROS Training Hub accepts manual imports only as ZIP files">Download ZIP (COROS)</button>` : ''}
                ${local && connected ? html`<button class="secondary" data-upload-ride="${activity.id}">Send to Intervals.icu</button>` : ''}
                ${activity.source === 'too-many-watts' ? html`<button class="secondary" data-delete-ride="${activity.id}">Delete</button>` : ''}
            </div>
            <div class="activity-stream-panel" data-stream-panel="${activity.id}">
                <p class="muted">Loading route and data…</p>
            </div>
            <div class="activity-similar-panel" data-similar-panel="${activity.id}">
                <p class="muted">Loading similar efforts…</p>
            </div>
        </li></ul>
    </article>`;
}
