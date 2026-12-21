'use strict';

// C-J11 A configured field that is not on the page. In v2.0, for the two single-matrix
// embed types, delphi_display_results_matrix() called
// document.querySelector('input[name="<field>"]').closest('td') on null: a TypeError
// that aborted the dispatcher's $.each loop, so every later field was left undrawn
// (finding F1, seen live on the default_matrix_display survey, page 1).
// Phase 1A added a null guard. The [@flip 1A] tests here changed with it: old (v2.0)
// TypeError at Class_v2.0.js:135 and later fields not drawn -> new: no error, and
// the later fields are drawn.
// Every other type tolerates a missing field: those tests must stay as they are.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
    CLASS_METHODS, CODES_1_TO_9_0, radioField, matrixHeader, matrixField, page, element, moduleEnv, spyOnClass, sig,
} = require('./fixtures');
const { loadOracle, replay, delphiFooterPart } = require('../helpers/oracle');

const GROUPS = [{ name: 'G', score: '1', colour: '#FF0000' }];
const BAR_GROUPS = [{ name: 'G', score: '1,2', colour: '#FF0000' }];
const NULL_CLOSEST = "Cannot read properties of null (reading 'closest')";

function rows() {
    return [
        matrixHeader('grp'),
        matrixField('before', 'grp'),
        radioField('after_single'),
        radioField('after_bar', { codes: CODES_1_TO_9_0 }),
    ];
}

function elementsWithMissing(type) {
    return {
        before: element('single-matrix', GROUPS, { prevscore: '2' }),
        missing: element(type, type.includes('bar') ? BAR_GROUPS : GROUPS),
        after_single: element('single', GROUPS, { prevscore: '2' }),
        after_bar: element('bar', BAR_GROUPS),
    };
}

async function run(t, type) {
    const env = moduleEnv(page(rows()), { settings: { elements: elementsWithMissing(type) } });
    t.after(() => env.close());
    const calls = spyOnClass(env, CLASS_METHODS, { callThrough: true });
    await env.ready();
    await env.clock.tickAsync(1200);
    return { env, calls: calls() };
}

describe('C-J11 configured field missing from the page', () => {
    for (const type of ['single-matrix-noprev-embed', 'single-matrix-embed']) {
        it(`${type}: no error, and the fields after it are drawn (v2.0: TypeError at Class_v2.0.js:135, later fields not drawn) [@flip 1A]`, async (t) => {
            const { env, calls } = await run(t, type);

            assert.deepStrictEqual(env.errors, [], `no uncaught error (v2.0: TypeError: ${NULL_CLOSEST})`);
            assert.deepStrictEqual(env.console.warn, [], 'no jQuery.Deferred exception warning (v2.0 had one)');

            // The loop no longer stops inside the missing field's call: it runs to the end.
            const handled = calls.map((c) => [c.method, c.args[0]]).filter(([m]) => m !== 'clearGreenHighlight' && m !== 'delay');
            const expectedMissing = type === 'single-matrix-embed'
                ? [['delphi_highlight_td', 'missing'], ['delphi_display_results_matrix', 'missing']]
                : [['delphi_display_results_matrix', 'missing']];
            assert.deepStrictEqual(handled, [
                ['addModuleVersion', undefined],
                ['delphi_highlight_td', 'before'],
                ['delphi_display_results_matrix', 'before'],
                ...expectedMissing,
                ['delphi_highlight_td', 'after_single'],
                ['delphi_display_results', 'after_single'],
                ['delphi_highlight_td', 'after_bar'],
                ['delphi_display_results_bar', 'after_bar'],
            ]);

            const spacers = Array.from(env.document.querySelectorAll('td.choicematrix')).filter((td) => !td.querySelector('input'));
            assert.equal(spacers.length, 0, 'the missing field leaves no spacer td behind');
            assert.equal(sig(env, 'before').groupRows.length, 1, 'the field before it was drawn');
            assert.equal(sig(env, 'after_single').table.length, 5, 'single after it: drawn');
            assert.deepStrictEqual(sig(env, 'after_single').highlighted, ['2'], 'single after it: highlighted');
            assert.equal(sig(env, 'after_bar').charts.length, 1, 'bar after it: drawn');
            assert.match(env.document.getElementById('south').textContent, /DelphiModule v2\.1\.0$/, 'the footer version was added first');
        });
    }

    const tolerant = ['single', 'single-noprev', 'single-matrix', 'single-matrix-noprev', 'bar', 'bar-noprev',
        'matrix-bar', 'matrix-bar-noprev', 'matrix-bar-embed', 'matrix-bar-noprev-embed'];
    for (const type of tolerant) {
        it(`${type}: no error, and the fields after it are drawn`, async (t) => {
            const { env } = await run(t, type);
            assert.deepStrictEqual(env.errors, []);
            assert.deepStrictEqual(env.console.warn, []);
            assert.equal(sig(env, 'before').groupRows.length, 1);
            assert.equal(sig(env, 'after_single').table.length, 5);
            assert.deepStrictEqual(sig(env, 'after_single').highlighted, ['2']);
            assert.equal(sig(env, 'after_bar').charts.length, 1);
        });
    }

    it('oracle: survey-default_matrix_display r1 (matrix_single_05 is not on page 1) replays without the F1 error (v2.0: TypeError at Class_v2.0.js:135, as captured live) [@flip 1A]', async () => {
        const oracle = loadOracle('17.3.37', 'survey-default_matrix_display-r1');
        assert.equal(oracle.errors[0].message, NULL_CLOSEST, 'live v2.0 recorded F1 on this page');
        const out = await replay(oracle);
        assert.deepStrictEqual(out.errors, []);
        assert.deepStrictEqual(out.consoleWarnings, []);
        const f = out.signatures.fields;
        assert.equal(oracle.settings.elements.matrix_single_05.type, 'single-matrix-noprev-embed');
        assert.equal(f.matrix_single_05.present, false);
        assert.equal(f.matrix_single_01.groupRows.length, 4, 'drawn, as in v2.0');
        assert.equal(f.matrix_single_02.groupRows.length, 4, 'drawn, as in v2.0');
        assert.equal(delphiFooterPart(out.footerText), '- DelphiModule v2.1.0'); // [@flip 3.0]
    });
});
