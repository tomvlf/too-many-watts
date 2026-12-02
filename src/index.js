/**
 * Loads the ride engine and modules whose imports register device, screen and timing listeners,
 * then announces app:start. The platform entry point loads this after mounting its interface and
 * waits for app:ready.
 */

import { print,  xf } from './functions.js';
import './db.js';
import './views/views.js';
import './ble/devices.js';
import './ble/obc/controls.js';
import './ant/ant.js';
import './watch.js';
import './course.js';
import './lock.js';
/**
 * Starts the front-end application by dispatching the startup event.
 *
 * This is the entry point that wires the in-browser app to the event bus, loads the
 * active modules, and lets the rest of the UI boot in a consistent order.
 */
function start() {
    print.log('start app.');

    xf.dispatch('app:start');
}

start();
