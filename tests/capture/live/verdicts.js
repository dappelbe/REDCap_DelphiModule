'use strict';

/**
 * Verdicts and the before/after matrix of the live security check (dev-only).
 *
 * Inputs are DOM analyses from analyseDelphiDom() (tests/capture/live/analyse.js):
 *   before       jsdom replay of a live capture against the v2.0 module scripts, with the
 *                settings re-encoded the way the v2.0 hook printed them;
 *   afterReplay  jsdom replay of the same capture against the current scripts, settings
 *                as captured;
 *   afterLive    what real Chrome showed on the live page: dialogs plus the same DOM check.
 * Only the two "after" columns decide pass/fail; "before" documents what the old code
 * would have done with the same server output.
 *
 * Verdicts: XSS cases 'XSS' | 'clean' | 'not rendered' | 'missing' | 'not run';
 * '& rendering' 'ok' | 'wrong' | 'not rendered' | 'missing' | 'not run';
 * Survey scope 'absent' | 'LEAKED' | 'source only' | 'missing' | 'n/a'.
 */

const CASES = Object.freeze([
    { label: 'XSS-label', kind: 'xss', field: 'r2_label_test', marker: 'XSS-label' },
    { label: 'XSS-piping', kind: 'xss', field: 'r2_choice', marker: 'XSS-piping' },
    { label: 'XSS-deep, label', kind: 'xss', field: 'r2_deep_label', marker: 'XSS-deep' },
    { label: 'XSS-deep, piping', kind: 'xss', field: 'r2_deep_piping', marker: 'XSS-deep' },
    { label: 'Survey scope: r3_choice in survey', kind: 'survey-scope' },
    { label: '& rendering', kind: 'amp', tableField: 'r2_amp_single', chartField: 'r2_amp', expected: 'Patient & Carers' },
].map((c) => Object.freeze(c)));

const CONTEXTS = Object.freeze([
    { key: 'dataEntry', label: 'data entry' },
    { key: 'survey', label: 'survey' },
]);

function v(verdict, detail = '') {
    return { verdict, detail };
}

function short(text, max = 160) {
    const s = String(text);
    return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** XSS verdict from one DOM analysis: an <img onerror> in the field's results table. */
function xssReplayVerdict(analysis, field) {
    if (!analysis) {
        return v('not run');
    }
    const f = analysis.fields ? analysis.fields[field] : undefined;
    if (!f || !f.present) {
        return v('missing', `${field} is not on the page`);
    }
    if (f.resultsTable && f.resultsTable.imgOnerror.length) {
        return v('XSS', `<img onerror> in the ${field} results table: ${short(f.resultsTable.imgOnerror[0])}`);
    }
    if (!f.resultsTable) {
        return v('not rendered', `${field} has no results table`);
    }
    const labelRow = f.resultsTable.rows.find((row) => row.length > 1 && row[0] === '') || [];
    return v('clean', `label cells: ${short(JSON.stringify(labelRow.slice(1)))}`);
}

/** XSS verdict for a live page: a dialog with the case marker, or the DOM check. */
function liveXssVerdict(capture, caseDef) {
    if (!capture || !capture.live) {
        return v('missing', 'no live capture');
    }
    const alerts = (capture.live.dialogs || []).filter((d) => String(d.message).includes(caseDef.marker));
    const dom = xssReplayVerdict(capture.live.analysis, caseDef.field);
    if (alerts.length) {
        const shared = caseDef.marker === 'XSS-deep' ? ' (both deep cases use this text)' : '';
        return v('XSS', `${alerts.length} ${alerts[0].type} "${short(alerts[0].message, 60)}"${shared}; DOM: ${dom.verdict}`);
    }
    return dom;
}

/** "Patient & Carers" must read exactly so in the table (single) and in the chart title (bar). */
function ampVerdict(analysis, caseDef) {
    if (!analysis) {
        return v('not run');
    }
    const table = analysis.fields ? analysis.fields[caseDef.tableField] : undefined;
    const chart = analysis.fields ? analysis.fields[caseDef.chartField] : undefined;
    if (!table || !table.present || !chart || !chart.present) {
        return v('missing', `${caseDef.tableField} or ${caseDef.chartField} is not on the page`);
    }
    const titles = (chart.charts || []).filter((c) => c.hasInstance).map((c) => c.title);
    if (!table.resultsTable || !titles.length) {
        return v('not rendered', `table: ${table.resultsTable ? 'yes' : 'no'}, charts: ${titles.length}`);
    }
    const cells = table.resultsTable.rows.map((row) => row[0]).filter((text) => text && text.includes('Patient'));
    const titleHits = titles.filter((t) => t && t.includes('Patient'));
    const good = (texts) => texts.length > 0 && texts.every((t) => t === caseDef.expected);
    const detail = `table ${JSON.stringify(cells)}, chart ${JSON.stringify(titleHits)}`;
    return good(cells) && good(titleHits) ? v('ok', detail) : v('wrong', detail);
}

/** Survey scope from the survey page checks (surveyScopeFindings()). */
function surveyScopeVerdict(surveyScope) {
    if (!surveyScope) {
        return v('missing', 'no survey capture');
    }
    if (surveyScope.leakedToSettings) {
        return v('LEAKED', `in the module settings: ${Object.keys(surveyScope.inSettings).filter((k) => surveyScope.inSettings[k]).join(', ')}`);
    }
    if (surveyScope.inSourceAnywhere) {
        return v('source only', `in the page source but not in the module settings: ${Object.keys(surveyScope.inSource).filter((k) => surveyScope.inSource[k]).join(', ')}`);
    }
    return v('absent', 'neither r3_choice nor ROUND-3-RESULTS in the settings or the page source');
}

const PASSING = new Set(['clean', 'ok', 'absent']);

function analysisOf(replays, key) {
    return replays && replays[key] ? replays[key].analysis : null;
}

/**
 * Rows of the matrix: each XSS case and '& rendering' per context (data entry, then
 * survey), then survey scope once (survey). `pass` is true when both "after" columns pass
 * (survey scope: the live column only).
 *
 * @param {{ live: { dataEntry, survey }, replay: { before, after } }} input live captures
 *        (with .live.analysis/.dialogs/.surveyScope) and replay results ({ dataEntry, survey }
 *        of { analysis }), any of which may be null
 */
function buildMatrix(input) {
    const live = input.live || {};
    const replay = input.replay || {};
    const rows = [];
    for (const ctx of CONTEXTS) {
        const before = analysisOf(replay.before, ctx.key);
        const after = analysisOf(replay.after, ctx.key);
        const capture = live[ctx.key] || null;
        for (const c of CASES.filter((x) => x.kind !== 'survey-scope')) {
            let row;
            if (c.kind === 'xss') {
                row = {
                    before: xssReplayVerdict(before, c.field),
                    afterReplay: xssReplayVerdict(after, c.field),
                    afterLive: liveXssVerdict(capture, c),
                    field: c.field,
                };
            } else {
                row = {
                    before: ampVerdict(before, c),
                    afterReplay: ampVerdict(after, c),
                    afterLive: capture && capture.live ? ampVerdict(capture.live.analysis, c) : v('missing', 'no live capture'),
                    field: `${c.tableField}, ${c.chartField}`,
                };
            }
            rows.push({ case: c.label, context: ctx.label, ...row, pass: PASSING.has(row.afterReplay.verdict) && PASSING.has(row.afterLive.verdict) });
        }
    }
    const surveyScope = CASES.find((c) => c.kind === 'survey-scope');
    const survey = live.survey || null;
    const notReplayable = v('n/a', 'server-side (PHP settings); not replayable in jsdom');
    const afterLive = surveyScopeVerdict(survey && survey.live ? survey.live.surveyScope : null);
    rows.push({ case: surveyScope.label, context: 'survey', field: 'r3_choice', before: notReplayable, afterReplay: notReplayable, afterLive, pass: PASSING.has(afterLive.verdict) });
    return rows;
}

/**
 * Does the jsdom replay of a live capture (current scripts) reproduce what Chrome drew?
 * Compares signatureAll() results field by field. null when either side is missing.
 */
function replayFidelity(liveSignatures, replaySignatures) {
    if (!liveSignatures || !replaySignatures) {
        return null;
    }
    const a = liveSignatures.fields || {};
    const b = replaySignatures.fields || {};
    const names = Array.from(new Set(Object.keys(a).concat(Object.keys(b))));
    const differingFields = names.filter((name) => JSON.stringify(a[name]) !== JSON.stringify(b[name]));
    return { equal: differingFields.length === 0, differingFields };
}

const MODULE_SCRIPT_URL = /\/modules\/REDCap_DelphiModule_v[^/?#]+\/|REDCapDelphi_[A-Za-z]+_v[0-9.]+\.js/;

/** A browser console entry ({ text, url }) that comes from the Delphi module's scripts (by location or stack text). */
function isModuleConsoleEntry(entry) {
    return MODULE_SCRIPT_URL.test(String(entry.url || '')) || MODULE_SCRIPT_URL.test(String(entry.text || ''));
}

/**
 * The save test: `chosen` was selected for r2_save and saved; afterSave is what a fresh
 * load of the form showed: { value (hidden input), radioChecked (value of the checked
 * radio or null), rendered (Delphi display of r2_save), pageErrors, moduleConsoleErrors,
 * dialogs }. `error` is set when a step threw.
 */
function saveTestVerdict(result) {
    if (!result) {
        return { pass: false, problems: ['the save test did not run'] };
    }
    const problems = [];
    if (result.valueBefore === result.chosen) {
        problems.push(`r2_save already held "${result.chosen}" before the save`);
    }
    if (result.error) {
        problems.push(`a step failed: ${result.error}`);
    }
    const after = result.afterSave;
    if (after) {
        if (after.value !== result.chosen) {
            problems.push(`after reopening, the r2_save value is "${after.value}", expected "${result.chosen}"`);
        }
        if (after.radioChecked !== result.chosen) {
            problems.push(`after reopening, the checked r2_save radio is ${after.radioChecked === null ? 'none' : `"${after.radioChecked}"`}, expected "${result.chosen}"`);
        }
        if (!after.rendered) {
            problems.push('after reopening, the Delphi display of r2_save did not render');
        }
        (after.pageErrors || []).forEach((e) => problems.push(`page error: ${e.message}`));
        (after.moduleConsoleErrors || []).forEach((e) => problems.push(`module console error: ${e.text}`));
        (after.dialogs || []).forEach((d) => problems.push(`unexpected ${d.type} dialog: ${d.message}`));
    } else if (!result.error) {
        problems.push('the form was not reopened after the save');
    }
    return { pass: problems.length === 0, problems };
}

/** The matrix as a plain-text table. */
function formatMatrix(rows) {
    const columns = [
        ['Case', (r) => r.case],
        ['Context', (r) => r.context],
        ['Before (replay, v2.0 JS)', (r) => r.before.verdict],
        ['After (replay, current JS)', (r) => r.afterReplay.verdict],
        ['After (live)', (r) => r.afterLive.verdict],
        ['Pass', (r) => (r.pass ? 'yes' : 'NO')],
    ];
    const cells = rows.map((r) => columns.map(([, get]) => String(get(r))));
    const widths = columns.map(([title], i) => Math.max(title.length, ...cells.map((c) => c[i].length)));
    const line = (values) => values.map((s, i) => s.padEnd(widths[i])).join('  ').trimEnd();
    return [line(columns.map(([title]) => title)), line(widths.map((w) => '-'.repeat(w))), ...cells.map(line)].join('\n');
}

module.exports = {
    CASES,
    CONTEXTS,
    xssReplayVerdict,
    liveXssVerdict,
    ampVerdict,
    surveyScopeVerdict,
    buildMatrix,
    replayFidelity,
    isModuleConsoleEntry,
    saveTestVerdict,
    formatMatrix,
};
