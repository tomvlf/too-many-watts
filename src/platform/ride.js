/**
 * Builds the timed power profile shown while riding, plus the pace profile used for run
 * workouts. Convert workout-relative intensities to watts (cycling) or keep them as fractions of
 * threshold speed (running), then use actual interval position rather than elapsed ride time,
 * because athletes can skip intervals or free-ride. These helpers do not control the trainer.
 */
import { time, number } from './format.js';
import { html } from '../html.js';
import { formatPace, paceForIntensity } from '../coaching/running.js';

const powerZones = [
    {max: 0.54, name: 'Z1 · Recovery', color: '#636468'},
    {max: 0.75, name: 'Z2 · Endurance', color: '#328AFF'},
    {max: 0.87, name: 'Z3 · Tempo', color: '#44A5AB'},
    {max: 0.94, name: 'Z4 · Threshold', color: '#57C057'},
    {max: 1.05, name: 'Z5 · VO2', color: '#F8C73A'},
    {max: 1.20, name: 'Z6 · Anaerobic', color: '#FF663A'},
    {max: Infinity, name: 'Z7 · Neuromuscular', color: '#FE340B'},
];

/** Name the power zone a target falls in, so the profile can colour and label it. */
export function ridePowerZone(power, ftp) {
    if(!Number.isFinite(power) || !Number.isFinite(ftp) || ftp <= 0) return null;
    return powerZones.find(zone => power / ftp < zone.max) || powerZones.at(-1);
}

/**
 * Effort bands for run steps, keyed on threshold-speed fractions: walking and jogging sit below
 * the recovery guide and stay muted, then the colour ramps with the pace guides. A display
 * reference, not a physiological measurement.
 */
const runZones = [
    {max: 0.72, name: 'Walk or jog', color: '#526276'},
    {max: 0.98, name: 'Easy', color: '#328AFF'},
    {max: 1.07, name: 'Threshold', color: '#57C057'},
    {max: 1.15, name: 'Intervals', color: '#F8C73A'},
    {max: Infinity, name: 'Repetitions', color: '#FF663A'},
];

/** Name the run effort band a threshold-speed fraction falls in; missing fractions have none. */
export function runProfileZone(intensity) {
    if(!Number.isFinite(intensity)) return null;
    return runZones.find(zone => intensity < zone.max) || runZones.at(-1);
}

/**
 * One status line for the cockpit top bar, per sport: GPS quality shows only while a run
 * session is recording, and every missing state falls back to an explicit instruction.
 */
export function sessionStatus({run, gpsStatus, watchStatus, workoutStatus}) {
    if(workoutStatus === 'done') return 'Workout complete - finish to save';
    if(watchStatus === 'started') {
        if(!run) return 'Riding';
        if(gpsStatus === 'waiting') return 'Running · waiting for GPS';
        if(gpsStatus === 'denied') return 'Running · location access denied';
        if(gpsStatus === 'unavailable') return 'Running · GPS unavailable';
        if(gpsStatus === 'timeout') return 'Running · GPS timeout';
        if(gpsStatus === 'weak') return 'Running · weak GPS signal';
        return 'Running';
    }
    if(watchStatus === 'paused') return run ? 'Paused · run to resume' : 'Paused · pedal to resume';
    return run ? 'Run to start' : 'Pedal to start';
}

/**
 * Describe the next interval once for either sport: its duration plus the pace or power target
 * the athlete will face, with the cadence prescription when one exists. Pure so the cockpit only
 * decides which sport it is riding.
 */
export function describeNextStep({run, nextStep, nextDuration, thresholdPace,
    unitSystem = 'metric', ftp, toAbsolute}) {
    if(!nextStep) return 'No next interval';
    const target = run
        ? nextStep.power == null ? 'No pace target'
            : thresholdPace > 0 ? formatPace(paceForIntensity(thresholdPace, nextStep.power), unitSystem)
            : `${Math.round(nextStep.power * 100)}% of threshold speed`
        : nextStep.power == null ? 'No power target' : `${number(toAbsolute(nextStep.power, ftp))} W`;
    return `Next: ${time(nextDuration)} / ${target}` +
        (nextStep.cadence > 0 ? ` / ${number(nextStep.cadence)} rpm` : '');
}

/**
 * Flatten valid timed steps into cumulative starting seconds and absolute power targets. Return
 * null when there is no usable timed profile; retain missing power as missing, not zero.
 */
export function rideTimeline(workout, ftp, toAbsolute) {
    let duration = 0;
    const intervals = [];
    for(const interval of workout?.intervals || []) {
        const start = duration;
        const steps = [];
        for(const step of interval.steps || []) {
            if(!Number.isFinite(step.duration) || step.duration <= 0) return null;
            const target = Number.isFinite(step.power) ? toAbsolute(step.power, ftp) : null;
            const power = Number.isFinite(target) ? target : null;
            steps.push({...step, power, start: duration});
            duration += step.duration;
        }
        intervals.push({start, duration: duration - start, steps});
    }
    if(!duration) return null;
    const peak = intervals.reduce((max, interval) =>
        interval.steps.reduce((value, step) => Math.max(value, step.power || 0), max), 0);
    const threshold = Number.isFinite(ftp) && ftp > 0 ? ftp : null;
    return {duration, intervals, ftp: threshold, maximumPower: Math.ceil(Math.max(threshold || 0, peak, 50) / 50) * 50};
}

/**
 * Locate the profile marker from the current interval and its remaining time. Clamp within that
 * interval, start at zero before playback and show the end when the workout is done.
 */
export function ridePosition(timeline, {intervalIndex = 0, lapTime, workoutStatus}) {
    if(!timeline) return 0;
    if(workoutStatus === 'done') return timeline.duration;
    if(workoutStatus !== 'started') return 0;
    const interval = timeline.intervals[intervalIndex];
    if(!interval) return timeline.duration;
    const left = Number.isFinite(lapTime) ? lapTime : interval.duration;
    return interval.start + Math.max(0, Math.min(interval.duration, interval.duration - left));
}

/**
 * Flatten a run workout into cumulative starting seconds and speed fractions, attaching the pace
 * label each step prescribes. Step power is a fraction of threshold speed, so a larger value means
 * faster running. Return null when there is no usable timed profile; retain missing targets as
 * missing, not zero.
 */
export function runTimeline(workout, thresholdPace) {
    let duration = 0;
    const intervals = [];
    for(const interval of workout?.intervals || []) {
        const start = duration;
        const steps = [];
        for(const step of interval.steps || []) {
            if(!Number.isFinite(step.duration) || step.duration <= 0) return null;
            const speed = Number.isFinite(step.power) ? step.power : null;
            const pace = speed != null && thresholdPace > 0 ? paceForIntensity(thresholdPace, speed) : null;
            steps.push({...step, speed, pace, start: duration});
            duration += step.duration;
        }
        intervals.push({start, duration: duration - start, steps});
    }
    if(!duration) return null;
    const peak = intervals.reduce((max, interval) =>
        interval.steps.reduce((value, step) => Math.max(value, step.speed || 0), max), 0);
    return {duration, intervals, thresholdPace: thresholdPace > 0 ? thresholdPace : null,
        maximumSpeed: Math.max(peak, 0.5)};
}

/**
 * Render duration-scaled pace bars (faster steps taller) and the moving marker placeholders. The
 * platform updates those placeholders during the run; the viewBox stays 1000×180 so updates can
 * position in profile units while CSS scales the rendered plot down.
 */
export function runProfile(timeline, unitSystem = 'metric') {
    if(!timeline) return html`<p class="muted">No timed pace profile for this run. Run at your own effort.</p>`;
    const {duration, intervals, maximumSpeed} = timeline;
    const bars = intervals.flatMap(interval => interval.steps.map(step => {
        const height = step.speed == null ? 3 : Math.max(3, step.speed / maximumSpeed * 180);
        const paceLabel = step.pace != null ? formatPace(step.pace, unitSystem)
            : step.speed != null ? `${Math.round(step.speed * 100)}% of threshold speed` : 'No pace target';
        const zone = runProfileZone(step.speed);
        return html`<rect x="${step.start / duration * 1000}" y="${180 - height}"
            width="${step.duration / duration * 1000}" height="${height}"
            fill="${zone?.color || '#526276'}"><title>${time(step.start)} / ${paceLabel}${zone ? ` / ${zone.name}` : ''}</title></rect>`;
    }));
    return html`<div class="ride-profile-plot">
        <svg viewBox="0 0 1000 180" preserveAspectRatio="none" aria-hidden="true">
            <line class="ride-profile-grid" x1="0" x2="1000" y1="90" y2="90"/>
            ${bars}
            <rect id="ride-profile-active" class="ride-profile-active" x="0" y="0" width="0" height="180"/>
            <rect id="ride-profile-completed" class="ride-profile-completed" x="0" y="0" width="0" height="180"/>
        </svg>
        <div id="ride-profile-cursor" class="ride-profile-cursor" style="left:0%"><span>Now</span></div>
        <div class="ride-profile-times" aria-hidden="true">${[0, .25, .5, .75, 1]
            .map(share => html`<span>${time(duration * share)}</span>`)}</div>
    </div>`;
}

/**
 * Render duration-scaled power bars and placeholders for the moving marker/current interval. The
 * platform updates those placeholders during the ride; the viewBox stays 1000×180 so updates can
 * position in profile units while CSS scales the rendered plot down.
 */
export function rideProfile(timeline) {
    if(!timeline) return html`<p class="muted">No timed power profile for this ride. Ride at your own pace.</p>`;
    const {duration, intervals, maximumPower} = timeline;
    const bars = intervals.flatMap(interval => interval.steps.map(step => {
        const height = step.power == null ? 3 : Math.max(3, step.power / maximumPower * 180);
        const zone = ridePowerZone(step.power, timeline.ftp);
        return html`<rect x="${step.start / duration * 1000}" y="${180 - height}"
            width="${step.duration / duration * 1000}" height="${height}"
            fill="${zone?.color || '#526276'}"${zone ? html` data-zone="${zone.name}"` : ''}>
            <title>${time(step.start)} / ${step.power == null ? 'No power target' : `${step.power} W${zone ? ` / ${zone.name}` : ''}`}${step.cadence > 0 ? ` / ${step.cadence} rpm` : ''}</title></rect>`;
    }));
    return html`<div class="ride-profile-plot">
        <svg viewBox="0 0 1000 180" preserveAspectRatio="none" aria-hidden="true">
            <line class="ride-profile-grid" x1="0" x2="1000" y1="90" y2="90"/>
            ${bars}
            <rect id="ride-profile-active" class="ride-profile-active" x="0" y="0" width="0" height="180"/>
            <rect id="ride-profile-completed" class="ride-profile-completed" x="0" y="0" width="0" height="180"/>
        </svg>
        <div id="ride-profile-cursor" class="ride-profile-cursor" style="left:0%"><span>Now</span></div>
        <div class="ride-profile-times" aria-hidden="true">${[0, .25, .5, .75, 1]
            .map(share => html`<span>${time(duration * share)}</span>`)}</div>
    </div>`;
}
