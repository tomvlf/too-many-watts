/*
 * activity-report.js: first-wave activity detail regions from proposals/activity-detail-redesign.
 * The ride verdict (option 10), splits (option 2), athlete report (option 5), zone histograms
 * (option 9) and training impact (option 8) as pure helpers plus renderers.
 *
 * Every function takes plain normalized data and returns display text or markup. Missing inputs
 * mean a missing region, never a zero; heuristic classifications name the numbers they used and
 * modelled values are labelled as modelled. Streams are per-sample one-second readings unless a
 * `time` stream supplies the sample instants.
 */

import { html } from '../html.js';
import { slidingBest } from '../analysis/best-efforts.js';
import { hrZoneDistribution } from '../analysis/hr-zones.js';
import { DEFAULTS } from '../coaching/domain.js';

const num = value => typeof value === 'number' && Number.isFinite(value);

// Turn seconds into m:ss, adding hours only for activities long enough to need them.
function clock(seconds) {
    const total = Math.round(seconds);
    const h = Math.floor(total / 3600);
    const m = Math.floor(total % 3600 / 60);
    const s = total % 60;
    return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

const pct = value => Number(value.toFixed(1)).toLocaleString('en', {maximumFractionDigits: 1});

/**
 * Display-heuristic thresholds for the verdict line. They describe recorded rides in plain
 * language; they are not training logic and never replace the raw metrics shown beside them.
 */
export const VERDICT_THRESHOLDS = Object.freeze({
    thresholdWorkAboveFtpKj: 100,
    highIntensity: 0.95,
    recoveryIntensity: 0.6,
    recoveryMaximumSeconds: 3600,
    enduranceIntensity: 0.76,
    enduranceMinimumSeconds: 5400,
    driftPercent: 5,
});

/**
 * Classify a ride from locally available summary fields: work above FTP, intensity, duration and
 * heart-rate drift. Returns {kind, headline, evidence, freshness} or null when neither work above
 * FTP nor intensity is available — duration alone cannot classify a ride honestly.
 */
export function rideVerdict(activity, thresholds = VERDICT_THRESHOLDS) {
    const d = activity?.details || {};
    // details.workAboveFtp is joules; details.intensity is already a percentage.
    const workAboveFtpKj = num(d.workAboveFtp) && d.workAboveFtp >= 0 ? d.workAboveFtp / 1000 : null;
    const intensity = num(d.intensity) ? d.intensity / 100
        : num(activity?.intensityFactor) ? activity.intensityFactor : null;
    if(workAboveFtpKj == null && intensity == null) return null;
    const duration = num(activity?.duration) ? activity.duration : null;
    const evidence = [];
    if(workAboveFtpKj != null && workAboveFtpKj > 0) evidence.push(`${pct(workAboveFtpKj)} kJ of work above FTP`);
    if(intensity != null) evidence.push(`intensity ${pct(intensity * 100)}% of FTP`);
    if(num(d.decoupling) && d.decoupling > thresholds.driftPercent) {
        evidence.push(`heart-rate drift ${pct(d.decoupling)}%`);
    }
    let kind, freshness;
    if(workAboveFtpKj != null && workAboveFtpKj >= thresholds.thresholdWorkAboveFtpKj) {
        kind = 'threshold';
        freshness = 'Expect elevated fatigue; keep tomorrow easy.';
    } else if(intensity != null && intensity >= thresholds.highIntensity) {
        kind = 'high-intensity';
        freshness = 'Expect elevated fatigue; keep tomorrow easy.';
    } else if(intensity != null && intensity <= thresholds.recoveryIntensity
        && duration != null && duration <= thresholds.recoveryMaximumSeconds) {
        kind = 'recovery';
        freshness = 'Light work that should leave you fresher.';
    } else if(intensity != null && intensity < thresholds.enduranceIntensity
        && duration != null && duration >= thresholds.enduranceMinimumSeconds) {
        kind = 'endurance';
        freshness = 'Adds aerobic load without much fatigue cost.';
    } else {
        kind = 'tempo';
        freshness = 'A solid steady day; keep tomorrow moderate.';
    }
    const headlines = {
        'threshold': 'Threshold session',
        'high-intensity': 'High-intensity session',
        'recovery': 'Recovery ride',
        'endurance': 'Endurance ride',
        'tempo': 'Tempo session',
    };
    return {kind, headline: headlines[kind], evidence: evidence.join(', '), freshness};
}

/** The verdict line under the hero, with its heuristic basis named; absent without inputs. */
export function renderRideVerdict(activity) {
    const verdict = rideVerdict(activity);
    if(!verdict) return '';
    return html`<p class="activity-verdict">
        <span><strong>${verdict.headline}:</strong> ${verdict.evidence}. ${verdict.freshness}</span>
        <span class="muted">Heuristic summary from locally available metrics — the full numbers follow below.</span>
    </p>`;
}

const EARTH_RADIUS_M = 6371000;
const SPLIT_WINDOW_SECONDS = 300;

/** Sample instant at index i: the recorded time stream when usable, otherwise one-second samples. */
function sampleTimes(streams, length) {
    const times = Array.isArray(streams?.time) ? streams.time : null;
    if(times && times.length >= length && num(times[0]) && num(times.at(-1)) && times.at(-1) > times[0]) {
        return i => (num(times[i]) ? times[i] : null);
    }
    return i => i;
}

/** Per-sample cumulative distance in metres from aligned latlng points; null across gaps. */
function cumulativeDistances(latlngs) {
    let lat1 = null, lon1 = null;
    const cumulative = [];
    let total = 0;
    for(const point of latlngs) {
        const [lat, lon] = Array.isArray(point) ? point : [null, null];
        if(lat == null || lon == null) { cumulative.push(null); lat1 = null; continue; }
        if(lat1 != null) {
            const midLat = (lat + lat1) / 2 * Math.PI / 180;
            const dx = (lon - lon1) * Math.PI / 180 * Math.cos(midLat) * EARTH_RADIUS_M;
            const dy = (lat - lat1) * Math.PI / 180 * EARTH_RADIUS_M;
            total += Math.hypot(dx, dy);
        }
        cumulative.push(total);
        lat1 = lat; lon1 = lon;
    }
    return cumulative;
}

/** Mean of the finite samples in one index window; null when the window holds no usable sample. */
function windowMean(values, from, to) {
    if(!Array.isArray(values)) return null;
    let sum = 0, count = 0;
    for(let i = from; i < to; i++) {
        if(num(values[i]) && values[i] >= 0) { sum += values[i]; count++; }
    }
    return count ? sum / count : null;
}

/** Elevation change over one index window from the first to the last usable altitude sample. */
function windowElevation(altitude, from, to) {
    if(!Array.isArray(altitude)) return null;
    let first = null, last = null;
    for(let i = from; i < to; i++) {
        if(num(altitude[i])) {
            if(first == null) first = altitude[i];
            last = altitude[i];
        }
    }
    return first == null ? null : last - first;
}

/**
 * Fixed splits from the recorded stream: kilometre splits when the GPS route is aligned with the
 * streams, otherwise 5-minute time splits. Incomplete final splits are omitted. Each row carries
 * {label, seconds, avgPower, avgHr, elevDelta} with null for unavailable fields; the strongest
 * row by average power (when power exists) is marked as best. Returns null without streams.
 */
export function splitRows(streams, latlngs = null) {
    const watts = Array.isArray(streams?.watts) ? streams.watts : null;
    const hr = Array.isArray(streams?.heartrate) ? streams.heartrate : null;
    const altitude = Array.isArray(streams?.altitude) ? streams.altitude : null;
    const length = Math.max(watts?.length ?? 0, hr?.length ?? 0);
    if(length < 60) return null;
    const timeAt = sampleTimes(streams, length);
    const boundaries = []; // [fromIndex, toIndex) per split
    let mode = 'time';
    const alignedRoute = Array.isArray(latlngs) && latlngs.length === length
        && latlngs.every(point => Array.isArray(point) && num(point[0]) && num(point[1]));
    if(alignedRoute) {
        const cumulative = cumulativeDistances(latlngs);
        const totalKm = cumulative[length - 1] / 1000;
        if(totalKm >= 1) {
            mode = 'km';
            let from = 0;
            let nextBoundary = 1000;
            for(let i = 1; i < length && nextBoundary <= totalKm * 1000; i++) {
                if(cumulative[i] != null && cumulative[i] >= nextBoundary) {
                    boundaries.push([from, i]);
                    from = i;
                    nextBoundary += 1000;
                }
            }
            // The partial final kilometre is omitted rather than shown incomplete.
        }
    }
    if(mode === 'time') {
        // Sample instants may be missing inside a window; a split is complete only when its last
        // recorded sample reaches the window end.
        let from = 0;
        let start = timeAt(0);
        for(let i = 1; i < length; i++) {
            const t = timeAt(i);
            if(t == null) continue;
            if(t - start >= SPLIT_WINDOW_SECONDS) {
                boundaries.push([from, i]);
                from = i;
                start = t;
            }
        }
        // A recording shorter than one window stays a single split instead of vanishing.
        if(boundaries.length === 0) boundaries.push([0, length]);
    }
    const rows = boundaries.map(([from, to], index) => {
        // Elapsed time runs to the instant the next split starts (the boundary crossing); only a
        // split ending with the recording itself stops at its last sample.
        const start = timeAt(from);
        const end = timeAt(to < length ? to : length - 1);
        return {
            label: mode === 'km' ? String(index + 1) : `${(index) * 5}–${(index + 1) * 5}`,
            seconds: start != null && end != null ? Math.max(0, end - start) : null,
            avgPower: windowMean(watts, from, to),
            avgHr: windowMean(hr, from, to),
            elevDelta: windowElevation(altitude, from, to),
        };
    });
    let bestIndex = null;
    rows.forEach((row, index) => {
        if(row.avgPower != null && (bestIndex == null || row.avgPower > rows[bestIndex].avgPower)) bestIndex = index;
    });
    return {mode, rows, bestIndex};
}

/** Kilometre splits need an aligned route; time splits fall back to 5-minute windows. */
export function renderSplitsCard(streams, latlngs = null) {
    const splits = splitRows(streams, latlngs);
    if(!splits || !splits.rows.length) return '';
    const rows = splits.rows.map((row, index) => html`<tr class="${splits.bestIndex === index ? 'best' : ''}">
        <td class="pos">${row.label}</td>
        <td>${row.seconds != null ? clock(row.seconds) : '--'}</td>
        <td class="watts">${row.avgPower != null ? `${Math.round(row.avgPower)} W` : '--'}</td>
        <td>${row.avgHr != null ? `${Math.round(row.avgHr)} bpm` : '--'}</td>
        <td>${row.elevDelta != null ? `${row.elevDelta >= 0 ? '+' : ''}${Math.round(row.elevDelta)} m` : '--'}</td>
    </tr>`);
    const head = splits.mode === 'km' ? 'Km' : 'Minutes';
    return html`<section class="panel activity-splits" aria-label="Splits">
        <h3>Splits</h3>
        <div class="table-scroll"><table class="activity-splits--table">
            <thead><tr><th>${head}</th><th>Time</th><th>Avg power</th><th>Avg HR</th><th>Elev</th></tr></thead>
            <tbody>${rows.slice(0, 8)}</tbody>
        </table></div>
        ${rows.length > 8 ? html`<details class="activity-details">
            <summary>Show all ${splits.rows.length} splits</summary>
            <div class="table-scroll"><table class="activity-splits--table">
                <thead><tr><th>${head}</th><th>Time</th><th>Avg power</th><th>Avg HR</th><th>Elev</th></tr></thead>
                <tbody>${rows}</tbody>
            </table></div>
        </details>` : ''}
        <p class="muted">${splits.mode === 'km'
            ? 'Kilometre splits from the recorded stream, matched to the GPS route; the strongest split by average power is highlighted.'
            : 'No GPS route aligned with this stream, so splits are 5-minute windows; the strongest window by average power is highlighted.'}</p>
    </section>`;
}

const REPORT_PERIODS = [[5, 'Best 5 s'], [60, 'Best 1 min'], [300, 'Best 5 min'], [1200, 'Best 20 min']];

/**
 * Best efforts for the report periods from this ride's recorded power stream (computed once per
 * loaded stream by the caller). Durations the stream is too short to contain stay null.
 */
export function bestEffortRows(streams) {
    if(!Array.isArray(streams?.watts)) return [];
    return REPORT_PERIODS.map(([seconds, label]) => ({seconds, label, watts: slidingBest(streams.watts, seconds)}));
}

/**
 * Athlete report: this ride's best efforts as horizontal bars with the FTP mark, plus the imported
 * headline ratios as chips. Shown when the stream supports at least one duration or any ratio chip
 * is available.
 */
export function renderRideReport(activity, streams, ftp = null) {
    const rows = bestEffortRows(streams);
    const d = activity?.details || {};
    const chips = [
        num(d.intensity) ? `Intensity ${pct(d.intensity)}%` : null,
        num(d.variabilityIndex) ? `Variability ${pct(d.variabilityIndex)}` : null,
        num(d.maxWbalDepletion) ? `W\u2032 used ${pct(d.maxWbalDepletion / 1000)} kJ` : null,
        num(d.workAboveFtp) ? `Above FTP ${pct(d.workAboveFtp / 1000)} kJ` : null,
    ].filter(Boolean);
    if(!rows.some(row => row.watts != null) && !chips.length) return '';
    const hasBars = rows.some(row => row.watts != null);
    const maxScale = hasBars ? Math.max(...rows.map(row => row.watts ?? 0), num(ftp) ? ftp : 0) * 1.05 : null;
    return html`<section class="panel activity-report" aria-label="Ride report">
        <h3>Ride report</h3>
        ${hasBars ? html`<dl class="activity-report--bars">
            ${rows.map(row => html`<div>
                <dt>${row.label}</dt>
                ${row.watts != null ? html`<span class="bar"><i style="width:${(row.watts / maxScale * 100).toFixed(1)}%"></i>${num(ftp)
                    ? html`<span class="ftp-mark" style="left:${(ftp / maxScale * 100).toFixed(1)}%"></span>` : ''}</span>
                    <dd>${Math.round(row.watts)} W</dd>`
                    : html`<span class="bar"></span><dd class="muted">--</dd>`}
            </div>`)}
        </dl>` : ''}
        ${chips.length ? html`<div class="activity-report--chips">
            ${chips.map(chip => html`<span class="activity-badge">${chip}</span>`)}
        </div>` : ''}
        <p class="muted">${hasBars ? `Best efforts computed from this ride's recorded stream;${num(ftp)
            ? ` the yellow mark is your FTP (${Math.round(ftp)} W).` : ' no FTP is recorded for this activity, so the FTP mark is omitted.'}`
            : 'Headline ratios from the imported activity summary.'}</p>
    </section>`;
}

/** Normalize raw zone durations or named zone entries; zones with no time are omitted. */
function zoneEntries(times) {
    if(!Array.isArray(times)) return [];
    const entries = times.map((item, index) => typeof item === 'number'
        ? [`Z${index + 1}`, item] : [item?.id, item?.secs])
        .filter(([id, secs]) => id && num(secs) && secs > 0);
    return entries.map(([id, secs]) => ({id, secs}));
}

/**
 * Time in each power zone from the recorded stream, weighted by the sample instants when the time
 * stream exists. Zone cuts are the Coach power-zone fractions; returns [] without a usable stream.
 */
export function powerZoneSeconds(streams, ftp) {
    const watts = Array.isArray(streams?.watts) ? streams.watts : [];
    if(!watts.length || !num(ftp) || ftp <= 0) return [];
    const times = Array.isArray(streams?.time) && streams.time.length >= watts.length ? streams.time : null;
    const counts = Array(DEFAULTS.powerZones.length + 1).fill(0);
    let previous = null;
    for(let i = 0; i < watts.length; i++) {
        const value = watts[i];
        if(!num(value) || value < 0) { previous = null; continue; }
        const dt = times && num(times[i]) && previous != null
            ? Math.min(60, Math.max(0, times[i] - previous)) : 1;
        previous = times && num(times[i]) ? times[i] : i;
        const ratio = value / ftp;
        const index = DEFAULTS.powerZones.findIndex(cut => ratio <= cut);
        counts[index < 0 ? DEFAULTS.powerZones.length : index] += dt;
    }
    return counts.map((secs, index) => ({id: `Z${index + 1}`, secs})).filter(zone => zone.secs > 0);
}

/**
 * Zone distribution histograms: power and heart-rate time-in-zone bars. Intervals.icu zone times
 * win over stream-derived power zones; heart-rate zones need the athlete profile. Each group names
 * its anchor; missing zones are omitted, not zeroed.
 */
export function renderZoneHistograms(activity, {streams = null, ftp = null, profile = null} = {}) {
    const d = activity?.details || {};
    const groups = [];
    const powerTimes = zoneEntries(d.powerZoneTimes);
    if(powerTimes.length) {
        groups.push({title: 'Power zones', zones: powerTimes,
            basis: num(ftp) ? `your FTP (${Math.round(ftp)} W)` : 'the activity power zones'});
    } else if(Array.isArray(streams?.watts) && num(ftp) && ftp > 0) {
        const zones = powerZoneSeconds(streams, ftp);
        if(zones.length) groups.push({title: 'Power zones', zones, basis: `your FTP (${Math.round(ftp)} W)`});
    }
    const hrTimes = zoneEntries(d.heartRateZoneTimes);
    if(hrTimes.length) {
        groups.push({title: 'Heart-rate zones', zones: hrTimes, basis: 'the imported heart-rate zones'});
    } else {
        // Stream-derived heart-rate zones need the athlete profile; combine any streams already
        // carried on the activity with the freshly loaded ones.
        const distribution = profile
            ? hrZoneDistribution({...activity, streams: {...(activity.streams || {}), ...(streams || {})}}, profile)
            : null;
        if(distribution?.available) {
            const zones = distribution.seconds.map((secs, index) => ({id: `Z${index + 1}`, secs}))
                .filter(zone => zone.secs > 0);
            if(zones.length) {
                groups.push({title: 'Heart-rate zones', zones,
                    basis: `${distribution.basis === 'thresholdHeartRate' ? 'your threshold heart rate' : 'your max heart rate'} (${distribution.reference} bpm)`});
            }
        }
    }
    if(!groups.length) return '';
    return html`<section class="panel activity-zones" aria-label="Zone distribution">
        <h3>Zone distribution</h3>
        <div class="activity-zones--groups">
            ${groups.map(group => {
                const totalSecs = group.zones.reduce((sum, zone) => sum + zone.secs, 0);
                return html`<div>
                    <h4>${group.title}</h4>
                    <dl class="activity-zone-bars">
                        ${group.zones.map(zone => html`<div>
                            <dt>${zone.id}</dt>
                            <span class="bar z${zone.id.replace('Z', '')}"><i style="width:${(zone.secs / totalSecs * 100).toFixed(1)}%"></i></span>
                            <dd>${pct(zone.secs / totalSecs * 100)}% · ${clock(zone.secs)}</dd>
                        </div>`)}
                    </dl>
                </div>`;
            })}
        </div>
        <p class="muted">Zones with no recorded time are omitted, not zeroed. ${groups.map(group =>
            `${group.title} anchor to ${group.basis}`).join('; ')}.</p>
    </section>`;
}

/**
 * Training impact of one ride on the coaching PMC model, reconstructed from the snapshot's daily
 * load series: fitness/fatigue before and after this ride's day, form after the ride and the next
 * day at rest. Returns null when the snapshot or the ride's day is outside the modelled window.
 */
export function trainingImpact(activity, day, state, {loadLabel = null} = {}) {
    const series = Array.isArray(state?.dailyLoad) ? state.dailyLoad : [];
    const index = series.findIndex(entry => entry?.day === day);
    if(index < 0) return null;
    const kChronic = 1 - Math.exp(-1 / DEFAULTS.chronicDays);
    const kAcute = 1 - Math.exp(-1 / DEFAULTS.acuteDays);
    let chronic = 0, acute = 0;
    for(let i = 0; i < index; i++) {
        const load = Number(series[i]?.load);
        if(Number.isFinite(load)) {
            chronic += (load - chronic) * kChronic;
            acute += (load - acute) * kAcute;
        }
    }
    const before = {fitness: chronic, fatigue: acute};
    // The model works on the snapshot's one load scale; the ride's own value on that scale is
    // preferred, falling back to the modelled total for that day (which may include other rides).
    const dayLoad = Number(series[index]?.load);
    const ownLoad = num(activity?.loadMetrics?.[state.loadSource]?.value) ? activity.loadMetrics[state.loadSource].value
        : state.loadSource === 'duration' && num(activity?.duration) ? activity.duration / 60 : null;
    const load = ownLoad ?? (num(dayLoad) ? dayLoad : null);
    if(!num(dayLoad)) return null;
    chronic += (dayLoad - chronic) * kChronic;
    acute += (dayLoad - acute) * kAcute;
    const after = {fitness: chronic, fatigue: acute};
    const restDay = (fitness, fatigue) => [
        fitness + (0 - fitness) * kChronic,
        fatigue + (0 - fatigue) * kAcute,
    ];
    const [tomorrowFitness, tomorrowFatigue] = restDay(after.fitness, after.fatigue);
    const fatigueDelta = after.fatigue - before.fatigue;
    const verdict = fatigueDelta >= 15
        ? 'Fatigue rises sharply after this ride; an easy day or rest fits tomorrow.'
        : fatigueDelta >= 5 ? 'Fatigue rises after this ride; an easy session fits tomorrow.'
        : fatigueDelta >= 1 ? 'A moderate fatigue cost; easy-to-steady training fits tomorrow.'
        : 'This ride adds little fatigue on this scale; normal training fits tomorrow.';
    return {
        loadSource: state.loadSource, loadLabel, load,
        loadIsDayTotal: ownLoad == null,
        before, after,
        formAfter: after.fitness - after.fatigue,
        formTomorrow: tomorrowFitness - tomorrowFatigue,
        verdict,
    };
}

/** The training impact card; only rendered when the modelled inputs exist. */
export function renderTrainingImpact(impact) {
    if(!impact) return '';
    const loadLine = impact.load != null
        ? html`<div><dt>${impact.loadLabel || 'Modelled load'}</dt><dd>${pct(impact.load)}</dd></div>`
        : '';
    return html`<section class="panel activity-impact" aria-label="Training impact">
        <h3>Training impact</h3>
        <dl class="activity-impact--grid">
            ${loadLine}
            <div><dt>Fitness</dt><dd>${pct(impact.before.fitness)} <small>to ${pct(impact.after.fitness)}</small></dd></div>
            <div><dt>Fatigue</dt><dd>${pct(impact.before.fatigue)} <small>to ${pct(impact.after.fatigue)}</small></dd></div>
        </dl>
        <p><strong>Form after this ride ${pct(impact.formAfter)}, next day ${pct(impact.formTomorrow)}</strong> (modelled).</p>
        <p class="muted">${impact.verdict} Modelled from coaching history using ${impact.loadLabel || 'the modelled load scale'};
            these are not direct measurements. Only cycling activities are modelled, and device-only
            rides are excluded from the model${impact.loadIsDayTotal
            ? '; the load shown is the modelled total for the day, which may include other rides' : ''}.</p>
    </section>`;
}

/**
 * Compose the on-demand analysis panel filled once the recorded streams are loaded: athlete report,
 * zone histograms and splits. Regions whose inputs are missing omit themselves.
 */
export function renderActivityAnalysisPanel(activity, {streams = null, map = null} = {}, {ftp = null, profile = null} = {}) {
    const report = renderRideReport(activity, streams, ftp);
    const zones = renderZoneHistograms(activity, {streams, ftp, profile});
    const splits = renderSplitsCard(streams, map?.latlngs ?? null);
    if(!report && !zones && !splits) {
        return html`<p class="muted">No recorded streams are available for the ride report, zones and splits.</p>`;
    }
    return html`${report}${zones}${splits}`;
}
