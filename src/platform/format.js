/**
 * Shared presentation helpers for platform pages. They return text or HTML without saving data.
 * Missing measurements use visible placeholders rather than zero; text escaping keeps imported
 * names/descriptions from being interpreted as page instructions.
 */

import { addDays, localDay, weekday } from '../coaching/domain.js';
import { html, raw, escapeHTML } from '../html.js';


/**
 * Encode HTML-sensitive characters in plain text; null/undefined become empty text. This is for
 * content insertion, not a URL validator. New markup should interpolate values into `html` instead.
 */
export const escape = escapeHTML;
/**
 * Wrap already-built body HTML in an expandable section. Escape its ID/title; the platform
 * separately controls whether it is open on mobile or desktop.
 */
export const mobileDetails = (id, title, body) => html`<details class="mobile-details" data-mobile-details="${id}" open>
    <summary>${title}</summary><div class="mobile-details-body">${raw(body)}</div></details>`;
export const minutes = seconds => `${Math.round(seconds / 60)} min`;
/**
 * Format a finite number using the reader's locale and requested precision, or show -- for
 * unavailable data.
 */
export const number = (value, digits = 0) => Number.isFinite(value)
    ? value.toLocaleString(undefined, {maximumFractionDigits: digits}) : '--';
/**
 * Show nonnegative total minutes and seconds, not a clock time. Invalid input stays --:-- rather
 * than appearing as a zero-length session.
 */
export const time = seconds => {
    if(!Number.isFinite(seconds)) return '--:--';
    const value = Math.max(0, Math.floor(seconds));
    return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`;
};
/**
 * Summarize positive cadence targets as one value or a range. Mention self-selected cadence for
 * steps without a prescribed target.
 */
export function cadenceSummary(steps) {
    const targets = steps.map(step => step.cadence).filter(value => Number.isFinite(value) && value > 0);
    if(!targets.length) return 'Self-selected';
    const min = Math.min(...targets), max = Math.max(...targets);
    const range = min === max ? `${number(min)} rpm` : `${number(min)}–${number(max)} rpm`;
    return targets.length < steps.length ? `${range} / self-selected` : range;
}
/**
 * Find today in the configured athlete time zone, falling back to the browser's zone before a
 * profile exists.
 */
export const today = data => localDay(new Date().toISOString(),
    data?.profile?.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone);

/**
 * Collect cycling duration for the last seven days and completion of plan sessions due through
 * today. Future scheduled sessions do not reduce completion percentage; archived plans are
 * excluded.
 */
export function trainingSummary(data, day = today(data)) {
    const rides = (data?.activities || []).filter(a => a.sport === 'cycling' && a.day <= day);
    const week = rides.filter(a => a.day > addDays(day, -7));
    const plan = data?.plan?.status === 'archived' ? null : data?.plan;
    const due = (plan?.workouts || []).filter(w => w.date <= day);
    const completed = due.filter(w => ['completed', 'substituted'].includes(w.status));
    return {
        rides, week, seconds: week.reduce((total, a) => total + a.duration, 0),
        adherence: due.length ? completed.length / due.length : null,
        completed: completed.length, due: due.length,
        upcoming: (plan?.workouts || []).filter(w => w.status === 'scheduled' && w.date >= day),
        days: Array.from({length: 7}, (_, index) => {
            const date = addDays(day, index - 6);
            return {date, seconds: week.filter(a => a.day === date).reduce((total, a) => total + a.duration, 0)};
        }),
    };
}

/**
 * Count consecutive days with a recorded activity: the streak still alive on `day` (last activity
 * today or yesterday) and the longest run in the history. Empty or undated history stays null
 * rather than reporting a zero streak.
 */
export function activityStreaks(activities, day) {
    const days = [...new Set((Array.isArray(activities) ? activities : [])
        .map(activity => activity?.day)
        .filter(value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)))].sort();
    if(!days.length) return {current: null, longest: null, last: null};
    const runEndingAt = index => {
        let count = 1;
        while(index - count >= 0 && addDays(days[index - count], 1) === days[index - count + 1]) count++;
        return count;
    };
    const last = days[days.length - 1];
    const longest = days.reduce((best, _, index) => Math.max(best, runEndingAt(index)), 1);
    const alive = last === day || addDays(day, -1) === last;
    return {current: alive ? runEndingAt(days.length - 1) : 0, longest, last};
}

/**
 * Group dated daily loads into Monday-start weeks and return the last `count` weeks ending with
 * the current one. A week without daily entries keeps load null; a week with partially measured
 * days keeps the partial flag so charts can mark it instead of implying complete data.
 */
export function weeklyLoadChart(dailyLoad, day, count = 8) {
    if(!Array.isArray(dailyLoad) || !dailyLoad.length || !count) return [];
    const currentWeekStart = addDays(day, -((weekday(day) + 6) % 7));
    const first = addDays(currentWeekStart, -(count - 1) * 7);
    return Array.from({length: count}, (_, index) => {
        const start = addDays(first, index * 7);
        const entries = dailyLoad.filter(entry => entry.day >= start && entry.day < addDays(start, 7));
        return {
            start,
            load: entries.length
                ? entries.reduce((total, entry) => total + (Number.isFinite(entry.load) ? entry.load : 0), 0)
                : null,
            partial: entries.some(entry => entry.incomplete),
        };
    });
}

/**
 * Power-zone colours shared by the workout metric charts and the block list dots, so the
 * Garmin-style stacked charts and the structure list read as the same zones.
 */
export const zoneColor = power => {
    if(power < .54) return '#636468';
    if(power < .75) return '#328AFF';
    if(power < .87) return '#44A5AB';
    if(power < .94) return '#57C057';
    if(power < 1.05) return '#F8C73A';
    if(power < 1.20) return '#FF663A';
    return '#FE340B';
};

// Format seconds as m:ss for axis labels and hover tooltips.
const axisTime = seconds => {
    const total = Math.round(seconds);
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
};

/**
 * Build one Garmin-style metric chart: a labelled header with coloured dot, an SVG filled area
 * that follows the prescribed target over time, an average readout on the right, and time axis
 * markers along the bottom. `series` is an array of {start, duration, value, color, label}
 * segments in seconds; `formatValue` renders a single reading; `unit` is the axis unit label.
 */
function metricChart({id, label, dotColor, unit, series, formatValue, invert = false}) {
    if(!series.length) return '';
    const totalDuration = series.reduce((total, segment) => total + segment.duration, 0);
    if(totalDuration <= 0) return '';
    const values = series.map(segment => segment.value).filter(Number.isFinite);
    if(!values.length) return '';
    const max = Math.max(...values);
    const min = Math.min(...values);
    const span = max - min;
    const viewW = 1000, viewH = 160;
    // Build filled area segments: one polygon per step so each carries its own zone colour.
    const polygons = series.map(segment => {
        const x1 = segment.start / totalDuration * viewW;
        const x2 = (segment.start + segment.duration) / totalDuration * viewW;
        const y = Number.isFinite(segment.value)
            ? (span > 0 ? viewH - (segment.value - min) / span * (viewH - 20) - 10
                : viewH / 2)
            : viewH;
        const color = segment.color || dotColor;
        return {x1, x2, y, color, segment};
    });
    // Area path: top edge follows the steps, bottom edge closes at the baseline.
    const areaPoints = polygons.flatMap(p => [`${p.x1.toFixed(1)},${p.y.toFixed(1)}`, `${p.x2.toFixed(1)},${p.y.toFixed(1)}`]);
    const areaPath = `M ${areaPoints.join(' L ')} L ${viewW},${viewH} L 0,${viewH} Z`;
    // Per-segment overlays carry hover titles without one giant invisible rect.
    const overlays = polygons.map(p => {
        const midX = ((p.x1 + p.x2) / 2).toFixed(1);
        const y = p.y;
        const valueText = Number.isFinite(p.segment.value) ? formatValue(p.segment.value) : '—';
        return `<rect class="metric-chart--hover" x="${p.x1.toFixed(1)}" y="0" width="${(p.x2 - p.x1).toFixed(1)}" height="${viewH}" fill="transparent"><title>${axisTime(p.segment.start)} · ${valueText}${p.segment.label ? ` · ${p.segment.label}` : ''}</title></rect>`;
    }).join('');
    const avg = values.reduce((total, value) => total + value, 0) / values.length;
    // Time axis: 5 evenly spaced markers.
    const axisMarks = [0, .25, .5, .75, 1].map(share => ({
        x: share * viewW, label: axisTime(totalDuration * share),
    }));
    return html`<div class="metric-chart" data-metric="${id}">
        <div class="metric-chart--head">
            <span class="metric-chart--dot" style="background:${dotColor}"></span>
            <span class="metric-chart--label">${label}</span>
            <span class="metric-chart--avg">Avg: <strong>${formatValue(avg)}</strong></span>
        </div>
        <svg class="metric-chart--plot" viewBox="0 0 ${viewW} ${viewH}" preserveAspectRatio="none" aria-label="${label} over time" role="img">
            <path class="metric-chart--area" d="${areaPath}" fill="${dotColor}" fill-opacity="0.35"></path>
            <polyline class="metric-chart--line" points="${areaPoints.join(' ')}" fill="none" stroke="${dotColor}" stroke-width="2"></polyline>
            ${raw(overlays)}
        </svg>
        <div class="metric-chart--axis">${axisMarks.map(mark =>
            html`<span style="left:${mark.x / viewW * 100}%">${mark.label}</span>`)}</div>
        <span class="metric-chart--unit">${unit}</span>
    </div>`;
}

/**
 * Render Garmin-style stacked metric charts for a workout: power target (zone-coloured area),
 * plus cadence and slope charts when the workout prescribes them. Each chart shows a filled
 * area over the session timeline, an average readout, hover tooltips per segment, and a time
 * axis — matching the multi-chart layout of Garmin Connect activity pages. Returns an array of
 * HTML strings (one per available metric); empty when the workout has no timed steps.
 */
export function workoutMetricCharts(workout, ftp = 0) {
    const steps = (workout.intervals || []).flatMap(interval => interval.steps || []);
    if(!steps.length) return [];
    let cursor = 0;
    const toWatts = power => Number.isFinite(power) && ftp > 0 ? power * ftp : null;
    const powerSeries = steps.map(step => {
        const watts = toWatts(step.power);
        const segment = {
            start: cursor, duration: Number(step.duration) || 0,
            value: watts, color: Number.isFinite(step.power) ? zoneColor(step.power) : '#526276',
            label: Number.isFinite(step.power) ? `${Math.round(step.power * 100)}% FTP` : 'Free',
        };
        cursor += segment.duration;
        return segment;
    }).filter(segment => segment.duration > 0);
    const charts = [];
    if(powerSeries.some(segment => Number.isFinite(segment.value))) {
        charts.push(metricChart({
            id: 'power', label: 'Power', dotColor: '#F8C73A', unit: 'W',
            series: powerSeries, formatValue: value => `${Math.round(value)} W`,
        }));
    }
    const cadenceSeries = steps.map(step => {
        const segment = {start: 0, duration: Number(step.duration) || 0, value: Number(step.cadence) || null};
        return segment;
    });
    let cadenceCursor = 0;
    const cadenceSteps = steps.map(step => {
        const segment = {start: cadenceCursor, duration: Number(step.duration) || 0,
            value: Number.isFinite(step.cadence) && step.cadence > 0 ? step.cadence : null};
        cadenceCursor += segment.duration;
        return segment;
    }).filter(segment => segment.duration > 0);
    if(cadenceSteps.some(segment => Number.isFinite(segment.value))) {
        charts.push(metricChart({
            id: 'cadence', label: 'Cadence', dotColor: '#328AFF', unit: 'rpm',
            series: cadenceSteps, formatValue: value => `${Math.round(value)} rpm`,
        }));
    }
    let slopeCursor = 0;
    const slopeSteps = steps.map(step => {
        const segment = {start: slopeCursor, duration: Number(step.duration) || 0,
            value: Number.isFinite(step.slope) ? step.slope : null};
        slopeCursor += segment.duration;
        return segment;
    }).filter(segment => segment.duration > 0);
    if(slopeSteps.some(segment => Number.isFinite(segment.value))) {
        charts.push(metricChart({
            id: 'slope', label: 'Slope', dotColor: '#57C057', unit: '%',
            series: slopeSteps, formatValue: value => `${value.toFixed(1)}%`,
        }));
    }
    return charts;
}

/**
 * Draw a workout-intensity preview, or an elevation preview for a course without timed steps. These
 * are prescribed/course data, not a graph of measured ride power.
 */
export function profileGraph(workout) {
    const steps = (workout.intervals || []).flatMap(interval => interval.steps || []);
    if(!steps.length) {
        const source = Array.isArray(workout.pointsSimplified) && workout.pointsSimplified.length
            ? workout.pointsSimplified : Array.isArray(workout.points) ? workout.points : [];
        const points = source.filter(point => Number.isFinite(point?.x) && Number.isFinite(point?.y));
        if(points.length < 2) return html`<p class="muted">Free ride or course-based workout</p>`;
        const bounds = points.reduce((range, point) => ({
            min: Math.min(range.min, point.y), max: Math.max(range.max, point.y),
        }), {min: points[0].y, max: points[0].y});
        const count = Math.min(points.length, 128);
        const firstX = points[0].x, distance = points[points.length - 1].x - firstX;
        const coordinates = Array.from({length: count}, (_, index) => {
            const point = points[Math.round(index * (points.length - 1) / (count - 1))];
            const x = distance > 0 ? Math.max(0, Math.min(100, (point.x - firstX) / distance * 100)) :
                index * 100 / (count - 1);
            const y = bounds.max === bounds.min ? 24 : 44 - (point.y - bounds.min) / (bounds.max - bounds.min) * 36;
            return `${x.toFixed(2)},${y.toFixed(2)}`;
        }).join(' ');
        return html`<div class="course-profile" role="img" aria-label="Course elevation profile">
            <svg viewBox="0 0 100 48" preserveAspectRatio="none" aria-hidden="true">
                <polygon points="0,48 ${coordinates} 100,48"></polygon><polyline points="${coordinates}"></polyline>
            </svg></div>`;
    }
    const bars = steps.map(step => html`<span style="flex-grow:${Number(step.duration) || 1};
            height:${Math.max(8, Math.min(100, (Number(step.power) || 0) < 9
                ? (Number(step.power) || 0) * 62 : Number(step.power) / 5))}%;
            --bar:${zoneColor(Number(step.power) || 0)}"></span>`);
    return html`<div class="profile-graph" role="img" aria-label="Workout target power profile">
        ${bars}</div>`;
}
