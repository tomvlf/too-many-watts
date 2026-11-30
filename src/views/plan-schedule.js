/*
 * plan-schedule.js: renders a Coach plan's schedule: the phase timeline and the plan week by
 * week. The Coach page embeds it so goal, guidance and the full schedule live on one page.
 * Sessions are shown with their day, effort and outcome; plan text is interpolated as text.
 */

import { FAMILIES } from '../coaching/workouts.js';
import { RUN_TITLES } from '../coaching/running.js';
import { html } from '../html.js';

const PHASES = {
    assessment: ['Baseline', 'Easy sessions that show the Coach where your fitness is today.'],
    preparation: ['Preparation', 'Easing into regular, structured training.'],
    base: ['Base', 'Building endurance with mostly easy, steady training.'],
    build: ['Build', 'Adding harder sessions aimed at your goal.'],
    specific: ['Event-specific', 'Training that looks like the demands of your goal.'],
    peak: ['Peak', 'Keeping sharpness without adding more volume.'],
    taper: ['Taper', 'Less training so you arrive fresh.'],
    recovery: ['Recovery week', 'A lighter week so your body can absorb the training.'],
    event: ['Goal', 'Your goal day.'],
};
const FAMILY_LABELS = {
    endurance: 'Endurance ride', recovery: 'Recovery ride', durability: 'Long ride',
    threshold: 'Threshold intervals', aerobic: 'VO2 max intervals', sprint: 'Sprint session',
};
const STATUS = {
    scheduled: ['Planned', 'planned'], completed: ['Done', 'done'], substituted: ['Done (other ride)', 'done'],
    missed: ['Missed', 'missed'], failed: ['Not completed', 'missed'],
};
// Run plans reuse the cycling layout; only the words change.
const WORDS = {
    cycling: {session: 'ride', sessions: 'rides', act: 'Ride', prepare: 'Prepare to ride', other: 'other ride', families: FAMILY_LABELS},
    running: {session: 'run', sessions: 'runs', act: 'View', prepare: 'View run', other: 'other run', families: RUN_TITLES},
};
/**
 * Select cycling or running labels, including older plans that record the sport only on their
 * workouts.
 */
const wordsFor = plan => WORDS[plan?.sport === 'running' || plan?.workouts?.[0]?.sport === 'running' ? 'running' : 'cycling'];

// Small helpers that turn plan data into the words and marks the schedule shows: names, date
// ranges, day counts and status chips.
const phaseName = type => PHASES[type]?.[0] || String(type ?? '').replaceAll('_', ' ');
/**
 * Format a calendar-only date in UTC so the displayed day does not shift with the browser's time
 * zone.
 */
const dateLabel = (day, options = {weekday: 'short', day: 'numeric', month: 'short'}) =>
    new Date(`${day}T12:00:00Z`).toLocaleDateString(undefined, {...options, timeZone: 'UTC'});
const rangeLabel = (start, end) => `${dateLabel(start, {day: 'numeric', month: 'short'})} – ${dateLabel(end, {day: 'numeric', month: 'short'})}`;
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
const isDone = workout => ['completed', 'substituted'].includes(workout.status);
const hours = seconds => {
    const total = Math.round(seconds / 60);
    const h = Math.floor(total / 60), m = total % 60;
    return h ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`;
};
const sessionName = (workout, words = WORDS.cycling) => workout.libraryName || words.families[workout.family] || workout.title;
const sessionKind = (workout, words = WORDS.cycling) => workout.libraryName && words.families[workout.family]
    ? `${words.families[workout.family]} · ` : '';
const badge = (text, kind = '') => html`<span class="plan-chip ${kind}">${text}</span>`;
/** Keep an unknown provider/planner phase type inside a valid class token. */
const workoutPhase = type => String(type ?? '').replace(/[^a-z0-9_-]/gi, '');

/**
 * Describe a session's day, effort and outcome. An unresolved past date is shown as not yet logged
 * rather than falsely marked completed.
 */
function sessionRow(workout, day, words) {
    const [status, kind] = workout.status === 'substituted' ? [`Done (${words.other})`, 'done'] : STATUS[workout.status] || [workout.status, ''];
    const hard = FAMILIES[workout.family]?.hard;
    const isToday = workout.date === day;
    const overdue = workout.status === 'scheduled' && workout.date < day;
    return html`<li class="plan-session ${isToday ? 'today' : ''} ${isDone(workout) ? 'is-done' : ''}">
        <div class="plan-session-day"><strong>${isToday ? 'Today' : dateLabel(workout.date, {weekday: 'short'})}</strong>
            <span>${dateLabel(workout.date, {day: 'numeric', month: 'short'})}</span></div>
        <div class="plan-session-body"><strong>${sessionName(workout, words)}</strong>
            <span>${sessionKind(workout, words)}${hours(workout.duration)} · ${hard ? 'Hard effort' : 'Easy effort'}${workout.expectedRpe ? ` · RPE ${workout.expectedRpe}/10` : ''}</span>
            ${workout.libraryAdjustments?.length ? html`<span class="plan-session-note">Adjusted for you: ${workout.libraryAdjustments.join(', ')}</span>` : ''}</div>
        <div class="plan-session-status">${overdue ? badge('Not yet logged', 'missed') : workout.status !== 'scheduled' ? badge(status, kind) : ''}${hard ? badge('Key session', 'hard') : ''}</div>
        <a class="button ${isToday && workout.status === 'scheduled' ? '' : 'secondary'}" href="#/workout/${encodeURIComponent(workout.id)}"
            aria-label="${isToday ? words.act : 'View'} ${sessionName(workout, words)} on ${dateLabel(workout.date)}">${isToday && workout.status === 'scheduled' ? words.act : 'View'}</a>
    </li>`;
}

/**
 * Group a week's sessions and totals in an expandable section, highlighting the current week and
 * counting completed/substituted sessions.
 */
function weekBlock(week, index, workouts, day, open, words) {
    const planned = workouts.reduce((total, w) => total + w.duration, 0);
    const done = workouts.filter(isDone).length;
    const current = week.startDate <= day && week.endDate >= day;
    const past = week.endDate < day;
    const summary = workouts.length
        ? `${workouts.length} ${workouts.length === 1 ? words.session : words.sessions} · ${hours(planned)}${past || current ? ` · ${done}/${workouts.length} done` : ''}`
        : 'Rest week';
    return html`<details class="plan-week ${current ? 'current' : ''}" ${open ? 'open' : ''}>
        <summary><span class="plan-week-title"><strong>${current ? 'This week' : `Week ${index + 1}`}</strong>
            <span>${rangeLabel(week.startDate, week.endDate)}</span></span>
            ${badge(phaseName(week.phaseType), `phase-${workoutPhase(week.phaseType)}`)}
            <span class="plan-week-summary">${summary}</span></summary>
        ${workouts.length ? html`<ul class="plan-sessions">${workouts.map(w => sessionRow(w, day, words))}</ul>`
            : html`<p class="muted">No ${words.sessions} planned this week.</p>`}
        ${PHASES[week.phaseType] ? html`<p class="muted plan-week-note">${PHASES[week.phaseType][1]}</p>` : ''}
    </details>`;
}

/**
 * Draw phase lengths proportionally across the plan, position today's marker and include a text
 * legend so colours are not the only explanation.
 */
function timeline(plan, day) {
    const total = Math.max(1, daysBetween(plan.startDate, plan.endDate) + 1);
    const position = Math.min(100, Math.max(0, daysBetween(plan.startDate, day) / total * 100));
    const types = [...new Set(plan.phases.map(p => p.type))];
    return html`<div class="plan-timeline" role="img" aria-label="Plan phases from ${dateLabel(plan.startDate)} to ${dateLabel(plan.endDate)}">
            ${plan.phases.map(phase => html`<span class="phase-${workoutPhase(phase.type)} ${phase.startDate <= day && phase.endDate >= day ? 'current' : ''}"
                style="flex-grow:${daysBetween(phase.startDate, phase.endDate) + 1}" title="${phaseName(phase.type)}: ${rangeLabel(phase.startDate, phase.endDate)}"></span>`)}
            <i class="plan-now" style="left:${position.toFixed(1)}%"></i>
        </div>
        <div class="plan-timeline-dates"><span>${dateLabel(plan.startDate)}</span><span>${dateLabel(plan.endDate)}</span></div>
        <ul class="plan-legend">${types.map(type => html`<li><i class="phase-${workoutPhase(type)}"></i><strong>${phaseName(type)}</strong>
            <span>${PHASES[type]?.[1] || ''}</span></li>`)}</ul>`;
}

// Same compact expandable section the platform pages use. Rebuilt here instead of importing from
// the platform layer, which owns page composition; the id keeps the platform's remembered
// mobile open/closed state working.
const compactSection = (id, title, body) => html`<details class="mobile-details" data-mobile-details="${id}" open>
    <summary>${title}</summary><div class="mobile-details-body">${body}</div></details>`;

/**
 * Renders a Coach plan's schedule for embedding in the Coach page.
 *
 * @param {object|null} plan - The active plan with `workouts`, `weeks`, `phases` and dates.
 * @param {string} day - The rider's local ISO day.
 * @returns {object} HTML fragment for the schedule sections, empty without a plan.
 */
export function renderPlanSchedule(plan, day) {
    if(!plan) return html``;
    const words = wordsFor(plan);
    const workouts = [...plan.workouts].sort((a, b) => a.date.localeCompare(b.date));
    if(!workouts.length) {
        return html`<section class="panel plan-weeks"><h2>Week by week</h2>
            <p class="muted">No sessions fit within your current availability and training-load limits.
            Review your available days and hours in the setup form, then reconfigure to recalculate the plan.</p></section>`;
    }
    const weeks = plan.weeks?.length ? plan.weeks : [{id: 'all', startDate: plan.startDate, endDate: plan.endDate}];
    /**
     * Find sessions for a week by ID, retaining older records whose missing/stale week IDs can
     * still be placed by their date.
     */
    const inWeek = week => workouts.filter(w => week.id === 'all' || w.weekId === week.id
        || (!weeks.some(x => x.id === w.weekId) && w.date >= week.startDate && w.date <= week.endDate));
    const currentIndex = weeks.findIndex(w => w.startDate <= day && w.endDate >= day);

    const past = currentIndex < 0 ? weeks.filter(w => w.endDate < day) : weeks.slice(0, currentIndex);
    const upcoming = currentIndex < 0 ? weeks.filter(w => w.startDate > day) : weeks.slice(currentIndex + 1);
    const block = (week, open = false) => weekBlock(week, weeks.indexOf(week), inWeek(week), day, open, words);

    return html`<section class="panel">${compactSection('plan-timeline', 'Plan at a glance',
        html`<h2 class="desktop-section-title">Plan at a glance</h2>${timeline(plan, day)}`)}</section>
        <section class="panel plan-weeks"><h2>Week by week</h2>
            ${currentIndex >= 0 ? block(weeks[currentIndex], true) : ''}
            ${upcoming.length ? html`<h3>Coming up</h3>${upcoming.slice(0, 4).map((w, i) => block(w, currentIndex < 0 && i === 0))}` : ''}
            ${upcoming.length > 4 ? html`<details class="plan-past"><summary>Later weeks (${upcoming.length - 4})</summary>${upcoming.slice(4).map(w => block(w))}</details>` : ''}
            ${past.length ? html`<details class="plan-past"><summary>Earlier weeks (${past.length})</summary>${past.map(w => block(w))}</details>` : ''}
        </section>`;
}
