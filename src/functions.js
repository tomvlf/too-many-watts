/**
 * Shared tools for working with values, lists, binary device data and app messages. The central xf
 * object is an event bus: one part announces a named change and interested parts react. Its "db:"
 * messages describe live browser state, not a remote database. The attributed Lodash-derived
 * debounce block is retained; it combines rapid repeated calls into fewer updates.
 */

//
// A collection of common functions that makes JS more functional
//

// Values
function equals(a, b) {
    return Object.is(a, b);
}

function isNull(x) {
    return Object.is(x, null);
}

function isUndefined(x) {
    return Object.is(x, undefined);
}

function isFunction(x) {
    return equals(typeof x, 'function');
}

function isArray(x) {
    return Array.isArray(x);
}

function isArrayBuffer(x) {
    return x instanceof ArrayBuffer;
}

function isDataView(x) {
    return x instanceof DataView;
}

/**
 * This legacy check means a JavaScript object that is not an array. JavaScript also calls null an
 * object, so callers must check existence separately when null is possible.
 */
function isObject(x) {
    return equals(typeof x, 'object') && !(isArray(x));
}

function isCollection(x) {
    return isArray(x) || isObject(x);
}

function isString(x) {
    return equals(typeof x, 'string');
}

/**
 * Accept actual numbers except NaN (the result of an invalid calculation); this is not a
 * finite-number or range check.
 */
function isNumber(x) {
    if(isNaN(x)) return false;
    return equals(typeof x, 'number');
}

/**
 * For this collection utility, an atomic value means a number or text, not every JavaScript
 * primitive type.
 */
function isAtomic(x) {
    return isNumber(x) || isString(x);
}

/**
 * Treat only null and undefined as missing. Zero, false and empty text still count as supplied
 * values.
 */
function exists(x) {
    if(isNull(x) || isUndefined(x)) { return false; }
    return true;
}

/**
 * Use the supplied value, otherwise a supplied fallback; throw if both are missing. The historical
 * spelling is kept for existing callers.
 */
function existance(value, fallback) {
    if(exists(value))    return value;
    if(exists(fallback)) return fallback;
    throw new Error(`existance needs a fallback value `, value);
}

/**
 * Require a present value and otherwise throw the caller's error message. This is an application
 * helper, unrelated to Jest's expect in tests.
 */
function expect(x, msg = 'expected value here') {
    if(exists(x)) return x;
    throw new Error(msg);
}

/**
 * Accept a value when every supplied check passes. Otherwise use a present fallback or throw rather
 * than returning an unexplained missing result.
 */
function validate(predicates = [], value, fallback = undefined) {
    if(predicates.reduce((acc, p) => acc && p(value), true)) return value;
    if(exists(fallback)) return fallback;
    throw new Error(`validate needs a fallback value with `, value);
}

// Collections
/**
 * Check supported collections for no entries. Undefined counts as empty; other unsupported values
 * raise an error.
 */
function empty(x) {
    if(isUndefined(x)) return true;
    if(isObject(x)) return (Object.keys(x).length === 0);
    if(!isArray(x) && !isString(x) && !ArrayBuffer.isView(x)) {
        throw new TypeError('empty expects a collection.');
    }
    return x.length === 0;
};

/**
 * Select a position from text or a list; negative offsets count from the end. curry2 also allows
 * saving a position first and supplying the list later.
 */
const nth = curry2(function(offset, xs) {
    let i = (offset < 0) ? (xs.length + offset) : (offset);
    if(isString(xs)) {
        return xs.charAt(i);
    }
    return xs[i];
});

/**
 * The first/second/third/last helpers select common list positions and leave an absent list as
 * undefined rather than inventing an entry.
 */
function first(xs) {
    if(isUndefined(xs)) return undefined;
    return xs.at(0);
}

function second(xs) {
    if(isUndefined(xs)) return undefined;
    return xs.at(1);
}

function third(xs) {
    if(isUndefined(xs)) return undefined;
    return xs.at(2);
}

function last(xs) {
    if(isUndefined(xs)) return undefined;
    return xs.at(-1);
}

/** Read an object property or numeric list position, with optional two-stage calling through curry2. */
const prop = curry2(function(p, x) {
    if(!exists(x)) return;
    return Number.isInteger(p) ? nth(p, x) : x[p];
});

/**
 * Apply a transformation to each entry. Arrays/text return a new result, but object values are
 * changed in place, so callers must account for that side effect.
 */
function map(coll, fn) {
    if(isArray(coll)) return coll.map(fn);
    if(isObject(coll)) {
        for (let prop in coll) {
            coll[prop] = fn(coll[prop]);
        }
        return coll;
    }
    if(isString(coll)) {
        return coll.split('').map(fn).join('');
    }
    throw new Error(`map called with unkown collection `, coll);
}


/**
 * Visit nested object fields, passing each non-object value to an accumulator callback. Arrays are
 * treated as values here rather than recursively traversed.
 */
function traverse(obj, fn = ((x) => x), acc = []) {

    /**
     * Walk the remaining keys, descend into nested objects and carry the accumulated result back to
     * the next field.
     */
    function recur(fn, obj, keys, acc) {
        if(empty(keys)) {
            return acc;
        } else {
            let [k, ...ks] = keys;
            let v = obj[k];

            if(isObject(v)) {
                acc = recur(fn, v, Object.keys(v), acc);
                return recur(fn, obj, ks, acc);
            } else {
                acc = fn(acc, k, v, obj);
                return recur(fn, obj, ks, acc);
            }
        }
    }
    return recur(fn, obj, Object.keys(obj), acc);
}

/**
 * Follow a list of keys to a nested value. Intermediate containers must exist; this is not an
 * optional-chaining replacement.
 */
function getIn(...args) {
    let [collection, ...path] = args;
    return path.reduce((acc, key) => {
        if(exists(acc[key])) return acc[key];
        return undefined;
    }, collection);
}

/** Write one property onto a collection and return the collection; the single-level step behind setIn. */
function set(coll, k, v) {
    coll = (coll || {});
    coll[k] = v;
    return coll;
}

/**
 * Create missing nested containers along a key path and write the final value, changing the
 * passed-in collection.
 */
function setIn(coll={}, [k, ...keys], v) {
    return keys.length ? set(coll, k, setIn(coll[k], keys, v)) : set(coll, k, v);
}


/**
 * Average numbers or one property from a list of records. This legacy helper returns zero for an
 * empty list; coaching uses its own missing-aware mean.
 */
function avg(xs, prop = false) {
    if(prop !== false) {
        return xs.reduce( (acc,v,i) => acc+(v[prop]-acc)/(i+1), 0);
    } else {
        return xs.reduce( (acc,v,i) => acc+(v-acc)/(i+1), 0);
    }
}

/**
 * Update an average from the new sample, previous average and sample counts without retaining the
 * entire history.
 */
function mavg(value_c, value_p, count_c, count_p = count_c-1) {
    return (value_c + ((count_p) * value_p)) / count_c;
}

/**
 * Find the largest number or record property. The property form starts at zero, so it is intended
 * for nonnegative measurements.
 */
function max(xs, prop = false) {
    if(prop !== false) {
        return xs.reduce( (acc,v,i) => v[prop] > acc ? v[prop] : acc, 0);
    } else {
        return Math.max(...xs);
    }
};

/** Add either each number or the named property of each record, starting at zero for an empty list. */
function sum(xs, path = false) {
    if(path !== false) {
        return xs.reduce( (acc,v,i) => acc + v[path], 0);
    } else {
        return xs.reduce( (acc,v,i) => acc + v, 0);
    }
};

/** Pick a random whole number between min and max, both ends included. */
function rand(min = 0, max = 10) {
    return Math.floor(Math.random() * (max - min + 1) + min);
}

/** Turn the first letter of some text into a capital letter. */
function capitalize(str) {
    return str.trim().replace(/^\w/, (c) => c.toUpperCase());
}

/**
 * Keep a numeric value between a lower and upper bound. This limits a valid number but does not
 * validate its type.
 */
function clamp(lower, upper, value) {
    if(value >= upper) {
        return upper;
    } else if(value < lower) {
        return lower;
    } else {
        return value;
    }
}

// Functions
/** Make one function from two: send the input through g first, then send its result through f. */
function compose2(f, g) {
    return function(...args) {
        return f(g(...args));
    };
}

/** Chain functions from right to left, allowing small transformations to be reused as one operation. */
function compose(...fns) {
    return fns.reduce(compose2);
}

/** Chain functions from left to right, in the order a reader sees them. */
function pipe(...fns) {
    return fns.reduceRight(compose2);
}

/**
 * Build a function that applies another function n times, passing each result into the next
 * application.
 */
function repeat(n) {
    return function(f) {
        return function(x) {
            if (n > 0) {
                return repeat(n - 1)(f)(f(x));
            } else {
                return x;
            }
        };
    };
};

/**
 * Allow a two-input function to receive both inputs now or receive the first now and return a
 * function awaiting the second. A missing second input selects the latter form.
 */
function curry2(fn) {
    return function (arg1, arg2) {
        if(exists(arg2)) {
            return fn(arg1, arg2);
        } else {
            return function(arg2) {
                return fn(arg1, arg2);
            };
        }
    };
}

/** Wrap a function so only its first call performs work; later calls reuse the first result. */
function once(fn, context) {
    let result;
    return function() {
        if(fn) {
            result = fn.apply(context || this, arguments);
            fn = null;
        }
        return result;
    };
}

//
// Copied from lodash.js
//
function debounce(func, wait, options = {}) {
    const root = window;
    let lastArgs,
        lastThis,
        maxWait,
        result,
        timerId,
        lastCallTime;

    let lastInvokeTime = 0;
    let leading = false;
    let maxing = false;
    let trailing = true;

    // Bypass `requestAnimationFrame` by explicitly setting `wait=0`.
    const useRAF = (!wait && wait !== 0 && typeof root.requestAnimationFrame === 'function');

    if(!isFunction(func)) { // edit
        throw new TypeError('debounce expectes a function');
    }

    wait = existance(toNumber(wait), 0); // edit

    // if (isObject(options)) {
    leading = toBool(options.leading);
    maxing = exists(options.maxWait);
    maxWait = maxing ? Math.max(existance(toNumber(options.maxWait), 0), wait) : maxWait;
    trailing = exists(options.trailing) ? toBool(options.trailing) : trailing;
    // }

    function invokeFunc(time) {
        const args = lastArgs;
        const thisArg = lastThis;

        lastArgs = lastThis = undefined;
        lastInvokeTime = time;
        result = func.apply(thisArg, args);
        return result;
    }

    function startTimer(pendingFunc, wait) {
        if (useRAF) {
            root.cancelAnimationFrame(timerId);
            return root.requestAnimationFrame(pendingFunc);
        }
        return setTimeout(pendingFunc, wait);
    }

    function cancelTimer(id) {
        if (useRAF) {
            return root.cancelAnimationFrame(id);
        }
        return clearTimeout(id); // edit
    }

    function leadingEdge(time) {
        // Reset any `maxWait` timer.
        lastInvokeTime = time;
        // Start the timer for the trailing edge.
        timerId = startTimer(timerExpired, wait);
        // Invoke the leading edge.
        return leading ? invokeFunc(time) : result;
    }

    function remainingWait(time) {
        const timeSinceLastCall = time - lastCallTime;
        const timeSinceLastInvoke = time - lastInvokeTime;
        const timeWaiting = wait - timeSinceLastCall;

        return maxing
            ? Math.min(timeWaiting, maxWait - timeSinceLastInvoke)
            : timeWaiting;
    }

    function shouldInvoke(time) {
        const timeSinceLastCall = time - lastCallTime;
        const timeSinceLastInvoke = time - lastInvokeTime;

        // Either this is the first call, activity has stopped and we're at the
        // trailing edge, the system time has gone backwards and we're treating
        // it as the trailing edge, or we've hit the `maxWait` limit.
        return (lastCallTime === undefined || (timeSinceLastCall >= wait) ||
               (timeSinceLastCall < 0) || (maxing && timeSinceLastInvoke >= maxWait));
    }

    function timerExpired() {
        const time = Date.now();
        if (shouldInvoke(time)) {
            return trailingEdge(time);
        }
        // Restart the timer.
        timerId = startTimer(timerExpired, remainingWait(time));
        return timerId; // edit
    }

    function trailingEdge(time) {
        timerId = undefined;

        // Only invoke if we have `lastArgs` which means `func` has been
        // debounced at least once.
        if (trailing && lastArgs) {
            return invokeFunc(time);
        }
        lastArgs = lastThis = undefined;
        return result;
    }

    function cancel() {
        if (timerId !== undefined) {
            cancelTimer(timerId);
        }
        lastInvokeTime = 0;
        lastArgs = lastCallTime = lastThis = timerId = undefined;
    }

    function flush() {
        return isUndefined(timerId) ? result : trailingEdge(Date.now());
    }

    function pending() {
        return !isUndefined(timerId);
    }

    function debounced(...args) {
        const time = Date.now();
        const isInvoking = shouldInvoke(time);

        lastArgs = args;
        lastThis = this;
        lastCallTime = time;

        if(isInvoking) {
            if(isUndefined(timerId)) {
                return leadingEdge(lastCallTime);
            }
            if(maxing) {
                // Handle invocations in a tight loop.
                timerId = startTimer(timerExpired, wait);
                return invokeFunc(lastCallTime);
            }
        }
        if(isUndefined(timerId)) {
            timerId = startTimer(timerExpired, wait);
        }
        return result;
    }

    debounced.cancel = cancel;
    debounced.flush = flush;
    debounced.pending = pending;
    return debounced;
}
// end copied from lodash.js

// Async
/** Wait for a number of milliseconds without blocking the browser's other work. */
async function delay(ms) {
    return await new Promise(res => setTimeout(res, ms));
}

/** The same pause as delay under its earlier name, kept for existing callers. */
async function wait(ms) {
    return await new Promise(res => setTimeout(res, ms));
}

// XF (Events)
/**
 * Create a message bus and a shared state connection. reg handlers receive the full state and may
 * change it; sub handlers receive the announced value. Save the returned listener when it must
 * later be removed.
 */
function XF(args = {}) {
    let data = {};
    let name = args.name || 'db';

    /**
     * Attach the live state object. Top-level assignments through its Proxy, a wrapper that
     * intercepts writes, announce db:<field> changes.
     */
    function create(obj) {
        data = proxify(obj);
    }

    /**
     * Wrap top-level property writes to broadcast the updated state. Editing a nested object alone
     * does not trigger this trap; its top-level property must be assigned again.
     */
    function proxify(obj) {
        let handler = {
            set: (target, key, value) => {
                target[key] = value;
                dispatch(`${name}:${key}`, target);
                return true;
            }
        };
        return new Proxy(obj, handler);
    }

    /**
     * Broadcast an app message through the browser window, packaging its payload in
     * event.detail.data.
     */
    function dispatch(eventType, value) {
        window.dispatchEvent(evt(eventType)(value));
    }

    /**
     * Listen for messages. For db:<field>, pass just that field to the callback; for other
     * messages, pass the full payload. Return the wrapper needed for unsubscribe.
     */
    function sub(eventType, handler, options = {}) {

        function handlerWraper(e) {
            if(isStoreSource(eventType)) {
                handler(e.detail.data[evtProp(eventType)]);
            } else {
                handler(e.detail.data);
            }
        }

        window.addEventListener(
            eventType, handlerWraper, Object.assign({capture: false}, options)
        );

        return handlerWraper;
    }

    /**
     * Register a state-changing handler that receives both the message payload and the shared live
     * state.
     */
    function reg(eventType, handler, options = {}) {

        function handlerWraper(e) {
            return handler(e.detail.data, data);
        }

        window.addEventListener(
            eventType, handlerWraper, Object.assign({capture: false}, options)
        );

        return handlerWraper;
    }

    /**
     * Remove the exact wrapper returned by sub or reg, with matching listener options, so a removed
     * screen no longer reacts.
     */
    function unsub(eventType, handler, options = {}) {
        // console.log(`unsub ${eventType}`, handler); // rmv
        window.removeEventListener(eventType, handler, Object.assign({capture: false}, options));
    }

    function isStoreSource(eventType) {
        return equals(evtSource(eventType), name);
    }

    /**
     * Create the common browser event shape used by dispatch, with the app payload under
     * detail.data.
     */
    function evt(eventType) {
        return function(value) {
            return new CustomEvent(eventType, {detail: {data: value}});
        };
    }

    function evtProp(eventType) {
        return second(eventType.split(':'));
    }

    function evtSource(eventType) {
        return first(eventType.split(':'));
    }

    return Object.freeze({
        create,
        reg,
        sub,
        dispatch,
        unsub
    });
}

const xf = XF();

// format
function hex(n) {
    return '0x' + parseInt(n).toString(16).toUpperCase().padStart(2, '0');
}

function toNumber(value) {
    return +value;
}

function toBool(value) {
    return !!(value);
};

/**
 * Round to a number of decimal places but return a number, not JavaScript toFixed's string.
 * Non-number input uses the specified fallback.
 */
function toFixed(x, points = 2, fallback = 0) {
    if(!isNumber(x)) return fallback;
    const precision = 10**points;
    return Math.round(x * precision) / precision;
}

/**
 * Copy the underlying buffer into a list of unsigned bytes. This reads the entire buffer, not just
 * an offset DataView slice.
 */
function dataviewToArray(dataview) {
    return Array.from(new Uint8Array(dataview.buffer));
}

/**
 * Decode the entire underlying buffer as UTF-8 text; binary measurement packets need numeric
 * decoding instead.
 */
function dataviewToString(dataview) {
    let utf8decoder = new TextDecoder('utf-8');
    return utf8decoder.decode(dataview.buffer);
}

/** Copy a whole raw binary buffer into a list of unsigned bytes. */
function arrayBufferToArray(buffer) {
    return Array.from(new Uint8Array(buffer));
}

/** Turn text into the list of character-code numbers the letters stand for. */
function stringToCharCodes(str) {
    return str.split('').map(c => c.charCodeAt(0));
}

/**
 * Build a byte view from character codes for simple byte-oriented text, not a general UTF-8
 * encoder.
 */
function stringToDataview(str) {
    let charCodes = stringToCharCodes(str);
    let uint8 = new Uint8Array(charCodes);
    let dataview = new DataView(uint8.buffer);

    return dataview;
}

/** Build a minutes:seconds:milliseconds stamp used to prefix console log lines. */
function time() {
    const d = new Date();
    const mm = (d.getMinutes()).toString().padStart(2, '0');
    const ss = (d.getSeconds()).toString().padStart(2, '0');
    const mmmm = (d.getMilliseconds()).toString().padStart(4, '0');
    return `${mm}:${ss}:${mmmm}`;
}

/**
 * Format a local calendar date for display, with a chosen separator and optional year; this is not
 * a storage timestamp.
 */
function formatDate(args = {}) {
    const date = args.date ?? new Date();
    const s = args.separator ?? '/';
    const showYear = args.year ?? true;

    const day    = (date.getDate()).toString().padStart(2, '0');
    const month  = (date.getMonth()+1).toString().padStart(2, '0');
    const year   = date.getFullYear().toString();

    return `${day}${s}${month}${showYear ? s : ''}${showYear ? year : ''}`;
}

// Bits
/**
 * Bit helpers read or set individual yes/no flags inside an integer. Numbering starts at the least
 * significant bit, position 0.
 */
function nthBit(field, bit) {
    return (field >> bit) & 1;
};

function setBit(i, n) {
    return n |= (1 << i);
}

/**
 * Read a group of binary flags from start up to, but not including, end. Device formats pack
 * several small values into one number.
 */
function getBits(start, end, value) {
    return (value >> start) & ((1 << (end - start)) - 1);
}

function nthBitToBool(field, bit) {
    return toBool(nthBit(field, bit));
}

/**
 * Combine bytes into an XOR check value for a message. end is exclusive; a negative end counts back
 * from the end of the view.
 */
function xor(view, start = 0, end = view.byteLength) {
    let cs = 0;
    const length = (end < 0) ? (view.byteLength + end) : end;
    for (let i=start; i < length; i++) {
        cs ^= view.getUint8(i);
    }
    return cs;
}

/**
 * Write a three-byte unsigned value with its least significant byte first (little-endian), a format
 * DataView does not provide directly.
 */
function setUint24LE(dataview, index, value) {
    dataview.setUint8(index,    value        & 0xFF, true); // LSB
    dataview.setUint8(index+1, (value >> 8 ) & 0xFF, true);
    dataview.setUint8(index+2,  value >> 16        , true); // MSB
    return dataview;
}

/** Read a three-byte little-endian unsigned value, reversing the packing performed by setUint24LE. */
function getUint24LE(dataview, index = 0) {
    const LSB = dataview.getUint8(index,   true); // LSB
    const MB  = dataview.getUint8(index+1, true);
    const MSB = dataview.getUint8(index+2, true); // MSB

    return (MSB << 16) + (MB << 8) + LSB;
}

/**
 * Build binary-field conversion helpers from a definitions table. A resolution describes how much
 * one stored integer step represents in real-world units.
 */
function Spec(args = {}) {
    const definitions = expect(args.definitions);

    const applyResolution = curry2((prop, value) => {
        return value / definitions[prop].resolution;
    });

    const removeResolution = curry2((prop, value) => {
        return value * definitions[prop].resolution;
    });

    /**
     * Select the configured default when input is missing, apply the field transform and round down
     * to an integer for a device message.
     */
    function encodeField(prop, input, transform = applyResolution(prop)) {
        const fallback = definitions[prop].default;
        const min      = applyResolution(definitions[prop].min);
        const max      = applyResolution(definitions[prop].max);
        const value    = input ?? fallback;

        return Math.floor(clamp(min, max, transform(value)));
    }

    /** Convert a stored field value back through its resolution or a caller-supplied transform. */
    function decodeField(prop, input, transform = removeResolution) {
        return transform(prop, input);
    }

    return {
        definitions,
        applyResolution,
        removeResolution,
        encodeField,
        decodeField,
    };
}

// print
/**
 * Create console logging helpers with a time prefix. The coffee/HR methods are developer-console
 * jokes, not application features or external actions.
 */
function Print() {
    // A development build logs freely; a production build stays quiet unless the
    // `too-many-watts-debug` local-storage key is set to "true". The key is read once when this
    // factory runs, so enabling it requires a reload and hot device-data paths never touch local
    // storage per message. The former `var process` fallback declared a local that always shadowed
    // the real NODE_ENV, which kept debug logging permanently enabled in production browsers.
    const nodeEnv = typeof process === 'undefined'
        ? 'development'
        : (process?.env?.NODE_ENV ?? 'development');
    let printLog = nodeEnv === 'development';
    if(!printLog) {
        try {
            printLog = window.localStorage.getItem('too-many-watts-debug') === 'true';
        } catch {
            printLog = false;
        }
    }
    let printWarn = true;

    if(printLog) {
        console.log(`:env ${nodeEnv} :print ${printLog}`);
    }

    function log(...args) {
        if(printLog) {
            console.log(`[${time()}]`, ...args);
        }
    }

    function warn(msg) {
        if(printWarn) {
            console.warn(`[${time()}] ${msg}`);
        }
    }

    function callKarenFromHR() {
        console.warn(`calling Karen from HR ...`);
    }

    function makeCoffee() {
        console.warn(`making coffee ...`);
        console.warn(`
      )  (
     (   ) )
      ) ( (
    _______)_
 .-'---------|
( C|=========|
 '-./_/_/_/_/|
   '_________'
    '-------'
`);
    }

    return {
        log,
        warn,
        makeCoffee,
        callKarenFromHR,
    };
}

const print = Print();

export {
    // values
    equals,
    isNull,
    isUndefined,
    isFunction,
    exists,
    existance,
    expect,
    isArray,
    isArrayBuffer,
    isDataView,
    isObject,
    isString,
    isCollection,
    isNumber,
    isAtomic,
    validate,

    // collections
    first,
    second,
    third,
    last,
    empty,
    map,
    traverse,
    getIn,
    set,
    setIn,
    avg,
    mavg,
    max,
    sum,
    rand,
    capitalize,
    clamp,

    // functions
    compose,
    compose2,
    pipe,
    repeat,
    nth,
    curry2,
    once,
    debounce,

    // async
    delay,
    wait,

    // events
    xf,

    // format
    hex,
    toNumber,
    toFixed,
    toBool,
    dataviewToArray,
    dataviewToString,
    arrayBufferToArray,
    stringToCharCodes,
    time,
    formatDate,
    print,
    Print,
    Spec,

    // bits
    nthBit,
    setBit,
    getBits,
    nthBitToBool,
    xor,
    setUint24LE,
    getUint24LE,
};
