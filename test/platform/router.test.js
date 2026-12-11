/** @jest-environment jsdom */
import { parsePlatformRoute, routes, mobileTabs, moreRoutes } from '../../src/platform/router.js';

test('parses known routes and workout IDs safely', () => {
    expect(parsePlatformRoute('#/workout/builtin-4')).toEqual({
        route: 'workout',
        selectedId: 'builtin-4',
    });
    expect(parsePlatformRoute('#/unknown/item')).toEqual({
        route: 'dashboard',
        selectedId: 'item',
    });
    expect(parsePlatformRoute('#/activity/ride%2F1')).toEqual({
        route: 'activity',
        selectedId: 'ride/1',
    });
});

test('falls back safely for malformed route IDs', () => {
    expect(parsePlatformRoute('#/workout/%E0%A4%A')).toEqual({
        route: 'workout',
        selectedId: '',
    });
});

test('keeps the platform route and mobile navigation catalog together', () => {
    expect(routes.player).toEqual(['Train now', 'One interval at a time']);
    expect(routes.outdoor).toEqual(['Start outdoor activity', 'Choose a sport and begin tracking']);
    expect(parsePlatformRoute('#/outdoor')).toEqual({route: 'outdoor', selectedId: ''});
    expect(parsePlatformRoute('#/pace-guide')).toEqual({route: 'pace-guide', selectedId: ''});
    expect(parsePlatformRoute('#/heatmap')).toEqual({route: 'heatmap', selectedId: ''});
    expect(routes.heatmap[0]).toBe('Route heatmap');
    expect(mobileTabs.map(([route]) => route)).toEqual(['dashboard', 'calendar', 'player', 'progress']);
    expect(moreRoutes).not.toContain('progress');
    expect(moreRoutes).toContain('outdoor');
    expect(moreRoutes).toContain('heatmap');
    expect(moreRoutes).not.toContain('segments');
    expect(moreRoutes).toContain('climbs');
    expect(moreRoutes).toContain('settings');
    expect(moreRoutes).not.toContain('devices');
});

test('sends the retired segments route to the climbs page', () => {
    expect(parsePlatformRoute('#/segments')).toEqual({route: 'climbs', selectedId: ''});
    expect(parsePlatformRoute('#/segments/seg-1')).toEqual({route: 'climbs', selectedId: 'seg-1'});
    expect(routes.segments).toBeUndefined();
    expect(moreRoutes).not.toContain('segments');
});

test('sends the retired devices route to settings', () => {
    expect(parsePlatformRoute('#/devices')).toEqual({route: 'settings', selectedId: ''});
    expect(routes.devices).toBeUndefined();
});

test('sends the retired training plan route to the coach page', () => {
    expect(parsePlatformRoute('#/plan')).toEqual({route: 'coach', selectedId: ''});
    expect(routes.plan).toBeUndefined();
    expect(moreRoutes).not.toContain('plan');
});

test('routes the coach page and its menu entries', () => {
    expect(parsePlatformRoute('#/coach')).toEqual({route: 'coach', selectedId: ''});
    expect(routes.coach).toEqual(['Coach', 'Your plan, built around you']);
    expect(moreRoutes).toContain('coach');
    expect(mobileTabs.some(([route]) => route === 'coach')).toBe(false);
});

test('routes the activity page and its per-activity detail addresses', () => {
    expect(routes.activity).toEqual(['Activity', 'One session, every detail']);
    expect(parsePlatformRoute('#/activity')).toEqual({route: 'activity', selectedId: ''});
    expect(parsePlatformRoute('#/activity/ride-42')).toEqual({route: 'activity', selectedId: 'ride-42'});
});

test('sends the retired activities route to the calendar page', () => {
    expect(parsePlatformRoute('#/activities')).toEqual({route: 'calendar', selectedId: ''});
    expect(routes.activities).toBeUndefined();
    expect(moreRoutes).not.toContain('activities');
});
