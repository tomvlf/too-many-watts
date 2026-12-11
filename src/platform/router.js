/**
 * Owns hash-route parsing and current-navigation state for the platform shell.
 * Rendering and page data remain in ui.js.
 */
export const routes = Object.freeze({
    dashboard: ['Overview', 'Your training, in focus'],
    calendar: ['Calendar', 'Make room for progress'],
    coach: ['Coach', 'Your plan, built around you'],
    library: ['Workout library', 'Find your next session'],
    'pace-guide': ['Running pace guide', 'One reference for every run'],
    workout: ['Workout details', 'Know the work ahead'],

    outdoor: ['Start outdoor activity', 'Choose a sport and begin tracking'],
    activity: ['Activity', 'One session, every detail'],
    player: ['Train now', 'One interval at a time'],
    progress: ['Progress', 'Consistency, made visible'],
    heatmap: ['Route heatmap', 'Every recorded route, at a glance'],
    climbs: ['Climbs', 'Every hill, every ascent'],
    settings: ['Settings', 'Your profile, devices and integrations'],
});

export const mobileTabs = Object.freeze([
    ['dashboard', 'Today'],
    ['calendar', 'Calendar'],
    ['player', 'Train now'],
    ['progress', 'Progress'],
]);

export const moreRoutes = Object.freeze([
    'outdoor', 'coach', 'library', 'heatmap', 'climbs', 'settings',
]);

/** Retired routes that now live inside another page. */
export const routeAliases = Object.freeze({
    devices: 'settings',
    plan: 'coach',
    activities: 'calendar',
    segments: 'climbs',
});

export const openOnMobile = new Set(['Up next', 'workout-notes', 'calendar-month']);

/**
 * Split a #/page/item address into the page to show and the item selected on it. Unknown page
 * names fall back to the dashboard, and retired names are redirected to the page that replaced
 * them, following alias chains (plan -> coach) until a live route is reached.
 */
export function parsePlatformRoute(hash) {
    const [name, id] = String(hash || '').replace(/^#\/?/, '').split('/');
    let selectedId = '';
    try { selectedId = decodeURIComponent(id || ''); }
    catch { selectedId = ''; }
    let route = name;
    const seen = new Set();
    while(Object.hasOwn(routeAliases, route) && !seen.has(route)) {
        seen.add(route);
        route = routeAliases[route];
    }
    return {
        route: Object.hasOwn(routes, route) || route === 'editor' ? route : 'dashboard',
        selectedId,
    };
}
