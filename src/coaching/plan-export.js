/**
 * Browser-local exports for a Coach plan. The three output formats share one canonical row model
 * so the calendar, spreadsheet and printable plan cannot disagree about dates or session targets.
 */

import { RUN_TITLES, describeRunPaces } from './running.js';
import { FAMILIES } from './workouts.js';
import { distanceKmOfWorkout } from './planner.js';
import { html } from '../html.js';

const STATUS = {
    scheduled: 'Planned', completed: 'Done', substituted: 'Done (substitute)',
    missed: 'Missed', failed: 'Not completed',
};
const ONE_DAY = 86400000;
const dateOnly = value => String(value || '').replaceAll('-', '');
const nextDate = value => new Date(Date.parse(`${value}T00:00:00Z`) + ONE_DAY)
    .toISOString().slice(0, 10);
const round = (value, digits = 1) => Number.isFinite(value) ? Number(value.toFixed(digits)) : '';
const familyName = (workout, running) => running
    ? RUN_TITLES[workout.family] || workout.title
    : workout.libraryName || FAMILIES[workout.family]?.title || workout.title || 'Training session';
const phaseFor = (plan, date) => plan.phases?.find(phase =>
    phase.startDate <= date && date <= phase.endDate)?.type || '';
const weekFor = (plan, date) => {
    const index = plan.weeks?.findIndex(week =>
        week.startDate <= date && date <= week.endDate);
    return Number.isInteger(index) && index >= 0 ? index + 1 : '';
};

function cyclingGuidance(workout) {
    const effort = FAMILIES[workout.family]?.hard ? 'Hard effort' : 'Easy effort';
    return workout.expectedRpe ? `${effort}; RPE ${workout.expectedRpe}/10` : effort;
}

function runningGuidance(workout, profile) {
    const paces = describeRunPaces(workout.steps || [], profile?.thresholdPace, profile?.unitSystem);
    if(paces) return paces;
    const fractions = [...new Set((workout.steps || []).map(step => step.power)
        .filter(Number.isFinite).sort((a, b) => b - a))]
        .map(value => `${Math.round(value * 100)}% of threshold speed`);
    return fractions.join(', ') || 'Effort guidance';
}

function thresholdPaceSource(profile) {
    if(!(profile?.thresholdPace > 0)) return '';
    const origin = profile.thresholdPaceSource === 'race-estimate' ? 'race estimate'
        : profile.thresholdPaceSource === 'history-estimate' ? 'history estimate'
        : profile.thresholdPaceSource === 'declared' ? 'declared' : 'saved';
    const pace = formatThresholdPace(profile);
    return `${origin} ${pace}${profile.thresholdPaceDate ? `; reference ${profile.thresholdPaceDate}` : ''}`;
}

function formatThresholdPace(profile) {
    return describeRunPaces([{power: 1}], profile?.thresholdPace, profile?.unitSystem)
        .replace(/^threshold\s+/, '');
}

/**
 * Resolve a stable, local-date row for every session in a Coach plan.
 */
export function planExportRows(plan, profile = {}) {
    if(!plan?.workouts || !Array.isArray(plan.workouts)) return [];
    return [...plan.workouts].sort((a, b) => a.date.localeCompare(b.date)).map(workout => {
        const running = workout.sport === 'running' || profile.sport === 'running';
        const distanceKm = running ? distanceKmOfWorkout(workout, profile.thresholdPace) : null;
        return {
            date: workout.date,
            week: weekFor(plan, workout.date),
            phase: phaseFor(plan, workout.date),
            sport: running ? 'Running' : 'Cycling',
            session: familyName(workout, running),
            status: STATUS[workout.status] || workout.status || '',
            durationMinutes: round(workout.duration / 60, 1),
            distance: running && distanceKm != null
                ? round(profile.unitSystem === 'imperial' ? distanceKm / 1.609344 : distanceKm, 2)
                : '',
            distanceUnit: profile.unitSystem === 'imperial' ? 'mi' : 'km',
            target: running ? runningGuidance(workout, profile) : cyclingGuidance(workout),
            sourceThresholdPace: running ? thresholdPaceSource(profile) : '',
        };
    });
}

/** Prevent spreadsheet programs from evaluating user-controlled values as formulae. */
function csvValue(value) {
    let text = String(value ?? '');
    if(/^\s*[=+\-@]/.test(text)) text = `'${text}`;
    return `"${text.replaceAll('"', '""')}"`;
}

/** Produce a UTF-8-compatible CSV table without sending any plan data off-device. */
export function planCsv(plan, profile = {}) {
    const rows = planExportRows(plan, profile);
    const distanceUnit = profile.unitSystem === 'imperial' ? 'mi' : 'km';
    const headers = ['Date', 'Week', 'Phase', 'Sport', 'Session', 'Status',
        'Duration (min)', `Distance (${distanceUnit})`, 'Target', 'Threshold pace source'];
    const values = rows.map(row => [
        row.date, row.week, row.phase, row.sport, row.session, row.status,
        row.durationMinutes, row.distance, row.target, row.sourceThresholdPace,
    ]);
    return `\uFEFF${[headers, ...values].map(row => row.map(csvValue).join(',')).join('\r\n')}\r\n`;
}

const escapeIcs = value => String(value ?? '')
    .replaceAll('\\', '\\\\').replaceAll('\n', '\\n').replaceAll(',', '\\,').replaceAll(';', '\\;');
const foldIcsLine = value => {
    const lines = [];
    let remaining = String(value);
    while(remaining.length > 73) {
        lines.push(remaining.slice(0, 73));
        remaining = remaining.slice(73);
    }
    lines.push(remaining);
    return lines.join('\r\n ');
};

/**
 * Produce all-day calendar events. A local date remains a date in the calendar file; inventing
 * a workout start time would silently change the plan.
 */
export function planIcs(plan, profile = {}, goal = plan?.goalDefinition) {
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
    const events = planExportRows(plan, profile).flatMap((row, index) => {
        const uid = `${plan.id || 'plan'}-${index}-${dateOnly(row.date)}@too-many-watts.local`;
        const description = [
            `${row.durationMinutes} minutes`, row.distance !== '' ? `${row.distance} ${row.distanceUnit}` : '',
            row.target, row.status,
        ].filter(Boolean).join('; ');
        return [
            'BEGIN:VEVENT',
            `UID:${escapeIcs(uid)}`,
            `DTSTAMP:${stamp}`,
            `DTSTART;VALUE=DATE:${dateOnly(row.date)}`,
            `DTEND;VALUE=DATE:${dateOnly(nextDate(row.date))}`,
            `SUMMARY:${escapeIcs(row.session)}`,
            `DESCRIPTION:${escapeIcs(description)}`,
            `X-TMW-SPORT:${escapeIcs(row.sport)}`,
            `X-TMW-STATUS:${escapeIcs(row.status)}`,
            'END:VEVENT',
        ];
    });
    const name = goal?.name || 'Too Many Watts training plan';
    return [
        'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Too Many Watts//Coach Plan//EN',
        'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${escapeIcs(name)}`,
        ...events, 'END:VCALENDAR', '',
    ].map(foldIcsLine).join('\r\n');
}

/** Build the dedicated, text-safe print view used by the browser's Save as PDF dialog. */
export function printablePlan(plan, profile = {}, goal = plan?.goalDefinition) {
    const rows = planExportRows(plan, profile);
    const unit = profile.unitSystem === 'imperial' ? 'mi' : 'km';
    return html`<section class="plan-print-document" aria-label="Printable training plan">
        <header><p>Too Many Watts Coach</p><h1>${goal?.name || 'Training plan'}</h1>
            <p>${plan.startDate} to ${plan.endDate} · ${rows.length} sessions · ${profile.sport === 'running' ? 'Running' : 'Cycling'}</p>
            ${profile.thresholdPace > 0 ? html`<p>Threshold pace: ${thresholdPaceSource(profile)}</p>` : ''}
        </header>
        <table>
            <thead><tr><th>Date</th><th>Week</th><th>Phase</th><th>Session</th><th>Status</th>
                <th>Duration</th><th>Distance (${unit})</th><th>Target</th></tr></thead>
            <tbody>${rows.map(row => html`<tr><td>${row.date}</td><td>${row.week}</td><td>${row.phase}</td>
                <td>${row.session}</td><td>${row.status}</td><td>${row.durationMinutes} min</td>
                <td>${row.distance}</td><td>${row.target}</td></tr>`)}</tbody>
        </table>
        <p>Training decision support, not medical advice. Generated locally from this browser's current Coach plan.</p>
    </section>`;
}
