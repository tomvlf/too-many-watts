/*
 * Adds ride-control keyboard shortcuts as soon as this file is imported.
 * Keyboard translates key presses into app messages; KeyboardControls turns
 * those messages into actions using the current trainer mode and timer state.
 *
 * Arrows adjust the target; E/R/S select power, resistance, or simulated slope;
 * Space starts/pauses and L marks a lap. Typing into form fields is left alone.
 */

import { xf, exists } from '../functions.js';
import { ControlMode, } from '../ble/enums.js';
import { DB_EVENTS, KEY_EVENTS, UI_EVENTS, WATCH_EVENTS } from '../state/events.js';

// Install one window-level listener; the small isKey helpers recognize physical keys.
function Keyboard() {

    const isKeyUp    = (code) => code === 'ArrowUp';
    const isKeyDown  = (code) => code === 'ArrowDown';
    const isKeyE     = (code) => code === 'KeyE';
    const isKeyR     = (code) => code === 'KeyR';
    const isKeyS     = (code) => code === 'KeyS';
    const isKeyL     = (code) => code === 'KeyL';
    const isKeySpace = (code) => code === 'Space';

    window.addEventListener('keydown', onKeydown.bind(this));

    // Ignore text composition and modified keys; prevent scrolling for handled arrows/Space.
    function onKeydown(e) {
        let keyCode = e.keyCode;
        let code = e.code;

        if(e.isComposing ||
            keyCode === 229 ||
            e.ctrlKey ||
            e.shiftKey ||
            e.altKey ||
            exists(e.target.form)) {
            return;
        }

        if(isKeyUp(code)) {
            e.preventDefault();
            xf.dispatch(KEY_EVENTS.up);
        }
        if(isKeyDown(code)) {
            e.preventDefault();
            xf.dispatch(KEY_EVENTS.down);
        }
        if(isKeyS(code)) {
            xf.dispatch(KEY_EVENTS.s);
        }
        if(isKeyR(code)) {
            xf.dispatch(KEY_EVENTS.r);
        }
        if(isKeyE(code)) {
            xf.dispatch(KEY_EVENTS.e);
        }
        if(isKeyL(code)) {
            xf.dispatch(KEY_EVENTS.l);
        }
        if(isKeySpace(code)) {
            e.preventDefault();
            xf.dispatch(KEY_EVENTS.space);
        }
    }
}


// Route shortcuts to the same requests as the on-screen controls, without storing data here.
function KeyboardControls() {
    let mode = ControlMode.erg;
    xf.sub(DB_EVENTS.field('mode'), x => mode = x);

    let watchStatus = 'stopped';
    xf.sub(DB_EVENTS.field('watchStatus'), x => watchStatus = x);

    // Modes Inc/Dec
    xf.sub(KEY_EVENTS.up, e => {
        if(mode === ControlMode.erg) {
            xf.dispatch(UI_EVENTS.powerTargetInc);
        }
        if(mode === ControlMode.resistance) {
            xf.dispatch(UI_EVENTS.resistanceTargetInc);
        }
        if(mode === ControlMode.sim) {
            xf.dispatch(UI_EVENTS.slopeTargetInc);
        }
    });
    xf.sub(KEY_EVENTS.down, e => {
        if(mode === ControlMode.erg) {
            xf.dispatch(UI_EVENTS.powerTargetDec);
        }
        if(mode === ControlMode.resistance) {
            xf.dispatch(UI_EVENTS.resistanceTargetDec);
        }
        if(mode === ControlMode.sim) {
            xf.dispatch(UI_EVENTS.slopeTargetDec);
        }
    });

    // Modes
    xf.sub(KEY_EVENTS.e, e => {
        xf.dispatch(UI_EVENTS.modeSet, ControlMode.erg);
    });
    xf.sub(KEY_EVENTS.r, e => {
        xf.dispatch(UI_EVENTS.modeSet, ControlMode.resistance);
    });
    xf.sub(KEY_EVENTS.s, e => {
        xf.dispatch(UI_EVENTS.modeSet, ControlMode.sim);
    });

    // Watch
    xf.sub(KEY_EVENTS.space, e => {
        if(watchStatus === 'paused' || watchStatus === 'stopped') {
            xf.dispatch(WATCH_EVENTS.start);
            xf.dispatch(WATCH_EVENTS.workoutStart);
        } else {
            xf.dispatch(UI_EVENTS.watchPause);
        }
    });
    xf.sub(KEY_EVENTS.l, e => {
        xf.dispatch(UI_EVENTS.watchLap);
    });
}

Keyboard();
KeyboardControls();

export { Keyboard, KeyboardControls };
