/**
 * Filters and displays the workout library already loaded in the browser. The same results serve
 * desktop and mobile; mobile receives a page-size limit from the platform. Rendering changes no
 * workout data and makes no network request. Imported names/descriptions are interpolated into
 * `html` templates so they are displayed as text.
 */
import { cadenceSummary, minutes, number, profileGraph, mobileDetails } from './format.js';
import { html } from '../html.js';

export const initialLibraryFilters = () => ({
    search: '', category: '', type: 'all', sport: 'all', duration: 'all', sort: 'original',
});

const workoutType = workout => Array.isArray(workout.points) ? 'course' : 'workout';
const hasMetric = value => Number.isFinite(value) && value > 0;

/**
 * Sort by duration or distance while keeping entries without a usable measurement after those with
 * known values, in either sort direction.
 */
function compareMetric(left, right, key, descending = false) {
    const a = left.meta[key], b = right.meta[key];
    if(!hasMetric(a)) return hasMetric(b) ? 1 : 0;
    if(!hasMetric(b)) return -1;
    return descending ? b - a : a - b;
}

/** A workout is a run when its ZWO metadata says so; missing metadata means bike. */
export const isRun = workout => workout?.meta?.sportType === 'run';

/**
 * Apply keyword, category, sport, workout/course and duration filters, then sort the resulting
 * copy. The original library order is left untouched.
 */
export function filterWorkouts(workouts, filters) {
    const query = filters.search.toLowerCase();
    const filtered = workouts.filter(workout => {
        const {name, category, duration} = workout.meta;
        if(!`${name} ${category || ''}`.toLowerCase().includes(query)) return false;
        if(filters.category && category !== filters.category) return false;
        if(filters.type !== 'all' && workoutType(workout) !== filters.type) return false;
        if(filters.sport !== 'all' && isRun(workout) !== (filters.sport === 'run')) return false;
        if(filters.duration !== 'all') {
            if(!hasMetric(duration)) return false;
            if(filters.duration === 'short' && duration > 1800) return false;
            if(filters.duration === 'medium' && (duration <= 1800 || duration > 3600)) return false;
            if(filters.duration === 'long' && duration <= 3600) return false;
        }
        return true;
    });

    if(filters.sort === 'name') filtered.sort((a, b) => a.meta.name.localeCompare(b.meta.name));
    if(filters.sort === 'duration') filtered.sort((a, b) => compareMetric(a, b, 'duration'));
    if(filters.sort === 'distance') filtered.sort((a, b) => compareMetric(a, b, 'distance', true));
    return filtered;
}

/** Build one dropdown choice for the filter panel, marking the currently selected value. */
const option = (value, label, selected) =>
    html`<option value="${value}"${value === selected ? ' selected' : ''}>${label}</option>`;

/**
 * Build one selectable workout/course preview, displaying only known metrics.
 */
function workoutCard(workout) {
    const {name, category, duration, distance} = workout.meta;
    const type = workoutType(workout) === 'course' ? 'Course'
        : isRun(workout) ? 'Run workout' : 'Ride workout';
    const metrics = [];
    if(hasMetric(duration)) metrics.push(['Duration', minutes(duration)]);
    if(hasMetric(distance)) metrics.push(['Distance', `${number(distance / 1000, 1)} km`]);
    if(workout.intervals?.length) metrics.push(['Intervals', number(workout.intervals.length)]);
    if(type !== 'Course') metrics.push(['Cadence', type === 'Run workout' ? 'By effort'
        : cadenceSummary((workout.intervals || []).flatMap(interval => interval.steps || []))]);
    metrics.push(['Type', type]);

    return html`<article class="workout-card">
        <div class="workout-card-content">
            <h2><a class="workout-card-link" href="#/workout/${encodeURIComponent(workout.id)}"
                aria-label="View workout: ${name}">${name}</a></h2>
            <p class="workout-card-category">${category || type}</p>
            <dl class="workout-card-metrics">${metrics.map(([label, value]) =>
                html`<div><dt>${label}</dt><dd>${value}</dd></div>`)}</dl>
        </div>
        <div class="workout-card-profile">${profileGraph(workout)}</div>
    </article>`;
}

/**
 * Build filters, result counts, cards and optional pagination. Clamp a stale page index after
 * filtering so the user is not left on a nonexistent page.
 */
export function renderLibrary(workouts, filters, {page = 0, pageSize = Infinity} = {}) {
    const filtered = filterWorkouts(workouts, filters);
    const pages = Math.ceil(filtered.length / pageSize);
    const currentPage = Math.max(0, Math.min(page, pages - 1));
    const visible = Number.isFinite(pageSize) ? filtered.slice(currentPage * pageSize, (currentPage + 1) * pageSize) : filtered;
    const categories = [...new Set(workouts.map(workout => workout.meta.category)
        .filter(category => typeof category === 'string' && category.trim()))].sort((a, b) => a.localeCompare(b));
    const results = filtered.length ? visible.map(workoutCard) :
        html`<div class="library-empty">${workouts.length ? 'No workouts match your search.' :
            'Your workout library is empty. Import a workout to get started.'}</div>`;

    return html`<section class="library">
        <div class="library-toolbar">
            <p class="library-count" role="status" aria-live="polite" aria-atomic="true">Showing ${filtered.length} of ${workouts.length} ${workouts.length === 1 ? 'workout' : 'workouts'}</p>
            <div class="library-actions">
                <label class="button secondary library-import">Import .ZWO / .FIT course<input type="file" id="platform-upload" accept=".zwo,.fit" multiple></label>
                <a class="button secondary" href="#/editor">Workout editor</a>
                <a class="button secondary" href="#/pace-guide">Running pace guide</a>
            </div>
        </div>
        <div class="library-layout">
            <aside class="panel library-filters" aria-labelledby="library-filters-heading">
                <p class="eyebrow">Explore your library</p>
                <h2 id="library-filters-heading">Find a workout</h2>
                <label class="library-keywords">Keywords<input type="search" id="workout-search" aria-controls="library-results" placeholder="Name or category" value="${filters.search}"></label>
                ${mobileDetails('library-filters', 'Filters & sorting', html`
                <div class="library-filter-fields">
                    <label>Category<select id="workout-category" aria-controls="library-results">
                        ${option('', 'All categories', filters.category)}${categories.map(category => option(category, category, filters.category))}
                    </select></label>
                    <label>Type<select id="workout-type" aria-controls="library-results">
                        ${option('all', 'All types', filters.type)}${option('workout', 'Workouts', filters.type)}${option('course', 'Courses', filters.type)}
                    </select></label>
                    <label>Sport<select id="workout-sport" aria-controls="library-results">
                        ${option('all', 'All sports', filters.sport)}${option('bike', 'Cycling', filters.sport)}${option('run', 'Running', filters.sport)}
                    </select></label>
                    <label>Duration<select id="workout-duration" aria-controls="library-results">
                        ${option('all', 'Any duration', filters.duration)}${option('short', '30 min or less', filters.duration)}
                        ${option('medium', 'Over 30 to 60 min', filters.duration)}${option('long', 'Over 60 min', filters.duration)}
                    </select></label>
                    <label>Sort by<select id="workout-sort" aria-controls="library-results">
                        ${option('original', 'Library order', filters.sort)}${option('name', 'Name A-Z', filters.sort)}
                        ${option('duration', 'Shortest duration', filters.sort)}${option('distance', 'Longest distance', filters.sort)}
                    </select></label>
                </div>
                <button class="secondary library-reset" type="button" data-library-reset>Clear filters</button>`)}
            </aside>
            <div class="library-results" id="library-results"><div class="workout-grid">${results}</div>
                ${pages > 1 ? html`<nav class="library-pages" aria-label="Workout pages">
                    <button class="secondary" data-library-page="${currentPage - 1}" ${currentPage === 0 ? 'disabled' : ''}>Previous</button>
                    <span role="status">Page ${currentPage + 1} of ${pages}</span>
                    <button class="secondary" data-library-page="${currentPage + 1}" ${currentPage + 1 === pages ? 'disabled' : ''}>Next</button>
                </nav>` : ''}</div>
        </div>
    </section>`;
}
