'use strict';

// C-J4 delphi_display_results_matrix(elmt, groups, showPrev = true, embedded = false):
// `single-matrix`, `single-matrix-noprev`, `single-matrix-noprev-embed` and
// `single-matrix-embed`. Live equivalent: the default_matrix_display pages in C-J1.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { CODES_1_TO_9_0, matrixHeader, matrixField, embedHost, page, classEnv, call, sig } = require('./fixtures');
const { applyFieldEmbedding, encodeSettingsString } = require('../helpers/oracle');

const BLUE = 'rgb(0, 0, 255)';
const GREEN = 'rgb(0, 255, 0)';
const RED = 'rgb(255, 0, 0)';

const GROUPS = [
    { name: encodeSettingsString('Blah'), score: '5', colour: '#0000FF' },
    { name: encodeSettingsString('Patient & Carers'), score: '3', colour: '#00FF00' },
    { name: encodeSettingsString('Consultants'), score: '0', colour: '#FF0000' },
];

function matrixPage(fieldOptions = {}) {
    return page([matrixHeader('grp'), matrixField('m1', 'grp', { label: 'Matrix <b>one</b>', ...fieldOptions }), matrixField('m2', 'grp')]);
}

function setup(t, html = matrixPage()) {
    const env = classEnv(html);
    t.after(() => env.close());
    return env;
}

describe('C-J4 delphi_display_results_matrix() (single-matrix types)', () => {
    it('moves the field label into a new row above the field and relabels the field "Your rating"', (t) => {
        const env = setup(t);
        call(env, 'delphi_display_results_matrix', 'm1', GROUPS);
        const fieldRow = env.document.getElementById('m1-tr');
        const labelRow = fieldRow.previousElementSibling;
        assert.equal(labelRow.tagName, 'TR');
        assert.equal(labelRow.id, '');
        assert.equal(labelRow.className, 'labelmatrix col-12');
        assert.equal(labelRow.cells.length, 1);
        assert.equal(labelRow.cells[0].getAttribute('colspan'), '2');
        assert.equal(labelRow.textContent, 'Matrix one');
        assert.equal(labelRow.querySelectorAll('b').length, 1, 'the label keeps its formatting');
        assert.equal(env.document.querySelector('[data-mlm-field="m1"][data-mlm-type="label"]').innerHTML, 'Your rating');
        const s = sig(env, 'm1');
        assert.equal(s.labelText, 'Matrix one');
        assert.equal(s.yourRating, true);
        assert.deepStrictEqual(env.errors, []);
    });

    it('draws one row per group, in settings order, above the radio row, coloured by radio VALUE', (t) => {
        const env = setup(t);
        call(env, 'delphi_display_results_matrix', 'm1', GROUPS);
        assert.deepStrictEqual(sig(env, 'm1').groupRows, [
            { label: 'Blah', colouredIdx: [4], colours: [BLUE] },
            { label: 'Patient & Carers', colouredIdx: [2], colours: [GREEN] },
            { label: 'Consultants', colouredIdx: [9], colours: [RED] },
        ]);
        const radioRow = env.document.querySelector('input[name="m1___radio"]').closest('tr');
        const rows = Array.from(radioRow.parentElement.rows);
        assert.equal(rows.indexOf(radioRow), 3, 'three group rows, then the radio row');
        for (const row of rows.slice(0, 3)) {
            assert.equal(row.cells.length, 1 + CODES_1_TO_9_0.length, 'a label cell plus one cell per radio');
            assert.ok(Array.from(row.cells).slice(1).every((c) => c.textContent === '\u00a0'));
        }
    });

    it('colours by value whatever the choice labels say, and compares loosely (==)', (t) => {
        const env = setup(t);
        call(env, 'delphi_display_results_matrix', 'm1', [{ name: 'N', score: 7, colour: '#FF0000' }, { name: 'None', score: 'x', colour: '#00FF00' }]);
        assert.deepStrictEqual(sig(env, 'm1').groupRows, [
            { label: 'N', colouredIdx: [6], colours: [RED] },
            { label: 'None', colouredIdx: [], colours: [] },
        ]);
    });

    it('showPrev=true (default): instruction row appended to the field\'s first table', (t) => {
        const env = setup(t);
        call(env, 'delphi_display_results_matrix', 'm1', GROUPS);
        const table = env.document.querySelector('#m1-tr table');
        const last = table.rows[table.rows.length - 1];
        assert.equal(last.cells[0].getAttribute('colspan'), '13');
        assert.match(last.textContent, /^Please now consider your previous rating/);
        assert.equal(sig(env, 'm1').instructionText, true);
    });

    it('showPrev=false (single-matrix-noprev): no instruction row, the rest is the same', (t) => {
        const env = setup(t);
        call(env, 'delphi_display_results_matrix', 'm1', GROUPS, false);
        const withPrev = setup(t);
        call(withPrev, 'delphi_display_results_matrix', 'm1', GROUPS);
        const a = sig(env, 'm1');
        const b = sig(withPrev, 'm1');
        assert.equal(a.instructionText, false);
        assert.deepStrictEqual({ ...a, instructionText: true }, b);
    });

    it('only the named field changes: its neighbour in the same matrix group is untouched', (t) => {
        const env = setup(t);
        const before = env.document.getElementById('m2-tr').outerHTML;
        call(env, 'delphi_display_results_matrix', 'm1', GROUPS);
        assert.equal(env.document.getElementById('m2-tr').outerHTML, before);
    });

    it('no `<field>-tr` row: falls back to the value input\'s closest tr', (t) => {
        const env = setup(t, page([matrixHeader('grp'), matrixField('m1', 'grp', { rowId: false, label: 'No id' })]));
        call(env, 'delphi_display_results_matrix', 'm1', GROUPS);
        const fieldRow = env.document.querySelector('tr[sq_id="m1"]');
        assert.equal(fieldRow.previousElementSibling.className, 'labelmatrix col-12');
        assert.equal(fieldRow.previousElementSibling.textContent, 'No id');
        assert.match(fieldRow.querySelector('table').rows[fieldRow.querySelector('table').rows.length - 1].textContent, /^Please now consider/);
    });

    it('label element missing: the moved label row is empty and nothing says "Your rating"', (t) => {
        const env = setup(t);
        env.document.querySelector('[data-mlm-field="m1"][data-mlm-type="label"]').remove();
        call(env, 'delphi_display_results_matrix', 'm1', GROUPS);
        const s = sig(env, 'm1');
        assert.equal(s.labelText, '');
        assert.equal(s.yourRating, false);
        assert.equal(s.groupRows.length, 3);
    });

    it('a non-embedded field that is not on the page: nothing drawn, no error', (t) => {
        const env = setup(t);
        const before = env.document.body.innerHTML;
        call(env, 'delphi_display_results_matrix', 'missing', GROUPS);
        call(env, 'delphi_display_results_matrix', 'missing', GROUPS, false);
        assert.equal(env.document.body.innerHTML, before);
        assert.deepStrictEqual(env.errors, []);
    });

    describe('embedded=true (single-matrix-*-embed), after REDCap\'s field embedding', () => {
        // REDCap clones the radio table into the host field and leaves the value
        // input (and nothing else) in the hidden source row: applyFieldEmbedding()
        // is the port of REDCap's doFieldEmbedding() used by the oracle replay.
        function embedded(t, fieldOptions = {}) {
            const env = setup(t, page([embedHost('host', ['e1']), matrixHeader('grp'), matrixField('e1', 'grp', { hidden: true, ...fieldOptions })]));
            assert.deepStrictEqual(applyFieldEmbedding(env.window, { isSurveyPage: false }), ['e1']);
            return env;
        }

        it('inserts a spacer td.data.choicematrix before the first radio cell', (t) => {
            const env = embedded(t);
            call(env, 'delphi_display_results_matrix', 'e1', GROUPS, false, true);
            const radioRow = env.document.querySelector('input[name="e1___radio"]').closest('tr');
            const spacer = radioRow.cells[0];
            assert.equal(spacer.className, 'data choicematrix');
            assert.equal(spacer.querySelector('input'), null);
            assert.equal(spacer.textContent, '\u00a0');
            assert.equal(radioRow.cells.length, 1 + CODES_1_TO_9_0.length);
        });

        it('the spacer copies the style attribute of the td holding the value input', (t) => {
            const env = embedded(t, { labelCellStyle: 'width: 27%; color: green;' });
            call(env, 'delphi_display_results_matrix', 'e1', GROUPS, false, true);
            const spacer = env.document.querySelector('input[name="e1___radio"]').closest('tr').cells[0];
            assert.equal(spacer.getAttribute('style'), 'width: 27%; color: green;');
        });

        it('REDCap prints no style on that td, so the spacer gets no style attribute (v2.0: style="null", the getAttribute() result concatenated) [@flip 1A]', (t) => {
            // 1A's null guard sets the style only when the source td has one.
            const env = embedded(t);
            call(env, 'delphi_display_results_matrix', 'e1', GROUPS, false, true);
            const spacer = env.document.querySelector('input[name="e1___radio"]').closest('tr').cells[0];
            assert.equal(spacer.hasAttribute('style'), false);
        });

        it('the field label went with REDCap\'s embedding, so the label row is empty and there is no "Your rating"', (t) => {
            const env = embedded(t);
            call(env, 'delphi_display_results_matrix', 'e1', GROUPS, false, true);
            const s = sig(env, 'e1');
            assert.equal(s.labelText, '');
            assert.equal(s.yourRating, false);
            assert.equal(s.instructionText, false);
            assert.deepStrictEqual(s.groupRows, [
                { label: 'Blah', colouredIdx: [4], colours: [BLUE] },
                { label: 'Patient & Carers', colouredIdx: [2], colours: [GREEN] },
                { label: 'Consultants', colouredIdx: [9], colours: [RED] },
            ]);
            assert.equal(env.document.getElementById('e1-tr').previousElementSibling.className, 'labelmatrix col-12',
                'the (empty) label row goes above the hidden source row');
        });

        it('with showPrev=true no instruction row appears anywhere: it targets the hidden source row, which has no table left', (t) => {
            const env = embedded(t);
            call(env, 'delphi_display_results_matrix', 'e1', GROUPS, true, true);
            assert.equal(sig(env, 'e1').instructionText, false);
            assert.doesNotMatch(env.document.body.textContent, /Please now consider/);
            assert.deepStrictEqual(env.errors, []);
        });
    });
});
