/**
 * A small Web Worker, code running outside the page's main UI thread, that sends a tick roughly
 * every second. Each tick carries the worker's wall-clock timestamp, so the page derives elapsed
 * time from Date.now() instead of counting ticks and stays correct when background-tab throttling
 * delays or freezes timer wakeups. Ticks are scheduled at absolute second boundaries, so a late
 * wakeup does not shift later ticks. The ride controller sends start, pause, stop or sync messages.
 * This worker supplies ticks only; it does not decide workout steps or save recordings, and
 * browser scheduling is not a precision stopwatch guarantee.
 */

var timer = null;
var nextDeadline = 0;

/** Send one tick with the current wall-clock timestamp. */
function tick() {
    self.postMessage({type: 'tick', ts: Date.now()});
}

/**
 * Wake at the next absolute second boundary, tick when it is reached, and re-arm. If a long
 * stall made the deadline stale, resync it to the present instead of bursting.
 */
function loop() {
    const now = Date.now();
    if(now >= nextDeadline) {
        tick();
        nextDeadline += 1000;
        if(nextDeadline <= now) nextDeadline = now + 1000;
    }
    timer = setTimeout(loop, Math.max(0, nextDeadline - Date.now()));
}

/**
 * Begin sending tick messages to the page once per second. The controller is responsible for the
 * start/pause lifecycle.
 */
function onStart() {
    nextDeadline = Date.now() + 1000;
    loop();
}

/** Cancel the current repeating timer; both pause and stop messages use this operation. */
function onStop() {
    clearTimeout(timer);
    timer = null;
}

self.addEventListener('message', function(e) {
    switch (e.data) {
    case 'start': onStart(); break;
    case 'stop':  onStop(); break;
    case 'pause': onStop(); break;
    // Answer a resync request with one immediate tick; only meaningful while running.
    case 'sync':  if(timer !== null) tick(); break;
    };
}, false);
