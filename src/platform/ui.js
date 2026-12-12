/**
 * Assembles the main interface around the ride engine and existing custom screen elements. A route
 * is the page name after #/ in the address; rendering builds that page's HTML, while ride readings
 * update in place to avoid rebuilding controls each second. Mobile layout is selected at 700 pixels
 * or less and can change without restarting a ride. Markup is built with `html`, so user/provider
 * text is inserted as text, and every DOM sink goes through `setHTML`/`insertHTML`.
 *
 * Section map (line numbers shift as the file changes; regenerate with: grep -nE "^(export )?(async )?(function|class|const) " src/platform/ui.js):
 *   L41     const icon - svg shell wrapping line-icon path data
 *   L43     const dot - small filled circle used inside icons
 *   L44     const icons - line-icon set for navigation, settings and cards
 *   L54     const devices - friendly labels for controllable devices
 *   L59     const stepSignature - power/cadence/slope key used to compare steps
 *   L66     function workoutBlocks - flat steps collapsed into ramp/repeat display blocks
 *   L160    export async function launchPlatform - platform shell, navigation and route bootstrap entry point
 */

import { xf } from '../functions.js';
import intervals from '../models/intervals.js';
import mistral from '../models/mistral.js';
import strava from '../models/strava.js';
import { ELEVATION_ATTRIBUTION, externalElevationEnabled,
    setExternalElevationEnabled } from '../models/elevation.js';
import { coachingData, coachingService } from '../coaching/service.js';
import { toAppWorkout } from '../coaching/workouts.js';
import { DEFAULTS, SPORTS, HR_ZONE_MODELS, HR_ZONE_REFERENCES,
    addDays, localDay, positive, sportForGoalType, sportOf, heartRateZonesFor,
    zoneReferenceValue, heartRateZonesAutoFor } from '../coaching/domain.js';
import { estimateFtp } from '../analysis/ftp.js';
import { thresholdPaceFromHistory, describeRunPaces, formatPace, isRunWorkout, paceForIntensity, parsePace, runEffortZone, runningPaceReference } from '../coaching/running.js';
import { todayRecommendation, visibleCoachText } from '../coaching/microcycle-summary.js';
import { DAILY_GOAL_LABELS, DAILY_HORIZONS, normalizeQuickGoal, quickProfile, missingQuickProfileFields, quickGoalTypes } from '../coaching/daily-coach.js';
import { escape, cadenceSummary, minutes, number, time, today, trainingSummary, profileGraph, mobileDetails,
    activityStreaks, weeklyLoadChart } from './format.js';
import { pmcSeries } from '../analysis/load-chart.js';
import { pmcSvg } from '../views/analysis.js';
import { html, raw, setHTML, insertHTML } from '../html.js';
import { renderActivityStreamData, renderActivityDetailPage, renderActivityRouteLarge, loadLabels } from './activities.js';
import { renderActivityAnalysisPanel } from '../views/activity-report.js';
import { setStopDialog } from '../activity/stop-dialog.js';
import { initInteractiveMaps } from '../views/interactive-map.js';
import { fillHeatmap } from '../views/heatmap.js';
import {initialClimbFilters, fillClimbs} from '../views/climbs.js';
import { loadSimilarEfforts, renderSimilarEfforts } from './similar-activities.js';
import { fillProgressAnalysis, withPowerStreams, activityRoutes } from './progress-analysis.js';import { getActivityData, decodeActivityData } from '../storage/activity-data.js';
import { putSegment } from '../storage/segments.js';
import { automaticSegmentDiscoveryAvailable, automaticSegmentDiscoveryEnabled,
    discoveryProgressPercent, runAutomaticSegmentDiscovery,
    setAutomaticSegmentDiscovery, segmentDiscoveryIsCurrent,
    scanImportedClimbRoutes, withSegmentLock } from '../storage/segment-discovery.js';
import { safeDownloadName } from '../file.js';
import { uuid } from '../storage/uuid.js';
import { initialLibraryFilters, renderLibrary } from './library.js';
import { renderRunningPaceGuide } from './running-pace-guide.js';
import { ridePowerZone, rideTimeline, ridePosition, rideProfile, runTimeline, runProfile,
    sessionStatus, describeNextStep } from './ride.js';
import { mountVersions, versionMarkup } from './version.js';
import { requestPersistentStorage, storageStatus } from '../storage/persist.js';
import {openMistralChatStorage} from '../storage/mistral-chat.js';
import { routes, mobileTabs, moreRoutes, openOnMobile, parsePlatformRoute } from './router.js';
import { ACTION_EVENTS, ACTIVITY_EVENTS, AI_EVENTS, APP_EVENTS, COACH_EVENTS, DB_EVENTS, MODEL_EVENTS, UI_EVENTS, WATCH_EVENTS } from '../state/events.js';
/**
 * Draw the small line icons used in navigation, settings and cards. `icon` wraps path data in a
 * shared svg shell; `dot` adds the round marks some icons are built from.
 */
const icon = paths => html`<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false" fill="none"
    stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${raw(paths)}</svg>`;
const dot = (x, y) => html`<circle cx="${x}" cy="${y}" r="1.6" fill="currentColor" stroke="none"/>`;
const icons = {
    dashboard: icon('<path d="M3.5 11 12 4l8.5 7"/><path d="M5.5 9.5V20h13V9.5"/><path d="M10 20v-5h4v5"/>'),
    calendar: icon('<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>'),
    player: icon('<circle cx="6" cy="16" r="3.5"/><circle cx="18" cy="16" r="3.5"/><path d="M6 16h5.5L9.5 9h6L18 16M6 16 9.5 9M11.5 16l4-7M9.5 9l-.4-1.5M7.6 7.5h3M15.5 9 15 6.5h2"/>'),
    coach: icon('<path d="M4 5h16v11h-9l-4 4v-4H4z"/><path d="M8 9h8M8 12.5h5"/>'),
    more: icon(`${dot(5.5, 12)}${dot(12, 12)}${dot(18.5, 12)}`),
    library: icon(`<path d="M9 6.5h11M9 12h11M9 17.5h11"/>${dot(4.5, 6.5)}${dot(4.5, 12)}${dot(4.5, 17.5)}`),
    progress: icon('<path d="M6 19v-6M12 19V6M18 19v-9"/>'),
    heatmap: icon('<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/>'),
    climbs: icon('<path d="m3 19 6-9 3 4 3-7 6 12"/><path d="M15 7h6v6"/>'),
    settings: icon('<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>'),
};
const devices = {
    controllable: 'Smart trainer', heartRateMonitor: 'Heart rate',
    powerMeter: 'Power meter', speedCadenceSensor: 'Speed / cadence',
};
import { card, link, empty, stat } from './markup.js';
const stepSignature = step => [step.power, step.cadence, step.slope].map(value =>
    Number.isFinite(value) ? value : '').join(':');

/**
 * Collapse a workout's flat step list into display blocks: a run of steps moving one way becomes a
 * ramp, and a repeated step pattern becomes one block carrying a repeat count.
 */
function workoutBlocks(workout) {
    const steps = (workout?.intervals || []).flatMap(interval => interval.steps || []);
    const blocks = [];
    for(let index = 0; index < steps.length;) {
        const first = steps[index];
        let end = index + 1;
        let direction = 0;
        while(end < steps.length) {
            const previous = steps[end - 1];
            const current = steps[end];
            const sameMode = previous.duration === current.duration &&
                previous.cadence === current.cadence &&
                previous.slope === current.slope &&
                Number.isFinite(previous.power) && Number.isFinite(current.power);
            const delta = current.power - previous.power;
            if(!sameMode || direction * delta < 0) break;
            const nextDirection = Math.sign(delta);
            if(direction && nextDirection && direction !== nextDirection) break;
            direction = nextDirection || direction;
            end += 1;
        }
        if(end - index >= 3 && direction) {
            const rampSteps = steps.slice(index, end);
            blocks.push({steps: [first, steps[end - 1]], repeats: 1,
                totalDuration: rampSteps.reduce((total, step) => total + step.duration, 0),
                ramp: direction > 0 ? 'Build' : 'Ease'});
            index = end;
            continue;
        }
        let best = null;
        for(const patternSize of [2, 1]) {
            if(index + patternSize > steps.length) continue;
            const pattern = steps.slice(index, index + patternSize).map(stepSignature);
            let repeats = 0;
            while(index + (repeats + 1) * patternSize <= steps.length &&
                pattern.every((signature, offset) =>
                    stepSignature(steps[index + repeats * patternSize + offset]) === signature)) {
                repeats += 1;
            }
            if(repeats >= 2 && (!best || repeats * patternSize > best.steps.length * best.repeats)) {
                best = {steps: steps.slice(index, index + patternSize), repeats,
                    totalDuration: steps.slice(index, index + repeats * patternSize)
                        .reduce((total, step) => total + step.duration, 0)};
            }
        }
        if(best) {
            blocks.push(best);
            index += best.steps.length * best.repeats;
            continue;
        }
        const step = steps[index];
        blocks.push({steps: [step], repeats: 1, totalDuration: step.duration});
        index += 1;
    }
    return blocks;
}

/**
 * Draw a compact, local-only route sketch from the live GPS point list. It uses one SVG and
 * never loads map tiles or a third-party map library.
 */
function outdoorRouteMap(points) {
    const route = (Array.isArray(points) ? points : []).filter(point =>
        Array.isArray(point) && point.length >= 2 &&
        Number.isFinite(point[0]) && Number.isFinite(point[1]));
    if(route.length < 2) {
        return html`<div class="ride-route-map--empty">
            <svg viewBox="0 0 320 140" role="img" aria-label="Waiting for the current GPS route">
                <path d="M20 70h280" class="ride-route-grid"/>
                <path d="M160 20v100" class="ride-route-grid"/>
            </svg>
            <span>Waiting for GPS</span>
        </div>`;
    }
    const lats = route.map(point => point[0]);
    const lngs = route.map(point => point[1]);
    const north = Math.max(...lats);
    const south = Math.min(...lats);
    const east = Math.max(...lngs);
    const west = Math.min(...lngs);
    const latSpan = north - south;
    const lngSpan = east - west;
    const projected = route.map(([lat, lng]) => {
        const x = lngSpan === 0 ? 160 : 18 + ((lng - west) / lngSpan) * 284;
        const y = latSpan === 0 ? 70 : 18 + ((north - lat) / latSpan) * 104;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    const start = projected[0].split(',');
    const finish = projected.at(-1).split(',');
    return html`<svg viewBox="0 0 320 140" role="img"
        aria-label="Current GPS route, ${route.length} points">
        <path d="M18 18h284v104H18z" class="ride-route-grid"/>
        <polyline points="${projected.join(' ')}" class="ride-route-line"/>
        <circle cx="${start[0]}" cy="${start[1]}" r="4" class="ride-route-start"/>
        <circle cx="${finish[0]}" cy="${finish[1]}" r="5" class="ride-route-current"/>
    </svg>`;
}

/**
 * Applies a stored color scheme to the shell. Besides the body attribute that drives the
 * schemes.css rules, dark schemes also flip the root color-scheme and the theme-color meta
 * so browser chrome (scrollbars, toolbar) matches the page instead of staying light.
 */
export function applyColorScheme(scheme) {
    document.body.dataset.colorScheme = scheme;
    const dark = !['brand', 'paper', 'sage'].includes(scheme);
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#071827' : '#f4f7fa');
}

/**
 * Launches the main training platform shell and hosts the navigation routing logic.
 *
 * This is the app-level UI entry point: it creates the side navigation, bootstraps the
 * current route, and then lets other modules render the dashboard, calendar, plan, and
 * settings views into the same shell.
 *
 * @param {Element} root - Root DOM element that will receive the platform markup.
 * @returns {Promise<void>} Resolves after the platform shell and route plumbing are ready.
 */
export async function launchPlatform(root) {
    root.removeAttribute('role');
    let mobile = window.innerWidth <= 700;
    document.body.classList.add('platform-app');
    document.body.classList.toggle('mobile-app', mobile);
    /**
     * Apply the stored color scheme to the shell; the selector on the settings page and the
     * startup restore both dispatch db:colorScheme through the engine.
     */
    xf.sub(DB_EVENTS.field('colorScheme'), applyColorScheme);
    /**
     * Build either desktop page links or mobile tabs plus the More menu; resizing replaces only
     * this navigation, not the ride engine.
     */
    const navigation = () => mobile
        ? html`${mobileTabs.map(([route, label]) =>
            route === 'player'
                ? html`<a class="tab" data-action="train-now-tab" data-tab="${route}" href="#/${route}">${icons[route]}<span>${label}</span></a>`
                : html`<a class="tab" data-tab="${route}" href="#/${route}">${icons[route]}<span>${label}</span></a>`)}
            <button type="button" class="tab" data-tab="more" aria-expanded="false" aria-controls="more-menu">${icons.more}<span>More</span></button>`
        : Object.keys(routes).filter(r => !['workout', 'activity'].includes(r)).map(route =>
            route === 'player'
                ? html`<a href="#/player" data-action="train-now-tab">${routes[route][0]}</a>`
                : link(route, routes[route][0]));
    // The overlay must live outside .sidebar: the theme gives the pill a backdrop-filter, which
    // would turn any position:fixed descendant into viewport-relative-to-the-pill and collapse it.
    const moreMenu = () => html`<div class="more-menu" id="more-menu" hidden><div class="more-menu-panel">
        <p class="eyebrow" id="more-menu-title">More</p>
        <ul aria-labelledby="more-menu-title">${moreRoutes.map(route =>
            html`<li><a href="#/${route}">${icons[route]}<span>${routes[route][0]}</span></a></li>`)}</ul>
    </div></div>`;
    setHTML(root, html`<a class="skip-link" href="#main-content">Skip to content</a>
        <aside class="sidebar"><a class="brand" href="${mobile ? '/mobile' : '/'}" aria-label="Too Many Watts home"><span class="brand-mark" aria-hidden="true"></span><span class="brand-name">Too Many Watts</span><span class="brand-tagline">Indoor training</span></a>
            <nav aria-label="Main navigation">${navigation()}</nav>
            <div class="sidebar-bottom"><span>Train with intention.</span></div>
            ${mobile ? '' : versionMarkup({showRevision: false})}
        </aside>
        ${mobile ? moreMenu() : ''}
        <main id="main-content" tabindex="-1"><header class="platform-header">
            <div class="platform-heading"><span class="mobile-brand-mark" aria-hidden="true"></span>
                <div><p class="eyebrow" id="route-subtitle"></p><h1 id="route-title" tabindex="-1"></h1></div></div>
        </header><div id="platform-message" role="status" aria-live="polite"></div>
        <div id="ride-banner-slot"></div>
        <div id="platform-content"><p role="status">Loading your training...</p></div>
        <div id="legacy-slot"></div></main>`);
    if(!mobile) mountVersions(root);
    const legacy = document.querySelector('.wrapper');
    root.querySelector('#legacy-slot').append(legacy);
    const deviceSettings = legacy.querySelector('#view--settings-settings');
    if(deviceSettings) {
        const secondaryDevices = [...deviceSettings.querySelectorAll(':scope > .device-card')].slice(1);
        const options = deviceSettings.querySelector(':scope > .list--sub-section');
        const about = deviceSettings.querySelector(':scope > div > .page--heading')?.parentElement;
        for(const [index, section] of [...secondaryDevices, options, about].filter(Boolean).entries()) {
            const title = section.querySelector('.device-card--header--label, h2')?.textContent.trim();
            if(!title) continue;
            insertHTML(section, 'beforebegin', mobileDetails(`device-options-${index}`, title, ''));
            const disclosure = section.previousElementSibling;
            disclosure.open = !mobile;
            disclosure.querySelector('.mobile-details-body').append(section);
        }
    }
    const content = root.querySelector('#platform-content');
    const bannerSlot = root.querySelector('#ride-banner-slot');
    const message = root.querySelector('#platform-message');
    /**
     * There is one <coaching-panel> instance. The plan dashboard and setup wizard live on the
     * Coach page, so it is moved into the page's host there and parked back in its hidden legacy
     * home on every other route, before the content it sits in is replaced.
     */
    const coachPanel = legacy.querySelector('coaching-panel');
    const coachPanelHome = legacy.querySelector('#view--workouts-calendar');
    const hostCoachPanel = () => {
        if(!coachPanel) return;
        const host = content.querySelector('[data-coach-host]');
        if(route === 'coach' && host) {
            if(coachPanel.parentElement !== host) {
                host.textContent = '';
                host.append(coachPanel);
            }
        } else if(coachPanel.parentElement !== coachPanelHome) {
            coachPanelHome.append(coachPanel);
        }
    };
    let db;
    let engineModels;
    const targetPower = (value, ftp) => engineModels.ftp.toAbsolute(value, ftp);
    let route = 'dashboard';
    // Workout and editor screens keep the tab the athlete came from highlighted.
    let activeTab = 'dashboard';
    /** Highlight the current page; activity details belong to the calendar. */
    const markNavigation = () => {
        const navigationRoute = route === 'activity' ? 'calendar' : route;
        if(moreRoutes.includes(navigationRoute)) activeTab = 'more';
        else if(mobileTabs.some(([tab]) => tab === navigationRoute)) activeTab = navigationRoute;
        root.querySelectorAll('nav a').forEach(a => a.setAttribute('aria-current',
            a.getAttribute('href') === `#/${navigationRoute}` ? 'page' : 'false'));
        root.querySelectorAll('nav [data-tab]').forEach(tab => tab.classList.toggle('active', tab.dataset.tab === activeTab));
    };
    /**
     * Open/close the mobile menu, keep its accessibility state in sync and move keyboard focus to
     * the menu or back to its button when requested.
     */
    const setMoreMenu = (open, returnFocus = false) => {
        const menu = root.querySelector('#more-menu');
        const button = root.querySelector('[data-tab="more"]');
        if(!menu || !button || menu.hidden !== open) return;
        menu.hidden = !open;
        button.setAttribute('aria-expanded', String(open));
        if(open) menu.querySelector('a').focus();
        else if(returnFocus) button.focus();
    };
    let selectedId = '';
    let integration;
    let integrationLoading = false;
    let integrationSync = null;
    let stravaImport = null;
    const activityDataCache = new Map();
    let outdoorSport = null;
    let trainEnvironment = null;
    let trainNowRestDay = false;
    let trainNowSelectionRequested = false;
    let busy = false;
    let ready = false;
    const mobileSections = new Map();
    /**
     * Restore each compact section's remembered open state on mobile, always expanding desktop
     * content and sections containing an error.
     */
    const updateMobileSections = () => {
        root.querySelectorAll('[data-mobile-details]').forEach(section => {
            section.open = !mobile || Boolean(section.querySelector('[role="alert"]')) ||
                (mobileSections.get(section.dataset.mobileDetails) ?? openOnMobile.has(section.dataset.mobileDetails));
        });
    };
    root.addEventListener('toggle', event => {
        if(ready && mobile && event.target.matches('[data-mobile-details]')) {
            mobileSections.set(event.target.dataset.mobileDetails, event.target.open);
        }
    }, true);
    window.addEventListener('resize', () => {
        const nextMobile = window.innerWidth <= 700;
        if(nextMobile === mobile) return;
        mobile = nextMobile;
        document.body.classList.toggle('mobile-app', mobile);
        setHTML(root.querySelector('.sidebar nav'), html`${navigation()}`);
        const existingMenu = root.querySelector('#more-menu');
        if(mobile && !existingMenu) insertHTML(root.querySelector('#main-content'), 'beforebegin', moreMenu());
        else if(!mobile && existingMenu) existingMenu.remove();
        markNavigation();
        const sidebar = root.querySelector('.sidebar');
        let versions = sidebar.querySelector('.app-versions');
        if(!mobile && !versions) {
            insertHTML(sidebar, 'beforeend', versionMarkup({showRevision: false}));
            versions = sidebar.querySelector('.app-versions');
            mountVersions(sidebar);
        }
        if(versions) versions.hidden = mobile;
        updateMobileSections();
        if(ready && ['dashboard', 'library'].includes(route)) render();
        if(ready && route === 'calendar') legacy.querySelector('training-calendar')?.render();
    });
    let coachingError = '';
    let profileSyncError = '';
    let recoveryError = '';
    let savingRide = false;
    let ftpTestResult = null;
    let timeline;
    let state;
    let stateVersion = 0;
    let powerCurvePeriod = 'allTime';
    let heatmapFilters = {sport: 'all', dateRange: 'all', distanceRange: 'all'};
    let climbFilters = initialClimbFilters();
    let segmentDiscovery = {running: false, controller: null, message: '', error: false, progress: null};
    let discoveryRepaintPending = false;
    /**
     * Fold one discovery progress event into the visible discovery state: the phase message plus
     * a monotonically increasing bar percentage. The visible panel is updated in place:
     * re-running the full panel fill per event re-read the whole activity store for every event
     * and flashed the "Loading…" placeholder over the bar, which spiked memory until the OS
     * killed the browser. A full repaint happens only while the bar is not on screen yet
     * (discovery started without a repaint), with at most one repaint in flight.
     */
    function trackDiscoveryProgress(current) {
        const percent = discoveryProgressPercent(current);
        const progress = percent == null ? segmentDiscovery.progress
            : Math.max(segmentDiscovery.progress ?? 0, percent);
        let message = segmentDiscovery.message;
        if(current.phase === 'preparing') {
            message = `Preparing ${current.activities} eligible GPS routes…`;
        } else if(current.phase === 'matching' && current.total) {
            message = `Comparing ${current.activities} eligible GPS routes: ` +
                `${current.processed ?? 0} of ${current.total} route windows…`;
        } else if(current.phase === 'matching') {
            message = `Comparing ${current.activities} eligible GPS routes…`;
        } else if(current.phase === 'classifying') {
            message = `Splitting and classifying terrain ${current.processed} of ${current.total}…`;
        } else if(current.phase === 'deduplicating') {
            message = `Consolidating terrain candidates ${current.processed} of ${current.total}…`;
        }
        segmentDiscovery = {...segmentDiscovery, message, progress};
        if(!ready) return;
        const panel = route === 'settings' ? content.querySelector('#settings-climbs') : null;
        if(!panel) return;
        const bar = panel.querySelector('.discovery-progress');
        if(!bar) {
            if(discoveryRepaintPending) return;
            discoveryRepaintPending = true;
            void Promise.resolve(render()).finally(() => { discoveryRepaintPending = false; });
            return;
        }
        if(segmentDiscovery.running && progress != null) {
            const rounded = Math.round(progress);
            bar.setAttribute('aria-valuenow', String(rounded));
            const fill = bar.querySelector('i');
            if(fill) fill.style.width = `${rounded}%`;
        }
        const messageElement = panel.querySelector('[data-discovery-message]');
        if(messageElement && segmentDiscovery.message) messageElement.textContent = segmentDiscovery.message;
    }
    let rideDom;
    const sensorStatus = {};
    const requestedDevices = new Set();
    /**
     * Show readable status or error text and use the matching accessibility role so assistive
     * technology can announce it.
     */
    const report = (text, error = false) => {
        message.textContent = text;
        message.setAttribute('role', error ? 'alert' : 'status');
        message.classList.toggle('error', error);
    };
    const discoverySummary = result =>
        `Scanned ${result?.activitiesScanned ?? 0} activities: ${result?.created ?? 0} climbs created, ${result?.updated ?? 0} climbs updated.`;

    /**
     * Run one screen action at a time, mark the interface busy, surface failures and always release
     * the busy state.
     */
    const run = async action => {
        if(busy) return;
        busy = true;
        root.setAttribute('aria-busy', 'true');
        try { await action(); }
        catch(error) { report(error.message || 'This action could not be completed.', true); }
        finally { busy = false; root.removeAttribute('aria-busy'); }
    };
    /**
     * Review missed Coach sessions only after any history import has finished, then notify
     * interested screens of the updated data.
     */
    const refresh = async () => {
        const service = coachingService();
        if(service.syncPending) return;
        const previousData = service.data;
        await service.advance();
        if(service.data !== previousData) xf.dispatch(COACH_EVENTS.changed);
    };
    const deviceState = id => sensorStatus[id]?.startsWith('Connected') ? 'connected'
        : sensorStatus[id]?.startsWith('Connecting') ? 'connecting' : 'disconnected';
    const deviceButtons = () => html`<div class="device-buttons">${Object.entries(devices).map(([id, name]) =>
        html`<button class="secondary device-connect" data-device="${id}" data-state="${deviceState(id)}">
            <span class="device-connect--name"><i class="device-connect--dot" aria-hidden="true"></i>${name}</span>
            <span data-sensor="${id}">${sensorStatus[id] || 'Not connected'}</span>
        </button>`)}</div>`;
    /**
     * One device as a settings row: name and connection state on the left, the pairing control on
     * the right. The button keeps `data-device`/`data-state`, so the existing BLE handlers and
     * status updates keep working without a second event path.
     */
    const deviceRow = (id, name) => {
        const state = deviceState(id);
        const status = sensorStatus[id] || 'Not connected';
        return settingsRow(name, state === 'connected' ? `${status}. Choose its measurement source in the ride settings.`
            : state === 'connecting' ? `${status}. Finish pairing in the browser prompt.`
                : 'Not connected. Pair it here, then choose which measurements it supplies.',
        html`<button type="button" class="secondary device-connect" data-device="${id}" data-state="${state}">
            <span class="device-connect--name"><i class="device-connect--dot" aria-hidden="true"></i>${state === 'connected' ? 'Connected' : state === 'connecting' ? 'Connecting' : 'Connect'}</span>
            <span data-sensor="${id}">${status}</span>
        </button>`, {className: 'settings-row--device'});
    };
    const devicesGroup = () => {
        const connected = Object.values(sensorStatus).filter(status => status === 'Connected').length;
        return html`
            <p class="settings-lede">Pair the trainer and sensors that power your ride. Connections use Bluetooth from this browser; nothing is sent to a server.</p>
            ${!navigator.bluetooth ? html`<p class="settings-callout" role="alert"><strong>Web Bluetooth is unavailable.</strong>
                Use Chrome or Edge on a supported device and open Too Many Watts over HTTPS or localhost. ANT+ requires Web Serial or WebUSB.</p>` : ''}
            <div class="settings-facts">
                <div><span>Connected</span><strong>${connected} of ${Object.keys(devices).length}</strong></div>
                <div><span>Bluetooth</span><strong>${navigator.bluetooth ? 'Available' : 'Unavailable'}</strong></div>
            </div>
            ${Object.entries(devices).map(([id, name]) => deviceRow(id, name))}
            <p class="settings-note">A connected device can stay paired without supplying every reading. Choose one source per measurement in the ride screen's device settings.</p>
            ${settingsRow('Auto start', 'Start the ride automatically once you begin pedaling.',
                html`<input type="checkbox" id="ride-auto-start" ${db.sources?.autoStart !== false ? 'checked' : ''}>`,
                {for: 'ride-auto-start', helpId: 'ride-auto-start-help'})}
            ${settingsRow('Auto pause', 'Pause the ride automatically after five seconds without pedaling. Test workouts always pause manually.',
                html`<input type="checkbox" id="ride-auto-pause" ${db.sources?.autoPause !== false ? 'checked' : ''}>`,
                {for: 'ride-auto-pause', helpId: 'ride-auto-pause-help'})}
            ${settingsRow('Voice cues', 'Speak each new workout target and every GPS kilometre split during runs. Off by default; uses the beep volume.',
                html`<input type="checkbox" id="ride-voice-cues" ${db.sources?.voiceCues === true ? 'checked' : ''}>`,
                {for: 'ride-voice-cues', helpId: 'ride-voice-cues-help'})}`;
    };
    /**
     * Choose the latest available plan-change or state explanation; without one, show setup
     * guidance rather than inventing a recommendation.
     */
    const recommendation = data => data?.plan?.adaptations?.at(-1)?.reasoning ||
        state?.readiness?.reason || data?.plan?.rationale ||
        'Set your availability and a dated goal to build a plan around your life.';
    const remainingGoalDays = (goal, day) => {
        if(!goal?.date) return null;
        const remaining = Math.ceil((Date.parse(`${goal.date}T12:00:00Z`) -
            Date.parse(`${day}T12:00:00Z`)) / 86400000);
        return remaining > 0 ? remaining : 0;
    };
    const quickGoalName = type => visibleText(DAILY_GOAL_LABELS[type] || type.replaceAll('_', ' '));
    const visibleText = visibleCoachText;
    const quickSportCards = selectedSport => html`
        <button type="button" class="daily-choice ${selectedSport === 'cycling' ? 'selected' : ''}" data-daily-sport="cycling" aria-pressed="${selectedSport === 'cycling'}">
            <span class="daily-choice-icon" aria-hidden="true">${icon('<circle cx="6" cy="16" r="3.5"/><circle cx="18" cy="16" r="3.5"/><path d="M6 16h5.5L9.5 9h6L18 16M9.5 9l-.4-1.5M7.6 7.5h3"/><path d="M11.5 16l4-7"/>')}</span>
            <strong>Cycling</strong>
            <small>Bike workouts</small>
        </button>
        <button type="button" class="daily-choice ${selectedSport === 'running' ? 'selected' : ''}" data-daily-sport="running" aria-pressed="${selectedSport === 'running'}">
            <span class="daily-choice-icon" aria-hidden="true">${icon('<circle cx="12" cy="4" r="2"/><path d="M10 7l-2 5 4 2 2 7M8 12l-4 2M14 14l4 2"/>')}</span>
            <strong>Running</strong>
            <small>Run and pace</small>
        </button>`;
    const quickGoalCards = (types, selectedType) => types.map(type => html`
        <button type="button" class="daily-choice daily-goal-choice ${type === selectedType ? 'selected' : ''}" data-daily-type="${type}" aria-pressed="${type === selectedType}">
            <span class="daily-choice-icon" aria-hidden="true">${icon('<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 4V2M20 12h2"/>')}</span>
            <strong>${quickGoalName(type)}</strong>
        </button>`);
    const quickTimelineCards = (selectedDate, horizon) => html`
        ${DAILY_HORIZONS.map(option => html`
            <button type="button" class="daily-choice daily-timeline-choice ${!selectedDate && horizon === option.days ? 'selected' : ''}" data-daily-timeline="${option.days}" aria-pressed="${!selectedDate && horizon === option.days}">
                <span class="daily-choice-icon" aria-hidden="true">${icon('<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>')}</span>
                <strong>${option.label}</strong>
            </button>`)}
        <button type="button" class="daily-choice daily-timeline-choice ${selectedDate ? 'selected' : ''}" data-daily-timeline="date" aria-pressed="${selectedDate}">
            <span class="daily-choice-icon" aria-hidden="true">${icon('<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M12 12v5M9.5 14.5h5"/>')}</span>
            <strong>Choose a date</strong>
        </button>`;
    const quickGoalEditorView = data => {
        const profile = data?.profile || null;
        const sport = profile?.sport || 'cycling';
        const goal = data?.goal || null;
        const selectedSport = dailyGoalEditor?.sport || sport;
        const types = quickGoalTypes(selectedSport);
        const selectedType = dailyGoalEditor?.type || goal?.type ||
            (selectedSport === 'running' ? 'general_running' : 'general_fitness');
        const selectedDate = dailyGoalEditor?.date !== undefined
            ? dailyGoalEditor.date
            : (goal?.date || '');
        const horizon = Number(dailyGoalEditor?.horizon || 91);
        const missing = missingQuickProfileFields(profile);
        return html`<section class="daily-goal-editor panel" aria-labelledby="daily-goal-editor-title">
            <p class="eyebrow">Your goal</p>
            <h2 id="daily-goal-editor-title" tabindex="-1">${goal ? 'Edit your goal' : 'Set your goal'}</h2>
            <form id="daily-goal-form" novalidate>
                <fieldset>
                    <legend>1. Choose your sport</legend>
                    <div class="daily-choice-grid daily-sport-grid">${quickSportCards(selectedSport)}</div>
                </fieldset>
                <fieldset>
                    <legend>2. Choose your goal</legend>
                    <div class="daily-choice-grid daily-goal-grid">${quickGoalCards(types, selectedType)}</div>
                </fieldset>
                <fieldset>
                    <legend>3. Choose a timeline</legend>
                    <div class="daily-choice-grid daily-timeline-grid">${quickTimelineCards(selectedDate, horizon)}</div>
                    <label class="daily-date-field" ${selectedDate ? '' : 'hidden'}>Goal date<input type="date" name="dailyDate" value="${selectedDate}" min="${addDays(today(data), 1)}" max="${addDays(today(data), 365)}"></label>
                </fieldset>
                <input type="hidden" name="dailySport" value="${selectedSport}">
                <input type="hidden" name="dailyGoal" value="${selectedType}">
                <input type="hidden" name="dailyTimeline" value="${selectedDate ? 'date' : horizon}">
                ${missing.length ? html`<p class="coach-alert" role="alert"><strong>Before a plan can be created:</strong> ${missing.map(value => escape(value)).join(', ')}.
                    ${link('coach', 'Open Coach settings')}</p>` : ''}
                <p class="muted" data-daily-date-preview></p>
                <p class="coach-alert" role="alert" data-daily-goal-error hidden></p>
                <div class="button-row">
                    <button type="button" data-action="daily-preview">Preview goal change</button>
                    <button type="button" class="secondary" data-action="daily-cancel">Cancel</button>
                </div>
            </form>
        </section>`;
    };
    const dailyGoalCard = data => {
        if(!data?.goal) return html`<button type="button" class="daily-goal-card overview-goal-card panel" data-action="daily-edit" data-today-goal-card aria-label="Set a training goal">
            <span class="daily-choice-icon" aria-hidden="true">${icon('<path d="M4 20V5"/><path d="M4 6h12l-3 4 3 4H4"/>')}</span>
            <span class="overview-goal-copy">
                <span class="eyebrow">Your direction</span>
                <strong>Give your training a target.</strong>
                <small>Set a cycling or running goal and turn the next weeks into a clear plan.</small>
            </span>
            <span class="overview-goal-action">Set a goal <span aria-hidden="true">→</span></span>
        </button>`;
        const goal = data.goal;
        const day = today(data);
        const remaining = remainingGoalDays(goal, day);
        return html`<button type="button" class="daily-goal-card overview-goal-card panel" data-action="daily-edit" data-today-goal-card aria-label="Edit your goal">
            <span class="daily-choice-icon" aria-hidden="true">${icon('<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 4V2M20 12h2"/>')}</span>
            <span class="overview-goal-copy">
                <span class="eyebrow">${data.profile?.sport === 'running' ? 'Running goal' : 'Cycling goal'}</span>
                <strong>${visibleText(goal.name || quickGoalName(goal.type))}</strong>
                <small>${goal.date ? `${new Date(`${goal.date}T12:00:00Z`).toLocaleDateString(undefined, {day: 'numeric', month: 'long', year: 'numeric'})} · ${remaining} days remaining` : 'No goal date yet'}</small>
            </span>
            <span class="overview-goal-action">Edit goal <span aria-hidden="true">→</span></span>
        </button>`;
    };

    /**
     * Combine today's Coach, manual-calendar and imported sessions with recent cycling totals. A
     * missing Coach shows a recovery message while local riding remains available.
     */
    /**
     * Home hero readiness ring (proposal 13): form (TSB) mapped onto a 0-100 ring centered at
     * 50. An unavailable form stays "--" with an empty ring, never a fabricated readiness.
     */
    const readinessRing = form => {

        const size = 132, stroke = 11, radius = (size - stroke) / 2, circumference = 2 * Math.PI * radius;
        const pct = form == null ? null : Math.max(0, Math.min(100, 50 + form));
        return html`<div class="overview-ring">
            <svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img"
                aria-label="${pct == null ? 'Readiness unavailable: no form data yet' : `Readiness ${Math.round(pct)} percent, from form ${number(form, 1)}`}">
                <circle cx="${size / 2}" cy="${size / 2}" r="${radius}" fill="none" stroke="currentColor" stroke-opacity=".15" stroke-width="${stroke}"/>
                ${pct == null ? '' : html`<circle cx="${size / 2}" cy="${size / 2}" r="${radius}" fill="none" stroke="var(--platform-accent)"
                    stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${(circumference * pct / 100).toFixed(1)} ${circumference.toFixed(1)}"
                    transform="rotate(-90 ${size / 2} ${size / 2})"/>`}
            </svg>
            <div class="overview-ring-center"><strong>${form == null ? '--' : number(form, 1)}</strong><span>form</span></div>
        </div>`;
    };
    const todayCard = (label, title, reason, actions, snapshot = '', chips = '', form = null) => html`<section class="panel overview-today hero">
        ${readinessRing(form)}
        <div class="overview-today-main">
            <p class="eyebrow">${label}</p>
            <h2 class="hero-title">${title}</h2>
            ${reason ? html`<p class="overview-today-copy">${reason}</p>` : ''}
            ${snapshot}
            ${chips}
        </div>
        <div class="button-row overview-today-actions">${actions}</div>
    </section>`;
    const dailyPrimaryView = (data, daily, chips = '', form = null) => {
        const unconfiguredActions = html`<button type="button" data-action="train-now">Train now</button>
            ${link('library', 'Browse workouts', 'button secondary')}`;
        if(!daily) return todayCard('Ready when you are', 'Make today count.',
            'Start a focused ride now, or explore a workout that fits the time and energy you have.', unconfiguredActions, '', chips, form);
        const snapshot = daily.snapshotDate
            ? html`<p class="muted">Evidence snapshot: ${daily.snapshotDate}</p>` : '';
        const title = visibleText(daily.title);
        const reason = visibleText(daily.reason);
        if(daily.status === 'planned' && daily.session) {
            const run = (daily.session.sport ?? 'cycling') === 'running';
            return todayCard(`Today · ${escape(daily.session.family)} · ${minutes(daily.session.duration)}`, escape(title), '',
                run ? html`<button type="button" data-action="start-workout" data-workout-id="${escape(daily.session.id)}">Start run</button>
                        ${link(`workout/${encodeURIComponent(daily.session.id)}`, 'View run', 'button secondary')}`
                    : html`<button type="button" data-action="start-workout" data-workout-id="${escape(daily.session.id)}">Open ride</button>
                        ${link(`workout/${encodeURIComponent(daily.session.id)}`, 'View training', 'button secondary')}`, snapshot, chips, form);
        }
        if(daily.status === 'rest') {
            return todayCard('Recovery today', escape(title), escape(reason),
                daily.canTrainNow
                    ? html`<button type="button" data-action="train-now" data-rest-day="true">Feeling like riding today?</button>
                        ${link('coach', 'Open full Coach', 'button secondary')}`
                    : html`${link('library', 'Choose an easy session', 'button')}${link('coach', 'Open full Coach', 'button secondary')}`, snapshot, chips, form);
        }
        if(!data?.goal && !data?.plan) return todayCard('Ready when you are', 'Make today count.',
            'Start a focused ride in one click, or give Coach a goal and let it build the path ahead.', unconfiguredActions, '', chips, form);
        const rideAction = data?.profile?.sport === 'running'
            ? link('library', 'Choose a workout', 'button')
            : html`<button type="button" data-action="train-now">Just ride</button>`;
        return todayCard('Your training', escape(title), escape(reason),
            html`${rideAction}${link('coach', 'Open Coach', 'button secondary')}`, snapshot, chips, form);
    };
    function dashboard(data) {
        if(!data) return card('Training data unavailable', html`<p>${coachingError || 'Your local training data has not loaded.'}</p>
            <button data-action="reload">Reload training data</button><p class="muted">Your local workout library and ride controls remain available.</p>`);
        const summary = trainingSummary(data);
        const day = today(data);
        const daily = todayRecommendation({data, state, now: new Date().toISOString()});
        /**
         * One PMC computation for the whole page (proposal page-consolidation): the readiness ring,
         * the load card and the Progress analysis all read this daily CTL/ATL/TSB series from
         * src/analysis/load-chart.js, the same model Coach state uses.
         */
        const pmcRows = state?.dailyLoad?.length ? pmcSeries(state.dailyLoad) : [];
        const lastPmc = pmcRows.at(-1) ?? null;
        const overviewForm = lastPmc ? lastPmc.tsb : null;
        const goalPanel = dailyGoalEditor ? quickGoalEditorView(data) : dailyGoalCard(data);
        const goalPreview = dailyGoalPreview ? html`<section class="panel overview-goal-preview" tabindex="-1" data-daily-goal-preview><h2>Goal change preview</h2><p><strong>Current:</strong> ${escape(visibleText(data.goal?.name || 'No goal'))}</p>
            <p><strong>New:</strong> ${escape(visibleText(dailyGoalPreview.goal.name))}</p>
            <p>Difference: ${Math.round(dailyGoalPreview.forecast.afterMinutes - dailyGoalPreview.forecast.beforeMinutes)} planned minutes · ${Math.round((dailyGoalPreview.forecast.afterLoad - dailyGoalPreview.forecast.beforeLoad) * 10) / 10} load points.</p>
            ${dailyGoalPreview.warnings.length ? html`<div role="alert" class="daily-preview-warnings">${[...new Set(dailyGoalPreview.warnings.map(visibleText))].slice(0, 3).map(warning => html`<p>${escape(warning)}</p>`)}</div>` : ''}
            <div class="button-row"><button data-action="daily-accept">Accept new goal</button><button class="secondary" data-action="daily-cancel">Cancel</button></div></section>` : '';
        const plan = data?.plan?.status === 'archived' ? null : data?.plan;
        const planWeek = (plan?.weeks || []).find(week => week.startDate <= day && day <= week.endDate) || null;
        const activities = Array.isArray(data?.activities) ? data.activities : null;
        const streak = activityStreaks(activities, day);
        /**
         * Key-number chips under the today hero (proposal 13): today's planned length, weekly
         * load, streak and goal countdown. Each stays "--" when its source is unavailable.
         */
        const chip = (label, value) => html`<span class="overview-chip"><span>${label}</span><strong>${value}</strong></span>`;
        const heroChips = html`<div class="overview-chips" aria-label="Key numbers">
            ${chip('Today', daily?.session ? minutes(daily.session.duration) : '--')}
            ${chip('Load', Number.isFinite(state?.weeklyLoad) ? number(state.weeklyLoad, 1) : '--')}
            ${chip('Streak', streak.current == null ? '--' : `${streak.current} ${streak.current === 1 ? 'day' : 'days'}`)}
            ${chip('Goal', data?.goal?.date ? `${remainingGoalDays(data.goal, day)} days` : '--')}
        </div>`;
        /**
         * One progress bar per weekly target. An unknown actual or target stays -- rather than
         * rendering as 0%, because missing data is not zero progress.
         */
        const goalBar = (label, actual, target) => {
            const pct = Number.isFinite(actual) && Number.isFinite(target) && target > 0
                ? Math.min(100, Math.round(actual / target * 100)) : null;
            return html`<div class="goal-bar-row">
                <div class="goal-bar-head"><span>${label}</span>
                    <span class="muted">${Number.isFinite(actual) ? number(actual, 1) : '--'} of ${Number.isFinite(target) ? number(target) : '--'}${pct == null ? '' : ` · ${pct}%`}</span></div>
                <div class="goal-bar" role="img" aria-label="${label}: ${pct == null ? 'unavailable' : `${pct} percent of target`}">${pct == null ? '' : html`<i style="width:${pct}%"></i>`}</div>
            </div>`;
        };
        const weekSessions = planWeek
            ? (plan.workouts || []).filter(workout => workout.date >= planWeek.startDate && workout.date <= planWeek.endDate)
            : [];
        const weekDone = weekSessions.filter(workout => ['completed', 'substituted'].includes(workout.status)).length;
        const streakCard = card('Streak', activities == null
            ? html`<p class="muted">Activity history is unavailable right now; the streak is unknown, not zero.</p>`
            : streak.current == null
                ? html`<p class="muted">No recorded sessions yet — your streak starts with the first saved ride.</p>`
                : html`<div class="stat"><span>${streak.current ? 'Current streak' : 'Streak paused'}</span>
                        <strong>${streak.current} ${streak.current === 1 ? 'day' : 'days'}</strong></div>
                    <p class="muted">${streak.current ? 'Keep the chain alive with a session today.' : `Last ride ${streak.last}.`} Longest run: ${streak.longest} ${streak.longest === 1 ? 'day' : 'days'}.</p>`,
            'overview-streak');
        const goalsCard = card('Goals this week', html`
            ${planWeek ? html`
                ${goalBar('Ride time (min)', summary.seconds / 60, planWeek.targetMinutes)}
                ${goalBar('Training load', state?.weeklyLoad, planWeek.targetLoad)}
                ${goalBar('Sessions', weekDone, weekSessions.length)}`
            : html`<p class="muted">Set a dated goal in Coach to get weekly targets for time, load and sessions.</p>`}
            ${dailyGoalEditor ? '' : goalPanel}`,
            'overview-goals');
        const loadByDay = new Map((state?.dailyLoad || []).map(entry => [entry.day, entry]));
        const heatDays = summary.days.map(({date, seconds}) => {
            const entry = loadByDay.get(date);
            return {date, seconds, load: entry && Number.isFinite(entry.load) ? entry.load : null,
                partial: Boolean(entry?.incomplete)};
        });
        const maxLoad = Math.max(0, ...heatDays.map(entry => entry.load ?? 0));
        const heatStrip = html`<div class="heat-strip" role="img" aria-label="Training load per day for the last seven days">
            ${heatDays.map(entry => {
                const level = entry.load == null || entry.load <= 0 || maxLoad <= 0 ? 0
                    : 1 + Math.min(2, Math.floor(entry.load / maxLoad * 3));
                const detail = `${new Date(`${entry.date}T12:00:00`).toLocaleDateString(undefined, {weekday: 'long'})}: ${entry.load == null ? 'no load data' : `${number(entry.load)} load`}${entry.partial ? ', partial data' : ''}`;
                return html`<div class="heat-cell h${level}${entry.date === day ? ' today' : ''}${entry.partial ? ' partial' : ''}" title="${escape(detail)}">
                    <strong>${entry.load == null ? '–' : number(entry.load)}</strong>
                    <span>${new Date(`${entry.date}T12:00:00`).toLocaleDateString(undefined, {weekday: 'short'})}</span></div>`;
            })}</div>`;
        const weekCard = html`<section class="panel overview-week">
            <div class="overview-week-heading"><div><p class="eyebrow">Your momentum</p><h2>This week</h2></div>${link('progress', 'Full progress', 'overview-text-link')}</div>
            <div class="stats">${stat('Ride time', number(summary.seconds / 3600, 1), 'h')}${stat('Rides', summary.week.length)}
                ${stat('Plan complete', summary.adherence == null ? '--' : `${Math.round(summary.adherence * 100)}%`)}</div>
            ${state?.dailyLoad?.length ? heatStrip : weekChart(summary)}
            <p class="muted">${summary.due ? `${summary.completed} of ${summary.due} scheduled sessions completed or substituted.` : 'Start with one session. Consistency builds from there.'}</p>
        </section>`;
        const loadWeeks = weeklyLoadChart(state?.dailyLoad, day, 8);
        const maxWeekLoad = Math.max(1, ...loadWeeks.map(week => week.load ?? 0));
        // Proposal 13 / page-consolidation: with enough measured weeks the load card becomes a
        // PMC (fitness/fatigue/form) chart from the shared daily series; otherwise it keeps the
        // plain weekly bars so sparse history is not drawn as a trend.
        const pmcReady = loadWeeks.filter(week => week.load != null).length >= 4;
        const loadCard = card(pmcReady ? 'Fitness · fatigue · form' : 'Training load', !loadWeeks.length
            ? html`<p class="muted">Set up your Coach profile to calculate weekly training load from your history. No load is shown without data.</p>`
            : html`<p class="eyebrow">Scale: ${state.loadSource} / confidence: ${state.loadConfidence}</p>
                ${pmcReady
                    ? html`<div class="pmc-chart">${pmcSvg(pmcRows)}</div>
                        <div class="load-legend">
                            <span><i class="swatch swatch-ctl" aria-hidden="true"></i>Fitness (chronic)</span>
                            <span><i class="swatch swatch-tsb" aria-hidden="true"></i>Form (TSB)</span>
                        </div>`
                    : html`<div class="load-chart" role="img" aria-label="Weekly training load for the last eight weeks">
                        ${loadWeeks.map(week => html`<div class="${week.partial ? 'partial' : ''}" title="${escape(`${week.start}: ${week.load == null ? 'no data' : `${number(week.load, 1)} load`}${week.partial ? ', partial' : ''}`)}">
                            <i style="height:${Math.max(2, Math.round((week.load ?? 0) / maxWeekLoad * 100))}%"></i>
                            <small>${new Date(`${week.start}T12:00:00`).toLocaleDateString(undefined, {day: 'numeric', month: 'short'})}</small></div>`)}
                    </div>`}
                    <div class="load-legend">
                        <span>Weekly ${number(state.weeklyLoad, 1)}</span>
                        <span>Acute 7d ${lastPmc ? number(lastPmc.atl, 1) : '--'}</span>
                        <span>Chronic 42d ${lastPmc ? number(lastPmc.ctl, 1) : '--'}</span>
                        <span>Form ${lastPmc ? number(lastPmc.tsb, 1) : '--'}</span>
                    </div>
                <p class="muted">${state.loadExplanation}</p>`,
            'overview-load');
        const coachCard = card('Coach guidance', html`<p class="coach-note">${recommendation(data)}</p><p class="muted">Conservative training guidance. Not medical advice.</p>${link('coach', 'Open Coach', 'overview-text-link')}`, 'overview-coach', true);
        const loadSource = Object.hasOwn(loadLabels, state?.loadSource) ? state.loadSource : 'power';
        const recent = (activities || []).filter(activity => activity.sport === 'cycling' && typeof activity.day === 'string')
            .sort((a, b) => String(b.start ?? '').localeCompare(String(a.start ?? ''))).slice(0, 5);
        const activityRow = activity => {
            const load = loadSource === 'duration' ? activity.duration / 60 : activity.loadMetrics?.[loadSource]?.value;
            const zone = ridePowerZone(activity.averagePower, data.profile?.ftp ?? db.ftp);
            return html`<tr>
                <td>${new Date(`${activity.day}T12:00:00`).toLocaleDateString(undefined, {day: 'numeric', month: 'short'})}</td>
                <td>${activity.name || 'Ride'}</td>
                <td>${time(activity.duration)}</td>
                <td>${number(load, 1)}</td>
                <td>${Number.isFinite(activity.averagePower) ? `${number(activity.averagePower)} W` : '--'}</td>
                <td>${zone ? html`<span class="zone-chip" style="background:${zone.color}" aria-hidden="true"></span>${zone.name}` : '--'}</td>
            </tr>`;
        };
        const plannedRow = daily?.status === 'planned' && daily.session ? html`<tr class="planned-row">
            <td>Today</td>
            <td>${visibleText(daily.title)} <small class="muted">planned</small></td>
            <td>${minutes(daily.session.duration)}</td>
            <td>--</td><td>--</td><td>${daily.session.family || ''}</td>
        </tr>` : '';
        const activitiesCard = card('Most recent activities', html`<p class="muted">Cycling sessions on this device · ${link('calendar', 'View all', 'overview-text-link')}</p>
            ${activities == null ? html`<p class="muted">Activity history is unavailable right now; it is not empty.</p>`
                : !recent.length && !plannedRow ? html`<p class="muted">No recorded rides yet — they appear here after your first saved session.</p>`
                : html`<div class="table-scroll"><table>
                    <thead><tr><th>Date</th><th>Session</th><th>Duration</th><th>${loadLabels[loadSource]}</th><th>Avg power</th><th>Intensity</th></tr></thead>
                    <tbody>${plannedRow}${recent.map(activityRow)}</tbody>
                </table></div>`}`,
            'overview-activities');
        return html`<div class="overview-page">
            ${dailyGoalEditor ? html`<div class="overview-editor">${goalPanel}</div>` : ''}
            ${dailyPrimaryView(data, daily, heroChips, overviewForm)}
            ${goalPreview}
            ${db.elapsed > 0 ? card('Ride recovery', html`<p>A ${time(db.elapsed)} ride is saved on this device. Reconnect your trainer before resuming.</p>${link('player', 'Return to ride', 'button')}`, 'overview-recovery') : ''}
            ${streakCard}
            ${goalsCard}
            ${weekCard}
            ${loadCard}
            ${coachCard}
            ${activitiesCard}
        </div>`;
    }
    /**
     * The Coach page hosts the single <coaching-panel> instance (plan dashboard and setup
     * wizard) from the legacy shell; hostCoachPanel moves it in after this markup lands.
     */
    function coachPage() {
        return html`<div class="coach-page" aria-label="Coach dashboard">
            <div data-coach-host><p role="status" class="muted">Loading your plan...</p></div>
        </div>`;
    }
    /**
     * Draw recent daily cycling minutes, scaling against at least one hour so tiny totals do not
     * appear disproportionately large.
     */
    function weekChart(summary) {
        const maximum = Math.max(3600, ...summary.days.map(day => day.seconds));
        return html`<div class="week-chart" role="img" aria-label="Ride duration in minutes for the last seven days">${summary.days.map(day =>
            html`<div><span>${Math.round(day.seconds / 60)}</span><i style="height:${Math.max(2, day.seconds / maximum * 100)}px"></i>
                <small>${new Date(`${day.date}T12:00:00`).toLocaleDateString(undefined, {weekday: 'short'})}</small></div>`)}</div>`;
    }
    /**
     * Resolve a detail-screen ID against the active plan, local library or cached provider
     * workouts, converting a Coach session to the player format.
     */
    function selectedWorkout(data) {
        const planned = data?.plan?.workouts.find(workout => workout.id === selectedId);
        const external = legacy.querySelector('training-calendar')?.plannedWorkouts.find(workout => workout.id === selectedId);
        return planned ? toAppWorkout(planned) : db.workouts.find(workout => workout.id === selectedId) || external;
    }
    /**
     * Explain why a planned session cannot currently start, rather than returning a bare yes/no.
     * The engine performs its own final start checks too.
     */
    function startBlocker(data, planned) {
        if(!planned) return '';
        if(data.profile?.adultAthleteConfirmed !== true) {
            return 'Confirm that the athlete is 18 or older by reconfiguring the plan in Coach before starting it.';
        }
        if(data.plan.status !== 'active' || planned.date !== today(data) || planned.status !== 'scheduled') {
            return 'Coach sessions can be ridden on their scheduled date while unresolved.';
        }
        return '';
    }
    /**
     * Describe the selected workout with targets and notes. Running workouts — Coach sessions and
     * library run ZWOs alike — show pace/effort guidance and start on the run trainer.
     */
    function details(data) {
        const workout = selectedWorkout(data);
        if(!workout) return empty('This workout is not available on this device.');
        const planned = data?.plan?.workouts.find(w => w.id === selectedId);
        const run = planned?.sport === 'running' || isRunWorkout(workout);
        const runSteps = planned?.steps || (workout.intervals || []).flatMap(interval => interval.steps || []);
        const blocked = run ? '' : startBlocker(data, planned);
        const canStart = !blocked;
        const thresholdPace = runningPaceReference(data)?.pace;
        const unitSystem = db.measurement;
        const paces = run ? describeRunPaces(runSteps, thresholdPace, unitSystem) : '';
        const target = step => run ? thresholdPace > 0 ? formatPace(paceForIntensity(thresholdPace, step.power), unitSystem)
            : `${number(step.power * 100)}% of threshold speed`
            : step.power == null ? `Slope ${number(step.slope, 1)}%` : `${number(targetPower(step.power, db.ftp))} W`;
        const steps = (workout.intervals || []).flatMap(interval => interval.steps || []);
        const powers = steps.map(step => targetPower(step.power, db.ftp))
            .filter(value => Number.isFinite(value));
        const runIntensities = runSteps.map(step => step.power).filter(value => Number.isFinite(value));
        const blocks = workoutBlocks(workout);
        const metrics = [
            ['Duration', minutes(workout.meta.duration || 0)],
            ['Intervals', number(blocks.length)],
            ['Target range', run
                ? thresholdPace > 0 && runIntensities.length
                    ? `${formatPace(paceForIntensity(thresholdPace, Math.max(...runIntensities)), unitSystem)}–${formatPace(paceForIntensity(thresholdPace, Math.min(...runIntensities)), unitSystem)}`
                    : runIntensities.length
                        ? `${number(Math.min(...runIntensities) * 100)}–${number(Math.max(...runIntensities) * 100)}% of threshold speed`
                        : 'Free run'
                : powers.length
                    ? `${number(Math.min(...powers))}–${number(Math.max(...powers))} W` : 'Free ride'],
            ['Cadence', run ? 'By effort' : cadenceSummary(steps)],
        ];
        const status = planned
            ? `${planned.date} · ${planned.status} · Expected RPE ${planned.expectedRpe}/10`
            : 'Ready from your local workout library';
        const action = canStart
            ? html`<button class="workout-detail--start" data-action="start-workout">${run ? 'Start run' : 'Open ride'}</button>`
            : html`<p class="workout-detail--blocked">${blocked}</p>`;
        return html`<article class="workout-detail">
            <header class="workout-detail--hero">
                <div class="workout-detail--hero-copy">
                    <p class="eyebrow">${workout.meta.category || 'Workout'} · ${run ? 'Run · outdoors' : 'Indoor cycling'}</p>
                    <h2>${workout.meta.name}</h2>
                    <p class="workout-detail--status">${status}</p>
                </div>
                <dl class="workout-detail--metrics">${metrics.map(([label, value]) =>
                    html`<div><dt>${label}</dt><dd>${value}</dd></div>`)}</dl>
                <div class="workout-detail--actions">${action}${run
                    ? '<a class="button secondary" href="#/pace-guide">Running pace guide</a>' : ''}
                    ${link('settings', 'Connect devices', 'button secondary')}</div>
            </header>
            <section class="workout-detail--profile" aria-labelledby="workout-detail-profile-title">
                <div class="workout-detail--section-head"><div><p class="eyebrow">Session shape</p>
                    <h3 id="workout-detail-profile-title">${run ? 'Pace profile' : 'Power profile'}</h3></div>
                    <span>${run ? 'Pace / effort prescription' : 'FTP-relative targets'}</span></div>
                ${profileGraph(workout)}
                ${run ? html`<p class="workout-detail--pace">${paces ? `Pace guide: ${paces}.` : 'Set a threshold pace in the running pace guide to see pace targets; run by effort (RPE) until then.'}</p>` : ''}
            </section>
            <div class="workout-detail--grid">
                <section class="workout-detail--notes">
                    <div class="workout-detail--section-head"><div><p class="eyebrow">Coach brief</p><h3>Workout notes</h3></div></div>
                    <p>${workout.meta.description || 'No description supplied.'}</p>
                </section>
                <section class="workout-detail--blocks">
                    <div class="workout-detail--section-head"><div><p class="eyebrow">${blocks.length} stages</p><h3>Workout structure</h3></div></div>
                    <ol>${blocks.map((block, index) => {
                        const primary = block.steps[0];
                        const secondary = block.steps[1];
                        const zone = run ? null : ridePowerZone(targetPower(primary.power, db.ftp), db.ftp);
                        return html`<li>
                            <span class="workout-detail--block-number">${String(index + 1).padStart(2, '0')}</span>
                            <span class="workout-detail--block-dot" style="--block-zone:${zone?.color || '#8b9aaa'}"></span>
                            <div><strong>${block.repeats > 1
                                ? `${block.repeats} × ${block.steps.map(step => time(step.duration)).join(' / ')}`
                                : block.ramp ? `${block.ramp} ${time(block.totalDuration)}` : time(primary.duration)}</strong>
                                <span>${target(primary)}${secondary ? ` / ${target(secondary)}` : ''}</span></div>
                            <span class="workout-detail--block-time">${time(block.totalDuration)}</span>
                            <span class="workout-detail--block-cadence">${run ? 'Effort' : cadenceSummary(block.steps)}</span>
                        </li>`;
                    })}</ol>
                </section>
            </div>
        </article>`;
    }
    /**
     * Show one recorded activity on its own page (#/activity/<id>), merging the Coach history
     * entry with its locally cached FIT recording when both exist.
     */
    function activityDetail(data) {
        const activity = [...(data?.activities || []), ...(db.activity || [])]
            .find(item => String(item.id) === selectedId);
        if(!activity) return empty('This activity is not available on this device.', 'calendar', 'Back to calendar');
        const local = db.activity.find(item => String(item.id) === selectedId);
        return renderActivityDetailPage(activity, local, {
            connected: Boolean(intervals.status().connected),
            profile: data?.profile,
            timeZone: data?.profile?.timeZone,
            state,
        });
    }
    /**
     * Load the route/streams and similar efforts directly onto the activity page — visible
     * immediately, not behind a toggle. Local full data is read first; Intervals.icu is only
     * queried for imported activities while connected.
     */
    async function fillActivityDetail(container, activityId) {
        const activity = [...(coachingData()?.activities || []), ...(db.activity || [])]
            .find(item => String(item.id) === String(activityId));
        if(!activity) return;
        const connected = Boolean(intervals.status().connected);
        const intervalsId = activity.source === 'intervals' ? activity.externalId : null;
        const streamPanel = container.querySelector('[data-stream-panel]');
        if(streamPanel) {
            try {
                let streamData = activityDataCache.get(activityId);
                if(!streamData) {
                    const localRecord = await getActivityData(activityId);
                    const decoded = localRecord ? decodeActivityData(localRecord) : null;
                    if(decoded && (Object.keys(decoded.streams || {}).length || decoded.map)) {
                        streamData = {streams: decoded.streams, map: decoded.map};
                    }
                }
                if(!streamData && intervalsId && connected) streamData = await intervals.activityData(intervalsId);
                if(!streamData) streamData = {streams: {}, map: null};
                activityDataCache.set(activityId, streamData);
                if(streamPanel.isConnected) {
                    setHTML(streamPanel, renderActivityStreamData(streamData, {maps: db.maps}));
                    initInteractiveMaps(streamPanel);
                }
                // The hero map slot renders the same route at the larger hero size, or gets out of
                // the way when no route exists so the stat grid fills the row.
                const heroMap = container.querySelector('[data-hero-map]');
                if(heroMap?.isConnected) {
                    if(streamData.map?.latlngs) {
                        setHTML(heroMap, renderActivityRouteLarge(streamData.map, {maps: db.maps}));
                        initInteractiveMaps(heroMap);
                    } else {
                        heroMap.remove();
                    }
                }
                // Ride report, zone histograms and splits are computed once per loaded stream.
                const analysisPanel = container.querySelector('[data-analysis-panel]');
                if(analysisPanel?.isConnected) {
                    const ftp = Number.isFinite(activity.ftp) ? activity.ftp
                        : Number.isFinite(coachingData()?.profile?.ftp) ? coachingData().profile.ftp : null;
                    setHTML(analysisPanel, renderActivityAnalysisPanel(activity, streamData,
                        {ftp, profile: coachingData()?.profile ?? null}));
                }
            } catch(error) {
                console.error('Unable to load activity route and data:', error);
                if(streamPanel.isConnected) setHTML(streamPanel, html`<p role="alert">Route and data could not be loaded.</p>`);
                // The hero slot and the report panel must not keep claiming to be loading.
                const heroMap = container.querySelector('[data-hero-map]');
                if(heroMap?.isConnected) heroMap.remove();
                const analysisPanel = container.querySelector('[data-analysis-panel]');
                if(analysisPanel?.isConnected) {
                    setHTML(analysisPanel, html`<p role="alert">Ride report, zones and splits could not be loaded.</p>`);
                }
            }
        }
        const similarPanel = container.querySelector('[data-similar-panel]');
        if(similarPanel) {
            try {
                const result = await loadSimilarEfforts(activity);
                if(similarPanel.isConnected) setHTML(similarPanel, renderSimilarEfforts(activity, result));
            } catch(error) {
                console.error('Unable to load similar efforts:', error);
                if(similarPanel.isConnected) setHTML(similarPanel, html`<p role="alert">Similar efforts could not be loaded.</p>`);
            }
        }
    }
    /**
     * Show cycling-duration trends and available Coach estimates with their units and uncertainty,
     * not a fabricated fitness score for missing history.
     */
    function progress() {
        // The summary layer (last seven days, load stats, power profile) moved to Today and the
        // power-curve card; this page renders the analysis cards only (proposal page-consolidation).
        return html`<div id="progress-analysis"></div>`;
    }
    /**
     * Dedicated route heatmap page (#/heatmap, ported from Dreeve's /heatmap): all recorded GPS
     * routes aggregated into grid cells. fillHeatmap loads the stored signatures and mounts the
     * interactive map or the SVG fallback into the panel.
     */
    function heatmap(data) {
        return html`<div id="heatmap-panel"></div>`;
    }
    function climbs() {
        return html`<div id="climbs-panel"></div>`;
    }
    function outdoor() {
        const active = db.watchStatus !== 'stopped' || db.elapsed > 0;
        return html`<section class="outdoor-start panel" aria-labelledby="outdoor-start-title">
            <p class="eyebrow">Start an activity</p>
            <h2 id="outdoor-start-title">Choose a sport</h2>
            <p class="muted">Location access is required. Starting a session opens the live cockpit and begins GPS tracking.</p>
            <div class="outdoor-choice-grid" role="group" aria-label="Sport">
                <button type="button" class="outdoor-choice" data-action="outdoor-sport"
                    data-sport="cycling" aria-pressed="${outdoorSport === 'cycling'}">
                    <strong>Cycling</strong>
                    <small>Outdoor ride</small>
                </button>
                <button type="button" class="outdoor-choice" data-action="outdoor-sport"
                    data-sport="running" aria-pressed="${outdoorSport === 'running'}">
                    <strong>Running</strong>
                    <small>Road or trail</small>
                </button>
            </div>
            <p id="outdoor-start-status" class="outdoor-start-status" role="status">
                ${active ? 'Finish and save your current activity before starting another.' :
                    outdoorSport ? `${outdoorSport === 'running' ? 'Running' : 'Cycling'} selected` :
                        'Choose cycling or running to begin.'}
            </p>
            <button type="button" data-action="outdoor-start"
                ${outdoorSport && !active ? '' : 'disabled'}>Start outdoor activity</button>
        </section>`;
    }

    function trainNowEnvironment() {
        const active = db.watchStatus !== 'stopped' || db.elapsed > 0;
        return html`<section class="outdoor-start panel" aria-labelledby="train-environment-title">
            <p class="eyebrow">Train now</p>
            <h2 id="train-environment-title">Where are you training?</h2>
            <p class="muted">Choose indoor or outdoor before starting.</p>
            <div class="outdoor-choice-grid" role="group" aria-label="Training environment">
                <button type="button" class="outdoor-choice" data-action="train-environment" data-environment="indoor"
                    ${active ? 'disabled' : ''}>
                    <strong>Indoor</strong>
                    <small>Trainer and guided workout</small>
                </button>
                <button type="button" class="outdoor-choice" data-action="train-environment" data-environment="outdoor"
                    ${active ? 'disabled' : ''}>
                    <strong>Outdoor</strong>
                    <small>GPS route and free ride</small>
                </button>
            </div>
            ${active ? html`<p class="outdoor-start-status" role="status">Finish and save your current activity before starting another.</p>` : ''}
        </section>`;
    }

    /**
     * Build the full-screen ride cockpit (proposal 21: cinematic delta): a slim top bar, an
     * interval bar with the big countdown, a next-interval strip, a TARGET/REMAINING row, the
     * huge live reading with its delta balance at the centre, the workout profile strip and the
     * cadence/heart-rate row. The engine keeps running when the athlete leaves this page;
     * updateRide fills the placeholders.
     */
    function player() {
        const idle = db.watchStatus === 'stopped' && db.elapsed === 0 && db.workoutStatus === 'stopped';
        if(idle && trainEnvironment === 'outdoor' && db.workout?.meta?.outdoor !== true) return outdoor();
        if(idle && trainNowSelectionRequested) return trainNowEnvironment();
        const run = isRunWorkout(db.workout);
        // Runs always offer a manual start (GPS speed is slow or absent); bike sessions only when
        // pedal auto-start cannot fire, so the row keeps its compact four-button layout by default.
        const manualStart = db.watchStatus === 'stopped' && (run || db.sources?.autoStart === false);
        const paceUnit = db.measurement === 'imperial' ? '/mi' : '/km';
        timeline = run ? runTimeline(db.workout, runningPaceReference(coachingData())?.pace) : rideTimeline(db.workout, db.ftp, targetPower);
        const workoutName = db.workout?.meta?.name || 'Free ride';
        return html`<section class="ride-panel" aria-label="${run ? 'Run' : 'Ride'} cockpit">
            <header class="ride-topbar">
                <a class="ride-exit" href="#/dashboard" aria-label="Leave the ${run ? 'run' : 'ride'} screen. The session keeps running.">
                    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false" fill="none"
                        stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m14 6-6 6 6 6"/></svg>
                    <span>App</span></a>
                <div class="ride-topbar--title"><span class="ride-topbar--name">${workoutName}${db.workout?.trainNow ? html` <span class="plan-chip">Train Now</span>` : ''}</span>
                    <span id="ride-status" role="status"></span></div>
                <button type="button" class="ride-topbar--devices" data-ride-devices aria-expanded="false" aria-controls="ride-devices">
                    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false" fill="none"
                        stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 7.5 17 16.5l-5 4.5v-18l5 4.5L7 16.5"/></svg>
                    <span>Devices</span></button>
            </header>
            <div class="ride-body">
                ${db.workout?.trainNow ? html`<details class="ride-train-now"><summary>Why this workout?</summary><p>${db.workout.trainNow.reasoning}</p></details>` : ''}
                <div class="ride-interval-bar">
                    <div class="ride-interval-bar--meta"><span id="ride-interval"></span><span id="ride-position-label"></span></div>
                    <strong id="ride-countdown" class="ride-interval-count">--</strong>
                </div>
                <div class="ride-next-strip"><strong id="ride-next"></strong></div>
                <div class="ride-targets">
                    <div class="ride-target-cell">
                        <span class="ride-cell-label">Target · <span id="ride-target-pct">--</span></span>
                        <div class="ride-cell-value"><b id="ride-target">--</b><small id="ride-target-unit">${run ? paceUnit : 'W'}</small></div>
                    </div>
                    <div class="ride-target-cell ride-target-cell--right">
                        <span class="ride-cell-label">Remaining</span>
                        <div class="ride-cell-value"><b id="ride-remaining">--</b></div>
                    </div>
                </div>
                <div class="ride-session" aria-label="Session totals">
                    <div class="ride-target-cell"><span class="ride-cell-label">Elapsed</span>
                        <div class="ride-cell-value"><b id="ride-elapsed">--</b></div></div>
                    <div class="ride-target-cell"><span class="ride-cell-label">Distance</span>
                        <div class="ride-cell-value"><b id="ride-distance">--</b><small id="ride-distance-unit">km</small></div></div>
                    <div class="ride-target-cell"><span class="ride-cell-label">Speed</span>
                        <div class="ride-cell-value"><b id="ride-speed">--</b><small id="ride-speed-unit">km/h</small></div></div>
                    <div class="ride-target-cell"><span class="ride-cell-label">Energy</span>
                        <div class="ride-cell-value"><b id="ride-kcal">--</b><small>kcal</small></div></div>
                    <div class="ride-target-cell" id="ride-grade-cell" hidden><span class="ride-cell-label">Grade</span>
                        <div class="ride-cell-value"><b id="ride-grade">--</b><small>%</small></div></div>
                    <div class="ride-target-cell" id="ride-split-cell" hidden><span class="ride-cell-label">Last split</span>
                        <div class="ride-cell-value"><b id="ride-split">--</b><small id="ride-split-unit">/km</small></div></div>
                </div>
                ${run || db.workout?.meta?.outdoor === true ? html`<section id="ride-route" class="ride-route" aria-label="Current GPS route">
                    <div class="ride-route-head"><span>Current route</span><strong id="ride-route-status" role="status">Waiting for GPS</strong></div>
                    <div id="ride-route-map" class="ride-route-map">${outdoorRouteMap(db.gpsRoute)}</div>
                </section>` : ''}
                <div class="ride-center">
                    <span id="ride-zone-chip" class="ride-zone-chip" hidden></span>
                    <div class="ride-metric primary"><span class="ride-metric-label">${run ? 'Live pace' : 'Live power'}</span>
                        <div class="ride-live-value"><strong id="ride-power">--</strong><small>${run ? paceUnit : 'W'}</small></div>
                        <span id="ride-power-state" class="ride-power-state" role="status">${run ? 'Waiting for speed' : 'Waiting for power'}</span>
                        <div id="ride-delta-wrap" class="ride-delta">
                            <strong id="ride-delta">--</strong>
                            <div class="ride-delta-balance">
                                <div class="ride-delta-zero"></div>
                                <div id="ride-delta-bar" class="ride-delta-bar"></div>
                                <div class="ride-delta-scale"><span id="ride-delta-under">−30 W under</span><span>on target</span><span id="ride-delta-over">+30 W over</span></div>
                            </div>
                        </div></div>
                </div>
                <section class="ride-profile-wrap" aria-label="${run ? 'Workout target pace profile' : 'Workout target power profile'}">
                    <div id="ride-profile" class="ride-profile" role="img" aria-label="${run ? 'Workout target pace profile' : 'Workout target power profile'}">${run ? runProfile(timeline, db.measurement) : rideProfile(timeline)}</div>
                    <progress id="ride-progress" max="1" value="0" aria-label="Workout progress" ${timeline ? '' : 'hidden'}></progress>
                </section>
                <div class="ride-metrics">
                    <div class="ride-metric" id="ride-cadence-metric"><span id="ride-cadence-label" class="ride-metric-label">Cadence</span><div id="ride-cadence-prescription" hidden><strong id="ride-cadence-target"></strong><small id="ride-cadence-unit">rpm</small></div>
                        <span class="ride-reading">Actual <b id="ride-cadence">--</b> rpm</span></div>
                    <div class="ride-metric heart"><span class="ride-metric-label">Heart rate</span>
                        <span class="ride-reading"><b id="ride-hr">--</b> bpm</span></div>
                </div>
                <p id="ride-instruction" class="ride-instruction" hidden></p>
                <section id="ride-ftp-result" class="ride-ftp-result" role="status" hidden>
                    <h3>FTP test result</h3>
                    <p id="ride-ftp-result-text"></p>
                    <p id="ride-ftp-result-warning" class="ride-ftp-warning" hidden></p>
                    <div class="button-row"><button type="button" data-action="ftp-apply-test" data-watts="">Use as my FTP</button>
                        <button type="button" class="secondary" data-action="ftp-dismiss-test">Not now</button></div>
                </section>
                <section id="ride-unsaved" role="alert" hidden><h3>Recording needs saving</h3>
                    <p>Keep this page open. Download your FIT file now, or retry local storage after freeing space.</p>
                    <div class="button-row"><button data-action="recover-download">Download unsaved FIT</button>
                    <button class="secondary" data-action="recover-save">Retry saving</button></div></section>
                <div id="ride-devices" class="ride-devices" hidden>
                    <div class="ride-devices--head"><h3>Devices &amp; trainer</h3>
                        <button type="button" class="secondary" data-ride-devices>Close</button></div>
                    <div class="ride-sensors">${deviceButtons()}</div>
                    <div class="ride-adjust" ${run ? 'hidden' : ''}><label>Trainer mode<select id="ride-mode"><option value="erg">ERG</option>
                        <option value="resistance">Resistance</option><option value="sim">Slope</option></select></label>
                        <button class="secondary" data-action="target-down" aria-label="Decrease current target">-</button>
                        <span id="ride-adjust-value"></span><button class="secondary" data-action="target-up" aria-label="Increase current target">+</button></div>
                    <div class="ride-adjust" ${run ? 'hidden' : ''}><label>Workout intensity<button class="secondary" data-action="bias-down"
                        aria-label="Lower workout intensity by 5%">−</button>
                        <span id="ride-bias">100%</span><button class="secondary" data-action="bias-up"
                        aria-label="Raise workout intensity by 5%">+</button></label>
                        <small>Scales every target, this ride only</small></div>
                    <p class="muted" id="ride-recovery">${run
                        ? 'Run outdoors with your phone. Allow location access, then run to start; GPS tracks pace and distance. Pauses after 5 seconds without movement.'
                        : db.elapsed ? 'Ride recovered on this device. Reconnect sensors and pedal to resume.' : 'Connect a trainer and sensors, then pedal to start. Pauses after 5 seconds without pedaling.'}</p>
                </div>
                ${db.workout?.intervals?.length ? '' : html`<p class="ride-library-link">${link('library', 'Choose a workout')}</p>`}
            </div>
            <div class="ride-actions" role="group" aria-label="${run ? 'Run' : 'Ride'} controls">
                <button class="secondary" data-action="ride-back">Back</button>
                <button class="secondary" data-action="ride-start" ${manualStart ? '' : 'hidden'}>Start</button>
                <button class="secondary" data-action="ride-pause">Pause</button>
                <button class="secondary" data-action="ride-skip">Skip</button>
                <button data-action="ride-finish">Finish</button></div>
            <dialog id="stop-dialog" class="dialog stop-dialog" aria-labelledby="stop-dialog-title">
                <h3 id="stop-dialog-title">Stop the ride?</h3>
                <p id="stop-dialog-message"></p>
                <div class="settings-foot">
                    <button type="button" class="secondary" data-action="stop-cancel">Cancel</button>
                    <button type="button" class="settings-save" data-action="stop-confirm">Confirm</button>
                </div>
            </dialog>
        </section>`;
    }
    /**
     * Settings is one column of grouped rows: a sticky section bar jumps to each group, the label
     * and explanation sit on the left and the control on the right. Only presentation changes here;
     * forms, ids and events stay the ones the engine already listens to.
     */
    const settingsIcons = {
        athlete: '<circle cx="12" cy="7.5" r="3.5"/><path d="M5 20.5c.9-4 3.7-6.5 7-6.5s6.1 2.5 7 6.5"/>',
        appearance: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M4 14.5h16"/><path d="M12 14.5V20"/>',
        integration: '<path d="M10.6 13.4a4.6 4.6 0 0 0 6.5 0l2.1-2.1a4.6 4.6 0 0 0-6.5-6.5l-1.1 1.1"/><path d="M13.4 10.6a4.6 4.6 0 0 0-6.5 0l-2.1 2.1a4.6 4.6 0 0 0 6.5 6.5l1.1-1.1"/>',
        backup: '<path d="M12 3.5v11"/><path d="m7.5 10 4.5 4.5 4.5-4.5"/><path d="M4.5 16.5v2.2a1.8 1.8 0 0 0 1.8 1.8h11.4a1.8 1.8 0 0 0 1.8-1.8v-2.2"/>',
        storage: '<rect x="3.6" y="4.5" width="16.8" height="6.5" rx="2"/><rect x="3.6" y="14" width="16.8" height="5.5" rx="2"/><path d="M7 7.8h.01M7 16.8h.01"/>',
        devices: '<path d="M12 18.5v.01"/><rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M10 5.5h4"/>',
        licenses: '<path d="M6 3.5h9l3 3V20.5H6z"/><path d="M15 3.5V7h3M9 11h6M9 14h6M9 17h4"/>',
        climbs: '<path d="M3 18 9 7l4 7 2.5-4L20 18Z"/><path d="M3 18h17"/>',
        danger: '<path d="M4.5 7h15"/><path d="M9.5 7V5.6a1.6 1.6 0 0 1 1.6-1.6h1.8a1.6 1.6 0 0 1 1.6 1.6V7"/><path d="M6.6 7l.7 11.9a2 2 0 0 0 2 1.9h5.4a2 2 0 0 0 2-1.9L17.4 7"/>',
    };
    const settingsSections = [
        ['settings-athlete', 'Athlete', 'athlete'],
        ['settings-appearance', 'Appearance', 'appearance'],
        ['settings-devices', 'Devices', 'devices'],
        ['settings-intervals', 'Intervals.icu', 'integration'],
        ['settings-ai', 'AI assistant', 'integration'],
        ['settings-strava', 'Strava', 'integration'],
        ['settings-backup', 'Backup', 'backup'],
        ['settings-storage', 'Storage', 'storage'],
        ['settings-climbs', 'Climbs', 'climbs'],
        ['settings-licenses', 'Licenses', 'licenses'],
        ['settings-danger', 'Delete', 'danger'],
    ];
    /** Selector labels for the color scheme ids stored by models.colorScheme. */
    const colorSchemeLabels = {
        brand: 'Brand light',
        slate: 'Slate night',
        charcoal: 'Soft charcoal',
        dusk: 'Dusk blue',
        paper: 'Warm paper',
        sage: 'Sage light',
        volt: 'Volt',
        graphite: 'Graphite mono',
        plum: 'Deep plum',
    };
    /** One labelled setting: explanation on the left, control on the right, hairline above. */
    const settingsRow = (label, help, control, {for: target = '', helpId = '', className = ''} = {}) => html`
        <div class="settings-row${className ? ` ${className}` : ''}">
            <div class="settings-row--text">
                ${target ? html`<label class="settings-row--label" for="${target}">${label}</label>`
                    : html`<span class="settings-row--label">${label}</span>`}
                ${help ? html`<p class="settings-row--help" id="${helpId}">${help}</p>` : ''}
            </div>
            ${control ? html`<div class="settings-row--control">${control}</div>` : ''}
        </div>`;
    /**
     * A number its athlete nudges in steps. The input keeps type=number, so typing any valid value
     * stays possible; the buttons only adjust by the step printed in their labels.
     */
    const settingsStepper = ({field, spoken, value, min, max, step, unit, unitName, helpId, disabled = false}) => html`
        <div class="settings-stepper">
            <button type="button" class="settings-stepper--btn" data-settings-field="${field}" data-settings-step="${-step}"
                aria-label="Decrease ${spoken} by ${step} ${unitName}" ${disabled ? 'disabled' : ''}>−</button>
            <span class="settings-stepper--value">
                <input id="settings-${field}" class="settings-stepper--input" name="${field}" type="number"
                    inputmode="decimal" step="any" min="${min}" max="${max}" value="${value}"
                    aria-describedby="${helpId}" required ${disabled ? 'disabled' : ''}>
                <span class="settings-stepper--unit" aria-hidden="true">${unit}</span>
            </span>
            <button type="button" class="settings-stepper--btn" data-settings-field="${field}" data-settings-step="${step}"
                aria-label="Increase ${spoken} by ${step} ${unitName}" ${disabled ? 'disabled' : ''}>+</button>
        </div>`;
    /**
     * A titled group. On mobile it collapses through the shared mobile-details behaviour; the
     * section id is the jump target for its chip.
     */
    const settingsGroup = (id, title, iconName, body, {danger = false} = {}) => html`
        <section id="${id}" class="panel settings-group${danger ? ' settings-group--danger' : ''}">
            <details class="mobile-details" data-mobile-details="${title}">
                <summary>${title}</summary>
                <div class="mobile-details-body">
                    <h2 class="desktop-section-title settings-group--head" tabindex="-1"><span class="settings-group--icon"
                        aria-hidden="true">${icon(settingsIcons[iconName])}</span>${title}</h2>
                    ${body}
                </div>
            </details>
        </section>`;
    /**
     * Heart-rate zone visualization for the Athlete settings group. Bars reuse the shared zone
     * palette, so every color scheme follows automatically. One bar is shown when cycling and
     * running resolve to the same zones; when they differ, both sports are shown with a label.
     * The bars are read-only: editing happens in the dialog opened by the edit buttons.
     */
    const hrZoneWords = ['one', 'two', 'three', 'four', 'five', 'six', 'seven'];
    const hrZoneRefLabel = {maxHeartRate: 'maximum heart rate', thresholdHeartRate: 'threshold heart rate'};
    // Split cuts into colored segments; the bar is scaled to the highest cut (at least 1.1).
    const hrZoneSegments = cuts => {
        const scale = Math.max(1.1, cuts.at(-1) || 1);
        let prev = 0;
        const segments = cuts.map((cut, i) => {
            const segment = {cls: `zone-${hrZoneWords[i] || 'seven'}`, width: (cut - prev) / scale * 100, zone: i + 1};
            prev = cut;
            return segment;
        });
        segments.push({cls: `zone-${hrZoneWords[cuts.length] || 'seven'}`,
            width: (scale - prev) / scale * 100, zone: cuts.length + 1});
        return segments;
    };
    const hrZoneBar = (sport, zones, refValue, auto = false) => {
        const fmt = cut => positive(refValue) ? `${Math.round(cut * refValue)}` : `${Math.round(cut * 100)}%`;
        let prev = 0;
        const legend = zones.cuts.map((cut, i) => {
            const range = prev === 0 ? `< ${fmt(cut)}` : `${fmt(prev)}–${fmt(cut)}`;
            prev = cut;
            return {cls: `zone-${hrZoneWords[i] || 'seven'}`, label: `Z${i + 1} ${range}`};
        });
        legend.push({cls: `zone-${hrZoneWords[zones.cuts.length] || 'seven'}`, label: `Z${zones.cuts.length + 1} ${fmt(zones.cuts.at(-1))}+`});
        return html`<div class="hr-zones--sport-block">
            <span class="hr-zones--sport">${sport === 'running' ? 'Running' : 'Cycling'} ·
                ${hrZoneRefLabel[zones.reference]}${positive(refValue) ? ` ${refValue} bpm` : ' not set'} ·
                <span class="hr-zones--mode${auto ? ' hr-zones--mode-auto' : ''}">${auto ? 'auto' : 'manual'}</span></span>
            <div class="hr-zone-bar" role="img" aria-label="Heart-rate zones for ${sport}: ${legend.map(l => l.label).join(', ')}">
                ${hrZoneSegments(zones.cuts).map(seg =>
                    html`<div class="hr-zone-seg ${seg.cls}" style="width:${seg.width}%"><span>Z${seg.zone}</span></div>`)}
            </div>
            <div class="hr-zone-legend">${legend.map(item =>
                html`<span><i class="hr-zone-dot ${item.cls}" aria-hidden="true"></i>${item.label}</span>`)}</div>
        </div>`;
    };
    /**
     * The edit dialog (variant C): preset zone models as alternatives plus custom bpm boundaries.
     * Rendered with the values of the sport currently being edited (hrZonesSport).
     */
    function hrZonesDialog(profile) {
        const sport = hrZonesSport && SPORTS.includes(hrZonesSport) ? hrZonesSport : sportOf(profile);
        const zones = heartRateZonesFor(profile, sport, DEFAULTS);
        const current = profile.heartRateZones?.[sport];
        const auto = heartRateZonesAutoFor(profile, sport);
        const refValue = zoneReferenceValue(profile, zones);
        // An auto-calculated zone set carries its own estimated reference value, so it is shown
        // as editable custom boundaries rather than a preset that would lose that reference.
        const model = !current ? (positive(profile.thresholdHeartRate) ? 'lthr' : 'standard')
            : current.estimate ? 'custom'
            : Object.entries(HR_ZONE_MODELS).find(([, m]) => m.reference === current.reference &&
                JSON.stringify([...m.cuts]) === JSON.stringify(current.cuts))?.[0] || 'custom';
        const modelOption = (value, title, help, disabled = false) => {
            const preset = HR_ZONE_MODELS[value];
            return html`
            <label class="hr-zones-model${disabled ? ' hr-zones-model--disabled' : ''}">
                <input type="radio" name="hrZoneModel" value="${value}" ${model === value ? 'checked' : ''} ${disabled ? 'disabled' : ''}>
                <span><b>${title}</b><small>${help}${disabled ? ' — set a threshold heart rate in Coach first' : ''}</small>
                ${preset ? html`<span class="hr-zone-mini" aria-hidden="true">${hrZoneSegments(preset.cuts).map(seg =>
                    html`<i class="${seg.cls}" style="width:${seg.width}%"></i>`)}</span>` : ''}</span>
            </label>`;
        };
        const customCuts = current?.cuts?.length === 4 ? current.cuts : zones.cuts.length === 4 ? zones.cuts : null;
        const customValue = i => customCuts && positive(refValue) ? String(Math.round(customCuts[i] * refValue)) : '';
        return html`<dialog id="hr-zones-dialog" class="dialog hr-zones-dialog" aria-labelledby="hr-zones-dialog-title">
            <form id="hr-zones-form">
                <h3 id="hr-zones-dialog-title">Heart-rate zones — ${sport === 'running' ? 'Running' : 'Cycling'}</h3>
                <p class="settings-row--help">Choose a zone model or enter custom boundaries in bpm. Saved to your athlete profile
                    and shown against your ${hrZoneRefLabel[zones.reference]}${positive(refValue) ? ` (${refValue} bpm)` : ''}.
                    ${auto ? 'These zones are currently calculated automatically from your history; saving here stores your own values and stops automatic recalculation for this sport.' : ''}</p>
                <fieldset class="hr-zones-models">
                    ${modelOption('standard', 'Standard 5 zones', '60 / 70 / 80 / 90% of maximum heart rate')}
                    ${modelOption('lthr', 'Threshold-based 5 zones (LTHR)', '81 / 89 / 95 / 103% of threshold heart rate',
                        !positive(profile.thresholdHeartRate))}
                    ${modelOption('three', '3 zones (easy / moderate / hard)', '70 / 90% of maximum heart rate')}
                    ${modelOption('custom', 'Custom boundaries', 'Enter the upper boundary of each of the 5 zones in bpm')}
                </fieldset>
                <div class="hr-zones-custom" ${model === 'custom' ? '' : 'hidden'}>
                    <label class="hr-zones-ref">Reference
                        <select name="hrZoneReference">
                            <option value="maxHeartRate" ${zones.reference === 'maxHeartRate' ? 'selected' : ''}>Maximum HR${positive(profile.maxHeartRate) ? ` (${profile.maxHeartRate})` : ''}</option>
                            <option value="thresholdHeartRate" ${zones.reference === 'thresholdHeartRate' ? 'selected' : ''} ${positive(profile.thresholdHeartRate) ? '' : 'disabled'}>Threshold HR${positive(profile.thresholdHeartRate) ? ` (${profile.thresholdHeartRate})` : ''}</option>
                        </select>
                    </label>
                    ${[0, 1, 2, 3].map(i => html`
                        <label class="hr-zone-edit-row"><i class="hr-zone-dot zone-${hrZoneWords[i]}" aria-hidden="true"></i>
                            Z${i + 1} up to<input type="number" name="hrZoneCut${i}" min="40" max="255" step="1"
                                inputmode="numeric" value="${customValue(i)}" aria-label="Z${i + 1} upper boundary in bpm"> bpm
                        </label>`)}
                </div>
                <div class="settings-foot">
                    <button type="submit" class="settings-save">Apply</button>
                    <button type="button" class="secondary" data-action="hr-zones-cancel">Cancel</button>
                    ${current ? html`<button type="button" class="secondary" data-action="hr-zones-reset">Reset to automatic</button>` : ''}
                </div>
            </form>
        </dialog>`;
    }
    /**
     * The Athlete settings row with the heart-rate zone bars and, when a profile exists, the edit
     * dialog. Without a profile only a pointer to Coach is shown; zones cannot be saved yet.
     */
    function hrZonesBlock() {
        const profile = coachingData()?.profile;
        if(!profile) return html`<div class="settings-row settings-row--stack">
            <div class="settings-row--text">
                <span class="settings-row--label">Heart-rate zones</span>
                <p class="settings-row--help">Set up your athlete profile in ${link('coach', 'Coach')} to see and edit heart-rate zones.</p>
            </div>
        </div>`;
        const perSport = SPORTS.map(sport => ({sport, zones: heartRateZonesFor(profile, sport, DEFAULTS),
            auto: heartRateZonesAutoFor(profile, sport),
            estimate: profile.heartRateZones?.[sport]?.estimate || null}));
        const same = JSON.stringify(perSport[0].zones) === JSON.stringify(perSport[1].zones);
        const shown = same ? [perSport.find(entry => entry.sport === sportOf(profile)) || perSport[0]] : perSport;
        // Human-readable summary of how an automatic estimate was derived.
        const estimateText = estimate => !estimate ? ''
            : `Estimated from ${estimate.sessionsUsed} session${estimate.sessionsUsed === 1 ? '' : 's'}` +
                (estimate.method === 'dmax-hr-power' ? ' (D-max on the heart-rate/power curve)'
                    : estimate.method === 'field-window' ? ' (best sustained-effort heart rate)' : '') +
                (positive(estimate.thresholdHeartRate) ? `; threshold ${estimate.thresholdHeartRate} bpm` : '') +
                (positive(estimate.maxHeartRate) ? `, max ${estimate.maxHeartRate} bpm` : '');
        return html`<div class="settings-row settings-row--stack hr-zones">
            <div class="settings-row--text">
                <span class="settings-row--label">Heart-rate zones</span>
                <p class="settings-row--help">Bands used for heart-rate history. Both sports are shown when cycling and running zones differ.
                    Zones are calculated automatically from your sessions per sport unless you edit them; editing stops the automatic
                    recalculation until you turn it back on.</p>
            </div>
            <div class="hr-zones--bars">
                ${shown.map(({sport, zones, auto, estimate}) => {
                    const refValue = zoneReferenceValue(profile, zones);
                    return html`${hrZoneBar(sport, zones, refValue, auto)}
                        ${estimate ? html`<p class="hr-zones--estimate">${estimateText(estimate)}</p>` : ''}
                        <div class="hr-zones--actions"><button type="button" class="secondary" data-action="hr-zones-edit"
                            data-sport="${sport}">Edit ${same ? 'zones' : sport === 'running' ? 'running zones' : 'cycling zones'}</button>
                            <label class="settings-check hr-zones--auto"><input type="checkbox" data-action="hr-zones-auto"
                                data-sport="${sport}" ${auto ? 'checked' : ''}
                                aria-label="Auto-calculate ${sport === 'running' ? 'running' : 'cycling'} heart-rate zones from history">
                                Auto-calculate from history</label></div>`;
                })}
            </div>
        </div>
        ${hrZonesDialog(profile)}`;
    }
    /**
     * Build local profile, integration and backup controls. Provider-managed FTP/body mass are
     * read-only while connected.
     */
    function settings() {
        const locked = integration?.connected;
        return html`<div class="settings-page">
            <nav class="settings-chips" aria-label="Settings sections">${settingsSections.map(([id, label, iconName]) =>
                html`<button type="button" class="settings-chip" data-settings-jump="${id}">
                    <span class="settings-chip--icon" aria-hidden="true">${icon(settingsIcons[iconName])}</span>${label}</button>`)}</nav>
            ${settingsGroup('settings-athlete', 'Athlete', 'athlete', html`
                <p class="settings-lede">Settings, workouts, recordings, calendar and coaching are stored only on this device.</p>
                <form id="profile-form">
                    ${settingsRow(html`FTP <span class="settings-row--unit">watts</span>`,
                        'Every workout target is a percentage of this number, so set it from a test rather than a guess.',
                        settingsStepper({field: 'ftp', spoken: 'FTP', value: db.ftp, min: 1, max: 1500, step: 5,
                            unit: 'W', unitName: 'watts', helpId: 'settings-ftp-help', disabled: locked}),
                        {for: 'settings-ftp', helpId: 'settings-ftp-help'})}
                    ${settingsRow(html`Body mass <span class="settings-row--unit">kilograms</span>`,
                        'Used for speed, distance and climbing estimates. Power targets do not change with it.',
                        settingsStepper({field: 'weight', spoken: 'body mass', value: db.weight, min: 1, max: 500, step: 0.5,
                            unit: 'kg', unitName: 'kilograms', helpId: 'settings-weight-help', disabled: locked}),
                        {for: 'settings-weight', helpId: 'settings-weight-help'})}
                    ${settingsRow(html`Threshold pace <span class="settings-row--unit">min/km</span>`,
                        'Optional reference for run targets. Detect it below or enter it in the running pace guide.',
                        html`<input id="settings-threshold-pace" value="${escape(runningPaceReference(coachingData())?.pace
                            ? formatPace(runningPaceReference(coachingData()).pace, db.measurement) : '')}"
                            placeholder="not set" readonly aria-describedby="settings-threshold-pace-help">`,
                        {for: 'settings-threshold-pace', helpId: 'settings-threshold-pace-help'})}
                    <div class="settings-foot">
                        <button class="settings-save" ${locked ? 'disabled' : ''}>Save profile</button>
                        <p class="settings-foot--note">Changing FTP or threshold pace recalculates the active plan automatically.</p>
                    </div>
                    ${locked ? html`<div class="settings-row">
                        <div class="settings-row--text">
                            <span class="settings-row--label">Managed by Intervals.icu</span>
                            <p class="settings-row--help">FTP and body mass are managed by Intervals.icu and refreshed each time this app opens. Change them in Intervals.icu, or disconnect to edit locally.</p>
                        </div>
                        <div class="settings-row--control"><button type="button" class="secondary" data-action="import-profile">Refresh Intervals.icu profile</button></div>
                    </div>` : ''}
                </form>
                ${settingsRow('Detect from history',
                    'Estimates FTP from your best recorded 20-minute power (95%) and threshold pace from recent runs of 1 km or more. Running plans use the saved pace.',
                    html`<div class="button-row">
                        <button type="button" class="secondary" data-action="detect-ftp" ${locked ? 'disabled' : ''}>Detect FTP</button>
                        <button type="button" class="secondary" data-action="detect-pace">Detect pace</button>
                        <a class="button secondary" href="#/pace-guide">Set pace manually</a>
                    </div>`)}
                ${hrZonesBlock()}`)}
            ${settingsGroup('settings-appearance', 'Appearance', 'appearance', html`
                <p class="settings-lede">Colors apply to this browser immediately and stay on this device. The ride cockpit follows the selected color scheme during workouts.</p>
                ${settingsRow('Color scheme', 'A palette for the whole interface. Saved and backed up with your other local settings.',
                    html`<select id="color-scheme" aria-describedby="color-scheme-help">
                        ${Object.entries(colorSchemeLabels).map(([value, label]) =>
                            html`<option value="${value}"${value === db.colorScheme ? ' selected' : ''}>${label}</option>`)}
                    </select>`, {for: 'color-scheme', helpId: 'color-scheme-help'})}
                ${settingsRow('Interactive maps', 'Opt-in. Activity routes then render on a pannable map. Off by default: no map code or tiles are loaded until you enable it. Saved and backed up with your other local settings.',
                    html`<input type="checkbox" id="maps-interactive" ${db.maps?.interactive ? 'checked' : ''}>`, {for: 'maps-interactive', helpId: 'maps-interactive-help'})}
                ${settingsRow('Map tile URL', 'Defaults to the OpenStreetMap standard tiles (© OpenStreetMap contributors, linked on the map). You can also use tiles served from this app’s own origin, for example /tiles/{z}/{x}/{y}.png. Leave empty to draw routes without tiles and without any network request. Other third-party tile hosts are blocked by the app’s Content-Security-Policy.',
                    html`<input type="url" id="maps-tile-url" class="settings-text" inputmode="url" placeholder="https://tile.openstreetmap.org/{z}/{x}/{y}.png" value="${db.maps?.tileLayerUrl ?? ''}">`, {for: 'maps-tile-url', helpId: 'maps-tile-url-help'})}
                ${settingsRow('External terrain elevation', 'Opt-in and off by default. When GPS altitude is unavailable, route coordinates are sent to Open-Meteo for 90 m Copernicus elevation. This setting is not included in backups.',
                    html`<label class="settings-check"><input id="external-elevation" type="checkbox"
                        ${externalElevationEnabled() ? 'checked' : ''}> Use external elevation lookup</label><p class="muted">${ELEVATION_ATTRIBUTION}</p>`)}
            `)}
            ${settingsGroup('settings-devices', 'Devices', 'devices', devicesGroup())}
            ${settingsGroup('settings-intervals', 'Intervals.icu', 'integration', integrationView())}
            ${settingsGroup('settings-ai', 'AI assistant', 'integration', aiIntegrationView())}
            ${settingsGroup('settings-strava', 'Strava', 'integration', stravaImportView())}
            ${settingsGroup('settings-backup', 'Local backup', 'backup', html`
                <p class="settings-lede">Your coaching history, plans, workout files, recent FIT recordings, settings and calendar in one file. Keep one before clearing browser data or changing devices.</p>
                ${settingsRow('Download backup', 'Creates the file on this device. Anyone who opens it can read your training data.',
                    html`<button type="button" class="secondary" data-action="backup">Download backup</button>`)}
                ${settingsRow('Restore backup', 'Merges workout and recording files, then replaces local coaching, settings and calendar. Integration API keys are not included.',
                    html`<input id="restore-backup" class="settings-file" type="file" accept=".json,application/json">`,
                    {for: 'restore-backup'})}
                ${settingsRow('Automatic snapshots', 'Verified compressed copies kept in this browser, at most once per UTC day for saves and app opens, plus retained copies before restores. Older copies are pruned to the newest copies plus the first of each day, week and month. They guard against corruption and mistakes in this browser, not against clearing site data; keep downloading backup files too.',
                    html`<div id="auto-backups" class="auto-backups" role="status">Checking automatic snapshots...</div>`,
                    {className: 'settings-row--stack'})}
                ${settingsRow('Export training history', 'Coaching history, plans and recordings as JSON, without credentials.',
                    html`<button type="button" class="secondary" data-action="export">Export history</button>`)}
            `)}
            ${settingsGroup('settings-climbs', 'Discover climbs', 'integration', html`
                <p class="settings-lede">Scan every recorded route for climbs and store the result on this device. Discovery also runs automatically after a sync when it is enabled under Automatic segments.</p>
                ${settingsRow('Discover climbs now', 'Runs the climb scan over your local activity history. Large histories take a while; the scan keeps this page updated.',
                    html`<button type="button" data-action="segment-discover" ${segmentDiscovery.running ? 'disabled' : ''}>${segmentDiscovery.running ? 'Discovering…' : 'Discover climbs now'}</button>`)}
                ${segmentDiscovery.running && segmentDiscovery.progress != null ? html`
                <div class="discovery-progress" role="progressbar" aria-label="Discovery progress"
                    aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(segmentDiscovery.progress)}">
                    <i style="width: ${Math.round(segmentDiscovery.progress)}%"></i>
                </div>` : ''}
                ${segmentDiscovery.message ? html`<p class="muted" role="${segmentDiscovery.error ? 'alert' : 'status'}" data-discovery-message>${segmentDiscovery.message}</p>` : ''}
            `)}
            ${settingsGroup('settings-storage', 'This device', 'storage', html`
                <div class="settings-row settings-row--stack">
                    <div class="settings-row--text">
                        <span class="settings-row--label">Local storage</span>
                        <p class="settings-row--help settings-row--status" id="storage-status">Checking local storage...</p>
                    </div>
                </div>
            `)}
            ${settingsGroup('settings-licenses', 'Licenses', 'licenses', html`
                <p class="settings-lede">License notices and source links for Too Many Watts and the resources used by the application.</p>
                ${settingsRow('Too Many Watts',
                    'GNU Affero General Public License v3. The source, license and build information are available without an account.',
                    html`<div class="button-row">
                        <a class="button secondary" href="https://github.com/tomvlf/too-many-watts" target="_blank" rel="noopener noreferrer">View source</a>
                        <a class="button secondary" href="https://github.com/tomvlf/too-many-watts/blob/master/LICENSE.txt" target="_blank" rel="noopener noreferrer">View license</a>
                    </div>`)}
                ${settingsRow('Leaflet',
                    '1.9.4 · BSD 2-Clause. Used for opt-in interactive route maps.',
                    html`<div class="button-row">
                        <a class="button secondary" href="https://leafletjs.com/" target="_blank" rel="noopener noreferrer">Project</a>
                        <a class="button secondary" href="https://github.com/Leaflet/Leaflet/blob/main/LICENSE" target="_blank" rel="noopener noreferrer">License</a>
                    </div>`)}
                ${settingsRow('Garmin FIT SDK',
                    '21.223.0 · FIT Protocol License Agreement. Used to read and write FIT activity recordings.',
                    html`<div class="button-row">
                        <a class="button secondary" href="https://github.com/garmin/fit-javascript-sdk" target="_blank" rel="noopener noreferrer">Project</a>
                        <a class="button secondary" href="https://github.com/garmin/fit-javascript-sdk/blob/main/LICENSE.txt" target="_blank" rel="noopener noreferrer">License</a>
                    </div>`)}
                ${settingsRow('CycleTrip European climbs',
                    'Vendored climb reference data · CC BY 4.0.',
                    html`<div class="button-row">
                        <a class="button secondary" href="https://cycletrip.pro" target="_blank" rel="noopener noreferrer">CycleTrip</a>
                        <a class="button secondary" href="https://github.com/cycletrip/european-climbs-dataset" target="_blank" rel="noopener noreferrer">Dataset</a>
                        <a class="button secondary" href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>
                    </div>`)}
                ${settingsRow('OpenStreetMap',
                    'Map data and road geometry · © OpenStreetMap contributors · ODbL.',
                    html`<div class="button-row">
                        <a class="button secondary" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">Copyright and license</a>
                    </div>`)}
                ${settingsRow('Open-Meteo',
                    'External elevation lookup is off by default. Copernicus DEM GLO-90 elevation is requested only when enabled.',
                    html`<div class="button-row">
                        <a class="button secondary" href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a>
                        <a class="button secondary" href="https://spacedata.copernicus.eu/collections/copernicus-digital-elevation-model" target="_blank" rel="noopener noreferrer">Copernicus DEM</a>
                    </div>`)}
                ${settingsRow('Auuki',
                    'Too Many Watts grew out of the earlier open, source-available Auuki project.',
                    html`<div class="button-row">
                        <a class="button secondary" href="https://github.com/dvmarinoff/Auuki" target="_blank" rel="noopener noreferrer">View project</a>
                    </div>`)}
            `)}
            ${settingsGroup('settings-danger', 'Delete local data', 'danger', html`
                <p class="settings-lede">Erase workouts, rides, coaching history, settings, calendar, offline files and any saved Intervals.icu key from this browser. This cannot be undone.</p>
                <div class="settings-foot">
                    <button type="button" class="danger" data-action="delete-all">Delete all local data</button>
                    <p class="settings-foot--note">Only do this once a backup is saved somewhere else.</p>
                </div>
            `, {danger: true})}
        </div>`;
    }
    /**
     * Present connection setup or import progress without displaying the saved API key. Imported
     * history is separate from the connection credentials.
     */
    function aiIntegrationView() {
        let status;
        try { status = mistral.status(); }
        catch(error) {
            return html`
                <p class="settings-lede" role="alert">${escape(error.message)}</p>
                ${settingsRow('Personal Mistral API key', 'The key stays in this browser and is not included in backups.',
                    html`<form id="mistral-connect"><input id="mistral-api-key" name="apiKey" type="password" required
                        autocomplete="off" maxlength="1024" aria-describedby="mistral-key-help">
                    <label class="settings-check"><input type="checkbox" name="remember" checked> Keep this connection on this device</label>
                    <div class="settings-foot"><button class="settings-save">Connect Mistral</button></div></form>`,
                    {for: 'mistral-api-key', helpId: 'mistral-key-help'})}`;
        }
        if(!status.connected) return html`
            <p class="settings-lede">Use your own Mistral API key to ask about your Coach plan and recent training. No training data is sent before you review and approve each request.</p>
            <form id="mistral-connect">
                ${settingsRow('Personal Mistral API key', 'Anyone with access to this browser profile can use this key. It is never shown again or included in backups.',
                    html`<input id="mistral-api-key" name="apiKey" type="password" required autocomplete="off" maxlength="1024"
                        aria-describedby="mistral-key-help">`, {for: 'mistral-api-key', helpId: 'mistral-key-help'})}
                ${settingsRow(html`<label class="settings-check"><input type="checkbox" name="remember" checked>Keep this connection on this device</label>`,
                    'Uncheck to forget the key when this tab closes.', '')}
                ${settingsRow('Model', 'The integration starts with Mistral Small. The model identifier is pinned so provider updates do not silently change behavior.',
                    html`<input value="${status.model}" readonly aria-label="Mistral model">`)}
                <div class="settings-foot">
                    <button class="settings-save">Test &amp; connect</button>
                    <p class="settings-foot--note">Direct browser request to api.mistral.ai. Provider privacy and billing terms apply.</p>
                </div>
            </form>`;
        return html`
            <p class="settings-lede">Mistral is connected. The Coach chat appears on an active plan and remains hidden while disconnected.</p>
            <div class="settings-facts">
                <div><span>Status</span><strong>Connected</strong></div>
                <div><span>Provider</span><strong>Mistral</strong></div>
                <div><span>Model</span><strong>${status.model}</strong></div>
                <div><span>Retention</span><strong>${status.remembered ? 'Remembered on this device' : 'This tab only'}</strong></div>
            </div>
            ${settingsRow('Coach chat history', 'Chat text is stored locally, not in Too Many Watts backups. Clearing it does not remove data already sent to Mistral.',
                html`<button type="button" class="secondary" data-action="mistral-clear-chat">Clear chat history</button>`)}
            <div class="settings-foot settings-foot--actions">
                <button type="button" class="secondary" data-action="mistral-test">Test connection</button>
                <button type="button" data-action="mistral-disconnect">Disconnect Mistral</button>
            </div>
            <p class="settings-note">The API key is browser credential storage, not encrypted account state. Disconnect removes it and hides Coach chat. Clear chat separately if needed.</p>`;
    }
    /**
      * Present the Intervals.icu connection setup or import progress.
      */
    function integrationView() {
        if(!integration) return html`<p class="settings-lede" role="status">Loading integration status...</p>`;
        if(!integration.connected) return html`
            <p class="settings-lede">Import history directly from Intervals.icu into your local Activities, analytics and Coach. The key stays in this browser.</p>
            <form id="intervals-connect">
                ${settingsRow('Personal API key', 'Anyone with access to this browser profile can use this key.',
                    html`<input id="intervals-api-key" name="apiKey" type="password" required autocomplete="off" maxlength="1024"
                        aria-describedby="intervals-key-help">`, {for: 'intervals-api-key', helpId: 'intervals-key-help'})}
                ${settingsRow('Import from', 'History is imported in 31-day batches from this date.',
                    html`<input id="intervals-oldest" name="oldest" type="date" value="${addDays(today(), -365)}" max="${today()}"
                        required aria-describedby="intervals-oldest-help">`, {for: 'intervals-oldest', helpId: 'intervals-oldest-help'})}
                ${settingsRow(html`<label class="settings-check"><input type="checkbox" name="remember" checked>Keep this connection on this device</label>`,
                    'Clear it and the key is forgotten when this tab closes.', '')}
                <div class="settings-foot">
                    <button class="settings-save">Test &amp; connect</button>
                    <p class="settings-foot--note">Personal/self-hosted connections only. Strava-origin data is not available through the Intervals.icu API.</p>
                </div>
            </form>`;
        const athleteText = integration.athleteId && integration.athleteId !== '0'
            ? integration.athleteId
            : 'Resolved from your Intervals.icu account';
        return html`
            <p class="settings-lede">Connected. Imported history stays on this device, and sync rechecks the last seven days while the app is open.</p>
            <div class="settings-facts">
                <div><span>Status</span><strong>${integration.status}</strong></div>
                <div><span>Last sync</span><strong>${integration.lastSuccess ? new Date(integration.lastSuccess).toLocaleString() : 'Not yet synced'}</strong></div>
                <div><span>Athlete</span><strong>${athleteText}</strong></div>
            </div>
            ${integration.nextDate ? html`<p class="settings-note">Importing ${integration.nextDate} through ${integration.through} in 31-day batches.</p>` : ''}
            ${integration.retryAt && integration.status === 'queued' ? html`<p class="settings-note">Retry after ${new Date(integration.retryAt).toLocaleString()}</p>` : ''}
            ${integration.error ? html`<p class="settings-callout" role="alert">${integration.error}</p>` : ''}
            ${integration.skipped?.length ? html`<details class="settings-skipped"><summary>${integration.skipped.length} activit${integration.skipped.length === 1 ? 'y' : 'ies'} skipped or partially unavailable</summary><ul>${integration.skipped.map(label => html`<li>${label}</li>`)}</ul></details>` : ''}
            ${settingsRow('Automatic segments', 'After a successful route-data sync, find repeated flat straight routes and sustained climbs using all locally stored evidence.',
                html`<label class="settings-check"><input id="segment-auto-discovery" type="checkbox"
                    ${automaticSegmentDiscoveryEnabled() ? 'checked' : ''}> Discover after sync</label>`, {className: 'settings-row--stack'})}
            <details class="settings-advanced">
                <summary>Resync missing activities or full data</summary>
                <p class="muted">Use a date range to recover an activity or upgrade records imported before all streams and altitude were retained.</p>
                <div class="settings-field-grid">
                    <label>From<input id="intervals-resync-oldest" type="date" value="${addDays(today(), -90)}" max="${today()}"></label>
                    <label>Through<input id="intervals-resync-newest" type="date" value="${today()}" max="${today()}"></label>
                </div>
                <label class="settings-check"><input id="intervals-resync-force" type="checkbox"> Force refresh full data for every activity in this range</label>
                <div class="button-row"><button type="button" class="secondary" data-action="intervals-resync"
                    ${integration.status === 'running' ? 'disabled' : ''}>Resync range</button></div>
            </details>
            <div class="settings-foot settings-foot--actions">
                <button data-action="sync" ${['running', 'queued'].includes(integration.status) ? 'disabled' : ''}>${integration.lastSuccess ? 'Sync now' : 'Import history'}</button>
                <button type="button" class="secondary" data-action="test-connection">Test connection</button>
                <button type="button" class="secondary" data-action="disconnect">Disconnect</button>
            </div>
            <p class="settings-note">Your API key is stored in this browser, not on a Too Many Watts server. Disconnect removes it; imported history is retained.${integration.remembered === false ? ' This connection is kept only until you close this tab.' : ''}</p>`;
    }
    /**
     * Present the one-file Strava archive import: no account is connected, the ZIP the athlete
     * downloaded is read in this browser, and progress, results and skipped activities stay
     * visible. Choosing the same file again always works because the input clears after a run.
     */
    function stravaImportView() {
        if(stravaImport?.running) {
            const total = stravaImport.total || 0;
            const processed = stravaImport.processed || 0;
            const percent = total > 0 ? Math.min(100, Math.round(processed / total * 100)) : 0;
            return html`
            <p class="settings-lede" role="status">Importing ${stravaImport.file}…</p>
            <div class="settings-progress" role="progressbar" aria-label="Import progress"
                aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}"
                aria-valuetext="${processed.toLocaleString()} of ${total.toLocaleString()} activities processed">
                <i style="width: ${percent}%"></i>
            </div>
            <div class="settings-facts">
                <div><span>Activities processed</span><strong>${processed.toLocaleString()} of ${total.toLocaleString()}</strong></div>
            </div>
            <p class="settings-note">Keep this tab open. The archive is read in this browser; nothing is uploaded.</p>`;
        }
        const result = stravaImport?.result;
        return html`
            <p class="settings-lede">Import history from the archive you download on Strava (Strava → Settings → Download your data). The ZIP is read in this browser: no Strava account is connected, no API key is stored and nothing is uploaded.</p>
            ${settingsRow('Import archive', 'Adds activities with their summaries, GPS routes and available sensor samples to Activities, analytics and Coach. Re-importing an archive refreshes the same activities instead of duplicating them.',
                html`<input id="strava-archive" class="settings-file" type="file" accept=".zip,application/zip"
                    aria-describedby="strava-archive-help">`, {for: 'strava-archive', helpId: 'strava-archive-help'})}
            ${stravaImport?.error ? html`<p class="settings-callout" role="alert">${stravaImport.error}</p>` : ''}
            ${result ? html`
                <div class="settings-facts">
                    <div><span>Activities found</span><strong>${result.activitiesFound.toLocaleString()}</strong></div>
                    <div><span>Imported</span><strong>${result.imported.toLocaleString()}</strong></div>
                    <div><span>Refreshed</span><strong>${result.updated.toLocaleString()}</strong></div>
                </div>
                <div class="settings-facts">
                    <div><span>Routes available</span><strong>${(result.routesRetained ??
                        result.routesStored).toLocaleString()}</strong></div>
                    <div><span>Sensor samples available</span><strong>${(result.streamsRetained ??
                        result.streamsStored).toLocaleString()}</strong></div>
                </div>
                ${result.activityDataEvicted > 0 ? html`<p class="settings-callout">${result.activityDataEvicted.toLocaleString()}
                    old cached route record${result.activityDataEvicted === 1 ? '' : 's'} exceeded the local
                    storage budget and ${result.activityDataEvicted === 1 ? 'was' : 'were'} compacted.
                    Climb and segment discovery ran before that cleanup
                    when automatic discovery was enabled.</p>` : ''}
                ${result.truncated > 0 ? html`<p class="settings-callout" role="alert">${result.truncated} oldest activities exceeded the coaching history limit and were not kept.</p>` : ''}
                ${result.skippedTotal ? html`<details class="settings-skipped"><summary>${result.skippedTotal.toLocaleString()} activit${result.skippedTotal === 1 ? 'y' : 'ies'} skipped</summary><ul>${result.skipped.map(label => html`<li>${label}</li>`)}</ul></details>` : ''}
            ` : ''}`;
    }
    /**
     * Refresh connection status without overlapping another status load or overwriting a focused
     * connection form.
     */
    async function loadIntegration() {
        if(integrationLoading) return;
        integrationLoading = true;
        try {
            integration = intervals.status();
            xf.dispatch(MODEL_EVENTS.services, {intervals: integration.connected});
            if(route === 'settings' && !root.querySelector('#intervals-connect:focus-within')) render();
            if(integration.error || integration.status === 'error') {
                report(integration.error || 'Intervals.icu sync failed. Retry in Settings > Integrations.', true);
            }
        } catch(error) {
            report(error.message, true);
        }
        finally { integrationLoading = false; }
    }
    /**
     * Coordinate provider profile/history refresh and local Coach review. Clear temporary
     * detailed-data caches after success and restore visible integration status even on failure.
     */
    async function syncIntegration({profileSynced = false, resync: resyncOptions = null,
        reportSuccess = true} = {}) {
        if(integrationSync) return integrationSync;
        integrationSync = (async () => {
            integration = {...intervals.status(), status: 'running'};
            if(route === 'settings') render();
            let profileError = null;
            try {
                if(!profileSynced) {
                    try {
                        await intervals.syncProfile();
                        profileSyncError = '';
                    } catch(error) {
                        // A missing or invalid provider profile must not block the history import:
                        // activities carry their own FTP/weight. The error is rethrown after the
                        // history sync so callers like Train Now keep their fallback flow.
                        profileError = error;
                        profileSyncError = error.message;
                    }
                    if(route === 'settings') render();
                }
                const providerSync = resyncOptions
                    ? await intervals.resync(coachingService(), resyncOptions, current => {
                        integration = current;
                        if(route === 'settings') render();
                        xf.dispatch(COACH_EVENTS.changed);
                    })
                    : await intervals.sync(coachingService(), current => {
                        integration = current;
                        if(route === 'settings') render();
                        xf.dispatch(COACH_EVENTS.changed);
                    });
                integration = providerSync;
                coachingService().syncPending = false;
                activityDataCache.clear();
                await refresh();
                const fullDataChanged = Number(providerSync?.lastSyncResult?.fullDataUpdated ?? 0) > 0;
                if(automaticSegmentDiscoveryAvailable() &&
                    automaticSegmentDiscoveryEnabled() && !segmentDiscovery.running &&
                    (fullDataChanged || !segmentDiscoveryIsCurrent())) {
                    try {
                        segmentDiscovery = {...segmentDiscovery, running: true, error: false,
                            message: 'Discovering automatic segments…', progress: 0};
                        const discovery = await runAutomaticSegmentDiscovery(coachingData()?.activities || [],
                            {onProgress: trackDiscoveryProgress});
                        segmentDiscovery = {...segmentDiscovery, running: false, controller: null,
                            message: `Automatic segments: ${discoverySummary(discovery)}`};
                    } catch(error) {
                        segmentDiscovery = {...segmentDiscovery, running: false, controller: null,
                            error: true, message: `History synced, but automatic segment discovery failed: ${error.message}`};
                    }
                }
            } finally {
                integration = intervals.status();
                render();
            }
            if(profileError) throw new Error(`${profileError.message} History was still imported.`);
            const counts = integration?.lastSyncResult;
            if(segmentDiscovery.error) {
                report(segmentDiscovery.message, true);
                return;
            }
            if(reportSuccess) report(counts?.mode === 'resync'
                ? `Intervals.icu resync completed: ${counts.activitiesFound} activities found and ${counts.fullDataUpdated} full-data records updated.`
                : 'Intervals.icu sync completed. Local Coach and training plan are up to date.');
        })();
        try {
            return await integrationSync;
        } finally {
            integrationSync = null;
        }
    }
    /**
     * Report persistence and space use in Settings. Failure to read an estimate is not an error the
     * athlete needs to act on, so the text stays factual and the controls remain available.
     */
    async function refreshStorageStatus() {
        const element = root.querySelector('#storage-status');
        if(!element) return;
        const status = await storageStatus();
        const size = bytes => Number.isFinite(bytes)
            ? `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB` : 'unknown';
        const usage = status.usage == null ? 'Training data is stored on this device.'
            : `Using about ${size(status.usage)}${status.quota ? ` of ${size(status.quota)} available` : ''}.`;
        element.textContent = `${usage} ${status.persisted
            ? 'The browser has agreed to keep this data unless you clear it.'
            : 'The browser may remove this data when space is low; keep a downloaded backup.'}`;
    }
    /**
     * Render one automatic snapshot row. A corrupt copy shows its state and no actions, because
     * its bytes failed the checksum test and must not be restored or downloaded as a backup.
     */
    const autoBackupDescription = snapshot => snapshot.corrupt
        ? 'Unreadable copy. It failed its checksum test and cannot be restored.'
        : `${number(snapshot.counts?.workouts ?? 0)} workouts, ${number(snapshot.counts?.activities ?? 0)} recordings, ${number(snapshot.counts?.calendar ?? 0)} calendar entries · checksum verified`;
    const autoBackupsList = snapshots => snapshots.length ? html`
        <ul class="auto-backups--list">
            ${snapshots.map(snapshot => html`<li class="auto-backups--item${snapshot.corrupt ? ' auto-backups--item--corrupt' : ''}" data-backup-id="${snapshot.id}">
                <div class="auto-backups--text">
                    <span class="auto-backups--label">${new Date(snapshot.at).toLocaleString(undefined, {dateStyle: 'medium', timeStyle: 'short'})}</span>
                    <p class="settings-row--help">${autoBackupDescription(snapshot)}</p>
                </div>
                ${snapshot.corrupt ? '' : html`<div class="auto-backups--actions">
                    <button type="button" class="secondary" data-action="auto-backup-restore">Restore</button>
                    <button type="button" class="secondary" data-action="auto-backup-download">Download</button>
                </div>`}
            </li>`)}
        </ul>` : html`<p class="settings-row--help settings-row--status">No automatic snapshots yet. One is kept after your next save.</p>`;
    /**
     * Fill the automatic snapshot list in Settings. A failed listing states the problem instead
     * of presenting an empty history, and never blocks the manual backup controls.
     */
    async function fillAutoBackups() {
        const element = root.querySelector('#auto-backups');
        if(!element) return;
        try {
            const {listAutoBackups} = await import('../storage/auto-backup.js');
            setHTML(element, autoBackupsList(await listAutoBackups()));
        } catch(error) {
            setHTML(element, html`<p class="settings-row--help settings-row--status">Automatic snapshots are unavailable: ${escape(error.message)}</p>`);
        }
    }

    let libraryFilters = initialLibraryFilters();
    let libraryPage = 0;
    // Pending resolver of an open stop dialog; the ride engine awaits its decision.
    let stopDialogResolver = null;
    let dailyGoalEditor = false;
    let dailyGoalPreview = null;
    // Sport whose heart-rate zones the settings dialog is editing; null means the profile sport.
    let hrZonesSport = null;
    /**
     * A ride keeps running while the athlete is elsewhere in the app. This banner makes the active
     * session visible and returns to it; it is never shown on the cockpit itself.
     */
    const rideBanner = () => {
        if(!db || db.watchStatus === 'stopped' || !db.elapsed) return html``;
        const running = db.watchStatus === 'started';
        const run = isRunWorkout(db.workout);
        const name = db.workout?.meta?.name || 'Free ride';
        return html`<a class="ride-banner" href="#/player" aria-label="Return to the active ${run ? 'run' : 'ride'}: ${name}">
            <span class="ride-banner--pulse" aria-hidden="true"></span>
            <span class="ride-banner--text"><strong>${running ? `${run ? 'Run' : 'Ride'} in progress` : `${run ? 'Run' : 'Ride'} paused`}</strong>
                <span>${name} · ${time(db.elapsed)}</span></span>
            <span class="ride-banner--action">Back to ${run ? 'run' : 'ride'}</span></a>`;
    };
    // Update the active-ride banner in its own slot so ticks never re-render the current page.
    const updateRideBanner = () => {
        if(!ready) return;
        const active = route !== 'player' && db.watchStatus !== 'stopped' && db.elapsed > 0;
        const banner = bannerSlot.querySelector('.ride-banner');
        if(!active) {
            if(banner) setHTML(bannerSlot, html``);
            return;
        }
        if(!banner) {
            setHTML(bannerSlot, rideBanner());
            return;
        }
        const running = db.watchStatus === 'started';
        const run = isRunWorkout(db.workout);
        const name = db.workout?.meta?.name || 'Free ride';
        banner.setAttribute('aria-label', `Return to the active ${run ? 'run' : 'ride'}: ${name}`);
        banner.querySelector('.ride-banner--text strong').textContent =
            running ? `${run ? 'Run' : 'Ride'} in progress` : `${run ? 'Run' : 'Ride'} paused`;
        banner.querySelector('.ride-banner--text span').textContent = `${name} · ${time(db.elapsed)}`;
    };
    let stormCanvas = null;
    let stormFrame = 0;
    let stormResize = null;
    /** Remove the dashboard particle backdrop (proposal 13) and its animation/resize listeners. */
    const stopOverviewStorm = () => {

        if(stormFrame) cancelAnimationFrame(stormFrame);
        stormFrame = 0;
        if(stormResize) window.removeEventListener('resize', stormResize);
        stormResize = null;
        stormCanvas?.remove();
        stormCanvas = null;
    };
    /**
     * Ambient particle field behind the home dashboard (proposal 13). Purely decorative
     * (aria-hidden), tinted from the active scheme tokens, and frozen to one static frame
     * under prefers-reduced-motion.
     */
    const startOverviewStorm = () => {

        if(stormCanvas) return;
        const canvas = document.createElement('canvas');
        canvas.className = 'overview-storm';
        canvas.setAttribute('aria-hidden', 'true');
        const ctx = canvas.getContext && canvas.getContext('2d');
        content.prepend(canvas);
        if(!ctx) {

            canvas.remove();
            return;
        }
        stormCanvas = canvas;
        const styles = getComputedStyle(document.body);
        const accent = styles.getPropertyValue('--platform-accent').trim() || '#65e4be';
        const muted = styles.getPropertyValue('--platform-muted').trim() || '#8b98a9';
        let particles = [];
        const resize = () => {

            canvas.width = content.clientWidth || window.innerWidth;
            canvas.height = content.clientHeight || window.innerHeight;
            particles = Array.from({length: 120}, () => ({

                x: Math.random() * canvas.width, y: Math.random() * canvas.height,
                v: .15 + Math.random() * .5, r: Math.random() * 1.5 + .4,
                c: Math.random() < .7 ? accent : muted
            }));
        };
        resize();
        stormResize = resize;
        window.addEventListener('resize', resize);
        const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
        let t = 0;
        const draw = () => {

            t += .006;
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            for(const p of particles) {

                if(!reduced) {

                    p.y -= p.v;
                    p.x += Math.sin(t * 1.6 + p.y * .01) * .25;
                    if(p.y < -4) {

                        p.y = canvas.height + 4;
                        p.x = Math.random() * canvas.width;
                    }
                }
                ctx.beginPath();
                ctx.arc(p.x, p.y, p.r, 0, 7);
                ctx.globalAlpha = .06 + p.v * .18;
                ctx.fillStyle = p.c;
                ctx.fill();
            }
            ctx.globalAlpha = 1;
            if(!reduced) stormFrame = requestAnimationFrame(draw);
        };
        draw();
    };
    /**
     * Draw the selected platform page or expose the existing calendar/Coach/device/editor elements.
     * Do nothing before engine startup and profile handling finish.
     */
    function render() {
        if(!ready) return;
        const data = coachingData();
        const [title, subtitle] = routes[route] || ['Workout editor', 'Build a session'];
        root.querySelector('#route-title').textContent = mobile && route === 'dashboard' ? 'Ready to ride?' : title;
        root.querySelector('#route-subtitle').textContent = subtitle;
        markNavigation();
        document.body.dataset.route = route;
        const showLegacy = ['calendar', 'editor'].includes(route);
        legacy.hidden = !showLegacy;
        // One renderer per route; unknown routes render nothing.
        const routeRenderers = {
            player: () => player(),
            dashboard: () => dashboard(data),
            coach: () => coachPage(),
            library: () => renderLibrary(db.workouts, libraryFilters,
                {page: libraryPage, pageSize: mobile ? 6 : Infinity}),
            'pace-guide': () => renderRunningPaceGuide(data, db.measurement),
            workout: () => details(data),
            activity: () => activityDetail(data),
            progress: () => progress(),
            heatmap: () => heatmap(data),
            climbs: () => climbs(),
            settings: () => settings(),
        };
        setHTML(content, (routeRenderers[route] ?? (() => html``))());
        hostCoachPanel();
        rideDom = undefined;
        stopOverviewStorm();
        if(route === 'dashboard' && content.querySelector('.overview-page')) startOverviewStorm();
        updateRideBanner();
        updateMobileSections();
        if(route === 'settings') {
            void refreshStorageStatus();
            void fillAutoBackups();
        }
        if(route === 'player') updateRide();
        if(route === 'progress') {
            void fillProgressAnalysis(content.querySelector('#progress-analysis'), data, state, powerCurvePeriod);
        }
        if(route === 'heatmap') {
            void fillHeatmap(content.querySelector('#heatmap-panel'), data, db.maps,
                heatmapFilters.sport, heatmapFilters);
        }
        if(route === 'climbs') {
            void fillClimbs(content.querySelector('#climbs-panel'), data,
                {selectedId, maps: db.maps, filters: climbFilters});
        }
        if(route === 'activity') void fillActivityDetail(content, selectedId);
    }
    /**
     * Read the address fragment, safely decode a workout ID, close menus and render the
     * destination. Move focus to its heading and request only the page-specific data needed.
     */
    function navigate() {
        setMoreMenu(false);
        const destination = parsePlatformRoute(window.location.hash);
        route = destination.route;
        selectedId = destination.selectedId;
        if(/^#\/?outdoor(?:\/|$)/.test(window.location.hash)) {
            trainEnvironment = 'outdoor';
            trainNowSelectionRequested = false;
        }
        report(profileSyncError || coachingError, Boolean(profileSyncError || coachingError));
        render();
        if(route === 'settings') void loadIntegration();
        if(route === 'calendar') {
            const calendar = legacy.querySelector('training-calendar');
            // Retired #/activities deep links land on the merged history list.
            if(calendar && /^#\/?activities(\/|$)/.test(window.location.hash)) calendar.showListView?.();
            void calendar?.loadPlannedMonth();
        }
        root.querySelector('#route-title').focus?.();
    }
    /**
     * Refresh live values and profile position without replacing controls. Distinguish prescribed
     * targets from readings, hide absent cadence prescriptions and show unavailable values for
     * disconnected sensors.
     */
    function updateRide() {
        if(!ready || route !== 'player') return;
        if(!rideDom) {
            const valueKeys = ['power', 'target', 'target-pct', 'power-state', 'countdown', 'cadence',
                'cadence-label', 'cadence-target', 'cadence-unit', 'hr', 'interval', 'next',
                'remaining', 'position-label', 'status', 'adjust-value', 'delta',
                'delta-under', 'delta-over',
                'elapsed', 'distance', 'distance-unit', 'speed', 'speed-unit', 'kcal', 'grade',
                'split', 'split-unit', 'bias'];
            rideDom = {
                values: Object.fromEntries(valueKeys.map(key => [key, root.querySelector(`#ride-${key}`)])),
                powerMetric: root.querySelector('.ride-metric.primary'),
                deltaWrap: root.querySelector('#ride-delta-wrap'),
                deltaBar: root.querySelector('#ride-delta-bar'),
                zoneChip: root.querySelector('#ride-zone-chip'),
                progress: root.querySelector('#ride-progress'),
                cadencePrescription: root.querySelector('#ride-cadence-prescription'),
                cadenceMetric: root.querySelector('#ride-cadence-metric'),
                ftpResult: root.querySelector('#ride-ftp-result'),
                instruction: root.querySelector('#ride-instruction'),
                cursor: root.querySelector('#ride-profile-cursor'),
                cursorLabel: root.querySelector('#ride-profile-cursor span'),
                completed: root.querySelector('#ride-profile-completed'),
                active: root.querySelector('#ride-profile-active'),
                profile: root.querySelector('#ride-profile'),
                mode: root.querySelector('#ride-mode'),
                skip: root.querySelector('[data-action="ride-skip"]'),
                back: root.querySelector('[data-action="ride-back"]'),
                start: root.querySelector('[data-action="ride-start"]'),
                pause: root.querySelector('[data-action="ride-pause"]'),
                finish: root.querySelector('[data-action="ride-finish"]'),
                gradeCell: root.querySelector('#ride-grade-cell'),
                splitCell: root.querySelector('#ride-split-cell'),
                unsaved: root.querySelector('#ride-unsaved'),
                routeMap: root.querySelector('#ride-route-map'),
                routeStatus: root.querySelector('#ride-route-status'),
                routeSignature: '',
            };
        }
        if(!rideDom.powerMetric) {
            rideDom = undefined;
            return;
        }
        const intervals = db.workout?.intervals || [];
        const current = intervals[db.intervalIndex];
        const step = current?.steps?.[db.stepIndex];
        const next = intervals[db.intervalIndex + 1];
        const nextStep = next?.steps?.[0];
        const duration = timeline?.duration;
        const position = ridePosition(timeline, db);
        const remaining = duration - position;
        const running = db.workoutStatus === 'started';
        const finished = db.workoutStatus === 'done';
        const cadence = finished ? null : running && db.cadenceTarget > 0 ? db.cadenceTarget : step?.cadence;
        const cadenceTarget = Number.isFinite(cadence) && cadence > 0 ? cadence : null;
        const connected = metric => !db.connectedDevices || db.connectedDevices[db.sources?.[metric]] === true;
        // Cadence adherence for the prescription tile: green within 5 rpm of the
        // target, amber up to 10 rpm off, red beyond that. A missing reading or
        // prescription stays neutral rather than counting as zero cadence.
        const cadenceDelta = cadenceTarget != null && connected('cadence') && Number.isFinite(db.cadence)
            ? Math.round(db.cadence - cadenceTarget) : null;
        const cadenceState = cadenceDelta == null ? 'waiting' : Math.abs(cadenceDelta) <= 5
            ? 'on-target' : Math.abs(cadenceDelta) <= 10 ? 'near' : 'off';
        const run = isRunWorkout(db.workout);
        const unitSystem = db.measurement || 'metric';
        const thresholdPace = runningPaceReference(coachingData())?.pace;
        const livePower = connected('power') && Number.isFinite(db.power1s) ? db.power1s : null;
        const livePace = run && connected('speed') && Number.isFinite(db.speed) && db.speed > 0 ? 1000 / db.speed : null;
        const target = finished || step?.power == null ? null
            : running && !run ? db.powerTarget : targetPower(step.power, db.ftp);
        const targetWatts = Number.isFinite(target) && target > 0 ? target : null;
        const targetPace = !run || finished || step?.power == null || !(thresholdPace > 0) ? null
            : paceForIntensity(thresholdPace, step.power);
        const targetZone = ridePowerZone(targetWatts, db.ftp);
        const delta = livePower != null && targetWatts != null ? Math.round(livePower - targetWatts) : null;
        const tolerance = targetWatts == null ? 0 : Math.max(5, targetWatts * 0.03);
        const powerState = delta == null ? 'Waiting for power' : Math.abs(delta) <= tolerance
            ? 'On target' : delta < 0 ? `${Math.abs(delta)} W low` : `${delta} W high`;
        const paceDelta = livePace != null && targetPace != null ? Math.round(livePace - targetPace) : null;
        const paceTolerance = targetPace == null ? 0 : Math.max(5, targetPace * 0.03);
        const paceUnit = unitSystem === 'imperial' ? 'mi' : 'km';
        const paceState = paceDelta == null ? 'Waiting for speed' : Math.abs(paceDelta) <= paceTolerance
            ? 'On target' : paceDelta > 0 ? `${paceDelta} s/${paceUnit} slow` : `${-paceDelta} s/${paceUnit} fast`;
        // Session totals: db.speed is metres per second and db.distance metres; the conversion
        // factors mirror models.speed's mpsToKmh/mpsToMph. Values stay unavailable, never zero,
        // when their source is missing.
        const imperial = unitSystem === 'imperial';
        const sessionActive = db.elapsed > 0 || db.watchStatus !== 'stopped' || db.workoutStatus !== 'stopped';
        const outdoor = run || db.workout?.meta?.outdoor === true;
        const speedMps = outdoor ? db.speed : db.sources?.virtualState === 'speed' ? db.speed : db.speedVirtual;
        const distanceAvailable = db.distance > 0 || (run ? connected('speed') : sessionActive);
        const speedAvailable = run ? connected('speed') : sessionActive;
        const energyAvailable = !run && connected('power');
        const gradeShown = db.mode === 'sim' && Number.isFinite(db.slopeTarget);
        const values = {
            power: run ? (livePace == null ? '--' : formatPace(livePace, unitSystem))
                : livePower == null ? '--' : number(livePower),
            target: run
                ? targetPace != null ? formatPace(targetPace, unitSystem)
                    : !finished && step?.power != null ? `${Math.round(step.power * 100)}%`
                    : '--'
                : targetWatts == null ? '--' : number(targetWatts),
            'target-pct': run
                ? !finished && step?.power != null ? `${Math.round(step.power * 100)}%` : '--'
                : targetWatts != null && db.ftp > 0 ? `${Math.round(targetWatts / db.ftp * 100)}%` : '--',
            delta: run
                ? paceDelta == null ? '--' : `${paceDelta >= 0 ? '+' : ''}${paceDelta}`
                : delta == null ? '--' : `${delta >= 0 ? '+' : ''}${delta}`,
            'delta-under': run ? '15 s/km slow' : '−30 W under',
            'delta-over': run ? '15 s/km fast' : '+30 W over',
            'power-state': run ? paceState : powerState,
            countdown: time(finished ? 0 : running || !timeline ? db.lapTime : timeline.intervals[db.intervalIndex]?.duration),
            cadence: connected('cadence') ? number(db.cadence) : '--',
            'cadence-label': cadenceTarget == null ? 'Cadence' : 'Cadence target',
            'cadence-target': cadenceTarget == null ? '' : number(cadenceTarget),
            'cadence-unit': cadenceTarget == null ? '' : 'rpm',
            hr: connected('heartRate') && db.heartRate > 0 ? number(db.heartRate) : '--',
            interval: intervals.length ? `Interval ${Math.min(intervals.length, db.intervalIndex + 1)} / ${intervals.length}` : 'Free ride',
            next: !finished && nextStep ? describeNextStep({run, nextStep, nextDuration: next.duration,
                thresholdPace, unitSystem, ftp: db.ftp, toAbsolute: targetPower}) : 'No next interval',
            remaining: duration ? time(remaining) : '--',
            'position-label': duration ? `${time(position)} / ${time(duration)}` : 'Free ride',
            status: sessionStatus({run, gpsStatus: db.gpsStatus, watchStatus: db.watchStatus,
                workoutStatus: db.workoutStatus}),
            'adjust-value': run ? '' : db.mode === 'erg' ? `${number(db.powerTarget)} W` : db.mode === 'resistance'
                ? `${number(db.resistanceTarget)}% resistance` : `${number(db.slopeTarget, 1)}% slope`,
            elapsed: Number.isFinite(db.elapsed) ? time(db.elapsed) : '--',
            distance: distanceAvailable && Number.isFinite(db.distance)
                ? number(imperial ? db.distance / 1609.344 : db.distance / 1000, imperial ? 2 : 1) : '--',
            'distance-unit': imperial ? 'mi' : 'km',
            speed: speedAvailable && Number.isFinite(speedMps)
                ? number(imperial ? speedMps * 2.23693629 : speedMps * 3.6, 1) : '--',
            'speed-unit': imperial ? 'mph' : 'km/h',
            kcal: energyAvailable && Number.isFinite(db.kcal) ? number(db.kcal) : '--',
            grade: gradeShown ? number(db.slopeTarget, 1) : '--',
            split: run && Number.isFinite(db.lastSplitSeconds) && db.lastSplitSeconds > 0
                ? formatPace(db.lastSplitSeconds, unitSystem) : '--',
            'split-unit': imperial ? '/mi' : '/km',
            bias: `${100 + (Number.isFinite(db.workoutBias) ? db.workoutBias : 0)}%`,
        };
        Object.entries(values).forEach(([key, value]) => {
            const element = rideDom.values[key];
            const next = String(value);
            if(element && element.textContent !== next) element.textContent = next;
        });
        if(rideDom.gradeCell) rideDom.gradeCell.hidden = !gradeShown;
        if(rideDom.splitCell) {
            rideDom.splitCell.hidden = !(run && Number.isFinite(db.lastSplitSeconds) && db.lastSplitSeconds > 0);
        }
        if(rideDom.routeMap) {
            const route = Array.isArray(db.gpsRoute) ? db.gpsRoute : [];
            const validRoute = route.filter(point => Array.isArray(point) && point.length >= 2 &&
                Number.isFinite(point[0]) && Number.isFinite(point[1]));
            const last = validRoute.at(-1);
            const signature = `${validRoute.length}:${last ? `${last[0]},${last[1]}` : ''}`;
            if(rideDom.routeSignature !== signature) {
                rideDom.routeSignature = signature;
                setHTML(rideDom.routeMap, outdoorRouteMap(validRoute));
            }
            if(rideDom.routeStatus) {
                const routeStatus = validRoute.length >= 2 ? 'GPS route active'
                    : db.gpsStatus === 'waiting' ? 'Waiting for GPS'
                    : db.gpsStatus === 'denied' ? 'Location access denied'
                    : db.gpsStatus === 'unavailable' ? 'GPS unavailable'
                    : db.gpsStatus === 'timeout' ? 'GPS timeout'
                    : db.gpsStatus === 'weak' ? 'Weak GPS signal'
                    : db.gpsStatus === 'active' ? 'Waiting for route'
                    : 'Waiting for GPS';
                if(rideDom.routeStatus.textContent !== routeStatus) rideDom.routeStatus.textContent = routeStatus;
            }
        }
        const powerMetric = rideDom.powerMetric;
        const targetState = run
            ? paceDelta == null ? 'waiting' : Math.abs(paceDelta) <= paceTolerance ? 'on-target'
                : paceDelta > 0 ? 'low' : 'high'
            : delta == null ? 'waiting' : Math.abs(delta) <= tolerance
                ? 'on-target' : delta < 0 ? 'low' : 'high';
        if(powerMetric.dataset.targetState !== targetState) powerMetric.dataset.targetState = targetState;
        // Delta balance (proposal 14 idiom): the signed delta becomes a bar growing left
        // (under) or right (over) from the centre target line, clamped at ±30 W for power or
        // ±15 s/km for pace. A faster pace is a negative pace delta, so it grows right.
        const deltaWrap = rideDom.deltaWrap;
        if(deltaWrap) {
            const bar = rideDom.deltaBar;
            const signed = run ? paceDelta : delta;
            const limit = run ? 15 : 30;
            if(bar) {
                const d = signed == null ? 0 : Math.max(-limit, Math.min(limit, signed));
                const w = Math.abs(d) / limit * 50; // percent of half-width
                bar.style.width = `${w}%`;
                const over = run ? d <= 0 : d >= 0;
                bar.style.left = over ? '50%' : `${50 - w}%`;
                deltaWrap.dataset.dir = signed == null ? '' : over ? 'over' : 'under';
            }
        }
        const zoneChip = rideDom.zoneChip;
        if(zoneChip) {
            // Runs name the prescribed pace-guide zone; walking steps have no zone chip.
            const chipText = run
                ? (finished ? '' : runEffortZone(step?.power, thresholdPace)?.name || '')
                : targetZone?.name || '';
            if(zoneChip.textContent !== chipText) zoneChip.textContent = chipText;
            zoneChip.hidden = !chipText;
        }
        const cockpit = powerMetric.closest('.ride-panel');
        if(cockpit) {
            const zoneColor = targetZone?.color || '#00c8f8';
            const zoneName = targetZone?.name || '';
            if(cockpit.style.getPropertyValue('--ride-zone') !== zoneColor) {
                cockpit.style.setProperty('--ride-zone', zoneColor);
            }
            if(cockpit.dataset.zone !== zoneName) cockpit.dataset.zone = zoneName;
        }
        const progress = rideDom.progress;
        if(progress) {
            const nextProgress = duration ? position / duration : 0;
            if(progress.value !== nextProgress) progress.value = nextProgress;
        }
        rideDom.cadencePrescription.hidden = cadenceTarget == null;
        if(rideDom.cadenceMetric && rideDom.cadenceMetric.dataset.cadenceState !== cadenceState) {
            rideDom.cadenceMetric.dataset.cadenceState = cadenceState;
        }
        const instruction = rideDom.instruction;
        const instructionText = db.workoutTextEvent || '';
        if(instruction.textContent !== instructionText) instruction.textContent = instructionText;
        instruction.hidden = !instructionText;
        // A finished guided test offers its result: the watts, how they were derived and a
        // plausibility warning when the new FTP strays far from the current one. Applying
        // it stays the athlete's own decision, exactly like the profile-form FTP field.
        const ftpCard = rideDom.ftpResult;
        if(ftpCard) {
            ftpCard.hidden = ftpTestResult == null;
            if(ftpTestResult != null) {
                const resultText = `${number(ftpTestResult.ftp)} W — ${Math.round(ftpTestResult.share * 100)}% of your best ${ftpTestResult.window} seconds.`;
                const text = ftpCard.querySelector('#ride-ftp-result-text');
                if(text.textContent !== resultText) text.textContent = resultText;
                const change = db.ftp > 0 ? Math.abs(ftpTestResult.ftp - db.ftp) / db.ftp : 0;
                const warningText = change > 0.15
                    ? `That is ${Math.round(change * 100)}% away from your current ${number(db.ftp)} W. Apply it only if the test truly reflected your form.` : '';
                const warning = ftpCard.querySelector('#ride-ftp-result-warning');
                warning.hidden = !warningText;
                if(warningText && warning.textContent !== warningText) warning.textContent = warningText;
                const apply = ftpCard.querySelector('[data-action="ftp-apply-test"]');
                if(apply && apply.dataset.watts !== String(ftpTestResult.ftp)) {
                    apply.dataset.watts = String(ftpTestResult.ftp);
                    apply.textContent = `Use ${number(ftpTestResult.ftp)} W as my FTP`;
                }
            }
        }
        if(timeline) {
            const fraction = position / duration;
            rideDom.cursor.style.left = `${fraction * 100}%`;
            const cursorText = finished ? 'Done' : 'Now';
            if(rideDom.cursorLabel.textContent !== cursorText) {
                rideDom.cursorLabel.textContent = cursorText;
            }
            rideDom.completed.setAttribute('width', fraction * 1000);
            const interval = timeline.intervals[db.intervalIndex];
            const active = rideDom.active;
            active.setAttribute('x', interval ? interval.start / duration * 1000 : 0);
            active.setAttribute('width', interval && !finished ? interval.duration / duration * 1000 : 0);
            rideDom.profile.setAttribute('aria-label',
                `Workout target ${run ? 'pace' : 'power'} profile. Position ${time(position)} of ${time(duration)}.`);
        }
        const mode = rideDom.mode;
        if(mode && document.activeElement !== mode) mode.value = db.mode;
        rideDom.skip.disabled = db.watchStatus !== 'started' || !intervals.length;
        // The manual start stays available while the watch is stopped and pedaling (or GPS
        // movement) cannot start it: every stopped run, or a bike session with auto-start off.
        rideDom.start.hidden = db.watchStatus !== 'stopped' || (!run && db.sources?.autoStart !== false);
        // A free run marks splits, a workout skips intervals; the label follows the sport.
        const skipLabel = run && !intervals.length ? 'Split' : 'Skip';
        if(rideDom.skip.textContent !== skipLabel) rideDom.skip.textContent = skipLabel;
        // Manual pause doubles as resume while the watch is paused, including auto-pause.
        rideDom.pause.disabled = db.watchStatus === 'stopped';
        const pauseLabel = db.watchStatus === 'paused' ? 'Resume' : 'Pause';
        if(rideDom.pause.textContent !== pauseLabel) rideDom.pause.textContent = pauseLabel;
        // Back replays the previous interval; there is nothing to replay before the first one.
        rideDom.back.disabled = !intervals.length || db.workoutStatus !== 'started' || db.intervalIndex <= 0;
        // A session counts as active once the clock ran or a workout is playing, so an
        // accidentally started workout can be finished and discarded even at zero elapsed.
        rideDom.finish.disabled = !sessionActive || savingRide;
        rideDom.unsaved.hidden = !engineModels.activity?.pendingRecording;
    }

    root.addEventListener('input', event => {
        if(event.target.id === 'workout-search') {
            libraryFilters.search = event.target.value;
            libraryPage = 0;
            const position = event.target.selectionStart;
            render();
            const input = root.querySelector('#workout-search');
            input.focus();
            input.setSelectionRange(position, position);
            return;
        }
        if(event.target.id === 'climb-search') {
            climbFilters.search = event.target.value;
            if(ready && route === 'climbs' && !selectedId) {
                const position = event.target.selectionStart;
                void fillClimbs(content.querySelector('#climbs-panel'), coachingData(),
                    {maps: db.maps, filters: climbFilters}).then(() => {
                    const input = root.querySelector('#climb-search');
                    input?.focus();
                    input?.setSelectionRange(position, position);
                });
            }
            return;
        }
        if(event.target.id === 'climb-min-distance' || event.target.id === 'climb-max-distance') {
            climbFilters[event.target.id === 'climb-min-distance' ? 'minDistanceKm' : 'maxDistanceKm'] = event.target.value;
            if(ready && route === 'climbs' && !selectedId) {
                const id = event.target.id;
                void fillClimbs(content.querySelector('#climbs-panel'), coachingData(),
                    {maps: db.maps, filters: climbFilters})
                    .then(() => root.querySelector(`#${id}`)?.focus());
            }
        }
    });
    /**
     * Use one parent listener for replaceable page controls. Backup restoration requires a stopped
     * ride and confirmation; workout imports are saved before they are added to the displayed
     * library.
     */
    root.addEventListener('change', event => {
        if(event.target.id === 'segment-auto-discovery') {
            try {
                setAutomaticSegmentDiscovery(event.target.checked);
                report(event.target.checked
                    ? 'Automatic segment discovery is enabled after Intervals.icu sync.'
                    : 'Automatic segment discovery is disabled. Existing segments are unchanged.');
            } catch(error) {
                report(`Automatic segment setting could not be saved: ${error.message}`, true);
                render();
            }
            return;
        }
        if(event.target.name === 'dailySport') {
            const sport = event.target.value;
            const types = quickGoalTypes(sport);
            dailyGoalEditor = {sport, type: types[0], date: ''};
            dailyGoalPreview = null;
            render();
            root.querySelector('[name=dailySport]')?.focus();
            return;
        }
        if(event.target.name === 'dailyTimeline') {
            const dateInput = root.querySelector('[name=dailyDate]');
            const label = dateInput?.closest('label');
            if(label) label.hidden = event.target.value !== 'date';
            if(event.target.value !== 'date' && dateInput) dateInput.value = '';
            if(event.target.value === 'date') dateInput?.focus();
            return;
        }
        const libraryField = {
            'workout-category': 'category', 'workout-type': 'type', 'workout-sport': 'sport',
            'workout-duration': 'duration', 'workout-sort': 'sort',
        }[event.target.id];
        if(event.target.id === 'ride-auto-start' || event.target.id === 'ride-auto-pause'
            || event.target.id === 'ride-voice-cues') {
            const key = event.target.id === 'ride-auto-start' ? 'autoStart'
                : event.target.id === 'ride-auto-pause' ? 'autoPause' : 'voiceCues';
            const enabled = event.target.checked;
            xf.dispatch(MODEL_EVENTS.sources, {[key]: enabled});
            report(key === 'voiceCues'
                ? (enabled ? 'Voice cues are on.' : 'Voice cues are off.')
                : `Auto ${key === 'autoStart' ? 'start' : 'pause'} is ${enabled ? 'on.' : 'off.'}`);
            return;
        }
        if(libraryField) {
            libraryFilters[libraryField] = event.target.value;
            libraryPage = 0;
            render();
            root.querySelector(`#${event.target.id}`).focus();
            return;
        }
        if(event.target.id === 'climb-category') {
            climbFilters.category = event.target.value;
            if(ready && route === 'climbs' && !selectedId) {
                void fillClimbs(content.querySelector('#climbs-panel'), coachingData(),
                    {maps: db.maps, filters: climbFilters})
                    .then(() => root.querySelector('#climb-category')?.focus());
            }
            return;
        }
        if(event.target.name === 'hrZoneModel') {
            const custom = root.querySelector('.hr-zones-custom');
            if(custom) custom.hidden = event.target.value !== 'custom';
            return;
        }
        if(event.target.matches('[data-action="hr-zones-auto"]')) {
            const sport = event.target.dataset.sport;
            const enabled = event.target.checked;
            if(!SPORTS.includes(sport)) return;
            void run(async () => {
                try {
                    await coachingService().setHeartRateZonesAuto(sport, enabled);
                    xf.dispatch(COACH_EVENTS.changed);
                    report(enabled
                        ? `Heart-rate zones for ${sport === 'running' ? 'running' : 'cycling'} are calculated from your history again.`
                        : `Heart-rate zones for ${sport === 'running' ? 'running' : 'cycling'} are fixed now and will not be recalculated.`);
                } finally {
                    // Re-render so the checkbox reflects the stored flag even when saving failed.
                    render();
                }
            });
            return;
        }
        if(event.target.id === 'ride-mode') xf.dispatch(UI_EVENTS.modeSet, event.target.value);
        if(event.target.id === 'color-scheme') xf.dispatch(UI_EVENTS.colorScheme, event.target.value);
        if(event.target.id === 'maps-interactive' || event.target.id === 'maps-tile-url') {
            xf.dispatch(UI_EVENTS.mapsSettingsSet, {
                interactive: document.getElementById('maps-interactive')?.checked ?? db.maps?.interactive,
                tileLayerUrl: document.getElementById('maps-tile-url')?.value ?? db.maps?.tileLayerUrl,
            });
        }
        if(event.target.id === 'external-elevation') {
            setExternalElevationEnabled(event.target.checked);
        }
        if(event.target.matches('[data-action="power-curve-period"]')) {
            powerCurvePeriod = String(event.target.value || 'allTime');
            if(ready && route === 'progress') {
                void fillProgressAnalysis(content.querySelector('#progress-analysis'), coachingData(), state, powerCurvePeriod);
            }
            return;
        }
        if(event.target.matches('[data-action="heatmap-sport"]')) {
            heatmapFilters = {...heatmapFilters, sport: String(event.target.value || 'all')};
            if(ready && route === 'heatmap') {
                void fillHeatmap(content.querySelector('#heatmap-panel'), coachingData(), db.maps,
                    heatmapFilters.sport, heatmapFilters);
            }
            return;
        }
        if(event.target.matches('[data-action="heatmap-date"]')) {
            heatmapFilters = {...heatmapFilters, dateRange: String(event.target.value || 'all')};
            if(ready && route === 'heatmap') {
                void fillHeatmap(content.querySelector('#heatmap-panel'), coachingData(), db.maps,
                    heatmapFilters.sport, heatmapFilters);
            }
            return;
        }
        if(event.target.matches('[data-action="heatmap-distance"]')) {
            heatmapFilters = {...heatmapFilters, distanceRange: String(event.target.value || 'all')};
            if(ready && route === 'heatmap') {
                void fillHeatmap(content.querySelector('#heatmap-panel'), coachingData(), db.maps,
                    heatmapFilters.sport, heatmapFilters);
            }
            return;
        }
        if(event.target.id === 'restore-backup') {
            const file = event.target.files[0];
            if(!file) return;
            void run(async () => {
                try {
                    if(db.watchStatus !== 'stopped') throw new Error('Finish your current ride before restoring data.');
                    const {restoreBackup, MAX_BACKUP_FILE_BYTES} = await import('../storage/backup.js');
                    if(file.size > MAX_BACKUP_FILE_BYTES) {
                        throw new Error(`This backup is too large to restore. Choose a file under ` +
                            `${Math.floor(MAX_BACKUP_FILE_BYTES / (1024 * 1024))} MB.`);
                    }
                    if(!confirm('Merge backup files and replace local coaching, settings and calendar?')) return;
                    // A safety snapshot of the current data is written first; when it fails, the
                    // restore aborts before any live data is changed.
                    const {writeBeforeRestoreSnapshot} = await import('../storage/auto-backup.js');
                    try {
                        await writeBeforeRestoreSnapshot(db.workouts);
                    } catch(snapshotError) {
                        throw new Error(`No restore was started because the safety snapshot failed: ${snapshotError.message}`);
                    }
                    await restoreBackup(JSON.parse(await file.text()));
                    window.location.reload();
                } finally {
                    // Clear the choice so picking the same file again still fires a change event.
                    event.target.value = '';
                }
            });
        }
        if(event.target.id === 'strava-archive') {
            const file = event.target.files[0];
            if(!file) return;
            void run(async () => {
                try {
                    if(db.watchStatus !== 'stopped') {
                        throw new Error('Finish your current ride before importing a Strava archive.');
                    }
                    if(file.size > strava.MAX_ARCHIVE_BYTES) {
                        throw new Error(`This archive is too large to import. Choose a file under ` +
                            `${Math.floor(strava.MAX_ARCHIVE_BYTES / (1024 * 1024 * 1024))} GB.`);
                    }
                    if(!confirm(`Import activities from "${file.name}" into this browser?`)) return;
                    stravaImport = {running: true, processed: 0, total: 0, file: file.name};
                    if(route === 'settings') render();
                    const archiveService = coachingService();
                    let archiveDiscoveryError = '';
                    const result = await strava.importArchive(archiveService, file, current => {
                        stravaImport = {...stravaImport, ...current};
                        if(route === 'settings') render();
                    }, {
                        onRouteBatch: async ({activities}) => {
                            if(!automaticSegmentDiscoveryAvailable() ||
                                !automaticSegmentDiscoveryEnabled()) return;
                            await scanImportedClimbRoutes(activities);
                        },
                        beforeEviction: async ({activities}) => {
                            if(!automaticSegmentDiscoveryAvailable() ||
                                !automaticSegmentDiscoveryEnabled()) return;
                            const controller = new AbortController();
                            try {
                                const discovery = await runAutomaticSegmentDiscovery(activities,
                                    {signal: controller.signal,
                                        onStart: () => {
                                            segmentDiscovery = {running: true, controller,
                                                message: 'Discovering climbs and segments before history is compacted…',
                                                error: false, progress: 0};
                                        },
                                        onProgress: trackDiscoveryProgress});
                                segmentDiscovery = {running: false, controller: null, error: false,
                                    message: `Automatic segments: ${discoverySummary(discovery)}`};
                            } catch(error) {
                                archiveDiscoveryError = error.message;
                                segmentDiscovery = {running: false, controller: null, error: true,
                                    message: `History imported, but automatic discovery failed: ${error.message}`};
                            }
                        },
                    });
                    stravaImport = {result};
                    if(result.activitiesFound > 0) {
                        const summary = `Strava import completed: ${result.imported} ` +
                            `activit${result.imported === 1 ? 'y' : 'ies'} imported, ` +
                            `${result.updated} refreshed${result.skippedTotal ?
                                `, ${result.skippedTotal} skipped` : ''}.`;
                        report(archiveDiscoveryError ?
                            `${summary} Climb and segment discovery failed: ${archiveDiscoveryError}` :
                            summary, Boolean(archiveDiscoveryError));
                    } else {
                        report('The archive contains no activities to import.', true);
                    }
                    await refresh();
                } catch(error) {
                    stravaImport = {error: error.message};
                    throw error;
                } finally {
                    // Clear the choice so picking the same file again still fires a change event.
                    event.target.value = '';
                    if(route === 'settings') render();
                }
            });
        }
        if(event.target.id === 'platform-upload') {
            const files = Array.from(event.target.files);
            if(!files.length) return;
            void run(async () => {
                const { models } = await import('../models/models.js');
                for(const file of files) {
                    const {result, name} = await models.workout.readFromFile(file);
                    const workout = models.workout.parse(result, name);
                    await models.workouts.save(workout);
                    db.workouts.push(workout);
                    xf.dispatch(DB_EVENTS.field('workouts'), db);
                }
                render();
                report('Workout files imported.');
            });
        }
    });
    root.addEventListener('submit', event => {
        if(!['profile-form', 'intervals-connect', 'mistral-connect', 'hr-zones-form'].includes(event.target.id)) return;
        event.preventDefault();
        const form = event.target;
        const values = new FormData(form);
        void run(async () => {
            if(form.id === 'hr-zones-form') {
                const profile = coachingData()?.profile;
                if(!profile) throw new Error('Set up the athlete profile in Coach first.');
                const sport = hrZonesSport && SPORTS.includes(hrZonesSport) ? hrZonesSport : sportOf(profile);
                const model = values.get('hrZoneModel');
                let zones;
                if(model === 'custom') {
                    const reference = values.get('hrZoneReference');
                    if(!HR_ZONE_REFERENCES.includes(reference)) throw new Error('Choose a heart-rate reference.');
                    const effective = heartRateZonesFor(profile, sport, DEFAULTS);
                    const profileRef = reference === 'thresholdHeartRate' ? profile.thresholdHeartRate : profile.maxHeartRate;
                    // Keep an override's own reference (e.g. an estimated per-sport threshold)
                    // when the chosen reference matches it, so bpm boundaries stay meaningful.
                    const refValue = reference === effective.reference && positive(effective.referenceValue)
                        ? effective.referenceValue : profileRef;
                    if(!positive(refValue)) throw new Error(`Set your ${hrZoneRefLabel[reference]} in Coach before entering bpm boundaries.`);
                    const cuts = [0, 1, 2, 3].map(i => Number(values.get(`hrZoneCut${i}`)));
                    if(cuts.some(cut => !Number.isFinite(cut) || cut < 40 || cut > 255)) {
                        throw new Error('Zone boundaries must be whole numbers between 40 and 255 bpm.');
                    }
                    if(!cuts.every((cut, i) => i === 0 || cut > cuts[i - 1])) {
                        throw new Error('Zone boundaries must increase from Z1 to Z4.');
                    }
                    zones = {reference, cuts: cuts.map(cut => cut / refValue),
                        ...(refValue !== profileRef ? {referenceValue: refValue} : {})};
                } else {
                    const preset = HR_ZONE_MODELS[model];
                    if(!preset) throw new Error('Choose a zone model.');
                    if(preset.reference === 'thresholdHeartRate' && !positive(profile.thresholdHeartRate)) {
                        throw new Error('Threshold-based zones require a threshold heart rate; set it in Coach first.');
                    }
                    zones = {reference: preset.reference, cuts: [...preset.cuts]};
                }
                await coachingService().setHeartRateZones(sport, zones);
                hrZonesSport = null;
                xf.dispatch(COACH_EVENTS.changed);
                render();
                report(`Heart-rate zones saved for ${sport === 'running' ? 'running' : 'cycling'}.`);
            } else if(form.id === 'profile-form') {
                if(intervals.status().connected) throw new Error('FTP and body mass are managed by Intervals.icu. Change them there, or disconnect first.');
                xf.dispatch(UI_EVENTS.ftpSet, Number(values.get('ftp')));
                xf.dispatch(UI_EVENTS.weightSet, Number(values.get('weight')));
                report('Device profile saved.');
            } else if(form.id === 'mistral-connect') {
                const apiKey = values.get('apiKey');
                const remember = values.get('remember') !== null;
                await mistral.connect({apiKey, remember, model: mistral.status().model});
                form.reset();
                xf.dispatch(AI_EVENTS.changed);
                render();
                report('Mistral connected. Coach chat is now available on active plans.');
            } else {
                const apiKey = values.get('apiKey');
                const remember = values.get('remember') !== null;
                form.reset();
                integration = await intervals.connect({apiKey, oldest: values.get('oldest'), remember});
                render();
                await intervals.syncProfile();
                profileSyncError = '';
                render();
                report('Intervals.icu connected. Choose Import history to begin.');
            }
        });
    });
    /**
     * Route clicks from child icons/labels to their owning control with closest(). File deletion,
     * downloads, device connections and ride actions each keep their own confirmation or error
     * path.
     */
    root.addEventListener('click', event => {
        if(event.target.closest('.skip-link')) {
            event.preventDefault();
            root.querySelector('#main-content').focus();
            return;
        }
        const moreButton = event.target.closest('[data-tab="more"]');
        if(moreButton) {
            setMoreMenu(moreButton.getAttribute('aria-expanded') !== 'true');
            return;
        }
        const moreMenu = root.querySelector('#more-menu');
        if(moreMenu && !moreMenu.hidden) {
            if(event.target === moreMenu) {
                setMoreMenu(false, true);
                return;
            }
            const destination = event.target.closest('#more-menu a');
            if(destination) {
                setMoreMenu(false);
                if(destination.getAttribute('href') === `#/${route}`) root.querySelector('#route-title').focus();
                return;
            }
            if(!event.target.closest('#more-menu')) setMoreMenu(false);
        }
        if(event.target.closest('[data-library-reset]')) {
            libraryFilters = initialLibraryFilters();
            libraryPage = 0;
            render();
            root.querySelector('#workout-search').focus();
            return;
        }
        const climbSortButton = event.target.closest('[data-climb-sort]');
        if(climbSortButton) {
            const key = climbSortButton.dataset.climbSort;
            if(climbFilters.sort === key) climbFilters.sortDir = climbFilters.sortDir === 'asc' ? 'desc' : 'asc';
            else { climbFilters.sort = key; climbFilters.sortDir = 'asc'; }
            if(ready && route === 'climbs' && !selectedId) {
                void fillClimbs(content.querySelector('#climbs-panel'), coachingData(),
                    {maps: db.maps, filters: climbFilters})
                    .then(() => root.querySelector(`[data-climb-sort="${key}"]`)?.focus());
            }
            return;
        }
        if(event.target.closest('[data-climb-reset]')) {
            climbFilters = initialClimbFilters();
            if(ready && route === 'climbs' && !selectedId) {
                void fillClimbs(content.querySelector('#climbs-panel'), coachingData(),
                    {maps: db.maps, filters: climbFilters})
                    .then(() => root.querySelector('#climb-search')?.focus());
            } else {
                root.querySelector('#climb-search')?.focus();
            }
            return;
        }
        const pageButton = event.target.closest('[data-library-page]');
        if(pageButton) {
            libraryPage = Number(pageButton.dataset.libraryPage);
            render();
            const results = root.querySelector('#library-results');
            results.setAttribute('tabindex', '-1');
            results.focus();
            results.scrollIntoView({block: 'start'});
            return;
        }
        const device = event.target.closest('[data-device]')?.dataset.device;
        if(device) { requestedDevices.add(device); xf.dispatch(`ui:ble:${device}:switch`); return; }
        const rideDevices = event.target.closest('[data-ride-devices]');
        if(rideDevices) {
            const panel = root.querySelector('#ride-devices');
            if(panel) {
                panel.hidden = !panel.hidden;
                root.querySelectorAll('[data-ride-devices]').forEach(button =>
                    button.setAttribute('aria-expanded', String(!panel.hidden)));
                if(!panel.hidden) panel.querySelector('button, select')?.focus();
            }
            return;
        }
        const download = event.target.closest('[data-download]')?.dataset.download;
        if(download) {
            void run(async () => { const {models} = await import('../models/models.js'); await models.activity.download(download); });
            return;
        }
        const downloadZip = event.target.closest('[data-download-zip]')?.dataset.downloadZip;
        if(downloadZip) {
            void run(async () => { const {models} = await import('../models/models.js'); await models.activity.downloadZip(downloadZip); });
            return;
        }
        const deleteRide = event.target.closest('[data-delete-ride]')?.dataset.deleteRide;
        if(deleteRide) {
            void run(async () => {
                if(!confirm('Delete this Too Many Watts activity and its local FIT recording? Existing plan decisions and external uploads are not removed.')) return;
                const service = coachingService();
                const activity = service.data?.activities?.find(item => String(item.id) === deleteRide);
                if(activity && activity.source !== 'too-many-watts') throw new Error('Only Too Many Watts recordings can be deleted here.');
                if(db.activity.some(item => String(item.id) === deleteRide)) {
                    const {idb} = await import('../storage/idb.js');
                    await idb.removeChecked('activity', deleteRide);
                    db.activity = db.activity.filter(item => String(item.id) !== deleteRide);
                }
                if(activity) {
                    try {
                        await service.deleteRide(activity.id);
                    } catch(error) {
                        render();
                        throw new Error(`Activity history could not be deleted; retry. Any local FIT recording has already been removed: ${error.message}`);
                    }
                }
                xf.dispatch(COACH_EVENTS.changed);
                render();
                report('Activity deleted. External uploads and previous plan decisions were not changed.');
            });
            return;
        }
        const upload = event.target.closest('[data-upload-ride]')?.dataset.uploadRide;
        if(upload) {
            void run(async () => {
                const {models} = await import('../models/models.js');
                const {idb} = await import('../storage/idb.js');
                const record = await idb.getChecked('activity', upload);
                const result = await models.api.intervals.uploadWorkout(record);
                if(result !== ':success') throw new Error('Intervals.icu upload failed. Check the connection and retry.');
                report('Recording sent to Intervals.icu. Run Sync to refresh provider metadata.');
            });
            return;
        }
        const activityButton = event.target.closest('[data-load-activity]');
        if(activityButton) {
            const activityId = activityButton.dataset.loadActivity;
            // The panel's container is a table row in the history list or a calendar entry card.
            const panel = activityButton.closest('tr, li')?.querySelector('.activity-stream-panel');
            if(!panel || !activityId) return;
            if(!panel.hidden) {
                panel.hidden = true;
                activityButton.setAttribute('aria-expanded', 'false');
                return;
            }
            void run(async () => {
                activityButton.disabled = true;
                activityButton.textContent = 'Loading...';
                try {
                    const data = activityDataCache.get(activityId) ??
                        await intervals.activityData(activityId);
                    activityDataCache.set(activityId, data);
                    if(!panel.isConnected) return;
                    setHTML(panel, renderActivityStreamData(data, {maps: db.maps}));
                    initInteractiveMaps(panel);
                    panel.hidden = false;
                    activityButton.setAttribute('aria-expanded', 'true');
                } finally {
                    activityButton.disabled = false;
                    activityButton.textContent = 'Route & data';
                }
            });
            return;
        }
        const similarButton = event.target.closest('[data-load-similar]');
        if(similarButton) {
            const activityId = similarButton.dataset.loadSimilar;
            // The panel's container is a table row in the history list or a calendar entry card.
            const panel = similarButton.closest('tr, li')?.querySelector('.activity-similar-panel');
            if(!panel || !activityId) return;
            if(!panel.hidden) {
                panel.hidden = true;
                similarButton.setAttribute('aria-expanded', 'false');
                return;
            }
            void run(async () => {
                similarButton.disabled = true;
                similarButton.textContent = 'Loading...';
                try {
                    const activity = [...(coachingData()?.activities || []), ...(db.activity || [])]
                        .find(item => String(item.id) === String(activityId));
                    const result = await loadSimilarEfforts(activity);
                    if(!panel.isConnected) return;
                    setHTML(panel, renderSimilarEfforts(activity, result));
                    panel.hidden = false;
                    similarButton.setAttribute('aria-expanded', 'true');
                } finally {
                    similarButton.disabled = false;
                    similarButton.textContent = 'Similar efforts';
                }
            });
            return;
        }
        const similarSort = event.target.closest('[data-similar-sort]');
        if(similarSort) {
            const section = similarSort.closest('.similar-efforts');
            if(!section) return;
            section.dataset.sort = similarSort.dataset.similarSort;
            for(const button of section.querySelectorAll('[data-similar-sort]')) {
                button.setAttribute('aria-pressed', String(button === similarSort));
            }
            return;
        }
        if(event.target.closest('[data-download-activity-csv]')) {
            const row = event.target.closest('tr, li');
            const activityId = row?.querySelector('[data-load-activity]')?.dataset.loadActivity;
            const streams = activityDataCache.get(activityId)?.streams;
            if(!streams) return;
            const names = ['time', 'watts', 'heartrate', 'cadence'];
            const count = Math.max(0, ...names.map(name => streams[name]?.length || 0));
            const csv = ['sample_index,time_seconds,watts,heartrate_bpm,cadence_rpm',
                ...Array.from({length: count}, (_, index) =>
                    [index, ...names.map(name => streams[name]?.[index] ?? '')].join(','))].join('\n');
            const url = URL.createObjectURL(new Blob([csv], {type: 'text/csv;charset=utf-8'}));
            const anchor = document.createElement('a');
            anchor.href = url;
            anchor.download = safeDownloadName(`activity-${activityId}-streams.csv`);
            anchor.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            return;
        }
        const dailySport = event.target.closest('[data-daily-sport]')?.dataset.dailySport;
        if(dailySport) {
            const data = coachingData();
            const goal = data?.goal;
            dailyGoalEditor = {
                sport: dailySport,
                type: dailySport === 'running' ? 'general_running' : 'general_fitness',
                date: goal?.date || '',
                horizon: 91,
            };
            dailyGoalPreview = null;
            render();
            root.querySelector(`[data-daily-sport="${dailySport}"]`)?.focus();
            return;
        }
        const dailyType = event.target.closest('[data-daily-type]')?.dataset.dailyType;
        if(dailyType) {
            const data = coachingData();
            const sport = dailyGoalEditor?.sport || data?.profile?.sport || 'cycling';
            dailyGoalEditor = {
                sport,
                type: dailyType,
                date: dailyGoalEditor?.date || data?.goal?.date || '',
                horizon: dailyGoalEditor?.horizon || 91,
            };
            dailyGoalPreview = null;
            render();
            root.querySelector(`[data-daily-type="${dailyType}"]`)?.focus();
            return;
        }
        const dailyTimeline = event.target.closest('[data-daily-timeline]')?.dataset.dailyTimeline;
        if(dailyTimeline) {
            const data = coachingData();
            const sport = dailyGoalEditor?.sport || data?.profile?.sport || 'cycling';
            const isDate = dailyTimeline === 'date';
            dailyGoalEditor = {
                sport,
                type: dailyGoalEditor?.type || (sport === 'running' ? 'general_running' : 'general_fitness'),
                date: isDate ? (dailyGoalEditor?.date || data?.goal?.date || '') : '',
                horizon: isDate ? 91 : Number(dailyTimeline),
            };
            dailyGoalPreview = null;
            render();
            if(isDate) root.querySelector('[name=dailyDate]')?.focus();
            else root.querySelector(`[data-daily-timeline="${dailyTimeline}"]`)?.focus();
            return;
        }
        const settingsJump = event.target.closest('[data-settings-jump]');
        if(settingsJump) {
            const section = root.querySelector(`#${settingsJump.dataset.settingsJump}`);
            if(section) {
                const details = section.querySelector('details');
                if(details) details.open = true;
                section.scrollIntoView?.({behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
                    ? 'auto' : 'smooth', block: 'start'});
                (mobile ? section.querySelector('summary') : section.querySelector('.settings-group--head'))
                    ?.focus({preventScroll: true});
            }
            root.querySelectorAll('[data-settings-jump]').forEach(chip =>
                chip.setAttribute('aria-current', String(chip === settingsJump)));
            return;
        }
        const stepper = event.target.closest('[data-settings-step]');
        if(stepper) {
            const input = stepper.closest('form')?.elements?.[stepper.dataset.settingsField];
            if(!input || input.disabled) return;
            const min = Number(input.min);
            const max = Number(input.max);
            const decimals = (stepper.dataset.settingsStep.split('.')[1] || '').length;
            let value = Number(input.value);
            if(input.value === '' || !Number.isFinite(value)) value = Number(input.defaultValue) || min;
            const bounded = Math.min(Number.isFinite(max) ? max : Infinity,
                Math.max(Number.isFinite(min) ? min : 0, value + Number(stepper.dataset.settingsStep)));
            input.value = bounded.toFixed(decimals);
            return;
        }
        const action = event.target.closest('[data-action]')?.dataset.action;
        if(!action) return;
        if(action === 'mistral-test') {
            void run(async () => {
                await mistral.testConnection();
                xf.dispatch(AI_EVENTS.changed);
                render();
                report('Mistral connection is working.');
            });
            return;
        }
        if(action === 'mistral-disconnect') {
            if(!confirm('Disconnect Mistral? Local chat history will be kept until cleared separately.')) return;
            mistral.disconnect();
            xf.dispatch(AI_EVENTS.changed);
            render();
            report('Mistral disconnected. Coach chat is hidden.');
            return;
        }
        if(action === 'mistral-clear-chat') {
            if(!confirm('Clear local Mistral chat history? This does not delete anything already sent to Mistral.')) return;
            void run(async () => {
                const storage = await openMistralChatStorage(window.indexedDB);
                await storage.clear();
                storage.close();
                xf.dispatch(AI_EVENTS.chatChanged);
                render();
                report('Local Mistral chat history cleared.');
            });
            return;
        }
        if(action === 'ftp-use-estimate') {
            const watts = Number(event.target.closest('[data-watts]')?.dataset.watts);
            if(Number.isFinite(watts) && watts > 0) {
                xf.dispatch(UI_EVENTS.ftpSet, Math.round(watts));
                report(`FTP set to ${Math.round(watts)} W from the 20-minute estimate.`);
            }
            return;
        }
        if(action === 'save-pace') {
            void run(async () => {
                const text = root.querySelector('#running-threshold-pace')?.value.trim();
                const parsed = parsePace(text);
                if(parsed == null) throw new Error('Enter threshold pace as minutes:seconds, e.g. 5:00.');
                const pace = Math.round(db.measurement === 'imperial' ? parsed / 1.609344 : parsed);
                if(pace < DEFAULTS.runThresholdPaceMinimum || pace > DEFAULTS.runThresholdPaceMaximum) {
                    throw new Error(`Threshold pace must be between ${formatPace(DEFAULTS.runThresholdPaceMinimum, db.measurement)} and ${formatPace(DEFAULTS.runThresholdPaceMaximum, db.measurement)}.`);
                }
                await coachingService().setThresholdPace(pace, 'declared');
                xf.dispatch(COACH_EVENTS.changed);
                render();
                report(`Threshold pace set to ${formatPace(pace, db.measurement)}.`);
            });
            return;
        }
        if(action === 'detect-ftp' || action === 'detect-pace') {
            void run(async () => {
                const activities = [...new Map([...db.activity, ...(coachingData()?.activities || [])]
                    .map(activity => [activity.id == null ? Symbol() : String(activity.id), activity])).values()];
                if(action === 'detect-ftp') {
                    const records = await activityRoutes({streams: ['watts']});
                    const estimate = estimateFtp(withPowerStreams([...db.activity,
                        ...(coachingData()?.activities || [])], records));
                    if(!estimate) {
                        report('Not enough recorded power to estimate FTP: record a ride with a power meter first.', true);
                        return;
                    }
                    xf.dispatch(UI_EVENTS.ftpSet, Math.round(estimate.watts));
                    render();
                    report(`FTP set to ${Math.round(estimate.watts)} W from your best 20-minute effort. An active plan recalculates automatically.`);
                    return;
                }
                const estimate = thresholdPaceFromHistory(activities);
                if(!estimate) {
                    report('Not enough recent runs with distance to estimate a pace: record at least 3 runs of 1 km or more in the last 12 weeks.', true);
                    return;
                }
                await coachingService().setThresholdPace(estimate.pace, 'history-estimate');
                xf.dispatch(COACH_EVENTS.changed);
                render();
                report(`Threshold pace set to ${formatPace(estimate.pace, db.measurement)} from ${estimate.sessionsUsed} recent runs.`);
            });
            return;
        }
        if(action === 'segment-discover') {
            if(segmentDiscovery.running) return;
            const controller = new AbortController();
            segmentDiscovery = {running: true, controller, message: 'Scanning local activity routes…',
                error: false, progress: 0};
render();
            void runAutomaticSegmentDiscovery(coachingData()?.activities || [], {
                signal: controller.signal,
                onProgress: trackDiscoveryProgress,
            }).then(result => {
                segmentDiscovery = {running: false, controller: null, error: false,
                    message: discoverySummary(result)};
                if(route === 'climbs') void fillClimbs(
                    content.querySelector('#climbs-panel'), coachingData(),
                    {selectedId, maps: db.maps});
                if(route === 'settings') render();
                report(segmentDiscovery.message);
            }).catch(error => {
                if(route === 'settings') render();
                report(error.message, true);
            }).finally(() => {
                if(ready && route === 'settings') render();
            });
            return;
        }
        if(action === 'segment-discover-cancel') {
            segmentDiscovery.controller?.abort();
            return;
        }
        if(action === 'segment-create') {
            const activityId = event.target.closest('[data-activity-id]')?.dataset.activityId || '';
            const input = event.target.closest('.segment-creator')?.querySelector('input');
            const name = String(input?.value || '').trim();
            if(!name) {
                // Inline error semantics: mark the field invalid and move focus to it; the status
                // region announces the message for screen readers.
                if(input) { input.setAttribute('aria-invalid', 'true'); input.focus(); }
                report('Give the segment a name first.', true);
                return;
            }
            if(input) input.removeAttribute('aria-invalid');
            void run(async () => {
                const record = await getActivityData(activityId);
                const latlngs = decodeActivityData(record)?.map?.latlngs;
                if(!Array.isArray(latlngs) || latlngs.length < 2) {
                    throw new Error('This activity has no recorded GPS route to save as a segment.');
                }
                await putSegment({id: uuid(), name, latlngs});
                report(`Segment "${name}" saved. It appears on the Progress and Segments pages.`);
                if(ready && route === 'progress') {
                    void fillProgressAnalysis(content.querySelector('#progress-analysis'), coachingData(), state, powerCurvePeriod);
                } else if(ready) render();
            });
            return;
        }
        if(action === 'daily-edit') {
            const data = coachingData();
            dailyGoalEditor = {sport: data?.profile?.sport || data?.goal?.type && sportForGoalType(data.goal.type) || 'cycling',
                type: data?.goal?.type || 'general_fitness', date: data?.goal?.date || '', horizon: 91};
            dailyGoalPreview = null;
            render();
            root.querySelector('#daily-goal-editor-title')?.focus();
            return;
        }
        if(action === 'daily-sport') {
            return;
        }
        if(action === 'daily-cancel') {
            dailyGoalEditor = false;
            dailyGoalPreview = null;
            render();
            root.querySelector('[data-action=daily-edit]')?.focus();
            return;
        }
        if(action === 'daily-preview') {
            void run(async () => {
                const form = root.querySelector('#daily-goal-form');
                if(!form) throw new Error('The goal form is no longer available.');
                const values = new FormData(form);
                const sport = values.get('dailySport');
                const type = values.get('dailyGoal');
                const timeline = values.get('dailyTimeline');
                const requestedDate = timeline === 'date' ? values.get('dailyDate') : '';
                const goal = normalizeQuickGoal({
                    sport, type, horizon: timeline === 'date' ? null : timeline,
                    date: requestedDate, today: today(coachingData()),
                });
                const data = coachingData();
                let profile = quickProfile(data?.profile, sport);
                if(!profile) {
                    const missing = missingQuickProfileFields(null);
                    throw new Error(`Complete the full Coach first: ${missing.join(', ')}.`);
                }
                if(profile.adultAthleteConfirmed !== true) {
                    throw new Error('Confirm athlete age in the full Coach before creating or changing a plan.');
                }
                const missing = missingQuickProfileFields(profile);
                if(missing.length) throw new Error(`Complete the full Coach first: ${missing.join(', ')}.`);
                const mergedGoal = data?.goal
                    ? {...JSON.parse(JSON.stringify(data.goal)), ...goal,
                        date: goal.date, type: goal.type, name: goal.name, active: true}
                    : goal;
                dailyGoalPreview = coachingService().previewQuickGoal({profile, goal: mergedGoal});
                render();
                root.querySelector('[data-daily-goal-preview]')?.focus();
            });
            return;
        }
        if(action === 'daily-accept') {
            void run(async () => {
                if(!dailyGoalPreview) throw new Error('Preview the goal change before accepting it.');
                await coachingService().acceptQuickGoal(dailyGoalPreview);
                dailyGoalEditor = false;
                dailyGoalPreview = null;
                xf.dispatch(COACH_EVENTS.changed);
                render();
                root.querySelector('[data-today-goal-card]')?.focus();
                report('The goal change was accepted and the plan was revised.');
            });
            return;
        }
        if(action === 'sync') {
            void syncIntegration().catch(error => report(error.message, true));
            return;
        }
        if(action === 'intervals-resync') {
            const oldest = root.querySelector('#intervals-resync-oldest')?.value || '';
            const newest = root.querySelector('#intervals-resync-newest')?.value || '';
            const forceFullData = Boolean(root.querySelector('#intervals-resync-force')?.checked);
            void syncIntegration({resync: {oldest, newest, forceFullData}})
                .catch(error => report(error.message, true));
            return;
        }
        if(action === 'hr-zones-edit') {
            const sport = event.target.closest('[data-action="hr-zones-edit"]')?.dataset.sport;
            hrZonesSport = SPORTS.includes(sport) ? sport : null;
            render();
            const dialog = root.querySelector('#hr-zones-dialog');
            if(dialog) {
                if(typeof dialog.showModal === 'function') dialog.showModal();
                else dialog.setAttribute('open', '');
                dialog.querySelector('input:not([disabled]), select, button')?.focus();
            }
            return;
        }
        if(action === 'hr-zones-cancel') {
            const dialog = root.querySelector('#hr-zones-dialog');
            if(dialog) {
                if(typeof dialog.close === 'function') dialog.close();
                else dialog.removeAttribute('open');
            }
            hrZonesSport = null;
            return;
        }
        void run(async () => {
            if(action === 'train-now-tab') {
                if(db.watchStatus !== 'stopped' || db.elapsed > 0) {
                    throw new Error('Finish and save your current ride before starting another workout.');
                }
                trainEnvironment = null;
                outdoorSport = null;
                trainNowRestDay = false;
                trainNowSelectionRequested = true;
                route = 'player';
                window.location.hash = '#/player';
                render();
                return;
            }
            const startTrainNow = async restDay => {
                if(db.watchStatus !== 'stopped' || db.elapsed > 0) {
                    throw new Error('Finish and save your current ride before starting another workout.');
                }
                if(intervals.status().connected) {
                    report('Syncing the latest Intervals.icu profile and activity history before Train Now...');
                    try {
                        await syncIntegration();
                    } catch(error) {
                        const continueWithKnown = confirm(`${error.message}\n\nContinue Train Now using the last known Coach data?`);
                        if(!continueWithKnown) {
                            report('Train Now cancelled because Intervals.icu could not be refreshed.', true);
                            return;
                        }
                        report('Using the last known Coach data because Intervals.icu could not be refreshed.');
                    }
                }
                const data = coachingData();
                const {trainNowWorkout} = await import('../coaching/train-now.js');
                const result = trainNowWorkout({data, asOf: today(data), restDay});
                const workout = toAppWorkout(result.workout);
                workout.coachingWorkoutId = null;
                workout.trainNow = result.workout.trainNow;
                trainEnvironment = 'indoor';
                trainNowRestDay = false;
                trainNowSelectionRequested = false;
                xf.dispatch(MODEL_EVENTS.workout, workout);
                route = 'player';
                window.location.hash = '#/player';
                render();
            };
            if(action === 'train-environment') {
                const environment = event.target.closest('[data-action="train-environment"]')?.dataset.environment;
                if(!['indoor', 'outdoor'].includes(environment)) return;
                if(engineModels.activity?.pendingRecording) {
                    throw new Error('Save or download the unsaved FIT recording before continuing.');
                }
                if(db.watchStatus !== 'stopped' || db.elapsed > 0) {
                    throw new Error('Finish and save your current ride before starting another activity.');
                }
                if(environment === 'indoor') {
                    await startTrainNow(trainNowRestDay);
                    return;
                }
                trainEnvironment = 'outdoor';
                outdoorSport = null;
                trainNowSelectionRequested = false;
                route = 'player';
                render();
                return;
            }
            if(action === 'outdoor-sport') {
                const sport = event.target.closest('[data-action="outdoor-sport"]')?.dataset.sport;
                if(!['cycling', 'running'].includes(sport)) return;
                outdoorSport = sport;
                root.querySelectorAll('[data-action="outdoor-sport"]').forEach(button => {
                    button.setAttribute('aria-pressed', String(button.dataset.sport === sport));
                    button.classList.toggle('selected', button.dataset.sport === sport);
                });
                const active = db.watchStatus !== 'stopped' || db.elapsed > 0;
                const start = root.querySelector('[data-action="outdoor-start"]');
                if(start) start.disabled = active;
                const status = root.querySelector('#outdoor-start-status');
                if(status) status.textContent = active
                    ? 'Finish and save your current activity before starting another.'
                    : `${sport === 'running' ? 'Running' : 'Cycling'} selected`;
                return;
            }
            if(action === 'outdoor-start') {
                if(!outdoorSport) throw new Error('Choose cycling or running before starting.');
                if(db.watchStatus !== 'stopped' || db.elapsed > 0 || savingRide) {
                    throw new Error('Finish and save your current ride before starting another activity.');
                }
                const workout = outdoorSport === 'running'
                    ? {id: 'outdoor-running',
                        meta: {name: 'Outdoor run', category: 'Free ride', duration: 0,
                            sportType: 'run', outdoor: true},
                        intervals: []}
                    : {id: 'outdoor-cycling',
                        meta: {name: 'Outdoor ride', category: 'Free ride', duration: 0,
                            sportType: 'bike', outdoor: true},
                        intervals: []};
                db.elapsed = 0;
                db.lapTime = 0;
                db.stepTime = 0;
                db.intervalIndex = 0;
                db.stepIndex = 0;
                db.distance = 0;
                db.speed = 0;
                db.speedVirtual = 0;
                db.kcal = 0;
                db.records = [];
                db.laps = [];
                db.events = [];
                db.gpsPositionValid = false;
                db.gpsPositionLat = 0;
                db.gpsPositionLong = 0;
                db.gpsAltitude = null;
                db.gpsAltitudeAccuracy = null;
                db.gpsRoute = [];
                db.lastSplitSeconds = 0;
                db.watchStatus = 'stopped';
                db.workoutStatus = 'stopped';
                db.workout = workout;
                trainEnvironment = 'outdoor';
                trainNowSelectionRequested = false;
                xf.dispatch(MODEL_EVENTS.workout, workout);
                route = 'player';
                window.location.hash = '/player';
                render();
                xf.dispatch(WATCH_EVENTS.start);
                outdoorSport = null;
                return;
            }
            if(action === 'hr-zones-reset') {
                const profile = coachingData()?.profile;
                if(!profile) throw new Error('Set up the athlete profile in Coach first.');
                const sport = hrZonesSport && SPORTS.includes(hrZonesSport) ? hrZonesSport : sportOf(profile);
                await coachingService().setHeartRateZones(sport, null);
                hrZonesSport = null;
                xf.dispatch(COACH_EVENTS.changed);
                render();
                report(`Heart-rate zones for ${sport === 'running' ? 'running' : 'cycling'} are automatic again and were recalculated from your history.`);
                return;
            }
            if(engineModels.activity?.pendingRecording && !['recover-download', 'recover-save'].includes(action)) {
                throw new Error('Save or download the unsaved FIT recording before continuing.');
            }
            if(action === 'train-now') {
                if(db.watchStatus !== 'stopped' || db.elapsed > 0) {
                    throw new Error('Finish and save your current ride before starting another workout.');
                }
                trainEnvironment = null;
                outdoorSport = null;
                trainNowRestDay = event.target.closest('[data-action="train-now"]')?.dataset.restDay === 'true';
                trainNowSelectionRequested = true;
                route = 'player';
                window.location.hash = '#/player';
                render();
                return;
            }
            if(action === 'start-workout') {
                if(db.watchStatus !== 'stopped' || db.elapsed > 0 || savingRide) {
                    throw new Error('Finish and save your current ride before starting another workout.');
                }
                const data = coachingData();
                const workoutId = event.target.closest('[data-workout-id]')?.dataset.workoutId;
                if(workoutId) selectedId = workoutId;
                const workout = selectedWorkout(data);
                if(!workout) throw new Error('This workout is not available on this device.');
                if(workout.coachingWorkoutId) {
                    const planned = data?.plan?.workouts.find(w => w.id === workout.coachingWorkoutId);
                    const blocked = !planned ? 'This coach session is no longer in your plan. Open the calendar to pick a current session.'
                        : startBlocker(data, planned);
                    if(blocked) throw new Error(blocked);
                    const previous = db.workout;
                    xf.dispatch(UI_EVENTS.coachingSelect, workout);
                    // The engine reports its own rejection through coaching:error; never start the previous workout instead.
                    if(db.workout === previous || db.workout?.coachingWorkoutId !== workout.coachingWorkoutId) return;
                } else xf.dispatch(MODEL_EVENTS.workout, workout);
                trainEnvironment = isRunWorkout(workout) ? 'outdoor' : 'indoor';
                trainNowSelectionRequested = false;
                window.location.hash = '/player';
                // Runs start immediately: GPS speed is slow to acquire or absent on a treadmill.
                // Indoor cycling arms the session; the first pedal stroke starts the watch.
                if(isRunWorkout(workout)) {
                    xf.dispatch(WATCH_EVENTS.start);
                    xf.dispatch(WATCH_EVENTS.workoutStart);
                }
            } else if(action === 'recover-download') {
                const record = engineModels.activity.pendingRecording;
                const {fileHandler} = await import('../file.js');
                fileHandler.download()(record.blob, engineModels.activity.fileName(record.summary.timestamp),
                    'application/octet-stream');
            } else if(action === 'recover-save') xf.dispatch(UI_EVENTS.activityRetrySave);
            else if(action === 'ride-skip') xf.dispatch(UI_EVENTS.watchLap);
            else if(action === 'ride-back') xf.dispatch(UI_EVENTS.watchBack);
            else if(action === 'ride-start') {
                // Manual start on the cockpit: the button only renders while the watch is
                // stopped and pedaling or movement cannot start it.
                if(db.watchStatus === 'stopped') {
                    xf.dispatch(WATCH_EVENTS.start);
                    xf.dispatch(WATCH_EVENTS.workoutStart);
                }
            }
            else if(action === 'stop-confirm' || action === 'stop-cancel') {
                const dialog = root.querySelector('#stop-dialog');
                if(dialog) {
                    if(typeof dialog.close === 'function') dialog.close();
                    else dialog.removeAttribute('open');
                }
                if(stopDialogResolver) {
                    const resolve = stopDialogResolver;
                    stopDialogResolver = null;
                    resolve(action === 'stop-confirm');
                }
            }
            else if(action === 'ride-pause') {
                if(db.watchStatus === 'paused') xf.dispatch(UI_EVENTS.watchResume);
                else if(db.watchStatus === 'started') xf.dispatch(UI_EVENTS.watchPause);
            }
            else if(action === 'ride-finish') {
                if(db.watchStatus === 'started') xf.dispatch(UI_EVENTS.watchPause);
                xf.dispatch(WATCH_EVENTS.stop);
            } else if(action === 'ftp-apply-test') {
                const watts = Number(event.target.closest('[data-watts]')?.dataset.watts);
                if(Number.isFinite(watts) && watts > 0) {
                    if(intervals.status().connected) {
                        report('FTP and body mass are managed by Intervals.icu. Change them there, or disconnect first.', true);
                        return;
                    }
                    xf.dispatch(UI_EVENTS.ftpSet, Math.round(watts));
                    ftpTestResult = null;
                    updateRide();
                    report(`FTP set to ${Math.round(watts)} W from the guided test.`);
                }
            } else if(action === 'ftp-dismiss-test') {
                ftpTestResult = null;
                updateRide();
            } else if(action === 'target-up' || action === 'target-down') {
                if(isRunWorkout(db.workout)) return;
                const target = db.mode === 'erg' ? 'power' : db.mode === 'resistance' ? 'resistance' : 'slope';
                xf.dispatch(`ui:${target}-target-${action === 'target-up' ? 'inc' : 'dec'}`);
            } else if(action === 'bias-up' || action === 'bias-down') {
                if(isRunWorkout(db.workout)) return;
                const current = Number.isFinite(db.workoutBias) ? db.workoutBias : 0;
                const next = Math.max(-20, Math.min(20, current + (action === 'bias-up' ? 5 : -5)));
                if(next === current) return;
                db.workoutBias = next;
                // Re-announce the current step so the trainer target follows the new bias.
                if(db.workout?.intervals?.length && db.workoutStatus === 'started') {
                    xf.dispatch(WATCH_EVENTS.stepIndex, db.stepIndex);
                }
            } else if(action === 'test-connection') {
                await intervals.athlete();
                report('Intervals.icu connection is working.');
            } else if(action === 'disconnect') {
                if(!confirm('Disconnect Intervals.icu? Imported activities will be kept.')) return;
                integration = intervals.disconnect();
                profileSyncError = '';
                coachingService().syncPending = false;
                await refresh();
                activityDataCache.clear();
                render();
            } else if(action === 'backup') {
                if(db.watchStatus !== 'stopped') throw new Error('Finish your current ride before backing up.');
                const {createBackup} = await import('../storage/backup.js');
                const {fileHandler} = await import('../file.js');
                fileHandler.download()(JSON.stringify(await createBackup(db.workouts), null, 2),
                    'too-many-watts-backup.json', 'application/json');
                report('Local backup downloaded. Keep this file private.');
            } else if(action === 'auto-backup-restore') {
                if(db.watchStatus !== 'stopped') throw new Error('Finish your current ride before restoring data.');
                const id = event.target.closest('[data-backup-id]')?.dataset.backupId;
                const {readAutoBackup, writeBeforeRestoreSnapshot} = await import('../storage/auto-backup.js');
                const {prepareBackupRestore, commitBackupRestore} = await import('../storage/backup.js');
                const {backup, info} = await readAutoBackup(id);
                // The two-step restore shows the verified counts before anything is changed.
                const prepared = prepareBackupRestore(backup);
                const when = new Date(info.at).toLocaleString(undefined, {dateStyle: 'medium', timeStyle: 'short'});
                if(!confirm(`Restore the snapshot from ${when}? It merges ${prepared.workouts.length} workout entries and ` +
                    `${prepared.activities.length} recordings, then replaces local coaching, settings and calendar. ` +
                    'A snapshot of the current data is saved first.')) return;
                await writeBeforeRestoreSnapshot(db.workouts);
                await commitBackupRestore(prepared);
                window.location.reload();
            } else if(action === 'auto-backup-download') {
                const id = event.target.closest('[data-backup-id]')?.dataset.backupId;
                const {readAutoBackup} = await import('../storage/auto-backup.js');
                const {backup, info} = await readAutoBackup(id);
                const {fileHandler} = await import('../file.js');
                fileHandler.download()(JSON.stringify(backup, null, 2), info.name, 'application/json');
                report('Snapshot downloaded. Keep this file private.');
            } else if(action === 'export') {
                const {fileHandler} = await import('../file.js');
                fileHandler.download()(JSON.stringify(coachingData(), null, 2), 'too-many-watts-training-history.json', 'application/json');
            } else if(action === 'import-profile') {
                await intervals.syncProfile();
                profileSyncError = '';
                render();
                report('FTP and body mass synced from Intervals.icu. Regenerate an active plan if FTP changed.');
            } else if(action === 'delete-all') {
                if(db.watchStatus !== 'stopped') throw new Error('Finish your current ride before deleting local data.');
                const confirmation = window.prompt('This erases all Too Many Watts data on this device, including any saved Intervals.icu key. Type DELETE to continue.');
                if(confirmation !== 'DELETE') return;
                const {eraseLocalData} = await import('../storage/erase.js');
                const {failed} = await eraseLocalData();
                if(failed.length) {
                    report(`Some data could not be erased because another tab holds it open (${failed.join(', ')}). Close the other tabs and delete again.`, true);
                    return;
                }
                window.location.replace('/');
                return;
            } else if(action === 'reload') window.location.reload();
            else if(action === 'retry-rides') {
                const {syncRecordedRides} = await import('../storage/ride-sync.js');
                const sync = await syncRecordedRides(coachingService());
                if(sync.planReviewRequired) await refresh();
                db.activity = await engineModels.activity.restore();
                render();
                report('Local coaching history updated.');
            }
        });
    });
    window.addEventListener('hashchange', navigate);
    document.addEventListener('keydown', event => {
        if(event.key === 'Escape' && root.querySelector('#more-menu:not([hidden])')) setMoreMenu(false, true);
    });
    root.addEventListener('focusin', event => {
        if(!event.target.closest('#more-menu, [data-tab="more"]')) setMoreMenu(false);
    });
    window.addEventListener('pwa:error', event => report(event.detail, true));
    navigator.serviceWorker?.addEventListener('message', event => {
        if(event.data?.type === 'CACHE_ERROR') report('Some app assets could not be cached for offline use. Your active ride is unaffected.', true);
    });
    Object.keys(devices).forEach(id => {
        for(const [event, label] of [['connected', 'Connected'], ['connecting', 'Connecting...'], ['disconnected', 'Disconnected']]) {
            xf.sub(`ble:${id}:${event}`, () => {
                sensorStatus[id] = label;
                if(label === 'Connected' && requestedDevices.has(id)) {
                    const source = `ble:${id}`;
                    const selection = id === 'controllable' ? {control: source, power: source, cadence: source, speed: source}
                        : id === 'powerMeter' ? {power: source}
                            : id === 'speedCadenceSensor' ? {cadence: source, speed: source} : {heartRate: source};
                    xf.dispatch(MODEL_EVENTS.sources, selection);
                }
                if(label !== 'Connecting...') requestedDevices.delete(id);
                queueMicrotask(updateRide);
                root.querySelectorAll(`[data-device="${id}"]`).forEach(element => {
                    element.dataset.state = deviceState(id);
                });
                root.querySelectorAll(`[data-sensor="${id}"]`).forEach(element => { element.textContent = label; });
                if(route === 'settings') {
                    const count = root.querySelector('#settings-devices .settings-facts strong');
                    if(count) count.textContent = `${Object.values(sensorStatus)
                        .filter(status => status === 'Connected').length} of ${Object.keys(devices).length}`;
                }
                if(label === 'Disconnected' && db?.watchStatus === 'started') {
                    report(`${devices[id]} disconnected. Reconnect the device; workout recording is still active.`, true);
                }
            });
        }
    });
    xf.sub(DB_EVENTS.field('page'), page => {
        if(!ready) return;
        if(page === 'home' && route !== 'player') window.location.hash = '/player';
    });
    xf.sub(COACH_EVENTS.error, error => { coachingError = error; report(error, true); });
    /**
     * Discard older asynchronous state-calculation results when a newer coaching update arrives,
     * and avoid rebuilding active ride/settings/Coach forms unnecessarily.
     */
    xf.sub(COACH_EVENTS.changed, () => {
        if(!ready) return;
        const data = coachingData();
        const version = ++stateVersion;
        coachingError = '';
        state = undefined;
        const deferEstimateRender = data?.profile && ['dashboard', 'progress'].includes(route);
        if(data?.profile) {
            import('../coaching/state.js').then(({estimateState}) => {
                if(version !== stateVersion) return;
                try { state = estimateState(data.activities, data.profile, today(data)); }
                catch(error) { report(`Training load could not be calculated: ${error.message}`, true); }
                // The activity page re-renders so its training impact card picks the state up.
                if(['dashboard', 'progress', 'activity'].includes(route)) render();
            }, error => {
                if(version !== stateVersion) return;
                report(`Training load could not be calculated: ${error.message}`, true);
                if(['dashboard', 'progress'].includes(route)) render();
            });
        }
        if(!['player', 'settings'].includes(route) && !deferEstimateRender) render();
    });
    xf.sub(AI_EVENTS.changed, () => { if(ready) render(); });
    xf.sub(AI_EVENTS.chatChanged, () => { if(ready) render(); });
    xf.sub(ACTIVITY_EVENTS.saving, () => { savingRide = true; updateRide(); });
    xf.sub(ACTIVITY_EVENTS.recoveryError, message => {
        recoveryError = message;
        report(message, true);
    });
    xf.sub(ACTIVITY_EVENTS.discarded, () => {
        trainEnvironment = null;
        trainNowSelectionRequested = false;
        report('Ride discarded.');
        updateRide();
    });
    xf.sub(ACTIVITY_EVENTS.saveSuccess, ride => {
        savingRide = false;
        trainEnvironment = null;
        trainNowSelectionRequested = false;
        void requestPersistentStorage();
        if(ride?.fullDataError || ride?.elevationError) report(
            `Ride saved, but climb data is incomplete: ${ride.fullDataError ?? ride.elevationError}`,
            true);
        if(route === 'player') window.location.hash = '/calendar';
        if(automaticSegmentDiscoveryAvailable() &&
            automaticSegmentDiscoveryEnabled() && !segmentDiscovery.running && !ride?.fullDataError) {
            segmentDiscovery = {running: true, controller: null,
                message: 'Finding climbs from the saved GPS route…', error: false};
            void runAutomaticSegmentDiscovery(coachingData()?.activities || [])
                .then(result => {
                    const changed = (result.created ?? 0) + (result.updated ?? 0) +
                        (result.suggestions ?? 0);
                    segmentDiscovery = {running: false, controller: null, error: false,
                        message: changed > 0 ? discoverySummary(result) : ''};
                    if(changed > 0 && route === 'climbs') void fillClimbs(
                        content.querySelector('#climbs-panel'), coachingData(),
                        {selectedId, maps: db.maps});
                })
                .catch(error => {
                    segmentDiscovery = {running: false, controller: null, error: true,
                        message: `Ride saved, but climb discovery failed: ${error.message}`};
                    report(segmentDiscovery.message, true);
                });
        }
    });
    xf.sub(ACTIVITY_EVENTS.saveFail, () => {
        savingRide = false;
        report('Ride could not be saved. Keep this page open and download the unsaved FIT recording.', true);
        if(route !== 'player') window.location.hash = '/player';
        else updateRide();
    });
    xf.sub(ACTION_EVENTS.planned, () => { if(ready && route === 'dashboard') render(); });
    xf.sub(DB_EVENTS.field('workouts'), () => { if(ready && route === 'library') render(); });
    for(const key of ['elapsed', 'lapTime', 'power1s', 'powerTarget', 'cadence', 'cadenceTarget', 'heartRate', 'watchStatus', 'speed',
        'workoutStatus', 'intervalIndex', 'stepIndex', 'workoutTextEvent', 'mode', 'resistanceTarget', 'slopeTarget', 'sources', 'workoutBias', 'gpsStatus', 'gpsRoute']) xf.sub(`db:${key}`, updateRide);
    // A guided test's result (watch:ftpTestResult) renders its apply card in the cockpit.
    xf.sub(WATCH_EVENTS.ftpTestResult, result => {
        ftpTestResult = result;
        if(ready && route === 'player') updateRide();
    });
    // The ride engine's stop questions render in the cockpit's own dialog, not a confirm box.
    // Closing the dialog (Esc or Cancel) answers no; only the Confirm button answers yes.
    setStopDialog(message => new Promise(resolve => {
        const dialog = root.querySelector('#stop-dialog');
        if(!dialog || route !== 'player') { resolve(confirm(message)); return; }
        stopDialogResolver = resolve;
        dialog.querySelector('#stop-dialog-message').textContent = message;
        if(typeof dialog.showModal === 'function') dialog.showModal();
        else dialog.setAttribute('open', '');
        dialog.querySelector('[data-action="stop-confirm"]')?.focus();
        dialog.addEventListener('close', () => {
            if(stopDialogResolver === resolve) { stopDialogResolver = null; resolve(false); }
        }, {once: true});
    }));
    for(const key of ['elapsed', 'watchStatus', 'workout']) xf.sub(`db:${key}`, updateRideBanner);
    for(const key of ['workout', 'ftp']) xf.sub(`db:${key}`, () => { if(ready && route === 'player') render(); });
    /**
     * Keep both platform and legacy profile controls locked while Intervals.icu owns the values. A
     * connection-read error leaves editing locked and shows the problem.
     */
    const updateProfileLock = () => {
        let locked = true;
        try { locked = intervals.status().connected; }
        catch(error) { profileSyncError = error.message; report(error.message, true); }
        legacy.querySelectorAll('[effect="ftp-set"], [effect="weight-set"]').forEach(control => { control.disabled = locked; });
    };
    xf.sub(MODEL_EVENTS.services, updateProfileLock);
    window.addEventListener('storage', () => {
        updateProfileLock();
        if(ready && route === 'settings') void loadIntegration();
    });
    /**
     * Attach startup listeners before importing the engine, because its module immediately starts
     * initialization. Await app:ready, then refresh provider-owned profile values before enabling
     * the platform.
     */
    const started = new Promise((resolve, reject) => {
        window.addEventListener(APP_EVENTS.ready, resolve, {once: true});
        window.addEventListener(APP_EVENTS.error, event => reject(new Error(event.detail.data)), {once: true});
    });
    await import('../index.js');
    ({db} = await import('../db.js'));
    ({models: engineModels} = await import('../models/models.js'));
    await started;
    if(db.colorScheme) applyColorScheme(db.colorScheme);
    try {
        if(intervals.status().connected) {
            setHTML(content, html`<p role="status">Syncing FTP and body mass from Intervals.icu...</p>`);
            await intervals.syncProfile();
        }
    } catch(error) {
        profileSyncError = `${error.message} Cached FTP and body mass are retained; local editing stays disabled while connected.`;
    }
    updateProfileLock();
    ready = true;
    // Automatic snapshots run after saves and once a day at open. They are extra protection: a
    // failure is reported but never blocks the app.
    try {
        const {startAutoBackups} = await import('../storage/auto-backup.js');
        startAutoBackups({getLibrary: () => db?.workouts ?? [],
            notify: message => report(message, true)});
    } catch(error) {
        console.error('Automatic snapshots could not start:', error);
    }
    legacy.querySelectorAll('connection-switch, protocol-switch, tab-btn, source-switch').forEach(element => {
        element.setAttribute('role', 'button');
        element.tabIndex = 0;
        element.addEventListener('keydown', event => {
            if(!['Enter', ' '].includes(event.key)) return;
            event.preventDefault();
            element.dispatchEvent(new Event('pointerup', {bubbles: true}));
        });
    });
    if(coachingData()?.profile) {
        const {estimateState} = await import('../coaching/state.js');
        state = estimateState(coachingData().activities, coachingData().profile, today(coachingData()));
    }
    navigate();
    await loadIntegration();
    // A failed profile sync must not block the history import at startup either; the error
    // stays visible through profileSyncError while activities still sync.
    if(integration?.connected) {
        report('Syncing Intervals.icu history into local coaching...');
        // The startup sync stays quiet on success: the transient progress line is cleared again
        // unless a failure was reported, so opening the app leaves the status line clean.
        void syncIntegration({profileSynced: true, reportSuccess: false})
            .catch(error => report(error.message, true))
            .finally(() => {
                if(!message.classList.contains('error')) message.textContent = '';
            });
    } else if(automaticSegmentDiscoveryAvailable() &&
        automaticSegmentDiscoveryEnabled() && !segmentDiscoveryIsCurrent()) {
        segmentDiscovery = {running: true, controller: null,
            message: 'Updating climb categories from local history…', error: false};
        void runAutomaticSegmentDiscovery(coachingData()?.activities || [])
            .then(result => {
                const changed = (result.created ?? 0) + (result.updated ?? 0) +
                    (result.suggestions ?? 0);
                segmentDiscovery = {running: false, controller: null, error: false,
                    message: changed > 0 ? discoverySummary(result) : ''};
                if(changed > 0 && route === 'climbs') void fillClimbs(
                    content.querySelector('#climbs-panel'), coachingData(),
                    {selectedId, maps: db.maps});
            })
            .catch(error => {
                segmentDiscovery = {running: false, controller: null,
                    message: error.message, error: true};
                report(`Automatic climbs could not be refreshed: ${error.message}`, true);
            });
    }
    if(profileSyncError) report(profileSyncError, true);
    if(recoveryError) report(recoveryError, true);
    else if(db.elapsed > 0) {
        report('A previous ride was recovered. Reconnect your trainer and resume in Ride.');
        window.location.hash = '/player';
    }
    // Keep multi-device edits explicit; never overwrite a dirty form on focus.
    window.addEventListener('focus', () => {
        if(ready && !busy && !['settings', 'player'].includes(route)) void run(refresh);
    });
}
