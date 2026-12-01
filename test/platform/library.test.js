/** @jest-environment jsdom */
/**
 * Checks keyword/category/type/duration filters, stable sorting, mobile pagination and accessible
 * workout cards. Missing metrics must sort last; imported names must remain safe text; prescribed
 * cadence must remain distinct from self-selected cadence.
 */
import { filterWorkouts, initialLibraryFilters, renderLibrary } from '../../src/platform/library.js';

const workouts = [
    {id: 'short', meta: {name: 'Tempo', category: 'Tempo', duration: 1800},
        intervals: [{steps: [{duration: 1800, power: .8}]}]},
    {id: 'medium', meta: {name: 'Base', category: 'Endurance', duration: 1801},
        intervals: [{steps: [{duration: 1801, power: .6}]}]},
    {id: 'hour', meta: {name: 'Steady', category: 'Endurance', duration: 3600},
        intervals: [{steps: [{duration: 3600, power: .7}]}]},
    {id: 'long', meta: {name: 'Long ride', category: 'Endurance', duration: 3601},
        intervals: [{steps: [{duration: 3601, power: .7}]}]},
    {id: 'climb', meta: {name: 'Climb', category: 'Course', distance: 12500},
        points: [{x: 0, y: 100}, {x: 12500, y: 300}]},
    {id: 'flat', meta: {name: 'Flat', category: 'Course', distance: 2000},
        points: [{x: 0, y: 20}, {x: 2000, y: 20}]},
];
const ids = result => result.map(workout => workout.id);
const filtered = overrides => filterWorkouts(workouts, {...initialLibraryFilters(), ...overrides});

test('mobile pagination bounds visible cards without removing search results', () => {
    const root = document.createElement('div');
    root.innerHTML = renderLibrary(workouts, initialLibraryFilters(), {page: 0, pageSize: 2});
    expect(root.querySelectorAll('.workout-card')).toHaveLength(2);
    expect(root.querySelector('[data-library-page="-1"]').disabled).toBe(true);
    expect(root.textContent).toContain('Page 1 of 3');
    root.innerHTML = renderLibrary(workouts, initialLibraryFilters(), {page: 99, pageSize: 2});
    expect(root.querySelectorAll('.workout-card')).toHaveLength(2);
    expect(root.textContent).toContain('Page 3 of 3');
    expect(root.querySelector('[data-library-page="3"]').disabled).toBe(true);
    root.innerHTML = renderLibrary(workouts, initialLibraryFilters());
    expect(root.querySelectorAll('.workout-card')).toHaveLength(6);
    expect(root.querySelector('.library-pages')).toBeNull();
});

test('search and filters combine using actual categories, workout type and duration boundaries', () => {
    expect(ids(filtered({search: 'ENDURANCE'}))).toEqual(['medium', 'hour', 'long']);
    expect(ids(filtered({search: 'ba', category: 'Endurance'}))).toEqual(['medium']);
    expect(ids(filtered({type: 'course'}))).toEqual(['climb', 'flat']);
    expect(ids(filtered({type: 'workout', category: 'Endurance'}))).toEqual(['medium', 'hour', 'long']);
    expect(ids(filtered({duration: 'short'}))).toEqual(['short']);
    expect(ids(filtered({duration: 'medium'}))).toEqual(['medium', 'hour']);
    expect(ids(filtered({duration: 'long'}))).toEqual(['long']);
    expect(filtered({type: 'course', duration: 'short'})).toEqual([]);
});

test('sorts without mutating library order and keeps missing metrics last', () => {
    expect(ids(filtered({sort: 'name'}))).toEqual(['medium', 'climb', 'flat', 'long', 'hour', 'short']);
    expect(ids(filtered({sort: 'duration'}))).toEqual(['short', 'medium', 'hour', 'long', 'climb', 'flat']);
    expect(ids(filtered({sort: 'distance'}))).toEqual(['climb', 'flat', 'short', 'medium', 'hour', 'long']);
    expect(ids(workouts)).toEqual(['short', 'medium', 'hour', 'long', 'climb', 'flat']);
});

test('renders accessible cards, actual profiles and safe user-supplied names and categories', () => {
    const unsafe = {id: 'custom/"<id>', meta: {name: '<img src=x onerror=alert(1)>', category: '"<script>'},
        intervals: [{steps: [{duration: 120, power: 1.1}]}]};
    const container = document.createElement('div');
    container.innerHTML = renderLibrary([...workouts, unsafe], initialLibraryFilters());
    const layout = container.querySelector('.library-layout');
    expect(layout.firstElementChild.matches('aside.library-filters')).toBe(true);
    expect(layout.lastElementChild.id).toBe('library-results');
    expect(container.querySelector('.library-count').textContent).toBe('Showing 7 of 7 workouts');
    expect(container.querySelectorAll('.workout-card')).toHaveLength(7);
    expect(container.querySelector('[aria-label="Workout target power profile"]')).not.toBeNull();
    expect(container.querySelector('[aria-label="Course elevation profile"]')).not.toBeNull();
    const card = container.querySelectorAll('.workout-card')[6];
    expect(card.querySelector('h2').textContent).toBe(unsafe.meta.name);
    expect(card.querySelector('a').getAttribute('href')).toBe(`#/workout/${encodeURIComponent(unsafe.id)}`);
    expect(container.querySelectorAll('img, script')).toHaveLength(0);
    expect([...container.querySelector('#workout-category').options].some(item => item.value === unsafe.meta.category)).toBe(true);
});

test('distinguishes an empty library from no matching results', () => {
    expect(String(renderLibrary([], initialLibraryFilters()))).toContain('Your workout library is empty.');
    expect(String(renderLibrary(workouts, {...initialLibraryFilters(), search: 'unmatched'})))
        .toContain('No workouts match your search.');
});

test('shows cadence targets and explicitly marks unprescribed portions', () => {
    const drill = {id: 'drill', meta: {name: 'Drill', category: 'Technique', duration: 1800},
        intervals: [{steps: [{duration: 300, power: .5}, {duration: 60, power: .6, cadence: 95},
            {duration: 120, power: .5, cadence: 80}]}]};
    const container = document.createElement('div');
    container.innerHTML = renderLibrary([drill, workouts[0], workouts[4]], initialLibraryFilters());
    const cards = container.querySelectorAll('.workout-card');
    expect(cards[0].textContent).toContain('80–95 rpm / self-selected');
    expect(cards[1].textContent).toContain('CadenceSelf-selected');
    expect(cards[2].textContent).not.toContain('Cadence');
});

test('sport filter keeps running workouts in the library and labels their cards', () => {
    const runs = [
        {id: 'run-tempo', meta: {name: 'Run Continuous Tempo', category: 'Tempo', duration: 2400, sportType: 'run'},
            intervals: [{steps: [{duration: 2400, power: 1.0}]}]},
        {id: 'ride-tempo', meta: {name: 'Tempo Block', category: 'Tempo', duration: 2400, sportType: 'bike'},
            intervals: [{steps: [{duration: 2400, power: .9}]}]},
        {id: 'legacy', meta: {name: 'Legacy ride', category: 'Base', duration: 3600},
            intervals: [{steps: [{duration: 3600, power: .7}]}]},
    ];
    const all = filterWorkouts(runs, {...initialLibraryFilters(), sport: 'all'});
    expect(all.map(w => w.id)).toEqual(['run-tempo', 'ride-tempo', 'legacy']);
    expect(filterWorkouts(runs, {...initialLibraryFilters(), sport: 'run'}).map(w => w.id)).toEqual(['run-tempo']);
    expect(filterWorkouts(runs, {...initialLibraryFilters(), sport: 'bike'}).map(w => w.id)).toEqual(['ride-tempo', 'legacy']);
    const container = document.createElement('div');
    container.innerHTML = renderLibrary(runs, {...initialLibraryFilters(), sport: 'run'});
    const card = container.querySelector('.workout-card');
    expect(card.textContent).toContain('Run workout');
    expect(card.textContent).toContain('CadenceBy effort');
    container.innerHTML = renderLibrary(runs, {...initialLibraryFilters(), sport: 'bike'});
    expect(container.querySelector('.workout-card').textContent).toContain('Ride workout');
    expect(container.querySelector('#workout-sport')).not.toBeNull();
    expect([...container.querySelectorAll('#workout-sport option')].map(o => o.value)).toEqual(['all', 'bike', 'run']);
    expect(container.querySelector('a[href="#/pace-guide"]').textContent).toContain('Running pace guide');
});
