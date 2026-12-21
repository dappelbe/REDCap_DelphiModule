'use strict';

// Unit tests for tests/capture/live/replay.js: the offline step of the live security
// check, which replays saved live captures in jsdom against two sets of module scripts.
// Synthetic captures in the oracle file shape; the "vulnerable" scripts are a one-line
// mutant of the current Class script that parses a choice label as HTML again.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DEFAULT_MODULE_SCRIPTS, MODULE_ROOT } = require('../helpers/dom');
const { phpJsonEncode } = require('../helpers/oracle');
const { radioField, element } = require('../characterization/fixtures');
const { xssReplayVerdict } = require('../../capture/live/verdicts');
const {
    CAPTURE_FILES,
    v20SettingsSource,
    moduleScriptPaths,
    replayCapture,
    loadCaptures,
    runReplays,
} = require('../../capture/live/replay');

const PAYLOAD = "<img src=x onerror=alert('XSS-label')>";
const PAYLOAD_AS_HTML_TEXT = '&lt;img src=x onerror=alert(\'XSS-label\')&gt;';
const GROUPS = [{ name: 'Patients', score: '1', colour: '#FF0000' }];
const AMP_GROUPS = [{ name: 'Patient & Carers', score: '3,5,2', colour: '#FF8800' }];

/** A capture as live-security-check.mjs writes it (oracle file shape), settings as the 2.1.0 hook prints them. */
function capture({ context = 'data-entry', rows, elements }) {
    return {
        meta: {
            redcapVersion: '17.3.37',
            context,
            form: 'round_2',
            record: '1',
            url: context === 'survey' ? 'http://localhost/surveys/?s=REDACTED' : 'http://localhost/redcap_v17.3.37/DataEntry/index.php?pid=99&id=1&event_id=1&page=round_2',
            capturedAt: '2026-12-21T12:00:00.000Z',
        },
        settings: elements === undefined ? null : { elements },
        settingsSource: elements === undefined ? null : phpJsonEncode({ elements }),
        formHtml: `<form id="form" name="form" method="post"><div><table id="questiontable" class="form_border"><tbody>${rows.join('')}</tbody></table></div></form>`,
    };
}

const LABEL_CAPTURE = capture({
    rows: [radioField('r2_label_test', { codes: ['1', '2'], labels: ['Option A', PAYLOAD_AS_HTML_TEXT] })],
    elements: { r2_label_test: element('single', GROUPS) },
});

const AMP_CAPTURE = capture({
    rows: [radioField('r2_amp', { codes: ['1', '2', '3'] })],
    elements: { r2_amp: element('bar', AMP_GROUPS) },
});

/** The current Class script with the v2.0 label sink put back: the label text is parsed as HTML. */
function vulnerableScripts() {
    const [classPath, startupPath] = DEFAULT_MODULE_SCRIPTS;
    const code = fs.readFileSync(classPath, 'utf8');
    const fixed = ".text(values[i])";
    assert.ok(code.includes(fixed), 'fixture: the Class script no longer contains the fixed label call');
    return [{ filename: path.join(os.tmpdir(), 'mutant', path.basename(classPath)), code: code.replace(fixed, '.html(values[i])') }, startupPath];
}

describe('live check replay: v20SettingsSource()', () => {
    it('re-encodes captured 2.1.0 settings the way the v2.0 hook printed them (strings and keys HTML-escaped)', () => {
        const source = phpJsonEncode({ elements: { r2_amp: element('bar', AMP_GROUPS, { prevscore: null, highlight_only: true }) } });
        const v20 = JSON.parse(v20SettingsSource(source));
        const groups = v20.elements.r2_amp.groups;
        assert.equal(groups.group[0].name, 'Patient &amp; Carers');
        assert.equal(groups.prevscore, null);
        assert.equal(groups.highlight_only, true);
        assert.equal(JSON.parse(v20SettingsSource('{"a<b":"\'"}'))['a&lt;b'], '&#039;');
    });

    it('keeps "no settings" as null', () => {
        assert.equal(v20SettingsSource(null), null);
    });
});

describe('live check replay: moduleScriptPaths()', () => {
    it('returns the Class and start-up scripts of a folder, in load order', () => {
        assert.deepEqual(moduleScriptPaths(path.join(MODULE_ROOT, 'scripts')), DEFAULT_MODULE_SCRIPTS.slice());
    });

    it('throws when a script is missing', () => {
        assert.throws(() => moduleScriptPaths(os.tmpdir()), /REDCapDelphi_Class_v2\.0\.js/);
    });
});

describe('live check replay: replayCapture()', () => {
    it('current scripts: the label payload stays text, no <img onerror>', async () => {
        const out = await replayCapture(LABEL_CAPTURE, { scripts: DEFAULT_MODULE_SCRIPTS, settings: 'captured' });
        const f = out.analysis.fields.r2_label_test;
        assert.equal(f.rendered, true);
        assert.deepEqual(f.resultsTable.imgOnerror, []);
        assert.ok(f.resultsTable.rows.flat().includes(PAYLOAD));
        assert.equal(xssReplayVerdict(out.analysis, 'r2_label_test').verdict, 'clean');
        assert.deepEqual(out.errors, []);
        assert.deepEqual(out.signatures.settingsKeys, ['r2_label_test']);
    });

    it('vulnerable scripts: the same capture gives an <img onerror> in the results table', async () => {
        const out = await replayCapture(LABEL_CAPTURE, { scripts: vulnerableScripts(), settings: 'v2.0' });
        assert.equal(xssReplayVerdict(out.analysis, 'r2_label_test').verdict, 'XSS');
    });

    it('settings "captured" replays the hook output verbatim; "v2.0" replays the v2.0 encoding', async () => {
        const captured = await replayCapture(AMP_CAPTURE, { scripts: DEFAULT_MODULE_SCRIPTS, settings: 'captured' });
        assert.deepEqual(captured.analysis.fields.r2_amp.charts.map((c) => c.title), ['Patient & Carers']);
        const v20 = await replayCapture(AMP_CAPTURE, { scripts: DEFAULT_MODULE_SCRIPTS, settings: 'v2.0' });
        assert.deepEqual(v20.analysis.fields.r2_amp.charts.map((c) => c.title), ['Patient &amp; Carers']);
    });

    it('does not change the capture', async () => {
        const copy = JSON.parse(JSON.stringify(AMP_CAPTURE));
        await replayCapture(AMP_CAPTURE, { scripts: DEFAULT_MODULE_SCRIPTS, settings: 'v2.0' });
        assert.deepStrictEqual(AMP_CAPTURE, copy);
    });

    it('rejects an unknown settings mode', async () => {
        await assert.rejects(replayCapture(AMP_CAPTURE, { scripts: DEFAULT_MODULE_SCRIPTS, settings: 'raw' }), /settings/);
    });
});

describe('live check replay: loadCaptures() and runReplays()', () => {
    function outDir(t, files) {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'delphi-live-test-'));
        t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
        for (const [name, value] of Object.entries(files)) {
            fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
        }
        return dir;
    }

    it('reads the data entry and survey captures by their file names; a missing file is null', (t) => {
        const dir = outDir(t, { [CAPTURE_FILES.dataEntry]: LABEL_CAPTURE });
        const captures = loadCaptures(dir);
        assert.deepStrictEqual(captures.dataEntry, LABEL_CAPTURE);
        assert.equal(captures.survey, null);
    });

    it('replays each capture against the after scripts, and the before scripts when given', async () => {
        const survey = capture({
            context: 'survey',
            rows: [radioField('r2_label_test', { codes: ['1', '2'], labels: ['Option A', PAYLOAD_AS_HTML_TEXT] })],
            elements: { r2_label_test: element('single', GROUPS) },
        });
        const captures = { dataEntry: LABEL_CAPTURE, survey };
        const afterOnly = await runReplays(captures, { beforeScripts: null, afterScripts: DEFAULT_MODULE_SCRIPTS });
        assert.equal(afterOnly.before, null);
        assert.equal(xssReplayVerdict(afterOnly.after.dataEntry.analysis, 'r2_label_test').verdict, 'clean');
        assert.equal(xssReplayVerdict(afterOnly.after.survey.analysis, 'r2_label_test').verdict, 'clean');

        const both = await runReplays(captures, { beforeScripts: vulnerableScripts(), afterScripts: DEFAULT_MODULE_SCRIPTS });
        assert.equal(xssReplayVerdict(both.before.dataEntry.analysis, 'r2_label_test').verdict, 'XSS');
        assert.equal(xssReplayVerdict(both.before.survey.analysis, 'r2_label_test').verdict, 'XSS');
        assert.equal(xssReplayVerdict(both.after.dataEntry.analysis, 'r2_label_test').verdict, 'clean');
    });

    it('a missing capture gives a null replay', async () => {
        const out = await runReplays({ dataEntry: null, survey: null }, { beforeScripts: null, afterScripts: DEFAULT_MODULE_SCRIPTS });
        assert.deepEqual(out.after, { dataEntry: null, survey: null });
    });

    it('a replay that throws is reported as { analysis: null, error } and the others still run', async () => {
        // Re-encoding for the "before" replay parses the settings, so this one throws there.
        const broken = { ...LABEL_CAPTURE, settingsSource: '{not json' };
        const out = await runReplays({ dataEntry: broken, survey: LABEL_CAPTURE }, { beforeScripts: DEFAULT_MODULE_SCRIPTS, afterScripts: DEFAULT_MODULE_SCRIPTS });
        assert.equal(out.before.dataEntry.analysis, null);
        assert.match(out.before.dataEntry.error, /JSON/);
        assert.equal(xssReplayVerdict(out.before.dataEntry.analysis, 'r2_label_test').verdict, 'not run');
        assert.equal(xssReplayVerdict(out.before.survey.analysis, 'r2_label_test').verdict, 'clean');
    });
});
