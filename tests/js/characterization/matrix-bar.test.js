'use strict';

// C-J6 delphi_display_results_matrix_bar(elmt, groups, show_prev = true, embed = false):
// `matrix-bar`, `matrix-bar-noprev`, `matrix-bar-noprev-embed`, `matrix-bar-embed`.
// Live equivalent: the bar_matrix_display pages in C-J1.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { CODES_1_TO_9_0, INSTRUCTION, matrixHeader, matrixField, embedHost, page, classEnv, call, sig, plain } = require('./fixtures');
const { applyFieldEmbedding } = require('../helpers/oracle');

const GROUPS = [
    { name: 'Blah', score: '9,8,7,6,5,4,3,2,1', colour: '#123456' },
    { name: 'Oops', score: '1,2,3,4,5,4,3,2,1', colour: '#888866' },
];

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

function setup(t, rows = [matrixHeader('grp'), matrixField('mb', 'grp', { label: 'matrix-bar 01' }), matrixField('mb2', 'grp')]) {
    const env = classEnv(page(rows));
    t.after(() => env.close());
    return env;
}

function embedded(t) {
    const env = setup(t, [embedHost('host', ['eb']), matrixHeader('grp'), matrixField('eb', 'grp', { hidden: true })]);
    assert.deepStrictEqual(applyFieldEmbedding(env.window, { isSurveyPage: false }), ['eb']);
    return env;
}

/** The chart container the module builds around each chart div. */
function assertChartContainer(table, id) {
    assert.equal(table.tagName, 'TABLE');
    assert.equal(table.className, 'headermatrix');
    assert.equal(table.getAttribute('role'), 'presentation');
    const cells = table.rows[0].cells;
    assert.equal(cells.length, 2);
    assert.equal(cells[0].className, 'matrix_first_col_hdr');
    assert.equal(cells[1].getAttribute('style'), 'width:75%;');
    const div = cells[1].querySelector('div');
    assert.equal(div.id, id);
    assert.equal(div.className, id);
    assert.equal(div.getAttribute('style'), 'height:300px; width: 100%;');
}

describe('C-J6 delphi_display_results_matrix_bar() (matrix-bar types)', () => {
    it('one chart per group, ids "<field>-m<key>-graph", same options as the bar type', (t) => {
        const env = setup(t);
        call(env, 'delphi_display_results_matrix_bar', 'mb', GROUPS);
        assert.deepStrictEqual(env.echarts.instances.map((i) => i.el.id), ['mb-m0-graph', 'mb-m1-graph']);
        assert.deepStrictEqual(env.echarts.instances.map((i) => plain(i.options)), GROUPS.map((g) => [expectedOption(g)]));
        assert.deepStrictEqual(env.errors, []);
    });

    it('not embedded: each chart is PREPENDED to the field\'s td.labelmatrix as a new row, so REVERSE order [@quirk]', (t) => {
        const env = setup(t);
        call(env, 'delphi_display_results_matrix_bar', 'mb', GROUPS);
        const td = env.document.querySelector('input[name="mb"]').closest('td.labelmatrix');
        const [first, second] = Array.from(td.children).slice(0, 2);
        for (const [row, id] of [[first, 'mb-m1-graph'], [second, 'mb-m0-graph']]) {
            assert.equal(row.tagName, 'TR');
            assert.equal(row.getAttribute('style'), 'display: table-row;');
            assert.equal(row.cells.length, 1);
            assert.equal(row.cells[0].className, 'labelmatrix col-12');
            assert.equal(row.cells[0].getAttribute('colspan'), '2');
            assertChartContainer(row.cells[0].firstElementChild, id);
        }
        assert.deepStrictEqual(sig(env, 'mb').charts.map((c) => c.title), ['Oops', 'Blah']);
    });

    it('embedded: each chart table goes right before the radio table, so settings order', (t) => {
        const env = embedded(t);
        call(env, 'delphi_display_results_matrix_bar', 'eb', GROUPS, false, true);
        const radioTable = env.document.querySelector('input[name="eb___radio"]').closest('table');
        assertChartContainer(radioTable.previousElementSibling, 'eb-m1-graph');
        assertChartContainer(radioTable.previousElementSibling.previousElementSibling, 'eb-m0-graph');
        assert.ok(radioTable.closest('.rc-field-embed'), 'inside the host field\'s embed placeholder');
        assert.deepStrictEqual(sig(env, 'eb').charts.map((c) => c.title), ['Blah', 'Oops']);
    });

    it('no "Your rating" cell on REDCap matrix markup: the value input has no next td [@quirk]', (t) => {
        const env = setup(t);
        call(env, 'delphi_display_results_matrix_bar', 'mb', GROUPS);
        assert.doesNotMatch(env.document.body.textContent, /Your rating/);
        const s = sig(env, 'mb');
        assert.equal(s.yourRating, false);
        assert.equal(s.labelText, 'matrix-bar 01', 'the field label is left alone');
        assert.deepStrictEqual(s.groupRows, [], 'no group rows in the matrix');
    });

    it('a "Your rating" td goes before the next td sibling of the value input, when there is one', (t) => {
        const env = classEnv(page([]));
        t.after(() => env.close());
        env.document.getElementById('questiontable').tBodies[0].innerHTML = '<tr id="x-tr" sq_id="x"><td>A</td><td><input type="radio" name="x___radio" value="1"></td></tr>';
        const first = env.document.querySelector('#x-tr td');
        const input = env.document.createElement('input');
        input.name = 'x';
        first.parentElement.insertBefore(input, first);
        call(env, 'delphi_display_results_matrix_bar', 'x', [], false);
        assert.equal(input.nextElementSibling.textContent, 'Your rating');
        assert.equal(input.nextElementSibling.nextElementSibling.textContent, 'A');
    });

    it('show_prev=true (default): instruction row right before #<field>_MDLabel', (t) => {
        const env = setup(t);
        call(env, 'delphi_display_results_matrix_bar', 'mb', GROUPS);
        const row = env.document.getElementById('mb_MDLabel').previousElementSibling;
        assert.equal(row.tagName, 'TR');
        assert.equal(row.textContent, INSTRUCTION);
        assert.equal(sig(env, 'mb').instructionText, true);
    });

    it('show_prev=false (matrix-bar-noprev and both embed types): no instruction row', (t) => {
        const env = setup(t);
        call(env, 'delphi_display_results_matrix_bar', 'mb', GROUPS, false);
        assert.equal(sig(env, 'mb').instructionText, false);
        assert.doesNotMatch(env.document.body.textContent, /Please now consider/);
    });

    it('only the named field changes: its neighbour in the same matrix group is untouched', (t) => {
        const env = setup(t);
        const before = env.document.getElementById('mb2-tr').outerHTML;
        call(env, 'delphi_display_results_matrix_bar', 'mb', GROUPS);
        assert.equal(env.document.getElementById('mb2-tr').outerHTML, before);
    });

    for (const embed of [false, true]) {
        it(`a field that is not on the page (embed=${embed}): no chart, no error`, (t) => {
            const env = setup(t);
            const before = env.document.body.innerHTML;
            call(env, 'delphi_display_results_matrix_bar', 'missing', GROUPS, false, embed);
            assert.equal(env.document.body.innerHTML, before);
            assert.deepStrictEqual(env.echarts.instances, []);
            assert.deepStrictEqual(env.errors, []);
        });
    }
});
