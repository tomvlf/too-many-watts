/**
 * Owns hash-route parsing and current-navigation state for the platform shell.
 * Rendering and page data remain in ui.js.
 */
export const routes = Object.freeze({
    dashboard: ['Overview', 'Your training, in focus'],
    calendar: ['Calendar', 'Make room for progress'],
    coach: ['Coach', 'Guidance grounded in your training'],
    library: ['Workout library', 'Find your next session'],
    'pace-guide': ['Running pace guide', 'One reference for every run'],
    workout: ['Workout details', 'Know the work ahead'],
    activity: ['Activity details', 'Your recorded training'],
    player: ['Ride', 'One interval at a time'],
    progress: ['Progress', 'Consistency, made visible'],
    heatmap: ['Route heatmap', 'Every recorded route, at a glance'],
    segments: ['Segments', 'Your segments, your records'],
    settings: ['Settings', 'Your profile, devices and integrations'],
});

export const mobileTabs = Object.freeze([
    ['dashboard', 'Today'],
    ['calendar', 'Calendar'],
    ['player', 'Ride'],
    ['coach', 'Coach'],
]);

export const moreRoutes = Object.freeze([
    'library', 'progress', 'heatmap', 'segments', 'settings',
]);

/** Retired routes that now live inside another page. */
export const routeAliases = Object.freeze({
    devices: 'settings',
    plan: 'coach',
    activities: 'calendar',
});

export const openOnMobile = new Set(['Up next', 'workout-notes', 'calendar-month']);

/**
 * Split a #/page/item address into the page to show and the item selected on it. Unknown page
 * names fall back to the dashboard, and retired names are redirected to the page that replaced
 * them.
 */
export function parsePlatformRoute(hash) {
    const [name, id] = String(hash || '').replace(/^#\/?/, '').split('/');
    let selectedId = '';
    try { selectedId = decodeURIComponent(id || ''); }
    catch { selectedId = ''; }
    return {
        route: Object.hasOwn(routes, name) || name === 'editor' || Object.hasOwn(routeAliases, name)
            ? routeAliases[name] || name : 'dashboard',
        selectedId,
    };
}
