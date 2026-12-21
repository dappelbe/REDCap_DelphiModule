'use strict';

// C-J11 A configured field that is not on the page. For the two single-matrix embed
// types, delphi_display_results_matrix() calls
// document.querySelector('input[name="<field>"]').closest('td') on null: a TypeError
// that aborts the dispatcher's $.each loop, so every later field is left undrawn
// (finding F1, seen live on the default_matrix_display survey, page 1).
// Phase 1A adds a null guard: the [@flip 1A] tests here change then.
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
        it(`${type}: TypeError at Class_v2.0.js:135, later fields not drawn [@flip 1A]`, async (t) => {
            const { env, calls } = await run(t, type);

            const uncaught = env.errors.filter((e) => e.source === 'uncaught');
            assert.equal(uncaught.length, 1);
            assert.equal(uncaught[0].error.name, 'TypeError');
            assert.equal(uncaught[0].error.message, NULL_CLOSEST);
            assert.match(uncaught[0].error.stack, /REDCapDelphi_Class_v2\.0\.js:135:17/);
            assert.equal(env.console.warn.length, 1, 'jQuery reports the ready-handler exception as a warning too');
            assert.equal(env.console.warn[0][0], `jQuery.Deferred exception: ${NULL_CLOSEST}`);

            // The loop stopped inside the missing field's call.
            const handled = calls.map((c) => [c.method, c.args[0]]).filter(([m]) => m !== 'clearGreenHighlight' && m !== 'delay');
            const expectedMissing = type === 'single-matrix-embed'
                ? [['delphi_highlight_td', 'missing'], ['delphi_display_results_matrix', 'missing']]
                : [['delphi_display_results_matrix', 'missing']];
            assert.deepStrictEqual(handled, [
                ['addModuleVersion', undefined],
                ['delphi_highlight_td', 'before'],
                ['delphi_display_results_matrix', 'before'],
                ...expectedMissing,
            ]);

            assert.equal(sig(env, 'before').groupRows.length, 1, 'the field before it was drawn');
            assert.deepStrictEqual(sig(env, 'after_single').table, [], 'single after it: not drawn');
            assert.deepStrictEqual(sig(env, 'after_single').highlighted, [], 'single after it: not highlighted');
            assert.deepStrictEqual(sig(env, 'after_bar').charts, [], 'bar after it: not drawn');
            assert.match(env.document.getElementById('south').textContent, /DelphiModule v2\.0$/, 'the footer version was added first');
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

    it('oracle: survey-default_matrix_display r1 replays F1 like live REDCap (matrix_single_05 is not on page 1) [@flip 1A]', async () => {
        const oracle = loadOracle('17.3.37', 'survey-default_matrix_display-r1');
        const out = await replay(oracle);
        assert.deepStrictEqual(out.errors, [{ name: 'TypeError', message: NULL_CLOSEST, at: 'REDCapDelphi_Class_v2.0.js:135:17' }]);
        const f = out.signatures.fields;
        assert.equal(oracle.settings.elements.matrix_single_05.type, 'single-matrix-noprev-embed');
        assert.equal(f.matrix_single_05.present, false);
        assert.equal(f.matrix_single_01.groupRows.length, 4, 'drawn before the error');
        assert.equal(f.matrix_single_02.groupRows.length, 4, 'drawn before the error');
        assert.equal(delphiFooterPart(out.footerText), '- DelphiModule v2.0');
    });
});
