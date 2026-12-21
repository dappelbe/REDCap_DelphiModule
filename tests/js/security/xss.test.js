'use strict';

// Phase 1A security regression tests (T1-T8) for scripts/REDCapDelphi_Class_v2.0.js.
//
// Each test proves that data from the page or the settings (choice labels, group
// names, colours, scores, a copied style attribute) reaches the DOM only as data:
// text, a CSS value, an attribute value, or a value comparison. None of it may be
// parsed as HTML or as a selector. On unmodified v2.0 every test here fails (red
// evidence: docs/evidence/1A-red.txt). After the 1A fix they all pass.
//
// jsdom caveat: the harness builds pages with runScripts: 'outside-only' and loads no
// resources, so an injected inline handler (onerror=, onmouseover=) never runs and an
// injected <img> never loads. window.__pwned therefore stays undefined EVEN WHEN THE
// CODE IS VULNERABLE. The real checks are structural: no element created from data,
// exact textContent, no unexpected attributes. The __pwned assertions are only a
// secondary check (they would catch a payload that did run, e.g. in a browser).
//
// Set DELPHI_MODULE_SCRIPTS_DIR (see tests/js/characterization/fixtures.js) to run
// these tests against copies of the module scripts (mutation checks).

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
    CODES_1_TO_9_0,
    radioField,
    matrixHeader,
    matrixField,
    embedHost,
    page,
    element,
    classEnv,
    moduleEnv,
    moduleScripts,
    call,
    sig,
} = require('../characterization/fixtures');
const { applyFieldEmbedding, loadOracle, replay } = require('../helpers/oracle');

const IMG_PAYLOAD = '<img src=x onerror=window.__pwned=1>';
const BOLD_PAYLOAD = '<b>x</b> & y';
const COLOUR_TAG_BREAKOUT = 'red;"><img src=x onerror=window.__pwned=1>';
const COLOUR_ATTR_BREAKOUT = 'red" onmouseover="window.__pwned=1';
const STYLE_ATTR_BREAKOUT = 'color:red" onmouseover="window.__pwned=1';
const SELECTOR_PAYLOAD = '1"],x[y';
// A selector payload that parses: on v2.0 it widens the selector to every radio with
// value 2 on the page, so a radio of ANOTHER field gets checked without any exception.
const SELECTOR_WIDENING_PAYLOAD = '1"],input[value="2';

/* ------------------------------------------------------------------------ */
/* Helpers                                                                   */
/* ------------------------------------------------------------------------ */

function q(value) {
    return JSON.stringify(value);
}

/** Assert that `root` holds no element matching `tag`, naming what was found. */
function assertNoElement(root, tag, where) {
    const found = Array.from(root.querySelectorAll(tag), (el) => el.outerHTML);
    assert.equal(found.length, 0, `expected no <${tag}> in ${where}, found ${found.length}: ${found.join(' ')}`);
}

function assertText(el, expected, what) {
    const actual = el ? el.textContent : null;
    assert.equal(actual, expected, `expected ${what} to read ${q(expected)} as text, got ${q(actual)}`);
}

function attributeNames(el) {
    return Array.from(el.attributes, (a) => a.name).sort();
}

function assertAttributes(el, expected, what) {
    const actual = attributeNames(el);
    assert.deepStrictEqual(actual, expected.slice().sort(),
        `expected ${what} to have only the attributes [${expected.join(', ')}], found [${actual.join(', ')}]: ${el.outerHTML}`);
}

/** Secondary check only: see the jsdom caveat at the top of this file. */
function assertNotPwned(env) {
    assert.equal(env.window.__pwned, undefined, 'window.__pwned was set: an injected handler ran');
}

/** The table.nogreen that delphi_display_results() draws after the field's value input. */
function resultsTable(env, field) {
    for (let n = env.document.querySelector(`input[name="${field}"]`).nextElementSibling; n; n = n.nextElementSibling) {
        if (n.tagName === 'TABLE' && n.classList.contains('nogreen')) {
            return n;
        }
    }
    assert.fail(`no results table.nogreen was drawn for ${field}`);
}

/** delphi_display_results() on one horizontal radio field with codes 1-5. */
function renderSingle(t, groups, { beforeRender } = {}) {
    const env = classEnv(page([radioField('f')]));
    t.after(() => env.close());
    if (beforeRender) {
        beforeRender(env);
    }
    call(env, 'delphi_display_results', 'f', groups);
    return { env, table: resultsTable(env, 'f') };
}

/* ------------------------------------------------------------------------ */
/* Tests                                                                     */
/* ------------------------------------------------------------------------ */

describe('Phase 1A XSS regression: data is rendered as data', () => {
    it('T1 single: a choice label that looks like markup is written back as text', (t) => {
        // REDCap prints the label escaped, so the .mc element holds the payload as a
        // text node; the module reads it with .text() and must write it back as text.
        const { env, table } = renderSingle(t, [{ name: 'G', score: '2', colour: '#FF0000' }], {
            beforeRender: (e) => e.$('#label-f-1').text(IMG_PAYLOAD),
        });
        assertNoElement(table, 'img', 'the results table');
        // Row 0 is the choice label row: an empty cell, then one cell per choice.
        assertText(table.rows[0].cells[1], IMG_PAYLOAD, 'the label cell of choice 1');
        assertNotPwned(env);
    });

    it('T2 single: a group name is shown as text, never parsed', (t) => {
        const { table } = renderSingle(t, [{ name: BOLD_PAYLOAD, score: '1', colour: '#FF0000' }]);
        // Row 1 is the (only) group row; its first cell holds the group name.
        assertText(table.rows[1].cells[0], BOLD_PAYLOAD, 'the group-name cell');
        assertNoElement(table, 'b', 'the results table');
    });

    describe('T3 single: a group colour cannot leave the CSS value', () => {
        it('T3 tag break-out: red;"><img ...> creates no element', (t) => {
            const { env, table } = renderSingle(t, [{ name: 'G', score: '1', colour: COLOUR_TAG_BREAKOUT }]);
            assertNoElement(table, 'img', 'the results table');
            const cells = Array.from(table.rows[1].cells);
            for (const [i, cell] of cells.entries()) {
                assertAttributes(cell, i === 0 ? [] : ['style'], `group row cell ${i}`);
            }
            const coloured = cells[1];
            assert.equal(coloured.childNodes.length, 0, `expected the coloured cell to be empty, found ${q(coloured.innerHTML)}`);
            assert.doesNotMatch(coloured.getAttribute('style'), /onerror|<img/i, 'payload inside the style attribute');
            assertNotPwned(env);
        });

        it('T3 attribute break-out: red" onmouseover="..." adds no attribute', (t) => {
            const { env, table } = renderSingle(t, [{ name: 'G', score: '1', colour: COLOUR_ATTR_BREAKOUT }]);
            const cells = Array.from(table.rows[1].cells);
            for (const [i, cell] of cells.entries()) {
                assertAttributes(cell, i === 0 ? [] : ['style'], `group row cell ${i}`);
            }
            assertNotPwned(env);
        });
    });

    it('T4 single-matrix: a group name is shown as text; the question label keeps its own formatting', (t) => {
        const env = classEnv(page([matrixHeader('grp'), matrixField('m1', 'grp', { label: 'Matrix <b>one</b>' })]));
        t.after(() => env.close());
        call(env, 'delphi_display_results_matrix', 'm1', [{ name: IMG_PAYLOAD, score: '3', colour: '#00FF00' }]);

        const fieldRow = env.document.getElementById('m1-tr');
        assertNoElement(fieldRow, 'img', 'the matrix field row');
        const radioRow = env.document.querySelector('input[name="m1___radio"]').closest('tr');
        const groupRow = radioRow.previousElementSibling;
        assert.ok(groupRow && groupRow.tagName === 'TR', 'a group row was drawn above the radio row');
        assertText(groupRow.cells[0], IMG_PAYLOAD, 'the group-name cell');
        assertNotPwned(env);

        // The question label (REDCap's own, already-filtered HTML) moves to a new row
        // above the field and keeps its allowed formatting.
        const labelRow = fieldRow.previousElementSibling;
        assert.equal(labelRow.className, 'labelmatrix col-12');
        assert.equal(labelRow.cells[0].innerHTML, 'Matrix <b>one</b>', 'the moved label keeps its markup');
        assert.equal(labelRow.querySelectorAll('b').length, 1);
    });

    it('T5 single-matrix-embed: the copied style attribute cannot add attributes to the spacer', (t) => {
        // As the dispatcher calls it for single-matrix-embed (C-J7): showPrev=false, embedded=true,
        // after REDCap's field embedding (applyFieldEmbedding(), the oracle replay's port).
        const env = classEnv(page([
            embedHost('host', ['e1']),
            matrixHeader('grp'),
            matrixField('e1', 'grp', { hidden: true, labelCellStyle: STYLE_ATTR_BREAKOUT }),
        ]));
        t.after(() => env.close());
        assert.deepStrictEqual(applyFieldEmbedding(env.window, { isSurveyPage: false }), ['e1']);
        assert.equal(env.document.querySelector('input[name="e1"]').closest('td').getAttribute('style'), STYLE_ATTR_BREAKOUT,
            'fixture: the source td carries the payload in its style attribute');

        call(env, 'delphi_display_results_matrix', 'e1', [{ name: 'G', score: '1', colour: '#FF0000' }], false, true);

        const spacer = env.document.querySelector('input[name="e1___radio"]').closest('tr').cells[0];
        assert.equal(spacer.className, 'data choicematrix', 'the first cell of the radio row is the spacer');
        assert.equal(spacer.hasAttribute('onmouseover'), false,
            `expected no onmouseover attribute on the spacer td, found ${q(spacer.getAttribute('onmouseover'))}: ${spacer.outerHTML}`);
        assertAttributes(spacer, ['class', 'style'], 'the spacer td');
        assert.equal(spacer.getAttribute('style'), STYLE_ATTR_BREAKOUT, 'the style is copied as one attribute value');
        assertNotPwned(env);
    });

    it('T6 a configured field that is not on the page (any type) throws nothing, and later fields still render', async () => {
        const TYPES = ['single', 'single-noprev', 'single-matrix', 'single-matrix-noprev', 'single-matrix-noprev-embed',
            'single-matrix-embed', 'bar', 'bar-noprev', 'matrix-bar', 'matrix-bar-noprev', 'matrix-bar-embed',
            'matrix-bar-noprev-embed'];
        const GROUPS = [{ name: 'G', score: '1', colour: '#FF0000' }];
        const BAR_GROUPS = [{ name: 'G', score: '1,2', colour: '#FF0000' }];
        const problems = [];
        for (const type of TYPES) {
            const html = page([
                matrixHeader('grp'),
                matrixField('before', 'grp'),
                radioField('after_single'),
                radioField('after_bar', { codes: CODES_1_TO_9_0 }),
            ]);
            const env = moduleEnv(html, {
                settings: {
                    elements: {
                        before: element('single-matrix', GROUPS, { prevscore: '2' }),
                        missing: element(type, type.includes('bar') ? BAR_GROUPS : GROUPS),
                        after_single: element('single', GROUPS, { prevscore: '2' }),
                        after_bar: element('bar', BAR_GROUPS),
                    },
                },
            });
            try {
                await env.ready();
                await env.clock.tickAsync(1200);
                for (const e of env.errors) {
                    problems.push(`${type}: ${e.source} ${e.message}`);
                }
                for (const args of env.console.warn) {
                    problems.push(`${type}: console.warn ${String(args[0])}`);
                }
                if (sig(env, 'after_single').table.length !== 5) {
                    problems.push(`${type}: the next field (single) was not drawn`);
                }
                if (sig(env, 'after_bar').charts.length !== 1) {
                    problems.push(`${type}: the next field (bar) was not drawn`);
                }
            } finally {
                env.close();
            }
        }
        assert.deepStrictEqual(problems, [],
            `expected no exception and the later fields drawn when a configured field is missing, got:\n  ${problems.join('\n  ')}`);
    });

    it('T7 delphi_highlight_td: a score is compared as a value, never built into a selector', (t) => {
        const problems = [];
        const cases = [
            // [description, previous_score, current_score]
            [`previous_score ${q(SELECTOR_PAYLOAD)}`, SELECTOR_PAYLOAD, ''],
            [`current_score ${q(SELECTOR_PAYLOAD)}`, '', SELECTOR_PAYLOAD],
            [`previous_score ${q(SELECTOR_WIDENING_PAYLOAD)}`, SELECTOR_WIDENING_PAYLOAD, ''],
        ];
        for (const [what, prev, cur] of cases) {
            const env = classEnv(page([radioField('f'), radioField('other')]));
            t.after(() => env.close());
            try {
                call(env, 'delphi_highlight_td', 'f', prev, cur);
            } catch (err) {
                problems.push(`${what}: threw ${err && err.name}: ${err && err.message}`);
            }
            for (const field of ['f', 'other']) {
                const s = sig(env, field);
                if (s.checked !== null || s.highlighted.length !== 0) {
                    problems.push(`${what}: field ${field} has checked=${q(s.checked)} highlighted=${q(s.highlighted)}`);
                }
            }
        }
        assert.deepStrictEqual(problems, [],
            `expected no exception and no radio checked or highlighted, got:\n  ${problems.join('\n  ')}`);
    });

    describe('T8 oracle replay of survey-default_matrix_display (finding F1)', () => {
        // On page 1 of this survey, matrix_single_05 (single-matrix-noprev-embed) and
        // matrix_single_06 (single-matrix-embed) are configured but on later pages.
        for (const file of ['survey-default_matrix_display-r1', 'survey-default_matrix_display-r3']) {
            it(`T8 17.3.37 ${file}: no uncaught error, no jQuery.Deferred warning, fields render as captured`, async (t) => {
                const oracle = loadOracle('17.3.37', file);
                const out = await replay(oracle, { scripts: moduleScripts(), keepEnv: true });
                t.after(() => out.env.close());

                assert.deepStrictEqual(out.errors, [], `expected no uncaught page error, got ${q(out.errors)}`);
                const deferred = out.env.console.warn
                    .map((args) => String(args[0]))
                    .filter((text) => text.startsWith('jQuery.Deferred exception'));
                assert.deepStrictEqual(deferred, [], `expected no jQuery.Deferred exception warning, got ${q(deferred)}`);
                assert.deepStrictEqual(out.consoleWarnings, [], `expected no module console warning, got ${q(out.consoleWarnings)}`);

                for (const field of ['matrix_single_01', 'matrix_single_02']) {
                    assert.equal(out.signatures.fields[field].present, true, `${field} is on this page`);
                    assert.deepStrictEqual(out.signatures.fields[field], oracle.signatures.fields[field], `${field} renders as captured`);
                }
                for (const field of oracle.signatures.settingsKeys) {
                    assert.deepStrictEqual(out.signatures.fields[field], oracle.signatures.fields[field], `signature of ${field}`);
                }
            });
        }
    });
});
