/**
 * Test double for the ride tick worker. Installing it as a module side effect lets a test file
 * import it before src/watch.js, whose module top level constructs the real Worker. The fake
 * records postMessage commands and lets tests emit ticks with chosen wall-clock timestamps.
 */
export class FakeWorker {
    constructor() {
        this.listeners = [];
        this.sent = [];
        FakeWorker.instance = this;
    }
    addEventListener(type, fn) { this.listeners.push(fn); }
    postMessage(message) { this.sent.push(message); }
    emit(data) { for(const fn of [...this.listeners]) fn({data}); }
    tick(ts) { this.emit({type: 'tick', ts}); }
}

globalThis.Worker = FakeWorker;
