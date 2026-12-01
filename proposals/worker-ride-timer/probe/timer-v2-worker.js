/**
 * Prototype: drift-corrected ride tick worker (design artifact, not wired into src/).
 *
 * Differences from src/timer.js:
 * 1. Deadline scheduling: each tick is scheduled at the next absolute whole-second
 *    boundary computed from Date.now(), so a late wakeup does not shift later ticks
 *    (setInterval accumulates drift; this self-corrects).
 * 2. Every tick carries the worker's wall-clock timestamp, so the page can derive
 *    elapsed from Date.now() instead of counting ticks. Under background-tab timer
 *    throttling ticks arrive late or in bursts; tick-counted elapsed then lags wall
 *    clock, while wall-clock-derived elapsed stays correct.
 * 3. A 'sync' message lets the page push its own Date.now() so the worker can report
 *    the true elapsed even if zero ticks fired while the tab was frozen/throttled.
 *
 * The worker still only supplies ticks; it does not decide workout steps or save
 * recordings. Browser scheduling is not a precision stopwatch guarantee.
 */

var timer = null;
var nextDeadline = 0;

function tick() {
    self.postMessage({ type: 'tick', ts: Date.now() });
}

function loop() {
    const now = Date.now();
    if (now >= nextDeadline) {
        tick();
        nextDeadline += 1000;
        if (nextDeadline <= now) nextDeadline = now + 1000; // resync after a long stall
    }
    timer = setTimeout(loop, Math.max(0, nextDeadline - Date.now()));
}

function onStart() {
    nextDeadline = Date.now() + 1000;
    loop();
}

function onStop() {
    clearTimeout(timer);
    timer = null;
}

self.addEventListener('message', function (e) {
    switch (e.data) {
    case 'start': onStart(); break;
    case 'stop':
    case 'pause': onStop(); break;
    }
}, false);
