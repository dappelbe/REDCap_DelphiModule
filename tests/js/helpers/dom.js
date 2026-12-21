'use strict';

/**
 * jsdom harness for the REDCap Delphi module (dev-only).
 *
 *   const { createEnv } = require('./dom');
 *   const env = createEnv(html, { url, settings, withModule = true, scripts });
 *   await env.ready();
 *   // env = { window, document, $, dom, clock, errors, echarts, console, ... }
 *
 * What it does, in order:
 *   1. Builds `new JSDOM(html, { url, runScripts: 'outside-only', pretendToBeVisual: true })`
 *      (runScripts: 'dangerously' on request, for REDCap's inline onclick handlers).
 *   2. Installs a deterministic fake clock on the window (setTimeout, clearTimeout,
 *      setInterval, clearInterval, requestAnimationFrame, cancelAnimationFrame)
 *      BEFORE anything else runs, so jQuery and the module only ever see fake timers.
 *   3. Installs an ECharts stub on `window.echarts` (see createEchartsStub()).
 *   4. Loads jQuery 3.7.1 (the version REDCap serves) from node_modules.
 *   5. If `settings` is given, defines `window.REDCapDelphi` (as the PHP hook would).
 *   6. If `withModule`, loads the module scripts (Class, then start-up) with their
 *      real absolute filenames, in jsdom's internal VM context.
 *
 * Nothing runs on "ready" until the test calls `await env.ready()`, so spies can be
 * installed after createEnv() and before the start-up dispatcher runs.
 *
 * `env.errors` gets everything a browser would report as an error, plus jsdom's own
 * diagnostics; each entry is `{ source, message, error?, type? }` where `source` is:
 *   'uncaught'      uncaught exception (window "error" event, a throwing timer
 *                   callback, or a module script that throws while loading)
 *   'console.error' a console.error() call
 *   'jsdom'         a jsdom diagnostic (`type` is e.g. 'not-implemented', 'css-parsing')
 *
 * All console calls are also recorded per method in `env.console.{log,info,warn,error,debug,trace}`
 * as arrays of argument lists.
 */

const fs = require('node:fs');
const path = require('node:path');
const util = require('node:util');
const vm = require('node:vm');
const { JSDOM, VirtualConsole } = require('jsdom');

const MODULE_ROOT = path.resolve(__dirname, '..', '..', '..');
const JQUERY_PATH = require.resolve('jquery/dist/jquery.js');
const DEFAULT_MODULE_SCRIPTS = Object.freeze([
    path.join(MODULE_ROOT, 'scripts', 'REDCapDelphi_Class_v2.0.js'),
    path.join(MODULE_ROOT, 'scripts', 'REDCapDelphi_jQuery_v2.0.js'),
]);
const DEFAULT_HTML = '<!DOCTYPE html><html><head></head><body></body></html>';
const CONSOLE_METHODS = ['log', 'info', 'warn', 'error', 'debug', 'trace'];

/* ------------------------------------------------------------------------ */
/* Microtask flushing                                                        */
/* ------------------------------------------------------------------------ */

/**
 * Let every pending microtask (promise continuations, including those created by
 * code in the jsdom VM context, which shares Node's microtask queue) run to
 * completion. A real setImmediate only fires after the microtask queue is
 * drained; two rounds cover continuations that queue further work.
 */
async function flushMicrotasks(rounds = 2) {
    for (let i = 0; i < rounds; i++) {
        await new Promise((resolve) => setImmediate(resolve));
    }
}

/* ------------------------------------------------------------------------ */
/* Fake clock                                                                */
/* ------------------------------------------------------------------------ */

/**
 * Replace the window's timer functions with a deterministic queue.
 *
 * Timers fire in order of due time, then of scheduling order. Time only moves
 * when the test calls tick()/tickAsync()/runAll()/runAllAsync(). Callbacks run
 * with `this === window`; a callback that throws is passed to `onError` (the
 * harness reports it like a browser would) and never escapes into the test.
 *
 * @param {Window} window
 * @param {{ onError?: (err: unknown) => void, loopLimit?: number }} [opts]
 */
function installFakeClock(window, { onError, loopLimit = 10000 } = {}) {
    let now = 0;
    let nextId = 1;
    let seq = 0;
    const timers = new Map();

    function toCallback(handler) {
        if (typeof handler === 'function') {
            return handler;
        }
        // Browsers accept a string of code; evaluate it in the page.
        const code = String(handler);
        return () => window.eval(code);
    }

    function schedule(handler, delay, args, repeat, isFrame) {
        const id = nextId++;
        const ms = Math.max(0, Number(delay) || 0);
        timers.set(id, {
            id,
            callback: toCallback(handler),
            args,
            time: now + ms,
            seq: seq++,
            // Intervals of 0 would never let time advance; browsers clamp them too.
            interval: repeat ? Math.max(1, ms) : null,
            isFrame,
        });
        return id;
    }

    function cancel(id) {
        timers.delete(Number(id));
    }

    function nextTimer(limit) {
        let best = null;
        for (const t of timers.values()) {
            if (limit !== undefined && t.time > limit) {
                continue;
            }
            if (best === null || t.time < best.time || (t.time === best.time && t.seq < best.seq)) {
                best = t;
            }
        }
        return best;
    }

    function fire(t) {
        if (t.interval !== null) {
            t.time += t.interval;
            t.seq = seq++;
        } else {
            timers.delete(t.id);
        }
        try {
            if (t.isFrame) {
                t.callback.call(window, now);
            } else {
                t.callback.apply(window, t.args);
            }
        } catch (err) {
            if (onError) {
                onError(err);
            } else {
                throw err;
            }
        }
    }

    function guard(count, what) {
        if (count > loopLimit) {
            throw new Error(`fake clock: ${what} ran more than ${loopLimit} timers; is an interval or timer loop never ending?`);
        }
    }

    const clock = {
        /** Current fake time in ms (starts at 0). */
        get now() {
            return now;
        },
        /** Number of pending timers and animation frames. */
        get pending() {
            return timers.size;
        },
        /** Advance time by `ms`, firing due timers synchronously (no microtasks between them). */
        tick(ms = 0) {
            const target = now + Math.max(0, Number(ms) || 0);
            let count = 0;
            for (let t = nextTimer(target); t !== null; t = nextTimer(target)) {
                guard(++count, 'tick()');
                now = t.time;
                fire(t);
            }
            now = target;
            return now;
        },
        /**
         * Advance time by `ms`, firing due timers in order and letting all pending
         * microtasks run before the first timer and after each one, so `async`
         * code awaiting a timer-resolved promise (e.g. the module's `delay(ms)`)
         * resumes at the right fake time.
         */
        async tickAsync(ms = 0) {
            const target = now + Math.max(0, Number(ms) || 0);
            let count = 0;
            for (;;) {
                await flushMicrotasks();
                const t = nextTimer(target);
                if (t === null) {
                    break;
                }
                guard(++count, 'tickAsync()');
                now = t.time;
                fire(t);
            }
            now = target;
            return now;
        },
        /** Fire every pending timer (advancing time to each), synchronously, until none are left. */
        runAll() {
            let count = 0;
            for (let t = nextTimer(); t !== null; t = nextTimer()) {
                guard(++count, 'runAll()');
                now = Math.max(now, t.time);
                fire(t);
            }
            return now;
        },
        /** Like runAll(), but flushes microtasks before the first timer and after each one. */
        async runAllAsync() {
            let count = 0;
            for (;;) {
                await flushMicrotasks();
                const t = nextTimer();
                if (t === null) {
                    break;
                }
                guard(++count, 'runAllAsync()');
                now = Math.max(now, t.time);
                fire(t);
            }
            return now;
        },
        /** Drop every pending timer without running it. */
        reset() {
            timers.clear();
        },
        flushMicrotasks,
    };

    window.setTimeout = (handler, delay, ...args) => schedule(handler, delay, args, false, false);
    window.setInterval = (handler, delay, ...args) => schedule(handler, delay, args, true, false);
    window.clearTimeout = cancel;
    window.clearInterval = cancel;
    window.requestAnimationFrame = (callback) => schedule(callback, 16, [], false, true);
    window.cancelAnimationFrame = cancel;

    return clock;
}

/* ------------------------------------------------------------------------ */
/* ECharts stub                                                              */
/* ------------------------------------------------------------------------ */

// Top-level option keys that real ECharts treats as components; getOption()
// always returns these as arrays.
const ECHARTS_COMPONENTS = new Set([
    'title', 'legend', 'grid', 'xAxis', 'yAxis', 'polar', 'radiusAxis', 'angleAxis',
    'radar', 'dataZoom', 'visualMap', 'tooltip', 'axisPointer', 'toolbox', 'brush',
    'geo', 'parallel', 'parallelAxis', 'singleAxis', 'timeline', 'graphic', 'calendar',
    'dataset', 'aria', 'series', 'matrix', 'thumbnail',
]);

function isPlainObject(value) {
    return value !== null && typeof value === 'object' && Object.prototype.toString.call(value) === '[object Object]';
}

/**
 * Deep copy arrays and plain objects into this (Node) realm, so tests can use
 * assert.deepStrictEqual on getOption() results even though the module built
 * the option objects inside the jsdom VM context. Functions, DOM nodes and other
 * values are kept by reference.
 */
function cloneOption(value) {
    if (Array.isArray(value)) {
        // Not value.map(): that would create the copy in the source array's realm.
        return Array.from(value, cloneOption);
    }
    if (isPlainObject(value)) {
        const out = {};
        for (const key of Object.keys(value)) {
            out[key] = cloneOption(value[key]);
        }
        return out;
    }
    return value;
}

function normaliseOption(option) {
    const out = {};
    for (const key of Object.keys(option || {})) {
        const value = cloneOption(option[key]);
        if (value === undefined) {
            continue;
        }
        if ((ECHARTS_COMPONENTS.has(key) || key === 'color') && !Array.isArray(value)) {
            out[key] = value === null ? [] : [value];
        } else {
            out[key] = value;
        }
    }
    return out;
}

/**
 * Merge a normalised option into the accumulated one the way ECharts' default
 * ("normal") merge does for the shapes the module uses: per top-level key,
 * components are merged by index (each component object shallow-merged),
 * every other key is replaced.
 */
function mergeOption(merged, option) {
    for (const key of Object.keys(option)) {
        const value = option[key];
        if (ECHARTS_COMPONENTS.has(key) && Array.isArray(merged[key])) {
            const target = merged[key];
            value.forEach((component, i) => {
                target[i] = isPlainObject(target[i]) && isPlainObject(component)
                    ? { ...target[i], ...component }
                    : component;
            });
        } else {
            merged[key] = value;
        }
    }
    return merged;
}

/**
 * A stand-in for the bits of the ECharts API the module (and signature.js) use.
 *
 *   echarts.init(el)            -> instance (the existing one if `el` already has one,
 *                                  like real ECharts); throws on a missing element
 *   instance.setOption(o[, notMerge | { notMerge }])
 *                               -> records `o` (by reference) in instance.options
 *   instance.getOption()        -> merged, normalised copy shaped like real ECharts:
 *                                  components (title, xAxis, yAxis, series, tooltip, ...)
 *                                  and `color` are arrays; undefined before any setOption,
 *                                  as in ECharts 5
 *   echarts.getInstanceByDom(el)-> instance or undefined
 *   echarts.instances           -> every instance, in init order
 */
function createEchartsStub() {
    const byElement = new Map();
    const instances = [];

    function createInstance(el) {
        let merged = null;
        let disposed = false;
        const instance = {
            el,
            options: [],
            setOption(option, notMerge) {
                const replace = notMerge === true || (isPlainObject(notMerge) && notMerge.notMerge === true);
                this.options.push(option);
                merged = mergeOption(replace || merged === null ? {} : merged, normaliseOption(option));
            },
            getOption() {
                return merged === null ? undefined : cloneOption(merged);
            },
            getDom() {
                return el;
            },
            resize() {},
            on() {},
            off() {},
            showLoading() {},
            hideLoading() {},
            clear() {
                merged = null;
            },
            isDisposed() {
                return disposed;
            },
            dispose() {
                disposed = true;
                byElement.delete(el);
            },
        };
        return instance;
    }

    const echarts = {
        instances,
        init(el) {
            if (!el || typeof el !== 'object') {
                throw new Error('Initialize failed: invalid dom.');
            }
            const existing = byElement.get(el);
            if (existing) {
                return existing;
            }
            const instance = createInstance(el);
            byElement.set(el, instance);
            instances.push(instance);
            return instance;
        },
        getInstanceByDom(el) {
            return byElement.get(el);
        },
        dispose(target) {
            const instance = byElement.get(target) || (instances.includes(target) ? target : undefined);
            if (instance) {
                instance.dispose();
            }
        },
        registerTheme() {},
        connect() {},
    };
    return echarts;
}

/* ------------------------------------------------------------------------ */
/* Environment                                                               */
/* ------------------------------------------------------------------------ */

function describe(err) {
    if (err && typeof err === 'object' && typeof err.message === 'string') {
        return err.name ? `${err.name}: ${err.message}` : err.message;
    }
    return String(err);
}

/**
 * Build a jsdom page with jQuery, a fake clock, the ECharts stub and (optionally)
 * the module scripts.
 *
 * @param {string} [html] full HTML document (a minimal empty page by default)
 * @param {object} [options]
 * @param {string} [options.url='http://localhost/redcap/']
 * @param {object|string} [options.settings] value for `window.REDCapDelphi`. An object
 *        is copied into the page's realm via JSON (exactly what the PHP hook emits);
 *        a string is evaluated verbatim as `REDCapDelphi = <string>;`, so raw hook
 *        output can be replayed. Omit to leave `REDCapDelphi` undefined.
 * @param {boolean} [options.withModule=true] load the module scripts
 * @param {Array<string|{filename: string, code: string}>} [options.scripts] module
 *        scripts to load instead of the default v2.0 Class + start-up scripts
 * @param {boolean} [options.forwardConsole=false] also print page console output
 * @param {'outside-only'|'dangerously'} [options.runScripts='outside-only'] jsdom's
 *        runScripts. 'dangerously' also compiles inline event-handler attributes such
 *        as REDCap's radio onclick="document.forms['form'].FIELD.value=this.value;"
 *        (the page markup the tests use has no <script> elements).
 */
function createEnv(html = DEFAULT_HTML, options = {}) {
    const {
        url = 'http://localhost/redcap/',
        settings,
        withModule = true,
        scripts,
        forwardConsole = false,
        runScripts = 'outside-only',
    } = options;

    const errors = [];
    const reported = new Set();
    const consoleCalls = Object.fromEntries(CONSOLE_METHODS.map((m) => [m, []]));

    const virtualConsole = new VirtualConsole();
    for (const method of CONSOLE_METHODS) {
        virtualConsole.on(method, (...args) => {
            consoleCalls[method].push(args);
            if (method === 'error') {
                errors.push({ source: 'console.error', message: util.format(...args) });
            }
            if (forwardConsole) {
                console[method](...args);
            }
        });
    }
    virtualConsole.on('jsdomError', (e) => {
        // Uncaught exceptions are already recorded by the window "error" listener.
        if (e.type === 'unhandled-exception' && reported.has(e.cause)) {
            return;
        }
        errors.push({
            source: e.type === 'unhandled-exception' ? 'uncaught' : 'jsdom',
            type: e.type,
            message: e.message,
            error: e.cause === undefined ? e : e.cause,
        });
        if (forwardConsole) {
            console.error(e.message);
        }
    });

    const dom = new JSDOM(html, {
        url,
        runScripts,
        pretendToBeVisual: true,
        virtualConsole,
    });
    const { window } = dom;
    const context = dom.getInternalVMContext();

    window.addEventListener('error', (event) => {
        const error = event.error;
        reported.add(error);
        errors.push({
            source: 'uncaught',
            message: error === undefined ? event.message : describe(error),
            error,
            filename: event.filename,
            lineno: event.lineno,
        });
    });

    // Report like a browser: dispatch an "error" event on the window.
    const reportError = (err) => window.reportError(err);

    const clock = installFakeClock(window, { onError: reportError });
    const echarts = createEchartsStub();
    window.echarts = echarts;

    function evaluate(code, filename = 'evaluate.js') {
        return new vm.Script(code, { filename }).runInContext(context);
    }

    /** Load a script like a classic <script> tag: errors are reported, not thrown. */
    function loadScript(spec) {
        const { filename, code } = typeof spec === 'string'
            ? { filename: spec, code: fs.readFileSync(spec, 'utf8') }
            : spec;
        try {
            evaluate(code, filename);
            return true;
        } catch (err) {
            reportError(err);
            return false;
        }
    }

    // jQuery is part of the harness, not of the code under test: fail loudly.
    evaluate(fs.readFileSync(JQUERY_PATH, 'utf8'), JQUERY_PATH);
    if (typeof window.jQuery !== 'function') {
        throw new Error(`dom.js: jQuery did not attach to the window (${JQUERY_PATH})`);
    }

    if (typeof settings === 'string') {
        loadScript({ filename: 'REDCapDelphi-settings.js', code: `REDCapDelphi = ${settings};` });
    } else if (settings !== undefined) {
        window.REDCapDelphi = window.JSON.parse(JSON.stringify(settings));
    }

    if (withModule) {
        for (const spec of scripts || DEFAULT_MODULE_SCRIPTS) {
            loadScript(spec);
        }
    }

    const env = {
        window,
        document: window.document,
        $: window.jQuery,
        dom,
        clock,
        errors,
        echarts,
        console: consoleCalls,
        evaluate,
        loadScript,
        /**
         * Run jQuery's document-ready handlers (the module start-up script) without
         * advancing fake time. jQuery schedules them with window.setTimeout(0)
         * because the document is already parsed; if the document were still
         * loading, wait for the real DOMContentLoaded first.
         */
        async ready() {
            await clock.tickAsync(0);
            if (!window.jQuery.isReady && window.document.readyState === 'loading') {
                await new Promise((resolve) => {
                    window.document.addEventListener('DOMContentLoaded', resolve, { once: true });
                });
                await clock.tickAsync(0);
            }
            return env;
        },
        close() {
            clock.reset();
            window.close();
        },
    };
    return env;
}

/* ------------------------------------------------------------------------ */
/* Browser behaviour jsdom lacks                                             */
/* ------------------------------------------------------------------------ */

/**
 * Give each <form> on the page the named access browsers have and jsdom lacks:
 * `document.forms['form'].FIELD` is the form control named FIELD (HTML: the form
 * element's supported property names; with several controls of one name, a
 * RadioNodeList). REDCap's radio onclick handlers rely on it. Each getter looks the
 * name up when it is read, so controls moved later (field embedding) still resolve.
 *
 * @param {Window} window
 */
function enableFormNamedAccess(window) {
    for (const form of Array.from(window.document.forms)) {
        const names = new Set(Array.from(form.elements, (el) => el.name).filter(Boolean));
        for (const name of names) {
            if (!(name in form)) {
                Object.defineProperty(form, name, {
                    configurable: true,
                    get: () => form.elements.namedItem(name),
                });
            }
        }
    }
}

module.exports = {
    createEnv,
    enableFormNamedAccess,
    installFakeClock,
    createEchartsStub,
    flushMicrotasks,
    MODULE_ROOT,
    JQUERY_PATH,
    DEFAULT_MODULE_SCRIPTS,
};
