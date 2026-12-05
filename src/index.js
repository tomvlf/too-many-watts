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
import './gps.js';
import './course.js';
import './lock.js';
import { APP_EVENTS } from './state/events.js';

function start() {
    print.log('start app.');

    xf.dispatch(APP_EVENTS.start);
}

start();
