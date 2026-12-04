/*
 * Turns decoded bike-button presses into the same app events as screen controls.
 * Increase/decrease follows the current trainer mode: watts, resistance or slope.
 * Workout buttons respect timer state, and release/dial reports do not trigger
 * actions here. Importing this module registers the button-event handler.
 */

import { xf, isArray, equals } from '../../functions.js';
import { ControlMode } from '../enums.js';
import { BLE_EVENTS } from '../../state/events.js';

// Keep action selection testable separately from dispatching events that change the app.
function OpenBikeControl() {

    const upForMode = {
        [ControlMode.erg]: 'ui:power-target-inc',
        [ControlMode.resistance]: 'ui:resistance-target-inc',
        [ControlMode.sim]: 'ui:slope-target-inc',
    };

    const downForMode = {
        [ControlMode.erg]: 'ui:power-target-dec',
        [ControlMode.resistance]: 'ui:resistance-target-dec',
        [ControlMode.sim]: 'ui:slope-target-dec',
    };

    const nextMode = {
        [ControlMode.erg]: ControlMode.resistance,
        [ControlMode.resistance]: ControlMode.sim,
        [ControlMode.sim]: ControlMode.erg,
    };

    // Count at most one increase and one decrease per report, even when two buttons mean the same thing.
    function pushArrow(actions, seen, direction, mode) {
        if(seen[direction]) return;
        seen[direction] = true;

        const table = equals(direction, 'up') ? upForMode : downForMode;
        const event = table[mode];
        if(event) actions.push({event});
    }

    // Return event descriptions without emitting them; invalid lists and non-press states are ignored.
    function controlsFor(messages = [], context = {}) {
        const list = isArray(messages) ? messages : [];
        const mode = context.mode;
        const watchStatus = context.watchStatus;
        const actions = [];
        const seen = {up: false, down: false};

        for(let i = 0; i < list.length; i++) {
            const message = list[i];
            if(!message || !equals(message.state, 'pressed')) continue;

            if(equals(message.action, 'shiftUp') || equals(message.action, 'increaseDifficulty')) {
                pushArrow(actions, seen, 'up', mode);
                continue;
            }
            if(equals(message.action, 'shiftDown') || equals(message.action, 'decreaseDifficulty')) {
                pushArrow(actions, seen, 'down', mode);
                continue;
            }
            if(equals(message.action, 'skipInterval') || equals(message.action, 'lap')) {
                actions.push({event: 'ui:watchLap'});
                continue;
            }
            if(equals(message.action, 'previousInterval')) {
                actions.push({event: 'ui:watchBack'});
                continue;
            }
            if(equals(message.action, 'pause')) {
                if(equals(watchStatus, 'started')) actions.push({event: 'ui:watchPause'});
                continue;
            }
            if(equals(message.action, 'resume')) {
                if(equals(watchStatus, 'paused')) {
                    actions.push({event: 'ui:watchResume'});
                } else if(equals(watchStatus, 'stopped')) {
                    actions.push({event: 'ui:watchStart'});
                    actions.push({event: 'ui:workoutStart'});
                }
                continue;
            }
            if(equals(message.action, 'changeMode')) {
                actions.push({event: 'ui:mode-set', data: nextMode[mode] || ControlMode.erg});
            }
        }

        return actions;
    }

    // Emit the selected UI events in order, preserving an optional event value such as the new mode.
    function dispatchActions(actions) {
        for(let i = 0; i < actions.length; i++) {
            const action = actions[i];
            if('data' in action) {
                xf.dispatch(action.event, action.data);
            } else {
                xf.dispatch(action.event);
            }
        }
    }

    xf.reg(BLE_EVENTS.openBikeControlButtonState, (messages, db) => {
        dispatchActions(controlsFor(messages, {
            mode: db ? db.mode : '',
            watchStatus: db ? db.watchStatus : '',
        }));
    });

    return Object.freeze({
        controlsFor,
    });
}

const openBikeControl = OpenBikeControl();

export {
    OpenBikeControl,
    openBikeControl,
};
