'use strict';

// C-J12 Chart titles show the group name exactly as the settings carry it: ECharts
// draws text on a canvas and never decodes HTML entities. v2.0's PHP HTML-escapes
// the name, so `Patient & Carers` is drawn as "Patient &amp; Carers" (finding F5).
// Tables decode entities (they are built from HTML strings), so they show "&".
// The example project has no "&" in a chart title, so this is unit-only.
// Phase 1A flipped SETTINGS_ENCODING to 'raw-v2.1': the [@flip 1A] tests now expect
// "Patient & Carers" (v2.0: "Patient &amp; Carers").

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { CODES_1_TO_9_0, radioField, matrixHeader, matrixField, page, classEnv, call, sig } = require('./fixtures');
const { encodeSettingsString } = require('../helpers/oracle');

const RAW_NAME = 'Patient & Carers';
const NAME = encodeSettingsString(RAW_NAME);

const RENDERS = [
    ['bar', 'delphi_display_results_bar', () => [radioField('f', { codes: CODES_1_TO_9_0 })]],
    ['matrix-bar', 'delphi_display_results_matrix_bar', () => [matrixHeader('grp'), matrixField('f', 'grp')]],
];

function render(t, method, rows, name = NAME) {
    const env = classEnv(page(rows));
    t.after(() => env.close());
    call(env, method, 'f', [{ name, score: '1,2,3', colour: '#FF0000' }]);
    return env;
}

describe('C-J12 chart titles show the settings string verbatim', () => {
    for (const [label, method, rows] of RENDERS) {
        it(`${label}: title and series name are the settings string, not decoded`, (t) => {
            const env = render(t, method, rows());
            const option = env.echarts.instances[0].options[0];
            assert.equal(option.title[0].text, NAME);
            assert.equal(option.series[0].name, NAME);
            assert.deepStrictEqual(sig(env, 'f').charts.map((c) => c.title), [NAME]);
        });

        it(`${label}: markup-like names are drawn as their characters, never parsed`, (t) => {
            const odd = '<b>x</b> &amp; "y"';
            const env = render(t, method, rows(), odd);
            assert.equal(env.echarts.instances[0].options[0].title[0].text, odd);
            const bold = Array.from(env.document.querySelectorAll('#questiontable b'), (b) => b.textContent);
            assert.ok(bold.every((text) => text === 'Your rating'), `no <b> made from the name (found ${JSON.stringify(bold)})`);
        });

        it(`${label}: "Patient & Carers" is drawn as "Patient & Carers" with 2.1 raw settings (v2.0: "Patient &amp; Carers") [@flip 1A]`, (t) => {
            const env = render(t, method, rows());
            assert.deepStrictEqual(sig(env, 'f').charts.map((c) => c.title), ['Patient & Carers']);
        });
    }

    it('contrast: the single table shows the same settings string decoded, "Patient & Carers"', (t) => {
        const env = classEnv(page([radioField('s')]));
        t.after(() => env.close());
        call(env, 'delphi_display_results', 's', [{ name: NAME, score: '1', colour: '#FF0000' }]);
        assert.equal(sig(env, 's').table[1][0].text, RAW_NAME);
    });
});
