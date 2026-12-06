/*
 * progress-analysis.js: assembles and renders the analysis sections on the Progress page from
 * Coach history plus the locally stored activity data (routes/signatures) and user segments.
 * Computation lives in src/analysis/* (pure); rendering in src/views/analysis.js; this module
 * only gathers inputs and places the cards. Missing data renders placeholders, never zeros.
 */

import { html, setHTML } from '../html.js';
import { sum } from '../coaching/domain.js';
import { card, link, stat } from './markup.js';
import { number, time, today } from './format.js';
import { getAllActivityData, decodeActivityData } from '../storage/activity-data.js';
import { getAllSegments } from '../storage/segments.js';
import { BEST_EFFORT_PERIODS, bestEfforts, periodSince } from '../analysis/best-efforts.js';
import { eddington } from '../analysis/eddington.js';
import { pmcSeries, projectPmc, restDays } from '../analysis/load-chart.js';
import { milestones } from '../analysis/milestones.js';
import { rollingTotals } from '../analysis/rolling.js';
import { estimateFtp, ftpHistory } from '../analysis/ftp.js';
import { yearReview } from '../analysis/rewind.js';
import { aggregateCells, heatmapView } from '../analysis/heatmap.js';
import { segmentEfforts } from '../analysis/segments.js';
import { powerCurvePeriodSelect, powerCurveSvg, powerCurveTable, pmcSvg, heatmapSvg, monthBarsSvg, ftpHistorySvg } from '../views/analysis.js';

/** Daily distance totals (metres) per local day, for the Eddington number. */
export function distancePerDay(activities) {
    const byDay = new Map();
    for(const a of Array.isArray(activities) ? activities : []) {
        if(!a?.day || !Number.isFinite(a.distance) || a.distance <= 0) continue;
        byDay.set(a.day, (byDay.get(a.day) ?? 0) + a.distance);
    }
    return [...byDay.entries()].map(([day, meters]) => ({day, meters})).sort((a, b) => a.day.localeCompare(b.day));
}

/**
 * Join Coach activities with stored routes/streams for segment efforts and the heatmap.
 * Pass {streams: [...], includeRoute: false} to decode only what the caller needs; full decode
 * of every stream of every ride is too heavy for page loads on a phone.
 */
export async function activityRoutes(decodeOptions = undefined) {
    const records = await getAllActivityData();
    return records.map(record => ({
        id: String(record.id),
        packedBytes: Number.isFinite(record.bytes) ? record.bytes : 0,
        recordStart: typeof record.start === 'string' ? record.start : '',
        signatureChecksum: record.signature?.checksum ?? '',
        ...decodeActivityData(record, decodeOptions),
    }));
}

/** Compute every analysis section's model in one pass. Pure given its inputs. */
export function progressAnalysisModel(data, state, {
    periodKey = 'allTime', records = [], segments = [], segmentRows: suppliedSegmentRows,
} = {}) {
    const activities = data?.activities || [];
    const profile = data?.profile || {};
    const day = today(data);
    const period = BEST_EFFORT_PERIODS.find(([key]) => key === periodKey) || BEST_EFFORT_PERIODS[0];
    const since = periodSince(period[2], day);
    const inPeriod = since ? activities.filter(a => a.day && a.day >= since) : activities;
    const weight = Number.isFinite(profile.weight) ? profile.weight : null;

    const eddy = eddington(distancePerDay(activities), 1000);
    const curve = bestEfforts(inPeriod, {durations: undefined, weight});
    const dailyLoad = state?.dailyLoad ?? null;
    const series = dailyLoad ? pmcSeries(dailyLoad) : [];
    const projected = series.length ? projectPmc(series, 28) : [];
    const rest28 = dailyLoad ? restDays(dailyLoad, day, 28) : null;
    const rolling = rollingTotals(activities, day, [28, 84], state?.loadSource || 'power');
    const ftpEstimate = estimateFtp(activities);
    const history = ftpHistory(activities, 12);
    const review = yearReview(activities, day.slice(0, 4));
    const cells = aggregateCells(records.map(r => r.signature).filter(Boolean));
    const heat = heatmapView(cells);
    let segmentRows = suppliedSegmentRows;
    if(segmentRows === undefined) {
        const routesById = new Map(records.map(record => [record.id, record]));
        const withRoutes = progressRowsWithRoutes(activities, routesById);
        segmentRows = segments.map(segment => {
            const efforts = segmentEfforts(segment, withRoutes);
            return {segment, efforts, best: efforts[0] ?? null};
        });
    }
    const polarisation = state?.intensityDistribution?.power?.threeZoneSeconds ?? null;
    const hrPolarisation = state?.intensityDistribution?.heartRate?.threeZoneSeconds ?? null;
    return {day, period, curve, eddy, series, projected, rest28, rolling, ftpEstimate, history,
        review, heat, cellCount: cells.size, segmentRows, polarisation, hrPolarisation,
        milestoneList: milestones(activities, {eddingtonNumber: eddy.number}),
        currentFtp: Number.isFinite(profile.ftp) ? profile.ftp : null, loadSource: state?.loadSource ?? null,
        powerDuration: Array.isArray(state?.powerDuration) ? state.powerDuration : null,
        lastSeries: series[series.length - 1] ?? null};
}

/** Render all analysis cards into the container. */
export function renderProgressAnalysis(model) {
    const m = model;
    const cards = [];

    cards.push(card('Power curve', html`${powerCurvePeriodSelect(m.period[0])}
        ${powerCurveSvg(m.curve)}
        ${powerCurveTable(m.curve)}
        ${m.powerDuration?.length ? html`<h3>Modelled from recent history</h3>
        <p class="muted">Coach targets use these observed values from the recent window; they are not necessarily maximal tests. Missing efforts show --.</p>
        <div class="table-scroll"><table><thead><tr><th>Duration</th><th>Watts</th><th>W/kg</th></tr></thead><tbody>
        ${m.powerDuration.map(effort => html`<tr><td>${time(effort.seconds)}</td><td>${effort.watts == null ? '--' : number(effort.watts)}</td><td>${effort.wKg == null ? '--' : number(effort.wKg, 2)}</td></tr>`)}</tbody></table></div>`
            : ''}
        <p class="muted">Best observed efforts in the selected period, from recorded power streams; not necessarily maximal tests. Missing efforts show --.</p>`, 'analysis-power', true));

    if(m.series.length && m.lastSeries) {
        const three = m.polarisation;
        const threeTotal = three ? sum(three) : 0;
        cards.push(card('Load and form', html`${pmcSvg(m.series, m.projected)}
            <div class="stats">
                ${stat('Form (TSB)', number(m.lastSeries.tsb, 1))}
                ${stat('AC ratio', m.lastSeries.ac == null ? '--' : number(m.lastSeries.ac, 2))}
                ${stat('Rest days (28d)', m.rest28 == null ? '--' : number(m.rest28))}
            </div>
            ${threeTotal ? html`<p class="muted">Power polarisation (recent window): easy ${number(three[0] / threeTotal * 100)}% · moderate ${number(three[1] / threeTotal * 100)}% · hard ${number(three[2] / threeTotal * 100)}%.</p>` : ''}
            <p class="muted">CTL/ATL are modelled from daily ${m.loadSource ?? 'load'}; the dashed line projects 28 days at your recent average. Not a biological measurement.</p>`,
            'analysis-load', true));
    }

    cards.push(card('Eddington number', html`<div class="stat"><span>Current E (km days)</span><strong>${m.eddy.number}</strong></div>
        ${m.eddy.next ? html`<p>Next: E${m.eddy.next.number} — ${m.eddy.next.daysNeeded} more ${m.eddy.next.daysNeeded === 1 ? 'day' : 'days'} of at least ${m.eddy.next.number} km.</p>` : html`<p class="muted">No further E reachable with the longest recorded day (${m.eddy.longest} km).</p>`}
        <p class="muted">Largest E with at least E days of at least E km ridden. Longest day: ${m.eddy.longest} km.</p>`, 'analysis-eddington', true));

    cards.push(card('Rolling totals', html`<div class="table-scroll"><table><thead><tr><th>Window</th><th>Sessions</th><th>Distance</th><th>Time</th><th>Load</th></tr></thead>
        <tbody>${m.rolling.map(r => html`<tr><td>${r.days} days</td><td>${r.count}</td>
            <td>${r.distance.value == null ? '--' : `${number(r.distance.value / 1000, 1)} km`}${r.distance.complete ? '' : ' *'}</td>
            <td>${number(r.duration.value / 3600, 1)} h</td>
            <td>${r.load.value == null ? '--' : number(r.load.value, 0)}</td></tr>`)}</tbody></table></div>
        <p class="muted">* marks a partial sum where some activities lack a measurement. Load scale: ${m.loadSource ?? '--'}.</p>`, 'analysis-rolling', true));

    cards.push(card('FTP estimate', html`<div class="stats">
            ${stat('Profile FTP', m.currentFtp == null ? '--' : number(m.currentFtp), 'W')}
            ${stat('Estimated (95% × 20 min)', m.ftpEstimate == null ? '--' : number(m.ftpEstimate.watts), 'W')}
        </div>
        ${ftpHistorySvg(m.history)}
        ${m.ftpEstimate ? html`<div class="button-row"><button type="button" class="secondary" data-action="ftp-use-estimate" data-watts="${Math.round(m.ftpEstimate.watts)}">Use estimate as FTP</button></div>` : ''}
        <p class="muted">Estimate is 95% of your best observed 20-minute power; it never changes your FTP by itself.</p>`, 'analysis-ftp', true));

    if(m.heat.rects.length) {
        cards.push(card('Route heatmap', html`${heatmapSvg(m.heat)}
            <p class="muted">${m.cellCount} route cells covered by your recorded GPS routes; darker cells were ridden more often.</p>
            <p>${link('heatmap', 'Open the full route heatmap')}</p>`, 'analysis-heatmap', true));
    }

    if(m.review && m.review.count) {
        cards.push(card(`Year ${m.review.year} in review`, html`${monthBarsSvg(m.review)}
            <div class="stats">
                ${stat('Sessions', number(m.review.count))}
                ${stat('Distance', number(m.review.distance / 1000, 0), 'km')}
                ${stat('Time', number(m.review.duration / 3600, 1), 'h')}
                ${stat('Active days', number(m.review.activeDays))}
                ${stat('Longest streak', number(m.review.longestRun), 'd')}
            </div>
            ${m.review.longestRide ? html`<p class="muted">Longest ride: ${number(m.review.longestRide.distance / 1000, 1)} km on ${m.review.longestRide.day}.</p>` : ''}`,
            'analysis-rewind', true));
    }

    cards.push(card('Segments', html`${m.segmentsUnavailable ? html`<p class="muted" role="alert">Segments could not be loaded from storage; the rest of the analysis is shown.</p>` : ''}${m.segmentRows.length ? html`<ul class="segment-list">${m.segmentRows.map(row => html`<li data-progress-segment-id="${row.segment.id}">
            <strong>${row.segment.name}</strong>
            <span class="muted" data-progress-segment-effort>${row.pending ? 'Calculating efforts…' : row.best
                ? `Best: ${time(row.best.duration)} · ${row.best.averagePower == null ? '--' : number(row.best.averagePower) + ' W'} on ${row.best.day ?? '--'}`
                : 'No recorded effort yet'}</span>
            <button type="button" class="secondary" data-action="segment-delete" data-segment-id="${row.segment.id}">Delete</button>
        </li>`)}</ul>` : html`<p class="muted">No segments yet. Open a recorded ride with a GPS route and choose "Save route as segment".</p>`}`,
        'analysis-segments', true));

    cards.push(card('Milestones', html`${m.milestoneList.length ? html`<ul class="milestone-list">${m.milestoneList.slice(0, 12).map(item => html`<li>
            <strong>${item.display}</strong> <span class="muted">${item.label}${item.date ? ` · ${item.date}` : ''}${item.comparison ? ` — that is ${item.comparison}` : ''}</span>
        </li>`)}</ul>` : html`<p class="muted">No milestones yet — record a ride to start the timeline.</p>`}`,
        'analysis-milestones', true));

    return html`<div class="dashboard-grid">${cards}</div>`;
}

let fillToken = 0;

const progressRowsWithRoutes = (activities, recordsOrById) => {
    const routesById = recordsOrById instanceof Map
        ? recordsOrById : new Map(recordsOrById.map(record => [record.id, record]));
    return activities.map(activity => ({
        ...activity,
        latlngs: routesById.get(String(activity.id))?.map?.latlngs,
        streamIndexes: routesById.get(String(activity.id))?.map?.indexes,
        streams: routesById.get(String(activity.id))?.streams ?? activity.streams,
    })).filter(activity => Array.isArray(activity.latlngs) && activity.latlngs.length >= 2);
};

export async function fillProgressSegmentRows(container, segments, activities, {
    isCurrent = () => true, onProgress = () => {},
} = {}) {
    const rows = [];
    await new Promise(resolve => setTimeout(resolve, 0));
    for(const segment of Array.isArray(segments) ? segments : []) {
        if(!isCurrent()) break;
        const efforts = segmentEfforts(segment, activities);
        const row = {segment, efforts, best: efforts[0] ?? null, pending: false};
        rows.push(row);
        const item = [...(container?.querySelectorAll('[data-progress-segment-id]') ?? [])]
            .find(element => element.dataset.progressSegmentId === String(segment.id));
        const target = item?.querySelector('[data-progress-segment-effort]');
        if(target) {
            target.textContent = row.best
                ? `Best: ${time(row.best.duration)} · ${row.best.averagePower == null ? '--' : number(row.best.averagePower) + ' W'} on ${row.best.day ?? '--'}`
                : 'No recorded effort yet';
            onProgress(row);
        }
        await new Promise(resolve => setTimeout(resolve, 0));
    }
    return rows;
}

/**
 * Load stored records + segments, compute the model and render into the container. Shows a loading
 * state immediately, renders an explicit error state on failure, and drops stale fills (a newer call
 * or a re-rendered container) so rapid period changes never paint out of order.
 */
export async function fillProgressAnalysis(container, data, state, periodKey) {
    if(!container) return;
    const token = ++fillToken;
    setHTML(container, html`<p role="status" class="muted">Loading analysis…</p>`);
    try {
        const records = await activityRoutes({streams: ['time', 'watts']});
        // A failed segment read must not sink the whole page: render the rest and flag the card.
        const segments = await getAllSegments().then(list => list ?? [], () => null);
        if(token !== fillToken || !container.isConnected) return;
        const pendingRows = (segments ?? []).map(segment =>
            ({segment, efforts: [], best: null, pending: true}));
        const model = progressAnalysisModel(data, state, {
            periodKey, records, segments: [], segmentRows: pendingRows,
        });
        model.segmentsUnavailable = segments === null;
        setHTML(container, renderProgressAnalysis(model));
        if(segments?.length) {
            const routedActivities = progressRowsWithRoutes(data?.activities || [], records);
            void fillProgressSegmentRows(container, segments, routedActivities, {
                isCurrent: () => token === fillToken && container.isConnected,
            });
        }
    } catch(error) {
        if(token !== fillToken || !container.isConnected) return;
        setHTML(container, html`<p role="alert">Analysis could not be loaded. ${error?.message || 'Reload the page to retry.'}</p>`);
    }
}
