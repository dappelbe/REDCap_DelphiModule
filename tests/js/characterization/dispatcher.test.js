'use strict';

// C-J7 The start-up dispatcher (scripts/REDCapDelphi_jQuery_v2.0.js): for each of
// the 12 display types, an unknown type and a missing type, exactly which
// REDCapDelphiClass methods it calls, in which order, with which arguments.
// The class methods are replaced by recording spies, so nothing is rendered.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { CLASS_METHODS, page, element, moduleEnv, spyOnClass } = require('./fixtures');

const GROUP = [{ name: 'G1', score: '1', colour: '#FF0000' }, { name: 'G2', score: '2', colour: '#00FF00' }];
const SCORES = { prevscore: '3', current_score: '4', highlight_only: true };

const highlight = (key) => ({ method: 'delphi_highlight_td', args: [key, '3', '4', true] });
const results = (...args) => ({ method: 'delphi_display_results', args });
const matrix = (...args) => ({ method: 'delphi_display_results_matrix', args });
const bar = (...args) => ({ method: 'delphi_display_results_bar', args });
const matrixBar = (...args) => ({ method: 'delphi_display_results_matrix_bar', args });

// [type, expected calls for field "f", quirk note or '']
const DISPATCH = [
    ['single', [highlight('f'), results('f', GROUP)], ''],
    ['single-noprev', [results('f', GROUP, false, true)], 'passes an extra 4th argument (true) that the method does not take'],
    ['single-matrix', [highlight('f'), matrix('f', GROUP)], ''],
    ['single-matrix-noprev', [matrix('f', GROUP, false)], ''],
    ['single-matrix-embed', [highlight('f'), matrix('f', GROUP, false, true)], 'showPrev=false although it highlights the previous score'],
    ['single-matrix-noprev-embed', [matrix('f', GROUP, false, true)], ''],
    ['bar', [highlight('f'), bar('f', GROUP)], ''],
    ['bar-noprev', [bar('f', GROUP, false)], ''],
    ['matrix-bar', [highlight('f'), matrixBar('f', GROUP)], ''],
    ['matrix-bar-noprev', [matrixBar('f', GROUP, false)], ''],
    ['matrix-bar-embed', [highlight('f'), matrixBar('f', GROUP, false, true)], 'show_prev=false although it highlights the previous score'],
    ['matrix-bar-noprev-embed', [matrixBar('f', GROUP, false, true)], ''],
    ['pie', [highlight('f'), results('f', GROUP)], 'unknown type falls back to single'],
    [undefined, [highlight('f'), results('f', GROUP)], 'missing type falls back to single'],
];

async function dispatch(t, elements) {
    const env = moduleEnv(page([]), { settings: { elements } });
    t.after(() => env.close());
    const calls = spyOnClass(env, CLASS_METHODS);
    await env.ready();
    return { env, calls: calls() };
}

describe('C-J7 start-up dispatcher', () => {
    for (const [type, expected, quirk] of DISPATCH) {
        const label = type === undefined ? '(no type)' : type;
        it(`${label}: ${expected.map((c) => c.method.replace('delphi_', '')).join(' + ')}${quirk ? ` (${quirk}) [@quirk]` : ''}`, async (t) => {
            const { env, calls } = await dispatch(t, { f: element(type, GROUP, SCORES) });
            const fieldCalls = calls.filter((c) => c.method !== 'addModuleVersion').map(({ method, args }) => ({ method, args }));
            assert.deepStrictEqual(fieldCalls, expected);
            assert.deepStrictEqual(env.errors, []);
            assert.deepStrictEqual(env.console.warn, []);
        });
    }

    it('covers all 12 display types', () => {
        assert.equal(DISPATCH.filter(([type]) => type !== undefined && type !== 'pie').length, 12);
    });

    it('creates one REDCapDelphiClass, calls addModuleVersion() once first, then handles fields in settings order', async (t) => {
        const elements = {
            z_bar: element('bar-noprev', GROUP),
            a_single: element('single-noprev', GROUP),
            m_matrix: element('single-matrix-noprev', GROUP),
        };
        const { calls } = await dispatch(t, elements);
        assert.deepStrictEqual(calls.map((c) => [c.method, c.args[0]]), [
            ['addModuleVersion', undefined],
            ['delphi_display_results_bar', 'z_bar'],
            ['delphi_display_results', 'a_single'],
            ['delphi_display_results_matrix', 'm_matrix'],
        ]);
        assert.deepStrictEqual(calls[0].args, []);
        assert.deepStrictEqual([...new Set(calls.map((c) => c.instance))], [1], 'one instance for everything');
    });

    it('passes prevscore, current_score and highlight_only through unchanged, whatever their values', async (t) => {
        const odd = { prevscore: null, current_score: '', highlight_only: false };
        const { calls } = await dispatch(t, { f: element('single', GROUP, odd) });
        assert.deepStrictEqual(calls[1], { method: 'delphi_highlight_td', args: ['f', null, '', false], instance: 1 });
    });

    it('settings with no fields: addModuleVersion() only', async (t) => {
        const { calls } = await dispatch(t, {});
        assert.deepStrictEqual(calls.map((c) => c.method), ['addModuleVersion']);
    });

    it('does nothing before document ready', (t) => {
        const env = moduleEnv(page([]), { settings: { elements: { f: element('single', GROUP) } } });
        t.after(() => env.close());
        const calls = spyOnClass(env, CLASS_METHODS);
        assert.deepStrictEqual(calls(), []);
    });
});
