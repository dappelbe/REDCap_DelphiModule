'use strict';

// C-J3 delphi_display_results(elmt, groups, showText = true): the `single` and
// `single-noprev` table drawn under a horizontal radio field.
// Live equivalent: the default_display pages in C-J1.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { INTRO, INSTRUCTION, radioField, page, classEnv, call, sig } = require('./fixtures');
const { encodeSettingsString } = require('../helpers/oracle');

const BLUE = 'rgb(0, 0, 255)';
const GREEN = 'rgb(0, 255, 0)';
const RED = 'rgb(255, 0, 0)';

// Group names go through encodeSettingsString(): this is how they reach the page
// under the current settings encoding (escaped in v2.0, raw from 2.1.0).
const GROUPS = [
    { name: encodeSettingsString('Blah'), score: '5', colour: '#0000FF' },
    { name: encodeSettingsString('Patient & Carers'), score: '3', colour: '#00FF00' },
    { name: encodeSettingsString('Consultants'), score: '1', colour: '#FF0000' },
];

function render(t, { field = {}, groups = GROUPS, showText } = {}) {
    const env = classEnv(page([radioField('f', field)]));
    t.after(() => env.close());
    if (showText === undefined) {
        call(env, 'delphi_display_results', 'f', groups);
    } else {
        call(env, 'delphi_display_results', 'f', groups, showText);
    }
    return env;
}

const cell = (text, bg = '') => ({ text, bg });
const empty = (bg = '') => cell('', bg);

describe('C-J3 delphi_display_results() (single types)', () => {
    it('draws label row, one row per group, intro, "Your rating" and instruction rows in a table.nogreen', (t) => {
        const env = render(t);
        const s = sig(env, 'f');
        assert.deepStrictEqual(s.table, [
            [empty(), cell('1'), cell('2'), cell('3'), cell('4'), cell('5')],
            [cell('Consultants'), empty(RED), empty(), empty(), empty(), empty()],
            [cell('Patient & Carers'), empty(), empty(), empty(GREEN), empty(), empty()],
            [cell('Blah'), empty(), empty(), empty(), empty(), empty(BLUE)],
            [cell(INTRO)],
            [cell('Your rating'), cell('1'), cell('2'), cell('3'), cell('4'), cell('5')],
            [cell(INSTRUCTION)],
        ]);
        assert.equal(s.yourRating, true);
        assert.equal(s.introText, true);
        assert.equal(s.instructionText, true);
        assert.equal(s.labelText, 'Label f', 'the field label is left alone');
        assert.deepStrictEqual(env.errors, []);
    });

    it('group rows come out in REVERSE settings order (each row is inserted at the top) [@quirk]', (t) => {
        const env = render(t);
        const labels = sig(env, 'f').table.slice(1, 4).map((row) => row[0].text);
        assert.deepStrictEqual(labels, ['Consultants', 'Patient & Carers', 'Blah']);
    });

    it('the table follows the value input, and the radios move into the "Your rating" row, one td each', (t) => {
        const env = render(t);
        const input = env.document.querySelector('input[name="f"]');
        const table = input.nextElementSibling;
        assert.equal(table.tagName, 'TABLE');
        assert.equal(table.className, 'nogreen');
        assert.equal(env.document.querySelectorAll('table.nogreen').length, 1);
        const yourRow = table.rows[5];
        assert.equal(yourRow.cells[0].textContent, 'Your rating');
        const radioCells = Array.from(yourRow.cells).slice(1);
        assert.deepStrictEqual(radioCells.map((td) => td.querySelector('input[type=radio]').value), ['1', '2', '3', '4', '5']);
        assert.ok(radioCells.every((td) => td.children.length === 1 && td.firstElementChild.className === 'choicehoriz'));
        assert.equal(env.document.querySelectorAll('input[name="f___radio"]').length, 5, 'radios are moved, not copied');
    });

    it('intro and instruction rows span 13 columns; group label cells keep two line breaks', (t) => {
        const env = render(t);
        const table = env.document.querySelector('table.nogreen');
        assert.equal(table.rows[4].cells[0].getAttribute('colspan'), '13');
        assert.equal(table.rows[6].cells[0].getAttribute('colspan'), '13');
        assert.equal(table.rows[1].cells[0].querySelectorAll('br').length, 2);
    });

    it('showText=false (single-noprev): intro and instruction rows hold only a non-breaking space', (t) => {
        const env = render(t, { showText: false });
        const s = sig(env, 'f');
        assert.equal(s.introText, false);
        assert.equal(s.instructionText, false);
        assert.deepStrictEqual(s.table[4], [empty()]);
        assert.deepStrictEqual(s.table[6], [empty()]);
        const table = env.document.querySelector('table.nogreen');
        assert.equal(table.rows[4].textContent, '\u00a0');
        assert.equal(table.rows[6].textContent, '\u00a0');
        const withText = sig(render(t), 'f').table;
        assert.deepStrictEqual([s.table.slice(0, 4), s.table[5]], [withText.slice(0, 4), withText[5]],
            'every other row is the same as with showText');
    });

    it('a cell is coloured when the choice LABEL text equals the score, not the code [@quirk]', (t) => {
        const env = render(t, {
            field: { codes: ['1', '2', '3'], labels: ['Low', 'Mid', '3'] },
            groups: [{ name: 'Codes', score: '2', colour: '#FF0000' }, { name: 'Label', score: 'Mid', colour: '#00FF00' }, { name: 'Both', score: '3', colour: '#0000FF' }],
        });
        assert.deepStrictEqual(sig(env, 'f').table.slice(0, 4), [
            [empty(), cell('Low'), cell('Mid'), cell('3')],
            [cell('Both'), empty(), empty(), empty(BLUE)],
            [cell('Label'), empty(), empty(GREEN), empty()],
            [cell('Codes'), empty(), empty(), empty()],
        ]);
    });

    it('label and score are compared loosely (==): a numeric score matches a label', (t) => {
        const env = render(t, { groups: [{ name: 'N', score: 4, colour: '#FF0000' }] });
        assert.deepStrictEqual(sig(env, 'f').table[1], [cell('N'), empty(), empty(), empty(), empty(RED), empty()]);
    });

    it('a score matching no label leaves its row uncoloured; equal scores colour each row', (t) => {
        const env = render(t, {
            groups: [{ name: 'A', score: '9', colour: '#FF0000' }, { name: 'B', score: '2', colour: '#00FF00' }, { name: 'C', score: '2', colour: '#0000FF' }],
        });
        assert.deepStrictEqual(sig(env, 'f').table.slice(1, 4), [
            [cell('C'), empty(), empty(BLUE), empty(), empty(), empty()],
            [cell('B'), empty(), empty(GREEN), empty(), empty(), empty()],
            [cell('A'), empty(), empty(), empty(), empty(), empty()],
        ]);
    });

    it('no groups: label, intro, "Your rating" and instruction rows only', (t) => {
        const env = render(t, { groups: [] });
        assert.deepStrictEqual(sig(env, 'f').table.map((row) => row[0].text), ['', INTRO, 'Your rating', INSTRUCTION]);
    });

    it('group names show as their decoded text, for any HTML-special character', (t) => {
        const raw = ['A & B', 'x < y > z', 'say "hi"', "it's"];
        const env = render(t, { groups: raw.map((r) => ({ name: encodeSettingsString(r), score: '1', colour: '#FF0000' })) });
        assert.deepStrictEqual(sig(env, 'f').table.slice(1, 5).map((row) => row[0].text), raw.slice().reverse());
        assert.equal(env.document.querySelector('table.nogreen').querySelectorAll('b, i, img, script').length, 0);
    });

    it('choice labels are read as text: an entity in a label shows decoded in the label row', (t) => {
        const env = render(t, { field: { codes: ['1', '2'], labels: ['A &amp; B', 'C'] }, groups: [] });
        assert.deepStrictEqual(sig(env, 'f').table[0], [empty(), cell('A & B'), cell('C')]);
    });

    it('a field that is not on the page: nothing drawn, no error', (t) => {
        const env = classEnv(page([radioField('f')]));
        t.after(() => env.close());
        const before = env.document.body.innerHTML;
        call(env, 'delphi_display_results', 'missing', GROUPS);
        assert.equal(env.document.body.innerHTML, before);
        assert.deepStrictEqual(env.errors, []);
    });
});
