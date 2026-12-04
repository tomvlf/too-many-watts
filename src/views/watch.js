/*
 * Manages the ride timer's Start, Pause, Lap, Back, Stop, and Save buttons.
 * Button handlers send ui: requests; db: status messages decide which buttons
 * are visible. The timer and activity-saving work happens elsewhere.
 *
 * connectedCallback wires the buttons when <watch-control> enters the page.
 * disconnectedCallback cancels its listeners, so a removed control stops reacting.
 */

import { xf } from '../functions.js';
import { DB_EVENTS, UI_EVENTS, WATCH_EVENTS } from '../state/events.js';

// The render methods select the button set for each ride state, not the clock text.
class Watch extends HTMLElement {
    constructor() {
        super();
    }
    connectedCallback() {
        const self = this;
        this.abortController = new AbortController();
        this.signal = { signal: self.abortController.signal };

        this.dom = {
            start:   document.querySelector('#watch-start'),
            pause:   document.querySelector('#watch-pause'),
            back:    document.querySelector('#watch-back'),
            lap:     document.querySelector('#watch-lap'),
            stop:    document.querySelector('#watch-stop'),
            save:    document.querySelector('#activity-save'),
        };

        this.dom.start.addEventListener('pointerup', this.onStart, this.signal);
        this.dom.pause.addEventListener('pointerup', this.onPause, this.signal);
        this.dom.back.addEventListener('pointerup', this.onBack, this.signal);
        this.dom.lap.addEventListener('pointerup', this.onLap, this.signal);
        this.dom.stop.addEventListener('pointerup', this.onStop, this.signal);
        this.dom.save.addEventListener(`pointerup`, this.onSave, this.signal);

        this.renderInit(this.dom);

        xf.sub(DB_EVENTS.field('watchStatus'), this.onWatchStatus.bind(this), this.signal);
        xf.sub(DB_EVENTS.field('workoutStatus'), this.onWorkoutStatus.bind(this), this.signal);
    }
    disconnectedCallback() {
        this.abortController.abort();
    }
    // Starting a ride also starts or resumes the selected structured workout.
    onStart(e) {
        xf.dispatch(WATCH_EVENTS.start);
        xf.dispatch(WATCH_EVENTS.workoutStart);
    }
    onPause(e) { xf.dispatch(UI_EVENTS.watchPause); }
    onBack(e)  { xf.dispatch(UI_EVENTS.watchBack); }
    onLap(e)   { xf.dispatch(UI_EVENTS.watchLap); }
    onStop(e)  { xf.dispatch(WATCH_EVENTS.stop); }
    onSave(e)  { xf.dispatch(UI_EVENTS.activitySave); }
    onWatchStatus(status) {
        if(status === 'started') { this.renderStarted(this.dom); }
        if(status === 'paused')  { this.renderPaused(this.dom);  }
        if(status === 'stopped') { this.renderStopped(this.dom); }
    }
    onWorkoutStatus(status) {
        if(status === 'started') { this.renderWorkoutStarted(this.dom); }
    }
    renderInit(dom) {
        dom.pause.style.display = 'none';
        dom.stop.style.display  = 'none';
        dom.save.style.display  = 'none';
        dom.lap.style.display   = 'none';
        dom.back.style.display  = 'none';
    };
    renderStarted(dom) {
        dom.start.style.display  = 'none';
        dom.save.style.display   = 'none';
        dom.pause.style.display  = 'inline-block';
        dom.lap.style.display    = 'inline-block';
        dom.back.style.display   = 'inline-block';
        dom.stop.style.display   = 'none';
    };
    renderPaused(dom) {
        dom.pause.style.display    = 'none';
        dom.lap.style.display      = 'none';
        dom.start.style.display    = 'inline-block';
        dom.stop.style.display     = 'inline-block';
    };
    renderStopped(dom) {
        dom.pause.style.display  = 'none';
        dom.lap.style.display    = 'none';
        dom.back.style.display   = 'none';
        dom.stop.style.display   = 'none';
        dom.save.style.display   = 'inline-block';
        dom.start.style.display  = 'inline-block';
    };
    renderWorkoutStarted(dom) {
    };
}

customElements.define('watch-control', Watch);

export { Watch };
