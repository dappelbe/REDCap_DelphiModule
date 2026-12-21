'use strict';

// Smoke tests for the jsdom harness (tests/js/helpers/dom.js). They check the
// harness itself, not the module's rendering (that is Phase 0D).

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createEnv } = require('./helpers/dom');

const PAGE = '<!DOCTYPE html><html><head></head><body>'
    + '<form id="form"><table id="questiontable"><tbody></tbody></table></form>'
    + '<div id="footer">REDCap</div>'
    + '</body></html>';

test('jsdom env builds with jQuery 3.7.1 on the window', (t) => {
    const env = createEnv(PAGE, { withModule: false });
    t.after(() => env.close());

    assert.equal(env.$.fn.jquery, '3.7.1');
    assert.equal(env.window.jQuery, env.$);
    assert.equal(env.window.$, env.$);
    assert.equal(env.$('#footer').text(), 'REDCap');
    assert.equal(env.window.location.href, 'http://localhost/redcap/');
    assert.deepEqual(env.errors, []);
});

test('module loads with settings { elements: {} } and runs its start-up without errors', async (t) => {
    const env = createEnv(PAGE, { settings: { elements: {} } });
    t.after(() => env.close());

    assert.equal(env.evaluate('typeof REDCapDelphiClass'), 'function');
    assert.equal(env.evaluate('typeof REDCapDelphi.elements'), 'object');
    // The start-up script waits for document ready, so nothing has run yet.
    assert.equal(env.$('#footer').text(), 'REDCap');

    await env.ready();

    assert.deepEqual(env.errors, []);
    assert.deepEqual(env.console.warn, []);
    // The ready handler ran: addModuleVersion() appended the module version to the footer.
    assert.equal(env.$('#footer').text(), 'REDCap - DelphiModule v2.1.0'); // [@flip 3.0] v2.0 -> v2.1.0
});

test('without settings the start-up script warns and does not throw', async (t) => {
    const env = createEnv(PAGE);
    t.after(() => env.close());

    assert.equal(env.evaluate('typeof REDCapDelphi'), 'undefined');
    assert.equal(env.console.warn.length, 0);

    await env.ready();

    assert.deepEqual(env.console.warn, [['REDCapDelphi or REDCapDelphi.elements object is missing.']]);
    assert.deepEqual(env.errors, []);
    assert.equal(env.$('#footer').text(), 'REDCap');
});

test('settings given as a string are evaluated verbatim, like the hook output', async (t) => {
    const env = createEnv(PAGE, { settings: '{"elements":{}}' });
    t.after(() => env.close());

    assert.equal(env.evaluate('JSON.stringify(window.REDCapDelphi)'), '{"elements":{}}');
    await env.ready();
    assert.deepEqual(env.errors, []);
});

test('fake clock: an async function awaiting a 500 ms timer completes only once time passes 500 ms', async (t) => {
    const env = createEnv(PAGE, { withModule: false });
    t.after(() => env.close());

    // Defined inside the page so it uses the page's (fake) setTimeout, like the module's delay().
    env.evaluate(`
        window.__done = false;
        (async function () {
            await new Promise(resolve => setTimeout(resolve, 500));
            window.__done = true;
        })();
    `);

    await env.clock.flushMicrotasks();
    assert.equal(env.window.__done, false, 'must not complete without time passing');

    await env.clock.tickAsync(499);
    assert.equal(env.window.__done, false, 'must not complete before 500 ms');
    assert.equal(env.clock.now, 499);

    await env.clock.tickAsync(101);
    assert.equal(env.window.__done, true, 'completes once 500 ms have passed');
    assert.equal(env.clock.now, 600);
    assert.equal(env.clock.pending, 0);
});

test('fake clock drives the module delay() promise', async (t) => {
    const env = createEnv(PAGE, { settings: { elements: {} } });
    t.after(() => env.close());

    env.evaluate(`
        window.__delayed = false;
        new REDCapDelphiClass().delay(500).then(() => { window.__delayed = true; });
    `);
    await env.clock.tickAsync(499);
    assert.equal(env.window.__delayed, false);
    await env.clock.tickAsync(1);
    assert.equal(env.window.__delayed, true);
});

test('fake clock: tick() fires due timers in order; runAllAsync() empties the queue', async (t) => {
    const env = createEnv(PAGE, { withModule: false });
    t.after(() => env.close());
    const w = env.window;
    const order = [];

    w.setTimeout(() => order.push('b@20'), 20);
    w.setTimeout(() => order.push('a@10'), 10);
    w.setTimeout(() => order.push('c@20'), 20);
    const cancelled = w.setTimeout(() => order.push('cancelled'), 5);
    w.clearTimeout(cancelled);
    const interval = w.setInterval(() => {
        order.push(`i@${env.clock.now}`);
        if (env.clock.now >= 30) {
            w.clearInterval(interval);
        }
    }, 15);

    env.clock.tick(20);
    assert.deepEqual(order, ['a@10', 'i@15', 'b@20', 'c@20']);

    w.requestAnimationFrame((ts) => order.push(`raf@${ts}`));
    await env.clock.runAllAsync();
    assert.deepEqual(order, ['a@10', 'i@15', 'b@20', 'c@20', 'i@30', 'raf@36']);
    assert.equal(env.clock.pending, 0);
});

test('a throwing timer callback is recorded in env.errors instead of crashing the test', async (t) => {
    const env = createEnv(PAGE, { withModule: false });
    t.after(() => env.close());

    env.evaluate('setTimeout(function () { throw new TypeError("boom"); }, 10);');
    env.clock.tick(10);
    env.evaluate('console.error("logged", 42);');

    assert.equal(env.errors.length, 2);
    assert.equal(env.errors[0].source, 'uncaught');
    assert.equal(env.errors[0].message, 'TypeError: boom');
    assert.deepEqual(env.errors[1], { source: 'console.error', message: 'logged 42' });
});

test('an exception in a jQuery ready handler surfaces as an uncaught error', async (t) => {
    const env = createEnv(PAGE, { withModule: false });
    t.after(() => env.close());

    env.evaluate('$(function () { null.boom; });');
    await env.ready();

    const uncaught = env.errors.filter((e) => e.source === 'uncaught');
    assert.equal(uncaught.length, 1);
    assert.match(uncaught[0].message, /^TypeError: Cannot read properties of null/);
});

test('ECharts stub: getInstanceByDom(el).getOption() is shaped like real ECharts', (t) => {
    const env = createEnv(PAGE, { withModule: false });
    t.after(() => env.close());
    const { document, echarts } = env;

    const el = document.createElement('div');
    document.body.appendChild(el);
    const other = document.createElement('div');

    assert.equal(env.window.echarts, echarts);
    assert.equal(echarts.getInstanceByDom(el), undefined);

    const chart = echarts.init(el);
    assert.equal(chart.getOption(), undefined, 'like ECharts 5, no option before setOption');
    chart.setOption({ title: [{ text: 'a' }], xAxis: { data: ['1'] }, series: [{ data: ['2'] }], color: ['#f00'] });

    const instance = echarts.getInstanceByDom(el);
    assert.equal(instance, chart);
    assert.equal(echarts.init(el), chart, 'init on the same element returns the existing instance');
    assert.equal(echarts.getInstanceByDom(other), undefined);
    assert.deepEqual(echarts.instances, [chart]);
    assert.equal(chart.el, el);
    assert.equal(chart.options.length, 1);

    const option = instance.getOption();
    assert.deepEqual(option.xAxis[0].data, ['1']);
    assert.deepEqual(option.title, [{ text: 'a' }]);
    assert.deepEqual(option.series, [{ data: ['2'] }]);
    assert.deepEqual(option.color, ['#f00']);

    // Later setOption calls merge per top-level key (components by index).
    chart.setOption({ series: [{ name: 's' }], tooltip: {} });
    assert.deepEqual(chart.getOption().series, [{ data: ['2'], name: 's' }]);
    assert.deepEqual(chart.getOption().tooltip, [{}]);
    assert.deepEqual(chart.getOption().xAxis, [{ data: ['1'] }]);
    assert.equal(chart.options.length, 2);
});

test('ECharts stub records options built inside the page (module code path)', (t) => {
    const env = createEnv(PAGE, { withModule: false });
    t.after(() => env.close());

    env.evaluate(`
        var el = document.createElement('div');
        el.id = 'g';
        document.body.appendChild(el);
        echarts.init(el).setOption({ title: [{ text: 'Patient &amp; Carers' }], xAxis: { data: ['1', '2'] },
            yAxis: {}, tooltip: {}, color: ['#123456'], series: [{ type: 'bar', data: '3,4'.split(',') }] });
    `);

    const option = env.echarts.getInstanceByDom(env.document.getElementById('g')).getOption();
    assert.deepStrictEqual(option.title, [{ text: 'Patient &amp; Carers' }]);
    assert.deepStrictEqual(option.xAxis, [{ data: ['1', '2'] }]);
    assert.deepStrictEqual(option.yAxis, [{}]);
    assert.deepStrictEqual(option.series[0].data, ['3', '4']);
    assert.deepStrictEqual(option.color, ['#123456']);
});
