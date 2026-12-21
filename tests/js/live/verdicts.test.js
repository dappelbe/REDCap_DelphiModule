'use strict';

// Unit tests for tests/capture/live/verdicts.js: how the live security check turns DOM
// analyses (analyseDelphiDom()), dialogs and the survey page checks into the
// before/after matrix. Synthetic analysis objects only.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
    CASES,
    xssReplayVerdict,
    liveXssVerdict,
    ampVerdict,
    surveyScopeVerdict,
    buildMatrix,
    formatMatrix,
    replayFidelity,
    isModuleConsoleEntry,
    saveTestVerdict,
} = require('../../capture/live/verdicts');

const PAYLOAD = "<img src=x onerror=alert('XSS-label')>";

/** One field as analyseDelphiDom() reports it. */
function field({ present = true, type = 'single', table = [['', 'A']], imgOnerror = [], img = imgOnerror, charts = [] } = {}) {
    const resultsTable = table === null ? null : { rows: table, img, imgOnerror };
    return {
        present,
        type,
        choiceLabels: [],
        resultsTable,
        charts,
        rendered: resultsTable !== null || charts.some((c) => c.hasInstance),
    };
}

function analysis(fields) {
    return { settingsKeys: Object.keys(fields), fields, imgOnerror: { inResults: [], elsewhere: [] } };
}

function capture(fields, { dialogs = [], surveyScope = null } = {}) {
    return { live: { analysis: analysis(fields), dialogs, surveyScope } };
}

const CLEAN_FIELDS = {
    r2_choice: field(),
    r2_label_test: field(),
    r2_deep_label: field(),
    r2_deep_piping: field(),
    r2_amp: field({ type: 'bar', table: null, charts: [{ id: 'r2_amp-0-graph', hasInstance: true, title: 'Patient & Carers' }, { id: 'r2_amp-1-graph', hasInstance: true, title: 'Clinicians' }] }),
    r2_amp_single: field({ table: [['', '1', '2', '3'], ['Patient & Carers', '', '', ''], ['Clinicians', '', '', '']] }),
    r2_save: field(),
};

const ABSENT_B = {
    inSettings: { r3_choice: false, 'ROUND-3-RESULTS': false },
    inSource: { r3_choice: false, 'ROUND-3-RESULTS': false },
    leakedToSettings: false,
    inSourceAnywhere: false,
};

describe('live check: case list', () => {
    it('covers the four payload cases, survey scope and the ampersand case', () => {
        assert.deepEqual(CASES.map((c) => c.label), ['XSS-label', 'XSS-piping', 'XSS-deep, label', 'XSS-deep, piping', 'Survey scope: r3_choice in survey', '& rendering']);
        const fields = Object.fromEntries(CASES.filter((c) => c.kind === 'xss').map((c) => [c.label, c.field]));
        assert.deepEqual(fields, { 'XSS-label': 'r2_label_test', 'XSS-piping': 'r2_choice', 'XSS-deep, label': 'r2_deep_label', 'XSS-deep, piping': 'r2_deep_piping' });
    });
});

describe('live check: xssReplayVerdict()', () => {
    it('XSS when an <img onerror> is in the field\'s results table', () => {
        const v = xssReplayVerdict(analysis({ f: field({ imgOnerror: ['<img src="x" onerror="alert(1)">'] }) }), 'f');
        assert.equal(v.verdict, 'XSS');
        assert.match(v.detail, /onerror/);
    });

    it('clean when the table rendered without one', () => {
        assert.equal(xssReplayVerdict(analysis({ f: field({ table: [['', PAYLOAD]] }) }), 'f').verdict, 'clean');
    });

    it('not rendered when the field is on the page but has no results table', () => {
        assert.equal(xssReplayVerdict(analysis({ f: field({ table: null }) }), 'f').verdict, 'not rendered');
    });

    it('missing when the field is not on the page, not run without an analysis', () => {
        assert.equal(xssReplayVerdict(analysis({ f: field({ present: false, table: null }) }), 'f').verdict, 'missing');
        assert.equal(xssReplayVerdict(analysis({}), 'f').verdict, 'missing');
        assert.equal(xssReplayVerdict(null, 'f').verdict, 'not run');
    });
});

describe('live check: liveXssVerdict()', () => {
    const xssLabel = CASES.find((c) => c.label === 'XSS-label');

    it('XSS when a dialog carries the case marker', () => {
        const v = liveXssVerdict(capture({ r2_label_test: field() }, { dialogs: [{ type: 'alert', message: 'XSS-label' }] }), xssLabel);
        assert.equal(v.verdict, 'XSS');
        assert.match(v.detail, /alert/);
    });

    it('XSS when the DOM holds an <img onerror> in the table, even without a dialog', () => {
        const v = liveXssVerdict(capture({ r2_label_test: field({ imgOnerror: ['<img onerror="x">'] }) }), xssLabel);
        assert.equal(v.verdict, 'XSS');
    });

    it('a dialog for another case does not count', () => {
        const v = liveXssVerdict(capture({ r2_label_test: field() }, { dialogs: [{ type: 'alert', message: 'XSS-piping' }] }), xssLabel);
        assert.equal(v.verdict, 'clean');
    });

    it('not rendered / missing pass through from the DOM check', () => {
        assert.equal(liveXssVerdict(capture({ r2_label_test: field({ table: null }) }), xssLabel).verdict, 'not rendered');
        assert.equal(liveXssVerdict(null, xssLabel).verdict, 'missing');
    });
});

describe('live check: ampVerdict()', () => {
    const amp = CASES.find((c) => c.kind === 'amp');

    it('ok when the table cell and the chart title both read "Patient & Carers"', () => {
        assert.equal(ampVerdict(analysis(CLEAN_FIELDS), amp).verdict, 'ok');
    });

    it('wrong when the chart title shows the HTML entity', () => {
        const fields = { ...CLEAN_FIELDS, r2_amp: field({ type: 'bar', table: null, charts: [{ id: 'r2_amp-0-graph', hasInstance: true, title: 'Patient &amp; Carers' }] }) };
        const v = ampVerdict(analysis(fields), amp);
        assert.equal(v.verdict, 'wrong');
        assert.match(v.detail, /chart.*Patient &amp; Carers/);
    });

    it('wrong when the table cell shows the HTML entity', () => {
        const fields = { ...CLEAN_FIELDS, r2_amp_single: field({ table: [['', '1'], ['Patient &amp; Carers', '']] }) };
        assert.equal(ampVerdict(analysis(fields), amp).verdict, 'wrong');
    });

    it('not rendered without a table or without a chart; not run without an analysis', () => {
        assert.equal(ampVerdict(analysis({ ...CLEAN_FIELDS, r2_amp: field({ type: 'bar', table: null, charts: [] }) }), amp).verdict, 'not rendered');
        assert.equal(ampVerdict(analysis({ ...CLEAN_FIELDS, r2_amp_single: field({ table: null }) }), amp).verdict, 'not rendered');
        assert.equal(ampVerdict(null, amp).verdict, 'not run');
    });
});

describe('live check: surveyScopeVerdict()', () => {
    it('absent / leaked into the settings / page source only / missing', () => {
        assert.equal(surveyScopeVerdict(ABSENT_B).verdict, 'absent');
        assert.equal(surveyScopeVerdict({ ...ABSENT_B, inSettings: { r3_choice: true, 'ROUND-3-RESULTS': true }, leakedToSettings: true, inSourceAnywhere: true }).verdict, 'LEAKED');
        assert.equal(surveyScopeVerdict({ ...ABSENT_B, inSource: { r3_choice: true, 'ROUND-3-RESULTS': false }, inSourceAnywhere: true }).verdict, 'source only');
        assert.equal(surveyScopeVerdict(null).verdict, 'missing');
    });
});

describe('live check: buildMatrix()', () => {
    function inputs({ beforeFields = CLEAN_FIELDS, liveDialogs = [], surveyScope = ABSENT_B } = {}) {
        return {
            live: {
                dataEntry: capture(CLEAN_FIELDS, { dialogs: liveDialogs }),
                survey: capture(CLEAN_FIELDS, { surveyScope }),
            },
            replay: {
                before: { dataEntry: { analysis: analysis(beforeFields) }, survey: { analysis: analysis(beforeFields) } },
                after: { dataEntry: { analysis: analysis(CLEAN_FIELDS) }, survey: { analysis: analysis(CLEAN_FIELDS) } },
            },
        };
    }

    it('one row per case and context, survey scope once (survey)', () => {
        const rows = buildMatrix(inputs());
        assert.equal(rows.length, 11);
        assert.deepEqual(rows.map((r) => `${r.case}|${r.context}`), [
            'XSS-label|data entry', 'XSS-piping|data entry', 'XSS-deep, label|data entry', 'XSS-deep, piping|data entry', '& rendering|data entry',
            'XSS-label|survey', 'XSS-piping|survey', 'XSS-deep, label|survey', 'XSS-deep, piping|survey', '& rendering|survey',
            'Survey scope: r3_choice in survey|survey',
        ]);
        assert.ok(rows.every((r) => r.pass === true), JSON.stringify(rows.filter((r) => !r.pass)));
    });

    it('records the before column without letting it decide pass/fail', () => {
        const beforeFields = { ...CLEAN_FIELDS, r2_choice: field({ imgOnerror: ['<img onerror="alert(\'XSS-piping\')">'] }) };
        const row = buildMatrix(inputs({ beforeFields })).find((r) => r.case === 'XSS-piping' && r.context === 'data entry');
        assert.equal(row.before.verdict, 'XSS');
        assert.equal(row.afterReplay.verdict, 'clean');
        assert.equal(row.afterLive.verdict, 'clean');
        assert.equal(row.pass, true);
    });

    it('fails a row on a live alert or a leak', () => {
        const rows = buildMatrix(inputs({ liveDialogs: [{ type: 'alert', message: 'XSS-label' }], surveyScope: { ...ABSENT_B, inSettings: { r3_choice: true, 'ROUND-3-RESULTS': false }, leakedToSettings: true } }));
        assert.equal(rows.find((r) => r.case === 'XSS-label' && r.context === 'data entry').pass, false);
        assert.equal(rows.find((r) => r.case === 'XSS-label' && r.context === 'survey').pass, true);
        assert.equal(rows.find((r) => r.case.startsWith('Survey scope')).pass, false);
    });

    it('survey scope is not replayable (server side): before and after-replay say so', () => {
        const row = buildMatrix(inputs()).find((r) => r.case.startsWith('Survey scope'));
        assert.equal(row.before.verdict, 'n/a');
        assert.equal(row.afterReplay.verdict, 'n/a');
        assert.equal(row.afterLive.verdict, 'absent');
    });

    it('a missing before replay shows as not run; a missing live capture fails the row', () => {
        const input = inputs();
        input.replay.before = null;
        input.live.survey = null;
        const rows = buildMatrix(input);
        assert.ok(rows.every((r) => r.case.startsWith('Survey scope') || r.before.verdict === 'not run'));
        assert.equal(rows.find((r) => r.case === 'XSS-label' && r.context === 'survey').pass, false);
        assert.equal(rows.find((r) => r.case.startsWith('Survey scope')).afterLive.verdict, 'missing');
    });
});

describe('live check: replayFidelity()', () => {
    const sig = (fields, footerText = 'x - DelphiModule v2.0') => ({ fields, footerText, settingsKeys: Object.keys(fields) });

    it('equal when every field signature of the live page matches the replay', () => {
        assert.deepEqual(replayFidelity(sig({ a: { present: true } }), sig({ a: { present: true } })), { equal: true, differingFields: [] });
    });

    it('lists the fields that differ (or are missing on one side)', () => {
        const out = replayFidelity(sig({ a: { present: true }, b: { present: true } }), sig({ a: { present: false } }));
        assert.deepEqual(out, { equal: false, differingFields: ['a', 'b'] });
    });

    it('null when either side is missing', () => {
        assert.equal(replayFidelity(null, sig({})), null);
        assert.equal(replayFidelity(sig({}), null), null);
    });
});

describe('live check: formatMatrix()', () => {
    it('prints a header and one line per row', () => {
        const rows = buildMatrix({
            live: { dataEntry: capture(CLEAN_FIELDS), survey: capture(CLEAN_FIELDS, { surveyScope: ABSENT_B }) },
            replay: { before: null, after: { dataEntry: { analysis: analysis(CLEAN_FIELDS) }, survey: { analysis: analysis(CLEAN_FIELDS) } } },
        });
        const text = formatMatrix(rows);
        const lines = text.split('\n');
        assert.match(lines[0], /Case.*Context.*Before.*After.*replay.*After.*live.*Pass/i);
        assert.equal(lines.filter((l) => /XSS-label/.test(l)).length, 2);
        assert.ok(text.includes('& rendering'));
        assert.ok(text.includes('not run'));
    });
});

describe('live check: isModuleConsoleEntry()', () => {
    it('true for a console entry from the module scripts (by location or by stack text)', () => {
        assert.equal(isModuleConsoleEntry({ text: 'x', url: 'http://h/modules/REDCap_DelphiModule_v2.0/scripts/REDCapDelphi_Class_v2.0.js?1712' }), true);
        assert.equal(isModuleConsoleEntry({ text: 'TypeError: a is undefined\n    at http://h/modules/REDCap_DelphiModule_v2.0/scripts/REDCapDelphi_jQuery_v2.0.js:3:9', url: '' }), true);
        assert.equal(isModuleConsoleEntry({ text: 'x', url: 'http://h/modules/REDCap_DelphiModule_v2.0/scripts/echarts-6.1.0.min.js' }), true);
    });

    it('false for REDCap\'s own and other pages\' messages', () => {
        assert.equal(isModuleConsoleEntry({ text: 'Failed to load resource: 404', url: 'http://h/redcap_v17.3.37/Resources/js/base.js' }), false);
        assert.equal(isModuleConsoleEntry({ text: 'x', url: '' }), false);
        assert.equal(isModuleConsoleEntry({ text: 'x', url: 'http://h/modules/other_module_v1.0/x.js' }), false);
    });
});

describe('live check: saveTestVerdict()', () => {
    const GOOD = {
        chosen: '3',
        valueBefore: '',
        afterSave: { value: '3', radioChecked: '3', rendered: true, pageErrors: [], moduleConsoleErrors: [], dialogs: [] },
    };

    it('passes when the value was saved, is shown again, the display renders and nothing went wrong', () => {
        assert.deepEqual(saveTestVerdict(GOOD), { pass: true, problems: [] });
    });

    it('lists every problem', () => {
        const out = saveTestVerdict({
            chosen: '3',
            valueBefore: '',
            afterSave: { value: '', radioChecked: null, rendered: false, pageErrors: [{ message: 'boom' }], moduleConsoleErrors: [{ text: 'bad' }], dialogs: [{ type: 'alert', message: 'hi' }] },
        });
        assert.equal(out.pass, false);
        assert.equal(out.problems.length, 6);
        assert.ok(out.problems.some((p) => /value/.test(p) && /"3"/.test(p)));
        assert.ok(out.problems.some((p) => /render/.test(p)));
        assert.ok(out.problems.some((p) => /boom/.test(p)));
        assert.ok(out.problems.some((p) => /bad/.test(p)));
        assert.ok(out.problems.some((p) => /dialog/.test(p)));
    });

    it('fails when the chosen value equals the value before (the save would prove nothing)', () => {
        const out = saveTestVerdict({ ...GOOD, valueBefore: '3' });
        assert.equal(out.pass, false);
        assert.match(out.problems[0], /already/);
    });

    it('fails when the save step did not finish', () => {
        assert.deepEqual(saveTestVerdict(null), { pass: false, problems: ['the save test did not run'] });
        const out = saveTestVerdict({ chosen: '3', valueBefore: '', error: 'Timeout 60000ms exceeded', afterSave: null });
        assert.equal(out.pass, false);
        assert.ok(out.problems.some((p) => /Timeout/.test(p)));
    });
});
