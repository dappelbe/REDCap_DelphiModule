'use strict';

// C-J2 delphi_highlight_td(elmt, previous_score, current_score, highlight_only = false):
// which radio gets checked and which one gets the #FFC20A previous-round highlight.
// Hand-built radio field shaped like REDCap's horizontal radio markup.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { HIGHLIGHT, radioField, page, classEnv, call, sig } = require('./fixtures');

function setup(t, fieldOptions = {}) {
    const env = classEnv(page([radioField('f', fieldOptions)]));
    t.after(() => env.close());
    return env;
}

function state(env) {
    const s = sig(env, 'f');
    return { checked: s.checked, highlighted: s.highlighted };
}

describe('C-J2 delphi_highlight_td()', () => {
    // [previous_score, current_score, highlight_only (undefined = argument omitted), expected]
    const table = [
        ['3', '5', undefined, { checked: '5', highlighted: ['3'] }, 'current beats previous; previous still highlighted'],
        ['3', '5', true, { checked: '5', highlighted: ['3'] }, 'highlight_only does not stop the current score being checked'],
        ['3', '', undefined, { checked: '3', highlighted: ['3'] }, 'no current score: previous pre-selected and highlighted'],
        ['3', '', false, { checked: '3', highlighted: ['3'] }, 'highlight_only false: previous pre-selected'],
        ['3', '', true, { checked: null, highlighted: ['3'] }, 'highlight_only true: previous highlighted, not pre-selected'],
        ['3', null, undefined, { checked: '3', highlighted: ['3'] }, 'current null counts as no current score'],
        [null, '2', undefined, { checked: '2', highlighted: [] }, 'no previous score: current checked, nothing highlighted'],
        ['', '2', undefined, { checked: '2', highlighted: [] }, "previous '' counts as no previous score"],
        ['', '', undefined, { checked: null, highlighted: [] }, "'' and '': no-op"],
        [null, null, undefined, { checked: null, highlighted: [] }, 'null and null: no-op'],
        ['7', '9', undefined, { checked: null, highlighted: [] }, 'scores that are not choice codes: nothing happens'],
    ];
    for (const [prev, cur, hl, expected, why] of table) {
        it(`prev=${JSON.stringify(prev)} current=${JSON.stringify(cur)} highlight_only=${hl === undefined ? '(default)' : hl}: ${why}`, (t) => {
            const env = setup(t);
            const args = hl === undefined ? ['f', prev, cur] : ['f', prev, cur, hl];
            assert.equal(call(env, 'delphi_highlight_td', ...args), undefined);
            assert.deepStrictEqual(state(env), expected);
            assert.deepStrictEqual(env.errors, []);
        });
    }

    it('the highlight is an inline #FFC20A background on the radio\'s parent element (span.choicehoriz)', (t) => {
        const env = setup(t);
        call(env, 'delphi_highlight_td', 'f', '3', '');
        const radio = env.document.querySelector('input[name="f___radio"][value="3"]');
        assert.equal(radio.parentElement.className, 'choicehoriz');
        assert.equal(radio.parentElement.style.backgroundColor, HIGHLIGHT);
        const others = Array.from(env.document.querySelectorAll('input[name="f___radio"]')).filter((r) => r !== radio);
        assert.ok(others.every((r) => r.parentElement.style.backgroundColor === ''), 'only the previous score is highlighted');
    });

    it('numbers work like strings (scores are matched through a [value="..."] selector)', (t) => {
        const env = setup(t);
        call(env, 'delphi_highlight_td', 'f', 3, 5);
        assert.deepStrictEqual(state(env), { checked: '5', highlighted: ['3'] });
    });

    it('a current score replaces a radio the server already checked', (t) => {
        const env = setup(t, { checked: '1' });
        call(env, 'delphi_highlight_td', 'f', '3', '5');
        assert.deepStrictEqual(state(env), { checked: '5', highlighted: ['3'] });
    });

    it('a no-op leaves a server-checked radio as it is', (t) => {
        const env = setup(t, { checked: '1' });
        call(env, 'delphi_highlight_td', 'f', '', '');
        assert.deepStrictEqual(state(env), { checked: '1', highlighted: [] });
    });

    for (const elmt of ['', null, 0]) {
        it(`no elmt (${JSON.stringify(elmt)}): returns at once, page unchanged`, (t) => {
            const env = setup(t);
            const before = env.document.body.innerHTML;
            assert.equal(call(env, 'delphi_highlight_td', elmt, '3', '5'), undefined);
            assert.equal(env.document.body.innerHTML, before);
            assert.deepStrictEqual(env.errors, []);
        });
    }

    it('a field that is not on the page: no error, nothing changes', (t) => {
        const env = setup(t);
        const before = env.document.body.innerHTML;
        call(env, 'delphi_highlight_td', 'other', '3', '5');
        assert.equal(env.document.body.innerHTML, before);
        assert.deepStrictEqual(env.errors, []);
    });

    // highlight_only is compared with `=== false`, and the default only applies to
    // `undefined`: any other value that is not the boolean false suppresses the
    // pre-select. The PHP hook always sends a boolean.
    for (const hl of [null, 0, '0', 'false']) {
        it(`highlight_only=${JSON.stringify(hl)} also suppresses the pre-select (strict === false) [@quirk]`, (t) => {
            const env = setup(t);
            call(env, 'delphi_highlight_td', 'f', '3', '', hl);
            assert.deepStrictEqual(state(env), { checked: null, highlighted: ['3'] });
        });
    }
});
