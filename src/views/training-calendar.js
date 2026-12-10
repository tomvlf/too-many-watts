/**
 * Combines saved ride history, library workouts scheduled by the athlete,
 * Intervals.icu plans, and coached sessions in a week/month calendar, with a
 * List view carrying the full activity history and ride file actions. Only
 * locally scheduled entries are saved here; provider and coaching data remain
 * owned by their services. Buttons can also start a ride, download or upload a
 * FIT recording, or export a file.
 *
 * The constructor prepares state; connectedCallback reads storage and attaches
 * listeners when the custom tag joins the page; disconnectedCallback cancels them.
 * render replaces its HTML while preserving navigation position. Variable text
 * is escaped so names and imported descriptions cannot become page instructions.
 */

import { xf } from '../functions.js';
import { models } from '../models/models.js';
import { isoDate } from '../utils.js';
import { db } from '../db.js';
import { ACTIVITY_EVENTS, DB_EVENTS } from '../state/events.js';
import { coachingService, coachingData } from '../coaching/service.js';
import { toAppWorkout, exportZwo } from '../coaching/workouts.js';
import { localDay } from '../coaching/domain.js';
import { describeRunPaces } from '../coaching/running.js';
import { estimateState } from '../coaching/state.js';
import { fileHandler } from '../file.js';
import { accountStorage, accountKey } from '../storage/account.js';
import intervals from '../models/intervals.js';
import { activityLists } from '../platform/activities.js';
import { renderPowerProfile } from './power-profile.js';
import { activityTypeLabel } from './activity-icon.js';
import { renderActivityDetails } from './activity-details.js';
import { html, raw, setHTML } from '../html.js';

const storageKey = 'training-calendar';
const weekdayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const yearMetrics = {
    load: {label: 'Load', unit: 'load', limits: [50, 100, 150]},
    moving: {label: 'Moving time', unit: 'min', limits: [30, 60, 90]},
    calories: {label: 'Calories', unit: 'kcal', limits: [300, 600, 900]},
};

// Escape names and labels before placing them into calendar HTML, so text cannot become markup.
function escapeHTML(value = '') {
    return String(value).replace(/[&<>"']/g, (character) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
    })[character]);
}

// Produce a local YYYY-MM-DD calendar date; the month follows JavaScript's zero-based order.
function localDate(year, month, day) {
    return isoDate(new Date(year, month, day));
}

function monthYearLabel(date) {
    const label = date.toLocaleDateString(undefined, {month: 'long', year: 'numeric'});
    return label.charAt(0).toLocaleUpperCase() + label.slice(1);
}

// ISO week numbers use the week containing Thursday, including across New Year.
function weekNumber(date) {
    const thursday = new Date(`${date}T00:00:00Z`);
    thursday.setUTCDate(thursday.getUTCDate() + 4 - (thursday.getUTCDay() || 7));
    const yearStart = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 1));
    return Math.ceil(((thursday - yearStart) / 86400000 + 1) / 7);
}

// Draw the previous/next chevron shown inside the month and week navigation buttons.
function navigationIcon(direction) {
    const path = direction === 'previous'
        ? 'M15 18l-6-6 6-6'
        : 'M9 6l6 6-6 6';
    return `<svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20">
        <path d="${path}" fill="none" stroke="currentColor" stroke-width="2"
              stroke-linecap="round" stroke-linejoin="round"></path>
    </svg>`;
}

// Format whole minutes the way compact calendar entries show durations, e.g. 75 -> "1h 15m".
function formatMinutes(minutes) {

    return minutes >= 60
        ? `${Math.floor(minutes / 60)}h${minutes % 60 ? ` ${minutes % 60}m` : ''}`
        : `${minutes}m`;
}

// Stable identity tokens for memoizing the year heatmap: each distinct object or array gets one
// number, so re-renders caused by unrelated events (FTP, watch status, page visits) can reuse the
// cached year HTML instead of rebuilding 365 cells. Array lengths join the key because sources
// such as db.activity are mutated in place.
const identityTokens = new WeakMap();
let nextIdentityToken = 1;
function identityToken(value) {
    if(value === null || (typeof value !== 'object' && typeof value !== 'function')) return String(value);
    let token = identityTokens.get(value);
    if(token === undefined) {
        token = nextIdentityToken++;
        identityTokens.set(value, token);
    }
    return token;
}

// Read saved JSON text into lightweight date/workout-ID references.
// Accept older embedded-workout entries, but reject malformed data instead of overwriting it.
function parseEntries(value) {
    const entries = value ? JSON.parse(value) : [];
    if(!Array.isArray(entries)) {
        throw new Error('Stored training calendar data must be an array.');
    }

    return entries.map((entry) => {
        const workoutId = entry?.workoutId ?? entry?.workout?.id;
        if(!entry?.id || !/^\d{4}-\d{2}-\d{2}$/.test(entry.date) || !workoutId) {
            throw new Error('Stored training calendar entry is invalid.');
        }

        return {
            id: String(entry.id),
            date: entry.date,
            name: String(entry.name || entry.workout?.meta?.name || 'Workout'),
            workoutId: String(workoutId),
        };
    });
}

/**
 * Displays the athlete's personal calendar, imported planned workouts, and coaching events.
 *
 * This component keeps a browser-local training log and merges it with imported provider
 * workouts such as Intervals.icu so the athlete sees both their stored sessions and future
 * planned work in one place.
 */
class TrainingCalendar extends HTMLElement {
    /**
     * Creates a calendar view to hold entries, workload, and planned-workout month state.
     */
    constructor() {
        super();
        this.entries = [];
        this.workouts = [];
        this.plannedWorkouts = [];
        this.plannedByRange = new Map();
        this.intervalsConnected = null;
        this.checkingServices = false;
        this.ftp = 200;
        this.view = 'month';
        this.weekStateSource = null;
        this.weekStates = new Map();
        this.weekStateError = '';
        this.lastRide = null;
        this.activityChoiceDate = null;
        this.listPageSize = 25;
        this.listLimit = this.listPageSize;
        this.listFilters = {q: '', sport: 'all', period: 'all'};
        this.yearMetric = 'load';
        this.yearViewCache = {key: null, view: null};
    }

    /**
     * Connects the calendar to storage, event subscriptions, and the initial render.
     */
    connectedCallback() {
        this.abortController = new AbortController();
        this.signal = {signal: this.abortController.signal};
        this.selectedDate = isoDate();
        this.displayMonth = new Date();
        this.workouts = [];
        this.plannedWorkouts = [];
        this.plannedByRange = new Map();
        this.watchStatus = 'stopped';
        this.storageError = '';
        this.actionMessage = '';
        this.view = 'month';
        this.listPageSize = 25;
        this.listLimit = this.listPageSize;
        this.listFilters = {q: '', sport: 'all', period: 'all'};

        try {
            this.entries = parseEntries(accountStorage.getItem(storageKey));
        } catch(error) {
            console.error('Unable to load training calendar data:', error);
            this.entries = [];
            this.storageError = 'Calendar data could not be loaded from this browser.';
        }

        this.addEventListener('click', this.onClick.bind(this), this.signal);
        this.addEventListener('change', this.onChange.bind(this), this.signal);
        this.addEventListener('submit', this.onSubmit.bind(this), this.signal);
        window.addEventListener('storage', this.onStorage.bind(this), this.signal);
        // db.activity is the single ride-recording source; these events only trigger redraws.
        xf.sub('activity:restore', () => this.render(), this.signal);
        xf.sub('activity:add', () => this.render(), this.signal);
        xf.sub(DB_EVENTS.field('activity'), () => {
            this.lastRide = null;
            this.render();
        }, this.signal);
        xf.sub(ACTIVITY_EVENTS.saveSuccess, (ride) => {
            this.lastRide = ride;
            this.view = 'list';
            this.render();
        }, this.signal);
        xf.sub(DB_EVENTS.field('workouts'), (workouts) => {
            this.workouts = workouts;
            this.render();
        }, this.signal);
        xf.sub(DB_EVENTS.field('ftp'), (ftp) => {
            if(Number.isFinite(ftp) && ftp > 0) {
                this.ftp = ftp;
                this.render();
            }
        }, this.signal);
        xf.sub(DB_EVENTS.field('watchStatus'), (status) => {
            this.watchStatus = status;
        }, this.signal);
        xf.sub(DB_EVENTS.field('services'), (services) => {
            const wasConnected = this.intervalsConnected;
            this.intervalsConnected = Boolean(
                services?.services?.intervals ?? services?.intervals,
            );
            if(!this.intervalsConnected) {
                this.plannedByRange.clear();
                this.plannedWorkouts = [];
                this.render();
            }
            if(this.intervalsConnected && !wasConnected && !this.checkingServices) {
                this.loadPlannedMonth();
            }
        }, this.signal);
        xf.sub('action:planned', () => this.render(), this.signal);
        xf.sub('coaching:changed', () => this.render(), this.signal);
        xf.sub('action:nav', (action) => {
            if(action === 'workouts:calendar') this.loadPlannedMonth();
        }, this.signal);
        this.render();
    }

    disconnectedCallback() {
        this._listObserver?.disconnect();
        this.abortController.abort();
    }

    /**
     * Reads the persisted calendar entries from browser storage.
     *
     * @returns {Array<object>|null} Stored entries or null when the browser data is invalid or cannot be read.
     */
    getStoredEntries() {
        try {
            return parseEntries(accountStorage.getItem(storageKey));
        } catch(error) {
            console.error('Unable to read training calendar data:', error);
            this.storageError = 'Calendar data could not be loaded from this browser.';
            this.render();
            return null;
        }
    }

    /**
     * Saves calendar changes in this browser under the current account.
     *
     * @param {Array<object>} entries - Calendar event list for the athlete's account.
     * @returns {boolean} True when the calendar persisted successfully.
     */
    save(entries) {
        try {
            accountStorage.setItem(storageKey, JSON.stringify(entries));
            this.entries = entries;
            this.storageError = '';
            return true;
        } catch(error) {
            console.error('Unable to save training calendar data:', error);
            this.storageError = 'Calendar changes could not be saved in this browser.';
            return false;
        }
    }

    // Reflect another tab's changes only for this account's calendar (or a storage clear).
    onStorage(event) {
        if(event.key !== accountKey(storageKey) && event.key !== null) return;
        if(event.storageArea && event.storageArea !== window.localStorage) return;

        try {
            this.entries = parseEntries(event.newValue);
            this.storageError = '';
        } catch(error) {
            console.error('Unable to load updated training calendar data:', error);
            this.storageError = 'Calendar data could not be loaded from this browser.';
        }
        this.render();
    }

    // Include every displayed day, including adjacent-month cells in a full calendar week.
    plannedRange() {
        if(this.view === 'year') {
            const year = this.displayMonth.getFullYear();
            return {oldest: `${year}-01-01`, newest: `${year}-12-31`};
        }
        const dates = this.view === 'week' ? this.weekDates() : this.monthDates();
        return {oldest: dates[0], newest: dates[dates.length - 1]};
    }

    // Keep view navigation outside the view-specific content so its position stays stable.
    renderViewSwitcher() {
        const views = [['list', 'Activities'], ['week', 'Week'], ['month', 'Month'], ['year', 'Year']];
        return `<div class="training-calendar--view-switcher" role="group" aria-label="Calendar view">
            ${views.map(([action, label]) => `<button type="button" data-action="${action}"
                aria-pressed="${this.view === action}">${label}</button>`).join('')}
        </div>`;
    }

    // Marker shapes distinguish status even without color; sport names are written out.
    renderLegend() {
        if(this.view !== 'month') return '';
        return `<div class="training-calendar--legend" aria-label="Calendar legend">
            <span><i class="legend-swatch plan" aria-hidden="true"></i>Plan</span>
            <span><i class="legend-swatch record" aria-hidden="true"></i>Recording</span>
            <span><i class="legend-swatch missed" aria-hidden="true"></i>Missed plan</span>
            <span><i class="legend-swatch intervals" aria-hidden="true"></i>Intervals.icu</span>
        </div>`;
    }

    // Period navigation uses the same slots in each view; Activities needs only its heading.
    renderViewHeader(heading, nav) {
        return `
            <div class="training-calendar--week-nav">
                    ${nav ? `<button type="button" data-action="${nav.previous}" aria-label="${nav.previousLabel}">
                        ${navigationIcon('previous')}
                    </button>` : ''}
                    <h2 class="training-calendar--range" aria-live="polite">${escapeHTML(heading)}</h2>
                    ${nav ? `<button type="button" data-action="${nav.next}" aria-label="${nav.nextLabel}">
                        ${navigationIcon('next')}
                    </button>
                    <button type="button" data-action="${nav.today}">Today</button>` : ''}
            </div>`;
    }

    // Session totals for the inspected period, plus the marker legend in the month view.
    // Rendered after the view switcher so the varying summary never moves the command bar.
    renderViewSummary(summary) {
        if(!summary || this.view === 'year') return '';
        return `<header class="training-calendar--header">
                <div class="training-calendar--period-summary" aria-label="${summary.total} calendar sessions">
                    <span><strong>${summary.total}</strong> sessions</span>
                    <span><strong>${summary.planned}</strong> planned</span>
                    <span><strong>${summary.completed}</strong> completed</span>
                </div>
                ${this.renderLegend()}
            </header>`;
    }

    // Seven day buttons for the selected week, shared by the Week, Month and Year views.
    renderDayStrip() {
        return `<div class="training-calendar--day-strip" role="group" aria-label="Choose a date">
            ${this.weekDates().map(date => {
                const day = new Date(`${date}T12:00:00`);
                const label = day.toLocaleDateString(undefined, {
                    weekday: 'long', month: 'long', day: 'numeric',
                });
                return `<button type="button" class="day-strip--day" data-date="${date}"
                    aria-pressed="${date === this.selectedDate}"
                    aria-label="Inspect ${escapeHTML(label)}">
                    ${day.toLocaleDateString(undefined, {weekday: 'short'})}
                    <strong>${day.getDate()}</strong>
                </button>`;
            }).join('')}
        </div>`;
    }

    // Sport shown inside a marker: running sessions get the runner, everything else the bike.
    entrySport(entry) {
        if(entry.source === 'activity') return entry.activity?.sport === 'running' ? 'running' : 'cycling';
        if(entry.coaching?.sport === 'running') return 'running';
        return entry.workout?.meta?.sportType === 'run' ? 'running' : 'cycling';
    }

    // Event state for marker styling: solid recording, hatched missed plan, dashed plan.
    entryState(entry) {
        if(entry.source === 'activity') return 'record';
        return entry.coaching?.status === 'missed' ? 'missed' : 'plan';
    }

    entrySourceLabel(entry) {
        return entry.source === 'activity' ? this.activityLabel(entry.activity)
            : entry.source === 'coaching' ? 'Coach'
                : entry.source === 'planned' ? 'Intervals.icu' : 'Planned';
    }

    // Readable sport labels replace miniature icons. Cells show at most three event
    // chips and a "+N more" overflow so a busy day cannot stretch its cell.
    renderEventMarkers(entries) {
        if(!entries.length) return '';
        const visible = entries.slice(0, 3);
        const overflow = entries.length - visible.length;
        const chip = entry => {
            const state = this.entryState(entry);
            const sport = this.entrySport(entry);
            const title = `${entry.name || 'Workout'} — ${sport === 'running' ? 'Run' : 'Ride'}, ${this.entrySourceLabel(entry)}`;
            return `<span class="calendar-marker ${state}${entry.source === 'planned' ? ' intervals' : ''}"
                    data-kind="${state === 'record' ? 'record' : 'plan'}" data-sport="${sport}"
                    title="${escapeHTML(title)}"><i class="calendar-marker--dot" aria-hidden="true"></i><span class="calendar-marker--sport">${sport === 'running' ? 'Run' : 'Ride'}</span><span class="calendar-marker--name">${escapeHTML(entry.name || 'Workout')}</span></span>`;
        };
        return `<span class="calendar-markers" aria-hidden="true">${visible.map(chip).join('')}${overflow > 0
            ? `<span class="calendar-marker calendar-more">+${overflow} more</span>` : ''}</span>`;
    }

    // Compact ledger/list entry: status glyph, name, and duration with sport and source.
    renderCompactEntry(entry) {
        const state = this.entryState(entry);
        const sport = this.entrySport(entry);
        const minutes = entry.source === 'activity'
            ? Math.round((entry.activity.duration || 0) / 60)
            : Math.round((entry.workout?.meta?.duration || 0) / 60);
        const statusText = state === 'record' ? 'Recorded' : state === 'missed' ? 'Missed plan' : 'Planned';
        return `<span class="entry-compact" data-kind="${state === 'record' ? 'record' : 'plan'}">
            <span class="entry-status ${state}">${statusText}</span>
            <span class="event-name">${escapeHTML(entry.name || 'Workout')}</span>
            <span class="event-meta">${formatMinutes(minutes)} · ${sport === 'running' ? 'Run' : 'Ride'} · ${escapeHTML(this.entrySourceLabel(entry))}</span>
        </span>`;
    }

    /**
     * Loads planned workouts for the visible week or month from the Intervals integration.
     * Cache by date range. A late result may fill the cache, but must not replace the
     * visible workouts after the athlete has navigated to a different range.
     *
     * @returns {Promise<void>} Resolves after the visible range cache is updated or the request fails.
     */
    async loadPlannedMonth() {
        if(this.view === 'list') return;
        const range = this.plannedRange();
        const rangeKey = `${range.oldest}:${range.newest}`;
        if(this.plannedByRange.has(rangeKey)) {
            this.plannedWorkouts = this.plannedByRange.get(rangeKey);
            this.render();
            return;
        }

        try {
            if(this.intervalsConnected === null) {
                this.checkingServices = true;
                try {
                    const status = {intervals: intervals.status().connected};
                    this.intervalsConnected = Boolean(
                        status?.services?.intervals ?? status?.intervals,
                    );
                } finally {
                    this.checkingServices = false;
                }
            }
            if(!this.intervalsConnected || this.signal.signal.aborted) return;

            const workouts = await models.planned.getIntervals(range.oldest, range.newest);
            if(this.signal.signal.aborted) return;

            this.plannedByRange.set(rangeKey, workouts);
            const currentRange = this.plannedRange();
            if(`${currentRange.oldest}:${currentRange.newest}` === rangeKey) {
                this.plannedWorkouts = workouts;
                this.render();
            }
        } catch(error) {
            console.error('Unable to load planned calendar workouts:', error);
            this.actionMessage = 'Planned workouts could not be loaded.';
            this.render();
        }
    }

    // Merge provider results from the shared list and range cache, deduplicating by date/ID.
    plannedEntries() {
        const workouts = [
            ...models.planned.list(),
            ...this.plannedWorkouts,
        ];
        const seen = new Set();

        return workouts
            .filter((workout) => workout.meta?.startDateLocal)
            .map((workout) => ({
                date: String(workout.meta.startDateLocal).slice(0, 10),
                name: workout.meta.name || 'Planned workout',
                workout,
                source: 'planned',
            }))
            .filter((entry) => {
                const id = entry.workout.intervals_id || entry.workout.id;
                const key = `${entry.date}:${id}`;
                if(seen.has(key)) return false;
                seen.add(key);
                return true;
            });
    }

    // Adapt coached sessions for the calendar; hide completed plans already represented
    // by their matching recorded activity, and omit archived plans.
    coachingEntries() {
        try {
            const plan = coachingData()?.plan;
            const activities = coachingData()?.activities || [];
            return (plan && plan.status !== 'archived' ? plan.workouts : [])
                .filter(workout => !(workout.status === 'completed' &&
                    activities.some(activity => activity.id === workout.matchedActivity)))
                .map(workout => ({
                id: workout.id, date: workout.date, name: workout.title,
                workout: toAppWorkout(workout), coaching: workout, source: 'coaching',
            }));
        } catch(error) {
            console.error('Unable to load coaching sessions:', error);
            this.storageError = error.message;
            return [];
        }
    }

    // Give local schedules, provider plans, and coached workouts a common entry shape.
    // A deleted library workout leaves its scheduled reference visible but not startable.
    calendarEntries() {
        return [
            ...this.entries.map((entry) => ({
                ...entry,
                workout: this.workouts.find((workout) => String(workout.id) === entry.workoutId),
                source: 'calendar',
            })),
            ...this.plannedEntries(),
            ...this.coachingEntries(),
        ];
    }

    // Gather both planned work and completed activities for one day.
    entriesForDate(date, calendarEntries = this.calendarEntries()) {
        return [
            ...calendarEntries.filter(entry => entry.date === date),
            ...this.activityEntriesForDate(date),
        ];
    }

    // Fill complete Monday-to-Sunday rows, including days just outside the selected month.
    monthDates(year = this.displayMonth.getFullYear(), month = this.displayMonth.getMonth()) {
        const firstWeekday = (new Date(year, month, 1).getDay() + 6) % 7;
        const dayCount = new Date(year, month + 1, 0).getDate();
        const cellCount = Math.ceil((firstWeekday + dayCount) / 7) * 7;
        return Array.from({length: cellCount}, (_, index) =>
            localDate(year, month, 1 - firstWeekday + index),
        );
    }

    periodSummary(dates, calendarEntries = this.calendarEntries()) {
        const entries = dates.flatMap(date => this.entriesForDate(date, calendarEntries));
        const completed = entries.filter(entry => entry.source === 'activity').length;
        return {
            total: entries.length,
            completed,
            planned: entries.length - completed,
        };
    }

    // Return the month command-bar header and grid in standard chronological order on every viewport.
    renderMonth() {
        const dates = this.monthDates();
        const weeks = [];
        for(let index = 0; index < dates.length; index += 7) {
            weeks.push(dates.slice(index, index + 7));
        }
        const heading = monthYearLabel(this.displayMonth);
        const summary = this.periodSummary(dates);
        return {
            nav: this.renderViewHeader(heading, {
                previous: 'previous', next: 'next', today: 'today',
                previousLabel: 'Previous month', nextLabel: 'Next month',
            }),
            summary: this.renderViewSummary(summary),
            body: `<details class="mobile-details" data-mobile-details="calendar-month"
                ${(this.querySelector('[data-mobile-details="calendar-month"]')?.open ?? true) ? 'open' : ''}>
                <summary>Month overview</summary>
                <div class="mobile-details-body">${this.renderCalendarTable(weeks, heading, this.displayMonth.getMonth())}</div>
            </details>`,
        };
    }

    // Build labelled date buttons and session previews for each week of the month.
    renderCalendarTable(weeks, heading, displayMonth = null) {
        const today = isoDate();
        const calendarEntries = this.calendarEntries();
        const entriesByDate = new Map(weeks.flat().map(date =>
            [date, this.entriesForDate(date, calendarEntries)],
        ));
        const rows = weeks.map(dates => {
            const cells = dates.map(date => {
                const day = new Date(`${date}T12:00:00`);
                const entries = entriesByDate.get(date);
                const load = this.dayLoad(entries);
                const dateLabel = day.toLocaleDateString(undefined, {
                    weekday: 'long', month: 'long', day: 'numeric', year: 'numeric',
                });
                const classes = [
                    'calendar-day',
                    date === this.selectedDate ? 'selected' : '',
                    date === today ? 'today' : '',
                    displayMonth !== null && day.getMonth() !== displayMonth ? 'outside-month' : '',
                ].filter(Boolean).join(' ');
                const sports = [...new Set(entries.map(entry => this.entrySport(entry)))].join(' and ');
                const names = entries.map(entry => {
                    const state = this.entryState(entry);
                    return `${entry.name || 'Workout'} (${state === 'record' ? 'recorded' : state === 'missed' ? 'missed' : 'planned'})`;
                }).join(', ');
                const loadText = load.level === 'unknown' ? 'Load unavailable'
                    : load.level ? `Recorded load ${Math.round(load.total)}` : 'No recording';
                return `<td class="${classes}" data-load="${load.level}">
                    <button type="button" class="calendar-day--select" data-date="${date}"
                            aria-label="Inspect ${escapeHTML(dateLabel)}. ${entries.length} ${entries.length === 1 ? 'session' : 'sessions'}${names ? `: ${escapeHTML(names)}` : ''}. ${loadText}${sports ? ` (${escapeHTML(sports)})` : ''}."
                            aria-pressed="${date === this.selectedDate}"${date === today ? ' aria-current="date"' : ''}>
                        <span class="calendar-day--number">${day.getDate()}</span>
                        <span class="calendar-day--month">${day.toLocaleDateString(undefined, {month: 'short'})}</span>
                        ${date === today ? '<span class="calendar-day--today">Today</span>' : ''}
                        ${this.renderEventMarkers(entries)}
                        <span class="calendar-load">${load.level === 'unknown' ? '?' : load.level ? String(Math.round(load.total)) : ''}</span>
                    </button>
                </td>`;
            }).join('');
            return `<tr data-week-start="${dates[0]}">
                ${cells}
            </tr>`;
        }).join('');
        return `
            <p class="training-calendar--scroll-hint">Scroll sideways to see the full week.</p>
            <div class="training-calendar--grid-wrap" role="region"
                 aria-label="${escapeHTML(heading)} calendar" tabindex="0">
                <table class="training-calendar--grid" aria-label="${escapeHTML(heading)}">
                    <thead><tr>${weekdayNames.map(day => `<th scope="col">${day}</th>`).join('')}
                    </tr></thead>
                    <tbody>${rows}</tbody>
                </table>
            </div>`;
    }

    activityLabel(activity) {
        return activityTypeLabel(activity?.activityType, activity?.sport || 'cycling');
    }

    // Return short unit-labelled facts, distinguishing measured activity data from targets.
    workoutMetrics(entry) {
        if(entry.source === 'activity') {
            const activity = entry.activity;
            const load = activity.loadMetrics?.power?.value ?? activity.load;
            const metrics = [
                activity.duration ? `${Math.round(activity.duration / 60)} min` : null,
                activity.distance ? `${(activity.distance / 1000).toFixed(1)} km` : null,
                activity.averagePower ? `${Math.round(activity.averagePower)} W` : null,
                activity.averageHeartRate ? `${Math.round(activity.averageHeartRate)} bpm` : null,
                load != null ? `Load ${Math.round(load)}` : null,
                activity.rpe != null ? `RPE ${activity.rpe}` : null,
            ].filter(Boolean);
            return metrics.length ? metrics : ['Completed'];
        }
        const meta = entry.workout?.meta ?? {};
        const duration = typeof meta.duration === 'number' ? Math.round(meta.duration / 60) : null;
        const distance = typeof meta.distance === 'number' ? `${(meta.distance / 1000).toFixed(1)} km` : null;
        const category = meta.category || (entry.source === 'planned' ? 'Planned' : 'Workout');
        const targetLoad = entry.coaching?.targetLoad;
        const expectedRpe = entry.coaching?.expectedRpe;
        const metrics = [
            duration ? `${duration} min` : null,
            distance,
            category,
            Number.isFinite(targetLoad) ? `Load ${Math.round(targetLoad)}` : null,
            Number.isFinite(expectedRpe) ? `RPE ${expectedRpe}` : null,
        ].filter(Boolean);
        return metrics.length ? metrics : ['Workout'];
    }

    // Select a recorded-watt trace or a planned-interval chart for the same card space.
    renderEntryProfile(entry) {
        return entry.source === 'activity'
            ? renderPowerProfile({
                samples: entry.activity.powerProfile || entry.activity.streams?.power || [],
                ftp: this.ftp,
                label: entry.name,
            })
            : renderPowerProfile({
                intervals: entry.workout?.intervals || [],
                ftp: this.ftp,
                label: entry.name,
            });
    }

    // Full day-detail card with only the actions appropriate to its source/status.
    renderEntry(entry) {
        const title = escapeHTML(entry.name || 'Workout');
        const metrics = this.workoutMetrics(entry);
        const source = entry.source === 'planned' ? 'Intervals'
            : entry.source === 'coaching' ? 'Coach'
                : entry.source === 'activity' ? `Completed ${this.activityLabel(entry.activity).toLowerCase()}` : 'Plan';
        const sport = entry.source === 'activity'
            ? activityTypeLabel(entry.activity.activityType, entry.activity.sport || 'cycling')
            : this.entrySport(entry) === 'running' ? 'Run' : 'Ride';
        const profile = this.renderEntryProfile(entry);
        const details = entry.source === 'activity' ? renderActivityDetails(entry.activity) : '';
        const streamPanel = entry.source === 'activity' && this.intervalsConnected === true &&
            entry.activity.source === 'intervals' && entry.activity.externalId
            ? '<div class="activity-stream-panel" hidden></div>' : '';
        const similarPanel = entry.source === 'activity' && this.intervalsConnected === true &&
            entry.activity.source === 'intervals' && entry.activity.externalId
            ? `<div class="activity-similar-panel" hidden></div>` : '';

        return `
            <li class="training-calendar--entry ${entry.source === 'activity' ? 'is-activity' : entry.source === 'coaching' ? 'is-coaching' : ''}">
                <div class="training-calendar--copy">
                    <div class="training-calendar--name">${title}</div>
                    <div class="training-calendar--source">${escapeHTML(source)} · ${escapeHTML(sport)}</div>
                    <div class="training-calendar--meta">
                        ${metrics.map(metric => `<span>${escapeHTML(metric)}</span>`).join('')}
                    </div>
                    ${entry.source === 'coaching' ? `
                        <div class="training-calendar--description">
                            ${escapeHTML(entry.coaching.status)}; ${Math.round(entry.coaching.targetLoad)} planned ${entry.coaching.sport === 'running' ? 'load' : 'power-load'} points;
                            RPE ${entry.coaching.expectedRpe}. ${escapeHTML(entry.coaching.description)}
                            ${entry.coaching.sport === 'running' ? escapeHTML(this.runGuide(entry.coaching)) : ''}
                        </div>` : ''}
                    ${profile}
                    ${details}
                    ${streamPanel}
                    ${similarPanel}
                </div>
                <div class="training-calendar--entry-actions">
                    ${entry.workout &&
                    (entry.source !== 'coaching' || this.canStartCoaching(entry.coaching))
                        ? `<button type="button" data-action="start"
                                   data-entry-date="${escapeHTML(entry.date || this.selectedDate)}"
                                   data-workout="${escapeHTML(entry.workout.id || '')}">Start</button>`
                        : !entry.workout && entry.source !== 'coaching' && entry.source !== 'activity'
                            ? '<span class="training-calendar--source">Workout is no longer in your library</span>'
                            : ''}
                    ${entry.source === 'coaching'
                        ? this.renderCoachingActions(entry)
                        : entry.source !== 'planned' && entry.source !== 'activity'
                            ? `<button type="button" data-action="remove" data-entry="${escapeHTML(entry.id)}">Remove</button>`
                            : entry.source === 'planned'
                                ? '<span class="training-calendar--source">Intervals.icu</span>'
                                : this.activityActions(entry)}
                </div>
            </li>`;
    }

    // Ride file actions for a completed activity, mirroring the history table's controls. A local
    // FIT recording enables download and upload; only Too Many Watts recordings offer deletion.
    activityActions(entry) {
        const activity = entry.activity;
        const id = String(activity.id);
        const local = db.activity.some(item => String(item.id) === id);
        const intervalsId = activity.source === 'intervals' ? activity.externalId : null;
        const connected = this.intervalsConnected === true;
        const actions = [
            local ? `<button type="button" class="secondary" data-download="${escapeHTML(id)}">Download FIT</button>` : '',
            local && connected ? `<button type="button" class="secondary" data-upload-ride="${escapeHTML(id)}">Send to Intervals.icu</button>` : '',
            connected && intervalsId ? `<button type="button" class="secondary" data-load-activity="${escapeHTML(intervalsId)}" aria-expanded="false">Route &amp; data</button>` : '',
            connected && intervalsId ? `<button type="button" class="secondary" data-load-similar="${escapeHTML(id)}" aria-expanded="false">Similar efforts</button>` : '',
            activity.source === 'too-many-watts' ? `<button type="button" class="secondary" data-delete-ride="${escapeHTML(id)}">Delete</button>` : '',
        ].filter(Boolean);
        return actions.length ? `<div class="button-row activity-file-actions">${actions.join('')}</div>` : '';
    }

    // Prefer coaching/imported activity details; add local rides only when their ID is absent.
    // Recorded activities indexed by local date, rebuilt only when the underlying activity
    // arrays change identity. The year view asks for 365 dates per render and must not rescan
    // the full history (with a Date parse per local ride) once per date.
    activityEntriesByDate() {
        const activities = coachingData()?.activities || [];
        const local = db.activity;
        const cache = this._activityIndexCache;
        // Lengths join the identity check: db.activity is unshifted in place when a ride is
        // saved, so identity alone would serve a stale index and hide the new activity.
        if(cache && cache.activities === activities && cache.local === local &&
            cache.activitiesLength === activities.length && cache.localLength === local.length) {
            return cache.index;
        }
        const index = new Map();
        const add = (activity, date, fallbackName) => {
            const entry = {
                id: activity.id,
                date,
                name: activity.name || activity.original?.name || fallbackName,
                source: 'activity',
                activity,
            };
            const list = index.get(date);
            if(list) list.push(entry); else index.set(date, [entry]);
        };
        for(const activity of activities) if(activity.day) add(activity, activity.day, 'Activity');
        const externalIds = new Set(activities.map(activity => String(activity.id)));
        for(const activity of local) {
            if(externalIds.has(String(activity.id))) continue;
            add(activity, isoDate(new Date(activity.start ?? activity.timestamp)), 'Ride');
        }
        this._activityIndexCache = {activities, local, index,
            activitiesLength: activities.length, localLength: local.length};
        return index;
    }

    activityEntriesForDate(date) {
        return this.activityEntriesByDate().get(date) ?? [];
    }

    // Return the selected day's Monday-to-Sunday week as local date strings.
    weekDates() {
        const [year, month, day] = this.selectedDate.split('-').map(Number);
        const selected = new Date(year, month - 1, day);
        const mondayOffset = (selected.getDay() + 6) % 7;
        return Array.from({length: 7}, (_, index) =>
            localDate(year, month - 1, day - mondayOffset + index),
        );
    }

    // Estimate training load through week end (or today), never for a future week.
    // Reuse calculations until the coaching data changes; errors omit estimates, not rides.
    weeklyState(dates) {
        const data = coachingData();
        if(this.weekStateSource !== data) {
            this.weekStateSource = data;
            this.weekStates.clear();
            this.weekStateError = '';
        }
        const history = data?.activities || [];
        const profile = data?.profile;
        if(!profile || !history.length) return null;

        try {
            const today = localDay(new Date().toISOString(), profile.timeZone);
            if(dates[0] > today) return null;
            const asOf = dates[6] < today ? dates[6] : today;
            if(!history.some(activity => activity.sport === 'cycling' && activity.day <= asOf)) return null;
            if(!this.weekStates.has(asOf)) {
                const {chronicLoad, acuteLoad, formBalance, loadSource} = estimateState(history, profile, asOf);
                this.weekStates.set(asOf, Number.isFinite(chronicLoad)
                    ? {chronicLoad, acuteLoad, formBalance, loadSource}
                    : null);
            }
            return this.weekStates.get(asOf);
        } catch(error) {
            if(!this.weekStateError) {
                console.error('Unable to calculate weekly calendar training metrics:', error);
            }
            this.weekStateError = 'Weekly training metrics could not be calculated.';
            return null;
        }
    }

    // Total completed activities only. "Known load" warns when some rides lack load values;
    // fitness/fatigue/form are model estimates, separate from time and distance totals.
    weekSummary(dates, entriesByDate, compact = false) {
        const entries = dates.flatMap(date => (entriesByDate?.get(date) || this.entriesForDate(date)));
        const activities = entries
            .filter(entry => entry.source === 'activity')
            .map(entry => entry.activity);
        const planned = entries.length - activities.length;
        const durations = activities.map(activity => activity.duration)
            .filter(duration => Number.isFinite(duration) && duration > 0);
        const distances = activities.map(activity => activity.distance)
            .filter(distance => Number.isFinite(distance) && distance > 0);
        const duration = durations.reduce((sum, value) => sum + value, 0);
        const distance = distances.reduce((sum, value) => sum + value, 0);
        const loadMetrics = activities.map(activity => activity.loadMetrics?.power?.value ?? activity.load)
            .filter(Number.isFinite);
        const state = this.weeklyState(dates);
        const minutes = Math.round(duration / 60);
        const durationText = `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
        const metrics = [
            activities.length ? ['Completed', activities.length] : null,
            durations.length
                ? [durations.length === activities.length ? 'Time' : 'Known time', durationText]
                : null,
            distances.length
                ? [distances.length === activities.length ? 'Distance' : 'Known distance',
                    `${(distance / 1000).toFixed(1)} km`]
                : null,
            loadMetrics.length ? [loadMetrics.length === activities.length ? 'Load' : 'Known load',
                Math.round(loadMetrics.reduce((sum, value) => sum + value, 0))] : null,
            planned ? ['Planned', planned] : null,
            Number.isFinite(state?.chronicLoad) ? ['Fitness', Math.round(state.chronicLoad)] : null,
            Number.isFinite(state?.acuteLoad) ? ['Fatigue', Math.round(state.acuteLoad)] : null,
            Number.isFinite(state?.formBalance) ? ['Form', Math.round(state.formBalance)] : null,
        ].filter(Boolean);
        const source = {power: 'power', sessionRpe: 'session RPE', heartRate: 'heart rate', duration: 'duration'};
        const visibleMetrics = compact
            ? metrics.filter(([label]) => ['Completed', 'Planned', 'Time', 'Known time'].includes(label))
            : metrics;
        return `<div class="training-calendar--week-summary${compact ? ' is-compact' : ''}" aria-label="Week ${weekNumber(dates[0])} training metrics">
            <h3>Week ${weekNumber(dates[0])}</h3>
            ${visibleMetrics.length
                ? visibleMetrics.map(([label, value]) =>
                    `<div><span>${label}</span><strong>${value}</strong></div>`).join('')
                : '<p class="training-calendar--week-empty">No sessions</p>'}
            ${state && !compact ? `<p>Model: ${source[state.loadSource]}</p>` : ''}
        </div>`;
    }

    // Week view as the prototype-17 carbon-copy ledger: each day pairs its intention
    // column with the "what happened" column; plans and recordings always show together.
    renderWeek() {
        const dates = this.weekDates();
        const startDate = new Date(`${dates[0]}T12:00:00`);
        const endDate = new Date(`${dates[6]}T12:00:00`);
        const sameMonth = startDate.getMonth() === endDate.getMonth();
        const heading = sameMonth
            ? `${startDate.toLocaleDateString(undefined, {month: 'long'})} ${startDate.getDate()}–${endDate.getDate()}, ${endDate.getFullYear()}`
            : `${startDate.toLocaleDateString(undefined, {month: 'short', day: 'numeric'})} – ${endDate.toLocaleDateString(undefined, {month: 'short', day: 'numeric', year: 'numeric'})}`;
        const summary = this.periodSummary(dates);
        const today = isoDate();
        const calendarEntries = this.calendarEntries();
        const entriesByDate = new Map(dates.map(date =>
            [date, this.entriesForDate(date, calendarEntries)],
        ));
        const rows = dates.map(date => {
            const day = new Date(`${date}T12:00:00`);
            const entries = entriesByDate.get(date);
            const dateLabel = day.toLocaleDateString(undefined, {
                weekday: 'long', month: 'long', day: 'numeric', year: 'numeric',
            });
            const intention = entries.filter(entry => entry.source !== 'activity');
            const happened = entries.filter(entry => entry.source === 'activity');
            return `<button type="button" class="training-calendar--ledger-row" data-date="${date}"
                    aria-pressed="${date === this.selectedDate}"
                    aria-label="Inspect ${escapeHTML(dateLabel)}, ${entries.length} ${entries.length === 1 ? 'session' : 'sessions'}">
                <span class="day-label">${day.toLocaleDateString(undefined, {weekday: 'short'})}
                    <small>${day.toLocaleDateString(undefined, {day: 'numeric', month: 'short'})}</small>
                    ${date === today ? '<span class="today-tag">Today</span>' : ''}</span>
                <span class="entry-list">${intention.length
                    ? intention.map(entry => this.renderCompactEntry(entry)).join('')
                    : '<span class="empty">Nothing scheduled</span>'}</span>
                <span class="entry-list">${happened.length
                    ? happened.map(entry => this.renderCompactEntry(entry)).join('')
                    : '<span class="empty">No recording</span>'}</span>
            </button>`;
        }).join('');
        return {
            nav: this.renderViewHeader(heading, {
                previous: 'week-previous', next: 'week-next', today: 'week-today',
                previousLabel: 'Previous week', nextLabel: 'Next week',
            }),
            summary: this.renderViewSummary(summary),
            body: `<div class="training-calendar--ledger">
                <div class="training-calendar--ledger-head" aria-hidden="true">
                    <span>Date</span><span>The intention</span><span>What happened</span>
                </div>
                ${rows}
            </div>
            <div class="training-calendar--ledger-summary">${this.weekSummary(dates, entriesByDate)}</div>`,
        };
    }

    // All local dates of one year, in chronological order.
    yearDates(year) {
        const dayCount = new Date(year, 1, 29).getMonth() === 1 ? 366 : 365;
        return Array.from({length: dayCount}, (_, index) => localDate(year, 0, 1 + index));
    }

    // Recorded-load density for one day: unknown when any recording lacks a load value,
    // never a partial sum of only the known rides. Returns the shading level and raw total.
    dayLoad(entries) {
        const activities = entries.filter(entry => entry.source === 'activity').map(entry => entry.activity);
        if(!activities.length) return {level: 0, total: null};
        const loads = activities.map(activity => activity?.loadMetrics?.power?.value ?? activity?.load);
        if(loads.some(load => !Number.isFinite(load))) return {level: 'unknown', total: null};
        const total = loads.reduce((sum, load) => sum + load, 0);
        return {level: total >= 80 ? 3 : total >= 40 ? 2 : 1, total};
    }

    yearDayMetric(entries) {
        const activities = entries.filter(entry => entry.source === 'activity').map(entry => entry.activity);
        if(!activities.length) return {level: 0, total: null};
        const values = activities.map(activity => {
            if(this.yearMetric === 'moving') return activity?.movingTime ?? activity?.details?.movingTime;
            if(this.yearMetric === 'calories') return activity?.details?.calories ?? activity?.calories;
            return activity?.loadMetrics?.power?.value ?? activity?.load;
        });
        if(values.some(value => !Number.isFinite(value) || value < 0)) return {level: 'unknown', total: null};
        const total = values.reduce((sum, value) => sum + value, 0) / (this.yearMetric === 'moving' ? 60 : 1);
        if(!Number.isFinite(total)) return {level: 'unknown', total: null};
        const level = yearMetrics[this.yearMetric].limits.filter(limit => total >= limit).length + 1;
        return {level, total};
    }

    renderYearLegend() {
        const {limits, unit} = yearMetrics[this.yearMetric];
        const labels = [
            'No activities', `Low (< ${limits[0]} ${unit})`,
            `Medium (${limits[0]}–<${limits[1]} ${unit})`,
            `High (${limits[1]}–<${limits[2]} ${unit})`,
            `Very high (≥ ${limits[2]} ${unit})`, 'Unavailable',
        ];
        return `<div class="training-calendar--year-legend" aria-label="${yearMetrics[this.yearMetric].label} legend">
            ${labels.map((label, index) => `<span><i class="year-key" data-level="${index === 5 ? 'unknown' : index}" aria-hidden="true"></i>${label}</span>`).join('')}
        </div>`;
    }

    // Cache key covering every input the year heatmap reads: the shown year, selection, today,
    // chosen metric, and the identities/lengths of the calendar, planned, coaching and activity sources.
    // Re-renders that change none of these (page visits, unrelated db events) reuse the cached HTML.
    yearViewKey() {
        const data = coachingData();
        return [
            this.displayMonth.getFullYear(), this.selectedDate, this.yearMetric, isoDate(),
            identityToken(data), identityToken(data?.activities), data?.activities?.length,
            identityToken(db.activity), db.activity.length,
            identityToken(this.entries), this.entries.length,
            identityToken(this.plannedWorkouts), this.plannedWorkouts.length,
            identityToken(this.workouts), identityToken(models.planned.list()),
        ].join('|');
    }

    // Full-year heatmap, memoized: building 365 day cells is paid only when an input changes,
    // so visiting the page or unrelated redraws render instantly from the cached markup.
    renderYear() {
        const key = this.yearViewKey();
        if(this.yearViewCache.key === key) return this.yearViewCache.view;
        const built = this.buildYearView();
        this.yearViewCache = {key, view: built};
        return built;
    }

    // Full-year heatmap: a Monday-first, week-column matrix with metric shading.
    buildYearView() {
        const year = this.displayMonth.getFullYear();
        const dates = this.yearDates(year);
        const leading = (new Date(year, 0, 1).getDay() + 6) % 7;
        const today = isoDate();
        const calendarEntries = this.calendarEntries();
        const cells = [
            ...Array.from({length: leading}, () => '<span class="year-blank" aria-hidden="true"></span>'),
            ...dates.map(date => {
                const day = new Date(`${date}T12:00:00`);
                const entries = this.entriesForDate(date, calendarEntries);
                const metric = this.yearDayMetric(entries);
                const classes = [
                    'calendar-day--select', 'year-cell',
                    date === this.selectedDate ? 'selected' : '',
                    date === today ? 'today' : '',
                    entries.some(entry => this.entryState(entry) === 'plan') ? 'has-plan' : '',
                    entries.some(entry => this.entryState(entry) === 'missed') ? 'has-missed' : '',
                ].filter(Boolean).join(' ');
                const dateLabel = day.toLocaleDateString(undefined, {
                    weekday: 'long', month: 'long', day: 'numeric', year: 'numeric',
                });
                const sports = [...new Set(entries.map(entry => this.entrySport(entry)))].join(' and ');
                const names = entries.map(entry => entry.name || 'Workout').join(', ');
                const metricText = metric.level === 0 ? 'No recorded activities'
                    : metric.level === 'unknown' ? `${yearMetrics[this.yearMetric].label} unavailable`
                        : `${yearMetrics[this.yearMetric].label}: ${Number(metric.total.toFixed(1))} ${yearMetrics[this.yearMetric].unit}`;
                return `<button type="button" class="${classes}" data-date="${date}" data-level="${metric.level}"
                        aria-label="Inspect ${escapeHTML(dateLabel)}. ${entries.length} ${entries.length === 1 ? 'session' : 'sessions'}${names ? `: ${escapeHTML(names)}` : ''}${sports ? ` (${escapeHTML(sports)})` : ''}. ${metricText}."
                        title="${escapeHTML(dateLabel)}: ${metricText}"
                        aria-pressed="${date === this.selectedDate}"${date === today ? ' aria-current="date"' : ''}>
                    ${metric.level === 'unknown' ? '<span class="year-unknown" aria-hidden="true">?</span>' : ''}
                </button>`;
            }),
        ];
        return {
            nav: this.renderViewHeader(String(year), {
                previous: 'year-previous', next: 'year-next', today: 'year-today',
                previousLabel: 'Previous year', nextLabel: 'Next year',
            }),
            body: `
            <div class="training-calendar--year-heading">
                <h3>Activity heatmap</h3>
                <div class="training-calendar--year-metrics" role="group" aria-label="Heatmap metric">
                    ${Object.entries(yearMetrics).map(([key, metric]) => `<button type="button" data-action="year-metric-${key}" aria-pressed="${this.yearMetric === key}">${metric.label}</button>`).join('')}
                </div>
            </div>
            <p class="training-calendar--year-period">Jan ${year} – Dec ${year}</p>
            <p class="training-calendar--year-scroll-hint">Scroll sideways to see the full year.</p>
            <div class="training-calendar--year-scroll" role="region" tabindex="0" aria-label="${year} ${yearMetrics[this.yearMetric].label} heatmap">
              <div class="training-calendar--year-layout" style="--year-columns: ${Math.ceil((leading + dates.length) / 7)}">
                <span aria-hidden="true"></span>
                <div class="training-calendar--year-months" aria-hidden="true">
                    ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
                        .map((name, month) => {
                            // Place each label on the week column where its month starts,
                            // so labels line up with the heatmap cells below.
                            const firstIndex = dates.findIndex(date =>
                                Number(date.slice(5, 7)) === month + 1);
                            const column = Math.floor((leading + Math.max(0, firstIndex)) / 7) + 1;
                            return `<span style="grid-column: ${column}">${name}</span>`;
                        }).join('')}
                </div>
                <div class="training-calendar--year-weekdays" aria-hidden="true">
                    ${weekdayNames.map(day => `<span>${day}</span>`).join('')}
                </div>
                <div class="training-calendar--year-grid" aria-label="${year}">
                    ${cells.join('')}
                </div>
              </div>
            </div>
            ${this.renderYearLegend()}`,
        };
    }

    // The shared day-detail panel (prototype 17): "The intention" versus "What happened",
    // with the full entry cards, error messages, and the library scheduling form.
    renderSelectedDate() {
        const entries = this.entriesForDate(this.selectedDate);
        const today = isoDate();
        const heading = new Date(`${this.selectedDate}T00:00:00`).toLocaleDateString(undefined, {
            weekday: 'long',
            month: 'long',
            day: 'numeric',
            year: 'numeric',
        });
        const options = this.workouts.map((workout) =>
            `<option value="${escapeHTML(workout.id)}">${escapeHTML(workout.meta?.name || 'Workout')}</option>`
        ).join('');
        const form = this.workouts.length
            ? `<form class="training-calendar--form">
                   <label for="training-calendar-workout">Add a workout</label>
                   <select id="training-calendar-workout" name="workout" required>
                       <option value="">Choose from your library</option>${options}
                   </select>
                   <button type="submit">Schedule</button>
               </form>`
            : '<p class="training-calendar--empty">Your workout library is still loading.</p>';
        const intention = entries.filter(entry => entry.source !== 'activity');
        const happened = entries.filter(entry => entry.source === 'activity');
        const detailSection = (title, swatch, list, emptyText) => `
            <section class="training-calendar--detail-section">
                <h4><i class="legend-swatch ${swatch}" aria-hidden="true"></i>${title}</h4>
                ${list.length
                    ? `<ul class="training-calendar--entries">${list.map(entry => this.renderEntry(entry)).join('')}</ul>`
                    : `<p class="training-calendar--empty"><span>${emptyText}</span></p>`}
            </section>`;

        return `
            <section class="training-calendar--day" aria-label="Workouts for ${escapeHTML(heading)}">
                <header class="training-calendar--day-header">
                    <div>
                        <h3>${this.selectedDate === today ? 'Today, in detail' : 'Day details'}</h3>
                        <p class="training-calendar--detail-date">${escapeHTML(heading)}</p>
                    </div>
                    <span class="training-calendar--day-count">
                        ${entries.length} ${entries.length === 1 ? 'session' : 'sessions'}
                    </span>
                </header>
                ${this.storageError
                    ? `<p class="training-calendar--error" role="alert">${escapeHTML(this.storageError)}</p>`
                    : ''}
                ${this.weekStateError
                    ? `<p class="training-calendar--error" role="alert">${escapeHTML(this.weekStateError)}</p>`
                    : ''}
                ${this.actionMessage
                    ? `<p class="training-calendar--error" role="alert">${escapeHTML(this.actionMessage)}</p>`
                    : ''}
                <div class="training-calendar--day-sections">
                    ${detailSection('The intention', 'plan', intention,
                        'Nothing scheduled. Choose a workout below to add it to this day.')}
                    ${detailSection('What happened', 'record', happened,
                        'No recording on this day. This does not prove rest or a missed workout.')}
                </div>
                ${form}
            </section>`;
    }

    // Offer export/status/substitute controls only when the plan's status checks allow.
    // Substitute choices are same-day activities not already matched to another session.
    renderCoachingActions(entry) {
        const workout = entry.coaching;
        const data = coachingService().data;
        const today = localDay(new Date().toISOString(), data.profile.timeZone);
        const activities = data.activities.filter(a => a.day === workout.date &&
            !data.plan.workouts.some(w => w.matchedActivity === a.id));
        return `${data.profile.adultAthleteConfirmed === true &&
                (workout.sport !== 'running' || data.profile.thresholdPace > 0)
                ? `<button type="button" data-action="coach-export" data-entry="${escapeHTML(entry.id)}">Export ZWO</button>` : ''}
            ${data.profile.adultAthleteConfirmed === true &&
                workout.status === 'scheduled' && workout.date <= today && data.plan.status === 'active' ? `
                <button type="button" data-action="coach-missed" data-entry="${escapeHTML(entry.id)}">Missed</button>
                <button type="button" data-action="coach-failed" data-entry="${escapeHTML(entry.id)}">Not completed</button>
                ${activities.length ? `<select aria-label="Completed substitute session" data-substitute="${escapeHTML(entry.id)}">
                    ${activities.map(a => `<option value="${escapeHTML(a.id)}">${escapeHTML(a.day)}
                        ${Math.round(a.duration / 60)} min</option>`).join('')}</select>
                    <button type="button" data-action="coach-substitute" data-entry="${escapeHTML(entry.id)}">Use substitute</button>` : ''}
            ` : ''}`;
    }

    // Only today's scheduled session in an active, adult-confirmed plan gets an indoor Start
    // button; runs start the run trainer with pace guidance like any other session.
    canStartCoaching(workout) {
        const data = coachingData();
        return data.profile.adultAthleteConfirmed === true &&
            data.plan.status === 'active' && workout.status === 'scheduled' &&
            workout.date === localDay(new Date().toISOString(), data.profile.timeZone);
    }

    // Describe pace ranges when threshold pace exists, otherwise retain effort-only guidance.
    runGuide(workout) {
        const profile = coachingData()?.profile;
        const paces = describeRunPaces(workout.steps, profile?.thresholdPace, profile?.unitSystem);
        return paces ? `Pace guide: ${paces}. Run by effort on hills, heat or trails.`
            : 'Set a threshold pace to see pace targets; until then run by effort (RPE).';
    }

    // Land retired #/activities deep links on the merged history list, always redrawing so the
    // list reflects the latest recorded rides.
    showListView() {
        this.view = 'list';
        this.render();
    }

    // Recorded activities open separately; multiple recordings on a day need a chooser.
    renderActivityChooser() {
        if(!this.activityChoiceDate) return '';
        const entries = this.activityEntriesForDate(this.activityChoiceDate);
        const label = new Date(`${this.activityChoiceDate}T12:00:00`).toLocaleDateString(undefined, {
            weekday: 'long', month: 'long', day: 'numeric', year: 'numeric',
        });
        return `<section class="training-calendar--activity-chooser" aria-label="Activities on ${escapeHTML(label)}">
            <h3 tabindex="-1">Activities on ${escapeHTML(label)}</h3>
            <ul>${entries.map(entry =>
                `<li><a href="#/activity/${escapeHTML(encodeURIComponent(String(entry.id)))}">${escapeHTML(entry.name || 'Activity')}</a></li>`).join('')}</ul>
            <button type="button" class="secondary" data-action="close-activity-chooser">Close</button>
        </section>`;
    }

    renderPage() {
        const switcher = this.renderViewSwitcher();
        if(this.view === 'list') {
            return `<div class="training-calendar--toolbar">${this.renderViewHeader('Activities')}${switcher}</div>
                ${this.renderListView()}`;
        }
        // One command bar: period navigation and the view switcher share the first row, and
        // the varying session summary follows on its own row, so desktop spends one row on
        // chrome instead of three stacked headers without moving controls between views.
        const view = this.view === 'year' ? this.renderYear()
            : this.view === 'month' ? this.renderMonth() : this.renderWeek();
        return `<div class="training-calendar--toolbar">${view.nav}${switcher}${view.summary || ''}</div>
            <div class="training-calendar--content">
                <section class="training-calendar--panel" aria-label="Calendar">${view.body}</section>
                ${this.renderActivityChooser()}
                ${[this.storageError, this.weekStateError, this.actionMessage].filter(Boolean)
                    .map(message => `<p class="training-calendar--error" role="alert">${escapeHTML(message)}</p>`).join('')}
            </div>`;
    }

    listPeriodStart() {
        const today = isoDate();
        if(this.listFilters.period === 'week') {
            const date = new Date(`${today}T12:00:00`);
            date.setDate(date.getDate() - (date.getDay() + 6) % 7);
            return isoDate(date);
        }
        if(this.listFilters.period === 'month') return `${today.slice(0, 7)}-01`;
        if(this.listFilters.period === 'last30') {
            const date = new Date(`${today}T12:00:00`);
            date.setDate(date.getDate() - 29);
            return isoDate(date);
        }
        return null;
    }

    matchesListFilters({activity, day}) {
        const filters = this.listFilters;
        if(filters.q && !(activity.name || '').toLowerCase().includes(filters.q.toLowerCase())) return false;
        if(filters.sport !== 'all' && (activity.sport || 'cycling') !== filters.sport) return false;
        const start = this.listPeriodStart();
        return !start || day >= start;
    }

    renderActivitiesList(lists) {
        const plan = coachingData()?.plan;
        const all = [...lists.history, ...lists.pending, ...lists.cached]
            .map(activity => ({
                activity,
                day: typeof activity.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(activity.day)
                    ? activity.day
                    : isoDate(new Date(activity.start ?? activity.timestamp)),
            }))
            .filter(item => /^\d{4}-\d{2}-\d{2}$/.test(item.day))
            .sort((a, b) => (b.day + String(b.activity.start ?? b.activity.timestamp ?? ''))
                .localeCompare(a.day + String(a.activity.start ?? a.activity.timestamp ?? '')));
        const filtered = all.filter(item => this.matchesListFilters(item));
        const rows = filtered.slice(0, this.listLimit);
        const row = ({activity, day}) => {
            const id = String(activity.id);
            const sport = activity.sport || 'cycling';
            const minutes = Number.isFinite(activity.duration) ? Math.round(activity.duration / 60) : null;
            const distance = Number.isFinite(activity.distance) ? `${(activity.distance / 1000).toFixed(1)} km` : null;
            const load = activity.loadMetrics?.power?.value ?? activity.load;
            const linked = plan?.workouts?.some(workout => String(workout.matchedActivity) === id);
            const source = activity.source === 'intervals' ? 'Intervals.icu' : 'Local recording';
            const dayDate = new Date(`${day}T12:00:00`);
            const label = dayDate.toLocaleDateString(undefined, {weekday: 'long', month: 'long', day: 'numeric'});
            const meta = [
                minutes != null ? formatMinutes(minutes) : null,
                distance,
                Number.isFinite(load) ? `Load ${Math.round(load)}` : 'Load unavailable',
            ].filter(Boolean).join(' · ');
            const name = activity.name || 'Activity';
            return `<a class="activity-row" href="#/activity/${escapeHTML(encodeURIComponent(id))}" data-entry="${escapeHTML(id)}"
                    aria-label="${escapeHTML(name)}, ${escapeHTML(label)}. View activity">
                <span class="activity-date">${dayDate.toLocaleDateString(undefined, {weekday: 'short'})}
                    <small>${dayDate.toLocaleDateString(undefined, {day: 'numeric', month: 'short'})}</small></span>
                <span class="activity-main"><span class="activity-sport">${escapeHTML(activityTypeLabel(activity.activityType, sport))}</span><strong title="${escapeHTML(name)}">${escapeHTML(name)}</strong></span>
                <span class="activity-source" title="${escapeHTML(source)} · ${linked ? 'linked to a plan' : 'additional training'}">${source} · ${linked ? 'linked to a plan' : 'additional training'}</span>
                <span class="activity-meta">${escapeHTML(meta)}</span>
            </a>`;
        };
        const sentinel = filtered.length > rows.length
            ? '<div class="activity-list--sentinel" aria-hidden="true"></div>' : '';
        return `<p class="training-calendar--note">${filtered.length} ${filtered.length === 1 ? 'recording' : 'recordings'}, newest first.
                Select one to open its activity page.</p>
            <div class="training-calendar--activities-list">${rows.length ? rows.map(row).join('')
                : '<p class="training-calendar--empty"><span>No recordings match these filters.</span></p>'}${sentinel}</div>`;
    }

    renderListFilters() {
        const filters = this.listFilters;
        const option = (key, value, label) =>
            `<option value="${value}"${filters[key] === value ? ' selected' : ''}>${label}</option>`;
        return `<div class="training-calendar--list-filters">
            <input type="search" data-list-filter="q" value="${escapeHTML(filters.q)}"
                placeholder="Search recordings" aria-label="Search recordings">
            <select data-list-filter="sport" aria-label="Filter by sport">
                ${option('sport', 'all', 'All sports')}
                ${option('sport', 'cycling', 'Ride')}
                ${option('sport', 'running', 'Run')}
            </select>
            <select data-list-filter="period" aria-label="Filter by period">
                ${option('period', 'all', 'All time')}
                ${option('period', 'week', 'This week')}
                ${option('period', 'month', 'This month')}
                ${option('period', 'last30', 'Last 30 days')}
            </select>
        </div>`;
    }

    renderListView() {
        const data = coachingData();
        const lists = activityLists(data, db.activity, false);
        return `${this.renderListFilters()}
            <section class="training-calendar--panel" aria-label="Recorded activities">
                ${this.renderActivitiesList(lists)}
            </section>`;
    }

    // Save scroll position, selection, and focus before replacing HTML, then find their
    // replacement elements. This keeps keyboard navigation stable during data updates.
    render({preserveYearScroll = false} = {}) {
        const activeElement = this.contains(document.activeElement)
            ? document.activeElement.closest('button, select, [tabindex], navigation-action')
            : null;
        const focusedDate = activeElement?.dataset.date;
        const focusedAction = activeElement?.dataset.action;
        const focusedEntry = activeElement?.dataset.entry;
        const gridHadFocus = activeElement?.classList.contains('training-calendar--grid-wrap');
        const gridScrollLeft = this.querySelector('.training-calendar--grid-wrap')?.scrollLeft || 0;
        const yearScrollLeft = this.querySelector('.training-calendar--year-scroll')?.scrollLeft || 0;
        const focusedWorkout = activeElement?.matches('[name="workout"]')
            ? activeElement.value
            : this.querySelector('[name="workout"]')?.value;

        setHTML(this, html`${raw(this.renderPage())}`);

        const grid = this.querySelector('.training-calendar--grid-wrap');
        if(grid) grid.scrollLeft = gridScrollLeft;
        if(this.view === 'year') {
            if(preserveYearScroll) this.querySelector('.training-calendar--year-scroll').scrollLeft = yearScrollLeft;
            else this.revealYearSelection();
        }
        this.observeListSentinel();

        const select = this.querySelector('[name="workout"]');
        if(select && focusedWorkout && [...select.options].some((option) => option.value === focusedWorkout)) {
            select.value = focusedWorkout;
        }

        let nextFocus;
        if(focusedDate) {
            nextFocus = [...this.querySelectorAll('[data-date]')]
                .find((element) => element.dataset.date === focusedDate);
        } else if(focusedAction) {
            nextFocus = [...this.querySelectorAll('[data-action]')].find((element) =>
                element.dataset.action === focusedAction &&
                (!focusedEntry || element.dataset.entry === focusedEntry)
            );
        } else if(activeElement?.matches('[name="workout"]')) {
            nextFocus = select;
        } else if(gridHadFocus) {
            nextFocus = grid;
        }
        nextFocus?.focus({preventScroll: true});
    }

    // Scroll the year heatmap so the selected day's week is in view (prototype 17 reveals the
    // current period instead of leaving the athlete at the start of the year).
    revealYearSelection() {
        const scroll = this.querySelector('.training-calendar--year-scroll');
        const cell = scroll?.querySelector(`.year-cell[data-date="${this.selectedDate}"]`);
        if(!scroll || !cell) return;
        const target = cell.offsetLeft - scroll.clientWidth / 2 + cell.offsetWidth / 2;
        scroll.scrollLeft = Number.isFinite(target) ? Math.max(0, target) : scroll.scrollWidth;
    }

    observeListSentinel() {
        this._listObserver?.disconnect();
        this._listObserver = null;
        const sentinel = this.view === 'list' ? this.querySelector('.activity-list--sentinel') : null;
        if(!sentinel || !('IntersectionObserver' in window)) return;
        this._listObserver = new IntersectionObserver(entries => {
            if(entries.some(entry => entry.isIntersecting)) {
                this.listLimit += this.listPageSize;
                this.render();
            }
        });
        this._listObserver.observe(sentinel);
    }

    onChange(event) {
        if(event.target.matches('[data-list-filter]')) {
            this.listFilters[event.target.dataset.listFilter] = event.target.value;
            this.listLimit = this.listPageSize;
            this.render();
        }
    }

    // Route nested calendar buttons: navigate dates, resolve/export coaching sessions,
    // remove saved schedules, or start workouts. A running/paused ride blocks replacement.
    async onClick(event) {
        const day = event.target.closest('[data-date]');
        if(day && this.contains(day)) {
            this.selectedDate = day.dataset.date;
            if(this.view === 'year') this.displayMonth = new Date(`${this.selectedDate}T12:00:00`);
            this.actionMessage = '';
            const activities = this.activityEntriesForDate(this.selectedDate);
            if(activities.length === 1) {
                this.activityChoiceDate = null;
                window.location.hash = `/activity/${encodeURIComponent(String(activities[0].id))}`;
                return;
            }
            this.activityChoiceDate = activities.length > 1 ? this.selectedDate : null;
            this.render();
            if(this.activityChoiceDate) this.querySelector('.training-calendar--activity-chooser h3')?.focus();
            return;
        }

        const action = event.target.closest('[data-action]');
        if(!action || !this.contains(action)) return;

        if(!action.dataset.action.startsWith('year-metric-')) this.activityChoiceDate = null;
        if(action.dataset.action === 'close-activity-chooser') {
            this.render();
            this.querySelector(`[data-date="${this.selectedDate}"]`)?.focus();
        } else if(action.dataset.action.startsWith('year-metric-')) {
            const metric = action.dataset.action.slice('year-metric-'.length);
            if(Object.hasOwn(yearMetrics, metric)) {
                this.yearMetric = metric;
                this.render({preserveYearScroll: true});
            }
        } else if(action.dataset.action.startsWith('coach-')) {
            try {
                const service = coachingService();
                const workout = service.data.plan.workouts.find(w => w.id === action.dataset.entry);
                if(!workout) throw new Error('Coaching workout not found.');
                if(action.dataset.action === 'coach-export') {
                    fileHandler.download()(exportZwo(workout, coachingData()?.profile.thresholdPace),
                        `${workout.date}-${workout.sport === 'running' ? 'run-' : ''}${workout.family}.zwo`, 'application/xml');
                } else {
                    const select = [...this.querySelectorAll('[data-substitute]')]
                        .find(el => el.dataset.substitute === workout.id);
                    await service.resolve({workoutId: workout.id,
                        trigger: action.dataset.action === 'coach-substitute' ? 'substituted' :
                            action.dataset.action === 'coach-failed' ? 'failed' : 'missed',
                        activityId: action.dataset.action === 'coach-substitute' ? select?.value : null});
                    xf.dispatch('coaching:changed');
                }
            } catch(error) {
                console.error('Coaching calendar action failed:', error);
                this.storageError = error.message;
            }
        } else if(action.dataset.action === 'week-previous' ||
                  action.dataset.action === 'week-next' ||
                  action.dataset.action === 'week-today') {
            if(action.dataset.action === 'week-today') {
                this.selectedDate = isoDate();
            } else {
                const [year, month, day] = this.selectedDate.split('-').map(Number);
                const selected = new Date(year, month - 1, day);
                selected.setDate(selected.getDate() +
                    (action.dataset.action === 'week-previous' ? -7 : 7));
                this.selectedDate = isoDate(selected);
            }
            this.displayMonth = new Date(`${this.selectedDate}T12:00:00`);
            this.plannedWorkouts = [];
            this.loadPlannedMonth();
        } else if(action.dataset.action === 'month') {
            this.view = 'month';
            this.displayMonth = new Date(`${this.selectedDate}T12:00:00`);
            this.plannedWorkouts = [];
            this.render();
            this.loadPlannedMonth();
        } else if(action.dataset.action === 'week') {
            this.view = 'week';
            this.plannedWorkouts = [];
            this.render();
            this.loadPlannedMonth();
        } else if(action.dataset.action === 'list') {
            this.view = 'list';
            this.listLimit = this.listPageSize;
            this.render();
        } else if(action.dataset.action === 'year') {
            this.view = 'year';
            this.displayMonth = new Date(`${this.selectedDate}T12:00:00`);
            this.plannedWorkouts = [];
            this.render();
            this.loadPlannedMonth();
        } else if(action.dataset.action === 'year-previous' || action.dataset.action === 'year-next') {
            this.displayMonth = new Date(
                this.displayMonth.getFullYear() + (action.dataset.action === 'year-next' ? 1 : -1),
                0,
                1,
            );
            this.plannedWorkouts = [];
            this.render();
            this.loadPlannedMonth();
        } else if(action.dataset.action === 'year-today') {
            this.displayMonth = new Date();
            this.selectedDate = isoDate();
            this.plannedWorkouts = [];
            this.render();
            this.loadPlannedMonth();
        } else if(action.dataset.action === 'previous') {
            this.displayMonth = new Date(
                this.displayMonth.getFullYear(),
                this.displayMonth.getMonth() - 1,
                1,
            );
            this.selectedDate = localDate(
                this.displayMonth.getFullYear(),
                this.displayMonth.getMonth(),
                1,
            );
            this.plannedWorkouts = [];
            this.loadPlannedMonth();
        } else if(action.dataset.action === 'next') {
            this.displayMonth = new Date(
                this.displayMonth.getFullYear(),
                this.displayMonth.getMonth() + 1,
                1,
            );
            this.selectedDate = localDate(
                this.displayMonth.getFullYear(),
                this.displayMonth.getMonth(),
                1,
            );
            this.plannedWorkouts = [];
            this.loadPlannedMonth();
        } else if(action.dataset.action === 'today') {
            this.displayMonth = new Date();
            this.selectedDate = isoDate();
            this.plannedWorkouts = [];
            this.loadPlannedMonth();
        } else if(action.dataset.action === 'remove') {
            const entries = this.getStoredEntries();
            if(!entries) return;
            this.save(entries.filter((entry) => entry.id !== action.dataset.entry));
        } else if(action.dataset.action === 'start') {
            const entry = this.entriesForDate(action.dataset.entryDate || this.selectedDate).find(
                (item) => String(item.workout?.id || '') === action.dataset.workout,
            );
            const workout = entry?.workout;
            if(!workout) return;
            if(this.watchStatus === 'started' || this.watchStatus === 'paused') {
                this.actionMessage = 'Stop the current ride before starting another workout.';
                this.render();
                return;
            }

            this.actionMessage = '';
            if(entry.source === 'coaching') {
                xf.dispatch('ui:coaching:select', workout);
                return;
            }
            xf.dispatch('workout', workout);
            xf.dispatch('ui:page-set', 'home');
            xf.dispatch('ui:watchStart');
            xf.dispatch('ui:workoutStart');
            return;
        } else {
            return;
        }

        this.render();
    }

    // Schedule a library workout on the selected day. Re-read storage first so entries
    // added in another tab are retained; save a reference rather than a duplicate workout.
    onSubmit(event) {
        if(!event.target.matches('.training-calendar--form')) return;
        event.preventDefault();

        const workoutId = new FormData(event.target).get('workout');
        const workout = this.workouts.find((item) => String(item.id) === workoutId);
        if(!workout) return;

        const entries = this.getStoredEntries();
        if(!entries) return;
        const nextEntries = [...entries, {
            id: `calendar-${Date.now()}-${Math.random().toString(36).slice(2)}`,
            date: this.selectedDate,
            name: workout.meta?.name || 'Workout',
            workoutId: String(workout.id),
        }];
        this.save(nextEntries);
        this.render();
    }
}

customElements.define('training-calendar', TrainingCalendar);

export { TrainingCalendar, localDate };
