'use strict';

// C-J10 delay(), clearGreenHighlight() and the click handlers: REDCap marks
// answered rows with td.greenhighlight; the module removes that class from
// form#form #questiontable 500 ms after drawing, and at once when a .nogreen table
// or a .smalllink is clicked (handlers bound by delphi_display_results() only).

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { CODES_1_TO_9_0, radioField, matrixHeader, matrixField, page, element, classEnv, moduleEnv, call } = require('./fixtures');

const GROUPS = [{ name: 'G', score: '1', colour: '#FF0000' }];
const OUTSIDE = '<table id="outside"><tbody><tr><td class="greenhighlight">outside the form</td></tr></tbody></table>';

function markGreen(env) {
    for (const td of env.document.querySelectorAll('#questiontable td.labelrc, #questiontable td.labelmatrix')) {
        td.classList.add('greenhighlight');
    }
    // Not a td: the module's selector only matches td elements.
    const row = env.document.querySelector('#questiontable tr');
    if (row) {
        row.classList.add('greenhighlight');
    }
}

const greenTds = (env) => env.document.querySelectorAll('form#form #questiontable td.greenhighlight').length;

function setup(t, rows) {
    const env = classEnv(page(rows, { after: OUTSIDE }));
    t.after(() => env.close());
    markGreen(env);
    return env;
}

const singleRows = () => [radioField('s'), radioField('s2')];
const matrixRows = () => [matrixHeader('grp'), matrixField('m', 'grp')];
const barRows = () => [radioField('b', { codes: CODES_1_TO_9_0 })];

describe('C-J10 green-highlight removal', () => {
    it('delay(ms) resolves on the page timer after exactly ms', async (t) => {
        const env = setup(t, []);
        env.evaluate('window.__done = false; new REDCapDelphiClass().delay(250).then(function () { window.__done = true; });');
        await env.clock.tickAsync(249);
        assert.equal(env.window.__done, false);
        await env.clock.tickAsync(1);
        assert.equal(env.window.__done, true);
    });

    it('clearGreenHighlight(): after 500 ms, removes the class from tds in form#form #questiontable only', async (t) => {
        const env = setup(t, singleRows());
        assert.equal(greenTds(env), 2);
        call(env, 'clearGreenHighlight');
        await env.clock.tickAsync(499);
        assert.equal(greenTds(env), 2, 'still there at 499 ms');
        await env.clock.tickAsync(1);
        assert.equal(greenTds(env), 0, 'gone at 500 ms');
        assert.equal(env.document.querySelector('#outside td').className, 'greenhighlight', 'outside the form: kept');
        assert.equal(env.document.querySelector('#questiontable tr').className.includes('greenhighlight'), true, 'not a td: kept');
    });

    const renders = [
        ['delphi_display_results', singleRows, ['s', GROUPS]],
        ['delphi_display_results_matrix', matrixRows, ['m', GROUPS]],
        ['delphi_display_results_bar', barRows, ['b', [{ name: 'G', score: '1,2', colour: '#FF0000' }]]],
        ['delphi_display_results_matrix_bar', matrixRows, ['m', [{ name: 'G', score: '1,2', colour: '#FF0000' }]]],
    ];
    for (const [method, rows, args] of renders) {
        it(`${method}() schedules the 500 ms removal`, async (t) => {
            const env = setup(t, rows());
            const before = greenTds(env);
            assert.ok(before > 0);
            call(env, method, ...args);
            await env.clock.tickAsync(499);
            assert.equal(greenTds(env), before);
            await env.clock.tickAsync(1);
            assert.equal(greenTds(env), 0);
        });
    }

    for (const target of ['table.nogreen', '.smalllink']) {
        it(`after a single table is drawn, a click on ${target} removes the class at once`, async (t) => {
            const env = setup(t, singleRows());
            call(env, 'delphi_display_results', 's', GROUPS);
            env.document.querySelector(target).click();
            assert.equal(greenTds(env), 0);
        });
    }

    it('the click handlers are bound to every .smalllink on the page, including other fields\' reset links', (t) => {
        const env = setup(t, singleRows());
        call(env, 'delphi_display_results', 's', GROUPS);
        env.document.querySelector('#s2-tr .smalllink').click();
        assert.equal(greenTds(env), 0);
    });

    it('the other render functions bind no click handler: a .smalllink click changes nothing', (t) => {
        const env = setup(t, matrixRows());
        const before = greenTds(env);
        call(env, 'delphi_display_results_matrix', 'm', GROUPS);
        env.document.querySelector('.smalllink').click();
        assert.equal(greenTds(env), before);
        assert.ok(before > 0);
    });

    it('through the start-up script: removed 500 ms after document ready', async (t) => {
        const env = moduleEnv(page(singleRows()), { settings: { elements: { s: element('single', GROUPS) } } });
        t.after(() => env.close());
        markGreen(env);
        await env.ready();
        assert.equal(greenTds(env), 2);
        await env.clock.tickAsync(500);
        assert.equal(greenTds(env), 0);
    });
});
