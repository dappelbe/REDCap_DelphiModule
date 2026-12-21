'use strict';

// A pre-selected previous-round rating must be what REDCap saves.
//
// REDCap prints a radio field as radios named FIELD___radio plus a hidden
// <input name="FIELD" class="hiddenradio">. Only the hidden input is saved
// (DataEntry::saveRecord() skips FIELD___radio), and only the radio's own onclick
// copies a choice into it. When there is no current answer, delphi_highlight_td()
// pre-selects the previous rating; if the hidden input stays empty, a participant who
// keeps that rating and clicks "Next page" is saved as missing.
//
// Part 1 uses hand-built pages with REDCap's onclick; part 2 replays every captured
// REDCap page (tests/oracle, 2.1.0 captures) with REDCap's own handlers live; part 3
// checks the saved values the capture tool read in Chrome on live REDCap.
// jsdom compiles inline handlers only with runScripts: 'dangerously', and lacks the
// browser's document.forms['form'].FIELD access, which enableFormNamedAccess() adds.

const { describe, it } = require('node:test');
const { JSDOM } = require('jsdom');
const assert = require('node:assert/strict');
const { enableFormNamedAccess } = require('../helpers/dom');
const { listOracleFiles, loadOracle, replay, applyFieldEmbedding } = require('../helpers/oracle');
const {
    redcapRadioOnclick, radioField, matrixHeader, matrixField, embedHost, page, element, moduleEnv, sig,
} = require('../characterization/fixtures');

const GROUP = [{ name: 'G1', score: '1', colour: '#FF0000' }];

/** REDCap's globals that a radio onclick may call; each call is recorded. */
function stubRedcapGlobals(window) {
    const calls = [];
    window.calculate = (field) => {
        calls.push(['calculate', field]);
    };
    window.doBranching = (field) => {
        calls.push(['doBranching', field]);
    };
    return calls;
}

/** The value REDCap will save for FIELD: its hidden input's current value. */
function saved(env, field) {
    const inputs = Array.from(env.document.getElementsByName(field)).filter((el) => el.classList.contains('hiddenradio'));
    assert.equal(inputs.length, 1, `one hidden input named ${field}`);
    return inputs[0].value;
}

/** Each Delphi type that pre-selects, with a page REDCap would print for field f. */
const TYPES = [
    ['single', (o) => [radioField('f', o)]],
    ['bar', (o) => [radioField('f', o)]],
    ['single-matrix', (o) => [matrixHeader('grp'), matrixField('f', 'grp', o)]],
    ['matrix-bar', (o) => [matrixHeader('grp'), matrixField('f', 'grp', o)]],
    ['single-matrix-embed', (o) => [embedHost('host', ['f']), matrixHeader('grp'), matrixField('f', 'grp', { hidden: true, ...o })], true],
    ['matrix-bar-embed', (o) => [embedHost('host', ['f']), matrixHeader('grp'), matrixField('f', 'grp', { hidden: true, ...o })], true],
];

/**
 * Run both module scripts on a page with field f, as REDCap would: REDCap's field
 * embedding first (embed types), then the module's document-ready start-up.
 */
async function run(t, { type = 'single', rows, embed = false, scores, runScripts = 'dangerously' }) {
    const env = moduleEnv(page(rows), { settings: { elements: { f: element(type, GROUP, scores) } }, runScripts });
    t.after(() => env.close());
    enableFormNamedAccess(env.window);
    const redcapCalls = stubRedcapGlobals(env.window);
    const events = [];
    env.$(env.document).on('click change', 'input', function (e) {
        events.push(`${e.type} ${this.name}`);
    });
    if (embed) {
        assert.deepStrictEqual(applyFieldEmbedding(env.window, { isSurveyPage: false }), ['f']);
    }
    await env.ready();
    await env.clock.tickAsync(1000);
    return { env, redcapCalls, events };
}

const PRESELECT = { prevscore: '3', current_score: '', highlight_only: false };

describe('pre-selected previous rating: REDCap saves it', () => {
    for (const [type, rowsFor, embed = false] of TYPES) {
        it(`${type}: no current answer, so the previous rating is checked and is the saved value`, async (t) => {
            const { env } = await run(t, { type, rows: rowsFor({ onclick: redcapRadioOnclick('f') }), embed, scores: PRESELECT });
            assert.equal(sig(env, 'f').checked, '3');
            assert.equal(saved(env, 'f'), '3', 'REDCap saves the hidden input, so it must hold the pre-selected rating');
            assert.deepStrictEqual(env.errors, []);
        });
    }

    it('a field that feeds a calculation and branching: REDCap\'s calculate() and doBranching() run, as on a click', async (t) => {
        const onclick = redcapRadioOnclick('f', { calc: true, branching: true });
        const { env, redcapCalls } = await run(t, { rows: [radioField('f', { onclick })], scores: PRESELECT });
        assert.equal(saved(env, 'f'), '3');
        assert.deepStrictEqual(redcapCalls, [['calculate', 'f'], ['doBranching', 'f']]);
    });

    it('no click or change event is fired (on surveys that would auto-scroll the page and mark the form as changed)', async (t) => {
        const { env, events } = await run(t, { rows: [radioField('f', { onclick: redcapRadioOnclick('f') })], scores: PRESELECT });
        assert.equal(saved(env, 'f'), '3');
        assert.deepStrictEqual(events, []);
    });

    it('a radio printed without REDCap\'s onclick still gets its saved value set', async (t) => {
        const { env } = await run(t, { rows: [radioField('f')], scores: PRESELECT, runScripts: 'outside-only' });
        assert.equal(sig(env, 'f').checked, '3');
        assert.equal(saved(env, 'f'), '3');
    });
});

describe('pre-selected previous rating: what must not change', () => {
    const onclick = redcapRadioOnclick('f', { calc: true, branching: true });

    it('highlight_only: the previous rating is highlighted, not checked, and nothing is saved or recalculated', async (t) => {
        const scores = { ...PRESELECT, highlight_only: true };
        const { env, redcapCalls } = await run(t, { rows: [radioField('f', { onclick })], scores });
        assert.deepStrictEqual({ checked: sig(env, 'f').checked, highlighted: sig(env, 'f').highlighted }, { checked: null, highlighted: ['3'] });
        assert.equal(saved(env, 'f'), '');
        assert.deepStrictEqual(redcapCalls, []);
    });

    it('a current answer: it stays checked and saved, and nothing is recalculated', async (t) => {
        const scores = { ...PRESELECT, current_score: '5' };
        const { env, redcapCalls } = await run(t, { rows: [radioField('f', { onclick, checked: '5' })], scores });
        assert.equal(sig(env, 'f').checked, '5');
        assert.equal(saved(env, 'f'), '5');
        assert.deepStrictEqual(redcapCalls, []);
    });

    it('REDCap printed a saved answer while current_score is empty (e.g. a repeat instance): the saved answer is kept', async (t) => {
        // The hook reads the current answer from the non-repeating slot only, so on a
        // repeat instance current_score can be '' while REDCap prints the instance's answer.
        const { env, redcapCalls } = await run(t, { rows: [radioField('f', { onclick, checked: '4' })], scores: PRESELECT });
        assert.deepStrictEqual({ checked: sig(env, 'f').checked, highlighted: sig(env, 'f').highlighted }, { checked: '4', highlighted: ['3'] });
        assert.equal(saved(env, 'f'), '4');
        assert.deepStrictEqual(redcapCalls, []);
    });

    it('a previous score that is not one of the choices: nothing is checked or saved', async (t) => {
        const { env, redcapCalls } = await run(t, { rows: [radioField('f', { onclick })], scores: { ...PRESELECT, prevscore: '7' } });
        assert.equal(sig(env, 'f').checked, null);
        assert.equal(saved(env, 'f'), '');
        assert.deepStrictEqual(redcapCalls, []);
    });
});

describe('every captured REDCap page: the saved value matches the checked radio', () => {
    // Pre-select cases in the 2.1.0 captures: a Delphi field REDCap printed with no
    // saved answer that has a radio checked once the module has run.
    const EXPECTED_PRESELECTS = { '17.3.37': 12, '17.0.8': 3 };
    const preselects = {};

    for (const { version, file } of listOracleFiles({ moduleVersion: '2.1.0' })) {
        it(`${version} ${file}`, async () => {
            const oracle = loadOracle(version, file, { moduleVersion: '2.1.0' });
            const baseline = await replay(oracle);
            const out = await replay(oracle, {
                runScripts: 'dangerously',
                keepEnv: true,
                prepare: (env) => {
                    enableFormNamedAccess(env.window);
                    stubRedcapGlobals(env.window);
                },
            });
            try {
                const doc = out.env.document;
                const mismatches = [];
                for (const field of out.signatures.settingsKeys) {
                    const hidden = Array.from(doc.getElementsByName(field)).filter((el) => el.classList.contains('hiddenradio'));
                    const checked = Array.from(doc.getElementsByName(`${field}___radio`)).find((r) => r.checked);
                    if (hidden.length !== 1 || !checked) {
                        continue;
                    }
                    if (hidden[0].getAttribute('value') === '') {
                        preselects[version] = (preselects[version] || 0) + 1;
                    }
                    if (hidden[0].value !== checked.value) {
                        mismatches.push(`${field}: checked ${checked.value}, saved ${JSON.stringify(hidden[0].value)}`);
                    }
                }
                assert.deepStrictEqual(mismatches, []);
                assert.deepStrictEqual(out.errors, baseline.errors, 'REDCap\'s live handlers add no errors');
                assert.deepStrictEqual(out.signatures, baseline.signatures, 'the page looks the same');
            } finally {
                out.env.close();
            }
        });
    }

    it('the captures exercise the pre-select on both REDCap versions', () => {
        assert.deepStrictEqual(preselects, EXPECTED_PRESELECTS);
    });
});

describe('live REDCap (2.1.0 captures, read in Chrome): the saved value matches the checked radio', () => {
    // savedValues is what tests/capture/capture-oracle.mjs read from each field's hidden
    // input after the module ran: what REDCap would have saved had the page been submitted.
    const EXPECTED_PRESELECTS = { '17.3.37': 12, '17.0.8': 3 };
    const preselects = {};

    for (const { version, file } of listOracleFiles({ moduleVersion: '2.1.0' })) {
        it(`${version} ${file}`, () => {
            const oracle = loadOracle(version, file, { moduleVersion: '2.1.0' });
            if (oracle.settings === null) {
                assert.equal(oracle.savedValues, null, 'a page without Delphi fields has no saved values to read');
                return;
            }
            assert.ok(oracle.savedValues !== null && typeof oracle.savedValues === 'object', 'the capture recorded savedValues');
            const printed = JSDOM.fragment(oracle.formHtml);
            const mismatches = [];
            for (const [field, signature] of Object.entries(oracle.signatures.fields)) {
                if (signature.checked === null) {
                    continue;
                }
                const hidden = printed.querySelector(`input.hiddenradio[name="${field}"]`);
                if (hidden && hidden.getAttribute('value') === '') {
                    preselects[version] = (preselects[version] || 0) + 1;
                }
                if (oracle.savedValues[field] !== signature.checked) {
                    mismatches.push(`${field}: checked ${signature.checked}, saved ${JSON.stringify(oracle.savedValues[field])}`);
                }
            }
            assert.deepStrictEqual(mismatches, []);
        });
    }

    it('the live captures exercise the pre-select on both REDCap versions', () => {
        assert.deepStrictEqual(preselects, EXPECTED_PRESELECTS);
    });
});
