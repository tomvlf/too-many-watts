/**
 * Decides when pedaling starts, resumes or pauses a ride from 1-second power readings.
 * Starting and resuming happen on the first positive power reading; pausing happens after five
 * consecutive zero-power seconds while running.
 */
export const AUTO_PAUSE_SECONDS = 5;

/**
 * Pick the 1-second reading that counts as movement. Run workouts have no trainer power, so a
 * positive movement speed (outdoors from GPS) counts instead; bike workouts keep pedal power.
 */
export const movementReading = ({runMode = false, power, speed}) =>
    runMode ? (Number.isFinite(speed) && speed > 0 ? 1 : 0) : power;

/**
 * Decide the watch action for one second of riding: start when a stopped watch sees pedaling,
 * resume when a paused one does, and pause once the rest seconds reach the limit. The returned
 * idleSeconds carries the running rest count to the next call.
 */
export function evaluatePedalState({
    power,
    watchStatus,
    autoStart = true,
    autoPause = true,
    idleSeconds = 0,
}) {
    const pedaling = Number.isFinite(power) && power > 0;
    if(watchStatus === 'started') {
        if(!autoPause) return {action: null, idleSeconds: 0};
        if(!pedaling) {
            const nextIdle = idleSeconds + 1;
            if(nextIdle >= AUTO_PAUSE_SECONDS) return {action: 'pause', idleSeconds: 0};
            return {action: null, idleSeconds: nextIdle};
        }
        return {action: null, idleSeconds: 0};
    }
    if(watchStatus === 'paused') {
        if(pedaling) return {action: 'resume', idleSeconds: 0};
        return {action: null, idleSeconds: 0};
    }
    if(watchStatus === 'stopped') {
        if(autoStart && pedaling) return {action: 'start', idleSeconds: 0};
        return {action: null, idleSeconds: 0};
    }
    return {action: null, idleSeconds: 0};
}
