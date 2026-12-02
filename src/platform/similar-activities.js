/*
 * similar-activities.js: the "Similar efforts" section — other activities that follow nearly the
 * same GPS route, matched with the route-signature algorithm ported from Dreeve's "Similar
 * activities" (src/activity/route-signature.js). Matching reads the locally synced full activity
 * data (src/storage/activity-data.js); an activity that was never synced falls back to one
 * on-demand provider fetch. Rendering uses the html template, so provider names stay text.
 */

import { html } from '../html.js';
import { db } from '../db.js';
import { coachingData } from '../coaching/service.js';
import intervals from '../models/intervals.js';
import { getActivityData, getAllActivityData, decodeActivityData } from '../storage/activity-data.js';
import { findRouteMatches } from '../activity/route-signature.js';
import { projectRoutes, routePath, sampleRoute } from './activities.js';

// Foot sports display pace; everything else displays speed. Missing values never become zero.
const PACE_SPORTS = ['running', 'walking', 'hiking'];

function clock(seconds) {
    const total = Math.round(seconds);
    const h = Math.floor(total / 3600);
    const m = Math.floor(total % 3600 / 60);
    const s = total % 60;
    return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

const km = meters => `${(meters / 1000).toLocaleString('en', {maximumFractionDigits: 2})} km`;

function speedLabel(meta) {
    if(PACE_SPORTS.includes(meta.sport)) {
        return meta.averageSpeed > 0 ? `${clock(1000 / meta.averageSpeed)} /km` : '--';
    }
    return meta.averageSpeed > 0 ? `${(meta.averageSpeed * 3.6).toLocaleString('en', {maximumFractionDigits: 1})} km/h` : '--';
}

/**
 * Normalize the stored/Coach fields findRouteMatches needs. distance is metres, movingTime
 * seconds, averageSpeed m/s; a missing speed ranks last instead of being read as zero.
 */
function matchMeta(a) {
    const distance = Number.isFinite(a?.distance) ? a.distance : null;
    const movingTime = Number.isFinite(a?.movingTime) ? a.movingTime
        : Number.isFinite(a?.duration) ? a.duration : null;
    const speed = Number.isFinite(a?.details?.averageSpeed) ? a.details.averageSpeed
        : distance && movingTime ? distance / movingTime : null;
    return {
        id: String(a.id), name: a.name || 'Activity', sport: a.sport || 'other',
        indoor: a.indoor === true, distance, movingTime,
        averageSpeed: speed == null ? -Infinity : speed,
        start: typeof a.start === 'string' ? a.start : '',
        day: typeof a.day === 'string' ? a.day : '',
    };
}

/**
 * Load the matches for one activity. Returns {matches, routes, reason}: matches carry the matched
 * activity plus rank/recencyRank/speedRank/isCurrentActivity; routes holds the latlngs of the
 * subject and each match for the SVG overlay; reason is 'no-route' or 'no-matches' when the
 * section should explain itself instead of listing.
 */
export async function loadSimilarEfforts(activity) {
    const id = String(activity?.id ?? '');
    if(!id) return {matches: [], routes: [], reason: 'no-route'};
    let record = await getActivityData(id);
    if(!record && activity?.source === 'intervals' && activity?.externalId) {
        try {
            await intervals.activityData(String(activity.externalId));
        } catch(error) {
            console.warn('Similar efforts: activity data could not be loaded:', error.message);
        }
        record = await getActivityData(id);
    }
    const subject = decodeActivityData(record, {streams: [], includeRoute: false});
    if(!subject?.signature) return {matches: [], routes: [], reason: 'no-route'};
    const metaById = new Map();
    for(const a of [...(coachingData()?.activities || []), ...(db.activity || [])]) {
        metaById.set(String(a.id), a);
    }
    const candidates = [];
    const storedById = new Map();
    for(const stored of await getAllActivityData()) {
        const decoded = decodeActivityData(stored, {streams: [], includeRoute: false});
        if(!decoded?.signature) continue;
        const meta = metaById.get(String(stored.id)) ?? (String(stored.id) === id ? activity : null);
        if(!meta) continue;
        const m = matchMeta(meta);
        if(!(m.distance > 0) || !(m.movingTime > 0)) continue;
        candidates.push({signature: decoded.signature, activity: m});
        storedById.set(String(stored.id), stored);
    }
    const matches = findRouteMatches({signature: subject.signature, activity: matchMeta(metaById.get(id) ?? activity)}, candidates);
    // Overlay only the subject's and the matched routes, not every stored route.
    const routes = matches
        .map(match => {
            const decoded = decodeActivityData(storedById.get(match.activity.id),
                {streams: [], includeRoute: true});
            return {id: match.activity.id, latlngs: decoded?.map?.latlngs,
                isCurrent: match.isCurrentActivity};
        })
        .filter(route => route.latlngs?.length >= 2);
    return {matches, routes, reason: matches.length > 1 ? null : 'no-matches'};
}

/** Overlay sketch of the subject route (highlighted) and every matched route on one SVG. */
function renderRoutesOverlay(routes) {
    const drawable = routes.filter(route => route.latlngs.length >= 2);
    if(!drawable.length) return '';
    const sampled = drawable.map(route => sampleRoute(route.latlngs));
    const projected = projectRoutes(sampled);
    return html`<figure class="similar-efforts--routes">
        <figcaption>Matched routes <span>${drawable.length} activities</span></figcaption>
        <svg viewBox="0 0 320 140" role="img" aria-label="Overlay of the similar activity routes">
            ${projected.map((points, index) => html`<path class="${drawable[index].isCurrent ? 'is-current' : ''}"
                d="${routePath(points)}" vector-effect="non-scaling-stroke"></path>`)}
        </svg>
    </figure>`;
}

/**
 * Render the "Similar efforts" section for an activity. Sort buttons switch the CSS order variable
 * on the list (Fastest = rank, Recent = recencyRank, Pace/Speed = speedRank); the current activity
 * is highlighted and not clickable. Empty reasons render an explicit explanation.
 */
export function renderSimilarEfforts(activity, result) {
    if(result?.reason === 'no-route') {
        return html`<section class="similar-efforts"><p class="similar-efforts--empty">No GPS route was recorded for this activity, so there are no similar efforts.</p></section>`;
    }
    const matches = result?.matches || [];
    if(result?.reason === 'no-matches' || matches.length <= 1) {
        return html`<section class="similar-efforts"><p class="similar-efforts--empty">No similar efforts yet — record the same route again to compare.</p></section>`;
    }
    const pace = PACE_SPORTS.includes(activity?.sport);
    return html`<section class="similar-efforts" data-sort="rank">
        <div class="similar-efforts--head">
            <h3>Similar efforts</h3>
            <span class="similar-efforts--count">${matches.length}</span>
            <div class="similar-efforts--sort" role="group" aria-label="Sort similar efforts">
                <button type="button" data-similar-sort="rank" aria-pressed="true">Fastest</button>
                <button type="button" data-similar-sort="date" aria-pressed="false">Recent</button>
                <button type="button" data-similar-sort="speed" aria-pressed="false">${pace ? 'Pace' : 'Speed'}</button>
            </div>
        </div>
        ${renderRoutesOverlay(result.routes || [])}
        <ul>
            ${matches.map(match => {
                const meta = match.activity;
                const day = meta.day || meta.start.slice(0, 10);
                return html`<li style="--r:${match.rank};--d:${match.recencyRank};--s:${match.speedRank}"
                        class="${match.isCurrentActivity ? 'is-current' : ''}">
                    <span class="similar-efforts--rank" title="Rank by moving time">${match.rank}</span>
                    ${match.isCurrentActivity
                        ? html`<span class="similar-efforts--name">${meta.name}</span>`
                        : html`<button type="button" class="similar-efforts--name" data-goto-activity="${meta.id}"
                                data-date="${day}">${meta.name}</button>`}
                    <time datetime="${meta.start}">${day}</time>
                    <span>${clock(meta.movingTime)}</span>
                    <span>${km(meta.distance)}</span>
                    <span>${speedLabel(meta)}</span>
                </li>`;
            })}
        </ul>
    </section>`;
}
