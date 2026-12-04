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
 * Build a PMC-style fitness/fatigue/form line chart from weekly load buckets (the output of
 * weeklyLoadChart): acute = the week's own load, chronic = trailing six-week mean, form = chronic
 * minus acute. Weeks without load stay gaps in the lines; with fewer than four measured weeks
 * there is not enough history for a meaningful chart and null is returned so the caller can
 * fall back to the plain weekly bars instead of drawing a fabricated trend.
 */
export function pmcChart(weeks) {

    if(!Array.isArray(weeks) || weeks.length < 2) return null;
    const loads = weeks.map(week => Number.isFinite(week?.load) ? week.load : null);
    if(loads.filter(load => load !== null).length < 4) return null;
    const chronic = loads.map((_, index) => {

        const window = loads.slice(Math.max(0, index - 5), index + 1).filter(load => load !== null);
        return window.length >= 2 ? window.reduce((total, load) => total + load, 0) / window.length : null;
    });
    const w = 900, h = 190, padX = 16, padTop = 12, padBottom = 22;
    const max = Math.max(1, ...loads.map((load, index) => Math.max(load ?? 0, chronic[index] ?? 0)));
    const X = index => padX + index * (w - padX * 2) / (weeks.length - 1);
    const Y = value => h - padBottom - value / max * (h - padTop - padBottom);
    const segment = values => values.map((value, index) => value == null ? ''
        : `${index ? 'L' : 'M'}${X(index).toFixed(1)},${Y(value).toFixed(1)}`).filter(Boolean).join(' ');
    const label = week => new Date(`${week.start}T12:00:00`).toLocaleDateString(undefined, {day: 'numeric', month: 'short'});
    const acuteLines = loads.map((load, index) => load == null ? '' :
        `<line x1="${X(index).toFixed(1)}" y1="${(h - padBottom).toFixed(1)}" x2="${X(index).toFixed(1)}" y2="${Y(load).toFixed(1)}"
            stroke="#F8C73A" stroke-width="${weeks[index].partial ? 1.5 : 3}" stroke-opacity="${weeks[index].partial ? .45 : .9}"/>`).join('');
    const partialMarks = weeks.map((week, index) => !week.partial || loads[index] == null ? '' :
        `<circle class="partial-week" cx="${X(index).toFixed(1)}" cy="${Y(loads[index]).toFixed(1)}" r="4"
            fill="none" stroke="#F8C73A" stroke-width="1.5"><title>Partial week: ${escape(label(week))}</title></circle>`).join('');
    const weekLabels = weeks.map((week, index) =>
        `<text x="${X(index).toFixed(1)}" y="${h - 6}" font-size="10" text-anchor="middle"
            fill="currentColor" opacity=".55">${escape(label(week))}</text>`).join('');
    return html`<svg viewBox="0 0 ${w} ${h}" width="100%" height="100%" preserveAspectRatio="none"
            role="img" aria-label="Fitness, fatigue and form over the last ${weeks.length} weeks">
        ${raw(acuteLines)}
        ${raw(partialMarks)}
        <path d="${segment(chronic)}" fill="none" stroke="var(--platform-accent)" stroke-width="2.5" stroke-linejoin="round"/>
        <path d="${segment(loads)}" fill="none" stroke="#F8C73A" stroke-width="2.5" stroke-linejoin="round"/>
        <path d="${segment(loads.map((load, index) => load == null || chronic[index] == null ? null : chronic[index] - load))}"
            fill="none" stroke="#57C057" stroke-width="2" stroke-dasharray="5 4"/>
        ${raw(weekLabels)}
    </svg>`;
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
    const color = power => {
        if(power < .54) return '#636468';
        if(power < .75) return '#328AFF';
        if(power < .87) return '#44A5AB';
        if(power < .94) return '#57C057';
        if(power < 1.05) return '#F8C73A';
        if(power < 1.20) return '#FF663A';
        return '#FE340B';
    };
    const bars = steps.map(step => html`<span style="flex-grow:${Number(step.duration) || 1};
            height:${Math.max(8, Math.min(100, (Number(step.power) || 0) < 9
                ? (Number(step.power) || 0) * 62 : Number(step.power) / 5))}%;
            --bar:${color(Number(step.power) || 0)}"></span>`);
    return html`<div class="profile-graph" role="img" aria-label="Workout target power profile">
        ${bars}</div>`;
}
