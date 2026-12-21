'use strict';

// C-J5 delphi_display_results_bar(elmt, groups, showPrev = true): `bar` and
// `bar-noprev`, one ECharts bar chart per group under a horizontal radio field.
// Live equivalent: the matrix_single_display pages in C-J1.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { CODES_1_TO_9_0, INSTRUCTION, radioField, page, classEnv, call, sig, plain } = require('./fixtures');

const GROUPS = [
    { name: 'Blah', score: '9,8,7,6,5,4,3,2,1', colour: '#0000FF' },
    { name: 'Oops', score: '1,2,3,4,5,4,3,2,1', colour: '#0FF0FF' },
];

function setup(t, fieldOptions = {}) {
    const env = classEnv(page([radioField('b', { codes: CODES_1_TO_9_0, label: 'Bar display', ...fieldOptions })]));
    t.after(() => env.close());
    return env;
}

/** The option object the module passed to setOption(), as plain JSON. */
function expectedOption({ name, score, colour }) {
    return {
        title: [{ left: 'center', text: name }],
        tooltip: {},
        xAxis: { data: CODES_1_TO_9_0.slice() },
        yAxis: {},
        color: [colour],
        series: [{ name, type: 'bar', data: score.split(',') }],
    };
}

describe('C-J5 delphi_display_results_bar() (bar types)', () => {
    it('one chart per group: setOption() once each with title, radio values on x, score.split(",") as data, colour', (t) => {
        const env = setup(t);
        call(env, 'delphi_display_results_bar', 'b', GROUPS);
        assert.deepStrictEqual(env.echarts.instances.map((i) => i.el.id), ['b-0-graph', 'b-1-graph'], 'charts initialised in settings order');
        assert.deepStrictEqual(env.echarts.instances.map((i) => plain(i.options)), GROUPS.map((g) => [expectedOption(g)]));
        assert.deepStrictEqual(env.errors, []);
    });

    it('chart data stay strings (split of the score string) and x values are the radio codes in page order', (t) => {
        const env = setup(t);
        call(env, 'delphi_display_results_bar', 'b', [{ name: 'S', score: '1, 2,,3', colour: '#000000' }]);
        const option = plain(env.echarts.instances[0].options[0]);
        assert.deepStrictEqual(option.series[0].data, ['1', ' 2', '', '3']);
        assert.deepStrictEqual(option.xAxis.data, ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0']);
    });

    it('charts sit right after the value input, in REVERSE settings order (each is inserted after the input) [@quirk]', (t) => {
        const env = setup(t);
        call(env, 'delphi_display_results_bar', 'b', GROUPS);
        const input = env.document.querySelector('input[name="b"]');
        const next = [input.nextElementSibling, input.nextElementSibling.nextElementSibling];
        assert.deepStrictEqual(next.map((el) => el.id), ['b-1-graph', 'b-0-graph']);
        for (const el of next) {
            assert.equal(el.tagName, 'DIV');
            assert.equal(el.className, el.id, 'class and id are the same');
            assert.equal(el.getAttribute('style'), 'height:300px;');
        }
        assert.deepStrictEqual(sig(env, 'b').charts.map((c) => c.title), ['Oops', 'Blah']);
    });

    it('adds a bold "Your rating" span after the charts, and wraps each choice in a dotted td', (t) => {
        const env = setup(t);
        call(env, 'delphi_display_results_bar', 'b', GROUPS);
        const span = env.document.getElementById('b-0-graph').nextElementSibling;
        assert.equal(span.tagName, 'SPAN');
        assert.equal(span.querySelector('b').textContent, 'Your rating');
        assert.equal(span.textContent, 'Your rating\u00a0\u00a0\u00a0\u00a0');
        const choices = Array.from(env.document.querySelectorAll('.choicehoriz'));
        assert.equal(choices.length, CODES_1_TO_9_0.length);
        assert.ok(choices.every((c) => c.parentElement.tagName === 'TD' && /dotted/.test(c.parentElement.getAttribute('style'))));
        const s = sig(env, 'b');
        assert.equal(s.yourRating, true);
        assert.equal(s.labelText, 'Bar display', 'the field label is left alone');
        assert.deepStrictEqual(s.table, []);
    });

    it('showPrev=true (default): instruction row inserted right before #<field>_MDLabel', (t) => {
        const env = setup(t);
        call(env, 'delphi_display_results_bar', 'b', GROUPS);
        const row = env.document.getElementById('b_MDLabel').previousElementSibling;
        assert.equal(row.tagName, 'TR');
        assert.equal(row.cells[0].getAttribute('colspan'), '13');
        assert.equal(row.textContent, INSTRUCTION);
        assert.equal(sig(env, 'b').instructionText, true);
    });

    it('showPrev=false (bar-noprev): no instruction row, the charts are the same', (t) => {
        const env = setup(t);
        call(env, 'delphi_display_results_bar', 'b', GROUPS, false);
        assert.equal(env.document.getElementById('b_MDLabel').previousElementSibling.tagName, 'DIV', 'the reset link, as REDCap printed it');
        const s = sig(env, 'b');
        assert.equal(s.instructionText, false);
        assert.deepStrictEqual(s.charts.map((c) => c.title), ['Oops', 'Blah']);
    });

    it('chart element found by id when the class selector fails (a group key that is not a valid class name)', (t) => {
        const env = setup(t);
        call(env, 'delphi_display_results_bar', 'b', { 'a b': GROUPS[0] });
        assert.deepStrictEqual(env.echarts.instances.map((i) => i.el.id), ['b-a b-graph']);
        assert.deepStrictEqual(plain(env.echarts.instances[0].options), [expectedOption(GROUPS[0])]);
    });

    it('a field that is not on the page: no chart element, so no chart and no error', (t) => {
        const env = setup(t);
        call(env, 'delphi_display_results_bar', 'missing', GROUPS);
        assert.deepStrictEqual(env.echarts.instances, []);
        assert.equal(env.document.querySelectorAll('[id$="-graph"]').length, 0);
        assert.deepStrictEqual(env.errors, []);
    });
});
