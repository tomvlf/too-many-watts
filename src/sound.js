/**
 * Produces interval-countdown beeps and opt-in spoken cues in the browser, using generated
 * tones rather than downloaded audio files. Frequency chooses a note and gain controls
 * loudness. The audio context, the browser's sound engine, is created when the ride starts so
 * it can follow browser playback restrictions.
 */

import { equals, exists, xf } from './functions.js';
import { db } from './db.js';
import { isRunWorkout, paceForIntensity, runningPaceReference } from './coaching/running.js';
import { coachingData } from './coaching/service.js';
import { DB_EVENTS, GPS_EVENTS, WATCH_EVENTS } from './state/events.js';

const notes = [
    {}, // 0
    {}, // 1
    {}, // 2
    {c: 130.81, 'c#': 138.59, d: 146.83, 'd#': 155.56, e: 164.81, f: 174.61,
     'f#': 185.00, g: 196.00, 'g#': 207.65, a: 220.00, 'a#': 233.08, b: 246.94}, // 3

    {c: 261.63, 'c#': 277.18, d: 293.66, 'd#': 311.13, e: 329.63, f: 349.23,
     'f#': 369.99, g: 392.00, 'g#': 415.30, a: 440.00, 'a#': 466.16, b: 493.88, }, // 4

    {c: 523.25, 'c#': 554.37, d: 587.33, 'd#': 622.25, e: 659.25, f: 698.46,
     'f#': 739.99, g: 783.99, 'g#': 830.61, a: 880.00, 'a#': 932.33, b: 987.77}, // 5
];

/**
 * Read seconds per kilometre (or mile) as speech-friendly words: "5 minutes 12 per kilometre".
 * Invalid input decides nothing, so unavailable paces are never spoken as a zero.
 */
export const spokenPace = (seconds, unitSystem = 'metric') => {
    if(!Number.isFinite(seconds) || seconds <= 0) return null;
    const minutes = Math.floor(seconds / 60);
    const rest = Math.round(seconds % 60);
    return `${minutes} minute${minutes === 1 ? '' : 's'} ${rest} per ${unitSystem === 'imperial' ? 'mile' : 'kilometre'}`;
};

/** Speak a covered split: "Split 5 minutes 12 per kilometre", or nothing without a split. */
export const spokenSplit = (seconds, unitSystem = 'metric') => {
    const pace = spokenPace(seconds, unitSystem);
    return pace ? `Split ${pace}` : null;
};

/** Speak the target of a step change: the pace for runs, the watts for rides, or nothing. */
export const spokenTarget = ({run, watts, pace, unitSystem = 'metric'}) => {
    if(run) {
        const spoken = spokenPace(pace, unitSystem);
        return spoken ? `Next ${spoken}` : null;
    }
    return Number.isFinite(watts) && watts > 0 ? `Next ${watts} watts` : null;
};

/**
 * Create the ride sound controller with a volume setting and event listeners that can be removed
 * together.
 */
function Sound(args) {
    let volume  = args.volume ?? 0;
    let voiceEnabled = args.voiceCues ?? false;
    let audioContext;
    let oscillator;
    let abortController;

    /**
     * Follow volume and ride events, creating/resuming audio when appropriate and playing the
     * countdown when the watch requests a beep.
     */
    function start() {
        abortController = new AbortController();
        let signal = { signal: abortController.signal };

        xf.sub(DB_EVENTS.field('volume'), x => {
            volume = x;
        }, signal);

        xf.sub(DB_EVENTS.field('sources'), value => {
            voiceEnabled = value?.voiceCues === true;
        }, signal);

        xf.sub(WATCH_EVENTS.started, _ => {
            if(!exists(audioContext)) {
                audioContext = new AudioContext();
            }
        }, signal);

        xf.sub(WATCH_EVENTS.beep, type => {
            interval(type);
        }, signal);

        // Spoken cues follow the step the athlete just entered and each GPS kilometre split; both
        // stay silent unless the athlete turned voice cues on, and browsers without speech
        // synthesis simply skip them.
        xf.sub(WATCH_EVENTS.step, () => {
            if(!voiceEnabled || db.workoutStatus !== 'started') return;
            const run = isRunWorkout(db.workout);
            const reference = runningPaceReference(coachingData());
            const step = db.workout?.intervals?.[db.intervalIndex]?.steps?.[db.stepIndex];
            const text = run
                ? spokenTarget({run: true, unitSystem: db.measurement,
                    pace: reference?.pace > 0 && step?.power != null
                        ? paceForIntensity(reference.pace, step.power) *
                            (db.measurement === 'imperial' ? 1.609344 : 1) : null})
                : spokenTarget({run: false, watts: db.powerTarget});
            speak(text);
        }, signal);

        xf.sub(GPS_EVENTS.split, seconds => {
            if(!voiceEnabled) return;
            speak(spokenSplit(seconds, coachingData()?.profile?.unitSystem));
        }, signal);

        xf.sub(WATCH_EVENTS.paused, _ => {
            if(exists(oscillator)) {
                audioContext.suspend();
            }
        }, signal);

        xf.sub(WATCH_EVENTS.started, _ => {
            if(exists(audioContext) && exists(oscillator)) {
                if(equals(audioContext.state, 'suspended')) {
                    audioContext.resume();
                }
            }
        }, signal);
    }

    /** Speak one cue at the beep volume; browsers without speech synthesis skip it. */
    function speak(text) {
        if(!text || !exists(window.speechSynthesis)) return;
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.volume = Math.max(0, Math.min(1, volume / 100));
        window.speechSynthesis.speak(utterance);
    }

    /**
     * Play the countdown cue for one step: a short single pulse per remaining second for the
     * 'count' cues, and a longer, higher double pulse for the 'end' tone that marks the step
     * change itself. The tone generator stops itself after the scheduled pulses.
     */
    function interval(type = 'count') {
        const options = {
            type: 'triangle',
        };
        oscillator = new OscillatorNode(audioContext, options);
        const gainNode = audioContext.createGain();

        const high = volume / 100;
        const low = 0;
        const time = audioContext.currentTime;

        gainNode.gain.setTargetAtTime(low,  time, 0);

        if(equals(type, 'end')) {
            gainNode.gain.setTargetAtTime(high, time+0.00, 0.001);
            gainNode.gain.setTargetAtTime(low,  time+0.18, 0.001);
            gainNode.gain.setTargetAtTime(high, time+0.24, 0.001);
            gainNode.gain.setTargetAtTime(low,  time+0.60, 0.001);

            oscillator.frequency.setValueAtTime(notes[5].c, time);
            oscillator.frequency.setValueAtTime(notes[5].a, time+0.24);

            oscillator.connect(gainNode).connect(audioContext.destination);
            oscillator.start(time);
            oscillator.stop(time + 0.80);
        } else {
            gainNode.gain.setTargetAtTime(high, time+0.00, 0.001);
            gainNode.gain.setTargetAtTime(low,  time+0.15, 0.001);

            oscillator.frequency.setValueAtTime(notes[4].a, time);

            oscillator.connect(gainNode).connect(audioContext.destination);
            oscillator.start(time);
            oscillator.stop(time + 0.35);
        }
    }

    return Object.freeze({
        start,
        interval,
    });
}

export { Sound };
