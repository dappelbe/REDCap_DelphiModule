'use strict';

// Unit tests for tests/capture/compare.mjs, the tool that compares two module
// versions' live captures (tests/oracle/<redcap>/<label>/*.json) against the
// allow-list tests/capture/intended-changes.json. Every capture here is a small
// synthetic one built in this file; the allow-list is the committed one, so these
// tests also pin what each of its entries allows.

const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const CAPTURE_DIR = path.join(__dirname, '..', '..', 'capture');
const ALLOW_PATH = path.join(CAPTURE_DIR, 'intended-changes.json');

let compare;
let allowList;
before(async () => {
    compare = await import('../../capture/compare.mjs');
    allowList = compare.loadAllowList(ALLOW_PATH);
});

const NEW = '17.3.37';
const OLD = '17.0.8';
const SETTINGS_ID = 'settings-raw-hex-json';
const TITLE_ID = 'chart-title-decoded';
const F1_ID = 'f1-missing-embed-error-gone';
const ECHARTS_ID = 'echarts-6.1.0-script';
const FOOTER_ID = 'footer-version-2.1.0';
const F1_PAGE = 'survey-default_matrix_display-r1';

/* ------------------------------------------------------------------------ */
/* Synthetic captures                                                        */
/* ------------------------------------------------------------------------ */

const AUDIT = '/modules/Redcap_System_Audit_Module_v0.1/resources/js/footer-injector.js';
const DELPHI = '/modules/REDCap_DelphiModule_v2.0/scripts';
const V20_SCRIPTS = [AUDIT, `${DELPHI}/echarts-5.5.6.min.js`, `${DELPHI}/REDCapDelphi_Class_v2.0.js`, `${DELPHI}/REDCapDelphi_jQuery_v2.0.js`];
const V21_SCRIPTS = [AUDIT, `${DELPHI}/echarts-6.1.0.min.js`, `${DELPHI}/REDCapDelphi_Class_v2.0.js`, `${DELPHI}/REDCapDelphi_jQuery_v2.0.js`];

const GROUPS = (names) => names.map((name, i) => `{"name":${JSON.stringify(name)},"score":"${i + 1}","colour":"#00FF00"}`).join(',');
const SOURCE = (names, extraField = '') => `{"elements":{"single":{"type":"single","groups":{"prevscore":"3","current_score":"5","highlight_only":false,"group":[${GROUPS(names)}]}}${extraField}}}`;

/** No character that either encoding changes: the same text in v2.0 and 2.1.0. */
const PLAIN_SOURCE = SOURCE(['Blah', 'Oops']);
/** What v2.0's escape() + json_encode() printed for `Patient & Carers` and `<b>O'Brien"`. */
const V20_SOURCE = SOURCE(['Patient &amp; Carers', '&lt;b&gt;O&#039;Brien&quot;']);
/** What 2.1.0's json_encode(JSON_HEX_TAG|AMP|APOS|QUOT) prints for the same raw strings (written out by hand). */
const V21_SOURCE = '{"elements":{"single":{"type":"single","groups":{"prevscore":"3","current_score":"5","highlight_only":false,"group":['
    + '{"name":"Patient \\u0026 Carers","score":"1","colour":"#00FF00"},'
    + '{"name":"\\u003Cb\\u003EO\\u0027Brien\\u0022","score":"2","colour":"#00FF00"}]}}}}';

const F1_STACK = "TypeError: Cannot read properties of null (reading 'closest')\n"
    + '    at REDCapDelphiClass.delphi_display_results_matrix (http://localhost:8081/modules/REDCap_DelphiModule_v2.0/scripts/REDCapDelphi_Class_v2.0.js?1780411154:135:17)\n'
    + '    at Object.<anonymous> (http://localhost:8081/modules/REDCap_DelphiModule_v2.0/scripts/REDCapDelphi_jQuery_v2.0.js?1780411154:53:21)';
const F1_ERROR = { source: 'pageerror', name: 'TypeError', message: "Cannot read properties of null (reading 'closest')", stack: F1_STACK };
const F1_WARNING = {
    source: 'console',
    type: 'warning',
    text: `jQuery.Deferred exception: Cannot read properties of null (reading 'closest') ${F1_STACK} undefined`,
    url: 'http://localhost:8081/redcap_v17.3.37/Resources/webpack/js/bundle.js?1797020974',
    line: 1,
    column: 324424,
};
const MODULE_WARNING = {
    source: 'console',
    type: 'warning',
    text: 'REDCapDelphi or REDCapDelphi.elements object is missing.',
    url: 'http://localhost:8081/modules/REDCap_DelphiModule_v2.0/scripts/REDCapDelphi_jQuery_v2.0.js?1780411154',
    line: 14,
    column: 16,
};

function field(overrides = {}) {
    return {
        present: true,
        checked: '5',
        highlighted: ['3'],
        yourRating: true,
        labelText: 'Single display',
        table: [[{ text: 'Group', bg: '' }], [{ text: 'Blah', bg: 'rgb(0, 255, 0)' }]],
        groupRows: [],
        charts: [],
        introText: true,
        instructionText: true,
        ...overrides,
    };
}

function chart(title) {
    return { title, xAxis: ['1', '2'], data: ['3', '4'], colour: 'rgb(0, 0, 255)' };
}

/** One capture file's content, shaped like capture-oracle.mjs output. */
function capture(file, opts = {}) {
    const {
        version = NEW,
        moduleVersion = '2.0',
        folder = 'REDCap_DelphiModule_v2.0',
        source = PLAIN_SOURCE,
        scripts = [],
        fields = { single: field() },
        // A module version the footer entry leaves alone, so pages compare as identical
        // unless a test sets the v2.0 -> v2.1.0 footers itself.
        footer = 'REDCap 17.3.37 - Cookie policy -DelphiModule vX',
        errors = [],
        warnings = [],
    } = opts;
    const m = /^(data-entry|survey)-(.+)-r(\d+)$/.exec(file);
    return {
        meta: {
            redcapVersion: version,
            moduleVersion,
            moduleFolder: folder,
            context: m[1],
            form: m[2],
            record: m[3],
            eventId: 523,
            uniqueEventName: 'round_2_arm_1',
            url: `http://localhost/${file}`,
            capturedAt: '2026-12-21T00:00:00.000Z',
            browser: 'chrome 1',
            captureTool: 'tests/capture/capture-oracle.mjs',
            captureNotes: [],
        },
        settings: source === null ? null : JSON.parse(source),
        settingsSource: source,
        formHtml: '<form id="form"></form>',
        moduleScripts: scripts,
        signatures: { fields, footerText: footer, settingsKeys: Object.keys(fields) },
        errors,
        consoleWarnings: warnings,
    };
}

/** {old, new} capture sets: pages = [[version, file, oldOpts, newOpts]]. */
function sets(pages) {
    const out = { old: {}, new: {} };
    for (const [version, file, oldOpts, newOpts] of pages) {
        for (const [side, opts] of [['old', oldOpts], ['new', newOpts]]) {
            if (opts === null) {
                continue;
            }
            out[side][version] = out[side][version] || {};
            out[side][version][file] = capture(file, { version, ...opts });
        }
    }
    return out;
}

function run(pages, list = allowList) {
    const { old, new: neu } = sets(pages);
    return compare.compareCaptures({ oldLabel: 'v2.0', newLabel: 'v2.1.0', old, new: neu, allowList: list });
}

function page(result, version, file) {
    const v = result.versions.find((x) => x.version === version);
    assert.ok(v, `version ${version} compared`);
    const p = v.pages.find((x) => x.file === file);
    assert.ok(p, `page ${version} ${file} compared`);
    return p;
}

function entry(result, id) {
    const e = result.entries.find((x) => x.id === id);
    assert.ok(e, `allow-list entry ${id} listed`);
    return e;
}

function onlyPage(pages, list) {
    const result = run(pages, list);
    const [version, file] = pages[0];
    return { result, page: page(result, version, file) };
}

/* ------------------------------------------------------------------------ */
/* Tests                                                                     */
/* ------------------------------------------------------------------------ */

describe('compare.mjs: identical captures', () => {
    it('an identical pair is "identical", with nothing unexpected', () => {
        const opts = { scripts: [AUDIT], warnings: [MODULE_WARNING] };
        const { result, page: p } = onlyPage([[NEW, 'data-entry-default_display-r1', opts, opts]]);
        assert.equal(p.status, 'identical');
        assert.deepStrictEqual(p.entries, []);
        assert.deepStrictEqual(p.unexpected, []);
        assert.equal(result.unexpectedCount, 0);
        assert.deepStrictEqual(result.versions[0].counts, { identical: 1, allowed: 0, unexpected: 0 });
    });

    it('with an empty allow-list an identical set passes; with the real one its required entries are unused', () => {
        const opts = { scripts: [AUDIT] };
        const pages = [[NEW, 'data-entry-default_display-r1', opts, opts]];
        assert.equal(run(pages, { entries: [] }).pass, true);
        const result = run(pages);
        assert.equal(result.unexpectedCount, 0);
        assert.equal(result.pass, false);
        assert.deepStrictEqual(result.requiredUnmatched.map((r) => r.id).sort(), [ECHARTS_ID, F1_ID, FOOTER_ID, SETTINGS_ID].sort(), 'the chart-title entry is optional');
    });

    it('REDCap noise is normalised as in the oracle parity test (other resources, other modules, stack URLs)', () => {
        const otherError = { source: 'console', type: 'error', text: 'Failed to load resource: 404', url: 'http://localhost/favicon.ico', line: 0, column: 0 };
        const otherWarning = { source: 'console', type: 'warning', text: 'other module', url: 'http://localhost/modules/Other_v1/x.js', line: 1, column: 1 };
        const moved = { ...MODULE_WARNING, url: MODULE_WARNING.url.replace('1780411154', '1799999999') };
        const { page: p } = onlyPage([[NEW, 'data-entry-round_1-r1',
            { source: null, fields: {}, footer: 'REDCap 17.3.37 - Audit A -DelphiModule vX', warnings: [MODULE_WARNING] },
            { source: null, fields: {}, footer: 'REDCap 17.3.38 - Audit B -DelphiModule vX', warnings: [otherWarning, moved], errors: [otherError] },
        ]]);
        assert.equal(p.status, 'identical', JSON.stringify(p.unexpected));
    });
});

describe('compare.mjs: each allow-list entry', () => {
    it(`${SETTINGS_ID}: HTML-escaped v2.0 strings -> raw strings with JSON hex escapes`, () => {
        const { result, page: p } = onlyPage([[NEW, 'data-entry-default_display-r1', { source: V20_SOURCE }, { source: V21_SOURCE }]]);
        assert.equal(p.status, 'allowed', JSON.stringify(p.unexpected));
        assert.deepStrictEqual(p.entries, [SETTINGS_ID]);
        assert.deepStrictEqual(entry(result, SETTINGS_ID).usedOn, { [NEW]: ['data-entry-default_display-r1'] });
    });

    it(`${SETTINGS_ID}: a page whose settings need no escaping stays identical (entry not counted)`, () => {
        const { result, page: p } = onlyPage([[NEW, 'data-entry-default_display-r1', { source: PLAIN_SOURCE }, { source: PLAIN_SOURCE }]]);
        assert.equal(p.status, 'identical');
        assert.deepStrictEqual(entry(result, SETTINGS_ID).usedOn, {});
    });

    it(`${TITLE_ID}: chart title "Patient &amp; Carers" -> "Patient & Carers"`, () => {
        const { result, page: p } = onlyPage([[NEW, 'data-entry-bar_matrix_display-r1',
            { fields: { mat_bar_01: field({ charts: [chart('Patient &amp; Carers'), chart('Blah')] }) } },
            { fields: { mat_bar_01: field({ charts: [chart('Patient & Carers'), chart('Blah')] }) } },
        ]]);
        assert.equal(p.status, 'allowed', JSON.stringify(p.unexpected));
        assert.deepStrictEqual(p.entries, [TITLE_ID]);
        assert.deepStrictEqual(entry(result, TITLE_ID).usedOn, { [NEW]: ['data-entry-bar_matrix_display-r1'] });
    });

    it(`${TITLE_ID}: only chart titles; the same decoding elsewhere in a signature is UNEXPECTED`, () => {
        const { page: p } = onlyPage([[NEW, 'data-entry-default_display-r1',
            { fields: { single: field({ labelText: 'A &amp; B' }) } },
            { fields: { single: field({ labelText: 'A & B' }) } },
        ]]);
        assert.equal(p.status, 'UNEXPECTED');
        assert.deepStrictEqual(p.unexpected.map((u) => [u.aspect, u.path]), [['signatures', 'fields.single.labelText']]);
    });

    it(`${F1_ID}: the F1 TypeError and its jQuery.Deferred warning disappear on ${F1_PAGE} (17.3.37)`, () => {
        const { result, page: p } = onlyPage([[NEW, F1_PAGE,
            { errors: [F1_ERROR], warnings: [F1_WARNING] },
            { errors: [], warnings: [] },
        ]]);
        assert.equal(p.status, 'allowed', JSON.stringify(p.unexpected));
        assert.deepStrictEqual(p.entries, [F1_ID]);
        assert.deepStrictEqual(entry(result, F1_ID).usedOn, { [NEW]: [F1_PAGE] });
    });

    it(`${F1_ID}: the same change on another page or another REDCap version is UNEXPECTED`, () => {
        const result = run([
            [NEW, 'data-entry-default_matrix_display-r1', { errors: [F1_ERROR], warnings: [F1_WARNING] }, {}],
            [OLD, F1_PAGE, { errors: [F1_ERROR], warnings: [F1_WARNING] }, {}],
        ]);
        assert.equal(page(result, NEW, 'data-entry-default_matrix_display-r1').status, 'UNEXPECTED');
        assert.equal(page(result, OLD, F1_PAGE).status, 'UNEXPECTED');
        assert.deepStrictEqual(entry(result, F1_ID).usedOn, {});
    });

    it(`${F1_ID}: the error still there, or a signature change on that page, is UNEXPECTED`, () => {
        const still = onlyPage([[NEW, F1_PAGE, { errors: [F1_ERROR], warnings: [F1_WARNING] }, { errors: [F1_ERROR], warnings: [F1_WARNING] }]]).page;
        assert.equal(still.status, 'UNEXPECTED');
        assert.deepStrictEqual(still.unexpected.map((u) => u.aspect).sort(), ['consoleWarnings', 'errors']);
        assert.match(still.unexpected[0].note, /intended change did not happen/);

        const drawn = onlyPage([[NEW, F1_PAGE,
            { errors: [F1_ERROR], warnings: [F1_WARNING], fields: { matrix_single_06: field({ present: false }) } },
            { fields: { matrix_single_06: field({ present: true }) } },
        ]]).page;
        assert.equal(drawn.status, 'UNEXPECTED');
        assert.deepStrictEqual(drawn.unexpected.map((u) => u.path), ['fields.matrix_single_06.present']);
        assert.deepStrictEqual(drawn.entries, [F1_ID]);
    });

    it(`${ECHARTS_ID}: echarts-5.5.6.min.js -> echarts-6.1.0.min.js in the script list`, () => {
        const { result, page: p } = onlyPage([[NEW, 'data-entry-round_1-r1', { scripts: V20_SCRIPTS }, { scripts: V21_SCRIPTS }]]);
        assert.equal(p.status, 'allowed', JSON.stringify(p.unexpected));
        assert.deepStrictEqual(p.entries, [ECHARTS_ID]);
        assert.deepStrictEqual(entry(result, ECHARTS_ID).usedOn, { [NEW]: ['data-entry-round_1-r1'] });
    });

    it(`${ECHARTS_ID}: still ECharts 5, or any other script change, is UNEXPECTED`, () => {
        const result = run([
            [NEW, 'data-entry-round_1-r1', { scripts: V20_SCRIPTS }, { scripts: V20_SCRIPTS }],
            [NEW, 'data-entry-round_1-r2', { scripts: V20_SCRIPTS }, { scripts: [...V21_SCRIPTS, `${DELPHI}/extra.js`] }],
        ]);
        const unchanged = page(result, NEW, 'data-entry-round_1-r1');
        assert.equal(unchanged.status, 'UNEXPECTED');
        assert.match(unchanged.unexpected[0].note, /intended change did not happen/);
        assert.equal(page(result, NEW, 'data-entry-round_1-r2').status, 'UNEXPECTED');
    });

    it(`${FOOTER_ID}: the module's footer note DelphiModule v2.0 -> DelphiModule v2.1.0`, () => {
        const result = run([
            [NEW, 'data-entry-default_display-r1', { footer: 'REDCap 17.3.37 -DelphiModule v2.0' }, { footer: 'REDCap 17.3.37 -DelphiModule v2.1.0' }],
            [NEW, 'survey-default_display-r1', { footer: 'Powered by REDCap - DelphiModule v2.0' }, { footer: 'Powered by REDCap - DelphiModule v2.1.0' }],
        ]);
        for (const file of ['data-entry-default_display-r1', 'survey-default_display-r1']) {
            const p = page(result, NEW, file);
            assert.equal(p.status, 'allowed', JSON.stringify(p.unexpected));
            assert.deepStrictEqual(p.entries, [FOOTER_ID]);
        }
        assert.deepStrictEqual(entry(result, FOOTER_ID).usedOn, { [NEW]: ['data-entry-default_display-r1', 'survey-default_display-r1'] });
    });

    it(`${FOOTER_ID}: still v2.0, or another version, is UNEXPECTED; no footer note on either side stays identical`, () => {
        const v20 = { footer: 'REDCap 17.3.37 -DelphiModule v2.0' };
        const result = run([
            [NEW, 'data-entry-default_display-r1', v20, v20],
            [NEW, 'data-entry-default_display-r2', v20, { footer: 'REDCap 17.3.37 -DelphiModule v2.2' }],
            [NEW, 'data-entry-round_1-r1', { source: null, fields: {}, footer: 'REDCap 17.3.37' }, { source: null, fields: {}, footer: 'REDCap 17.3.37' }],
        ]);
        const unchanged = page(result, NEW, 'data-entry-default_display-r1');
        assert.equal(unchanged.status, 'UNEXPECTED');
        assert.match(unchanged.unexpected[0].note, /intended change did not happen/);
        assert.deepStrictEqual(page(result, NEW, 'data-entry-default_display-r2').unexpected.map((u) => u.aspect), ['footer']);
        assert.equal(page(result, NEW, 'data-entry-round_1-r1').status, 'identical');
    });

    it('all five entries used on the pages they target: the comparison passes', () => {
        const footers = { footer: 'REDCap 17.3.37 -DelphiModule v2.0' };
        const footersNew = { footer: 'REDCap 17.3.37 -DelphiModule v2.1.0' };
        const de = { source: V20_SOURCE, scripts: V20_SCRIPTS, ...footers };
        const deNew = { source: V21_SOURCE, scripts: V21_SCRIPTS, ...footersNew };
        const bar = (title) => ({ fields: { mat_bar_01: field({ charts: [chart(title)] }) } });
        const result = run([
            [NEW, 'data-entry-default_display-r1', de, deNew],
            [NEW, 'data-entry-bar_matrix_display-r1', { ...bar('Patient &amp; Carers'), scripts: V20_SCRIPTS, ...footers }, { ...bar('Patient & Carers'), scripts: V21_SCRIPTS, ...footersNew }],
            [NEW, F1_PAGE, { ...de, errors: [F1_ERROR], warnings: [F1_WARNING] }, deNew],
            [OLD, 'data-entry-default_display-r1', { ...de, version: OLD }, { ...deNew, version: OLD }],
            [OLD, 'data-entry-bar_matrix_display-r1', { ...bar('Patient &amp; Carers'), scripts: V20_SCRIPTS, ...footers }, { ...bar('Patient & Carers'), scripts: V21_SCRIPTS, ...footersNew }],
        ]);
        assert.equal(result.unexpectedCount, 0, JSON.stringify(result.versions.map((v) => v.pages.map((p) => p.unexpected))));
        assert.deepStrictEqual(result.requiredUnmatched, []);
        assert.equal(result.pass, true);
        assert.deepStrictEqual(page(result, NEW, F1_PAGE).entries, [SETTINGS_ID, F1_ID, ECHARTS_ID, FOOTER_ID]);
    });
});

describe('compare.mjs: what must fail', () => {
    it('an unexpected difference fails and names the aspect and path', () => {
        const result = run([[NEW, 'data-entry-default_display-r1', {}, { fields: { single: field({ checked: '4' }) } }]]);
        const p = page(result, NEW, 'data-entry-default_display-r1');
        assert.equal(p.status, 'UNEXPECTED');
        assert.deepStrictEqual(p.unexpected.map((u) => [u.aspect, u.path, u.old, u.actual]), [['signatures', 'fields.single.checked', '5', '4']]);
        assert.equal(result.unexpectedCount, 1);
        assert.equal(result.pass, false);
    });

    it('module folder, footer part, module warnings, page identity and unpaired pages are compared', () => {
        const result = run([
            [NEW, 'data-entry-default_display-r1', {}, { folder: 'REDCap_DelphiModule_v2.1.0' }],
            [NEW, 'data-entry-default_display-r2', {}, { footer: 'REDCap 17.3.37 -DelphiModule v2.1.0' }],
            [NEW, 'data-entry-round_1-r1', { source: null, fields: {}, warnings: [MODULE_WARNING] }, { source: null, fields: {}, warnings: [{ ...MODULE_WARNING, line: 15 }] }],
            [NEW, 'data-entry-round_1-r2', {}, null],
            [NEW, 'data-entry-round_1-r3', null, {}],
        ]);
        assert.deepStrictEqual(page(result, NEW, 'data-entry-default_display-r1').unexpected.map((u) => u.aspect), ['moduleFolder']);
        assert.deepStrictEqual(page(result, NEW, 'data-entry-default_display-r2').unexpected.map((u) => u.aspect), ['footer']);
        assert.deepStrictEqual(page(result, NEW, 'data-entry-round_1-r1').unexpected.map((u) => u.aspect), ['consoleWarnings']);
        assert.deepStrictEqual(page(result, NEW, 'data-entry-round_1-r2').unexpected.map((u) => u.aspect), ['page']);
        assert.deepStrictEqual(page(result, NEW, 'data-entry-round_1-r3').unexpected.map((u) => u.aspect), ['page']);

        const { old, new: neu } = sets([[NEW, 'data-entry-default_display-r1', {}, {}]]);
        neu[NEW]['data-entry-default_display-r1'].meta.eventId = 999;
        const moved = compare.compareCaptures({ oldLabel: 'a', newLabel: 'b', old, new: neu, allowList: { entries: [] } });
        assert.deepStrictEqual(page(moved, NEW, 'data-entry-default_display-r1').unexpected.map((u) => [u.aspect, u.path]), [['identity', 'eventId']]);
    });

    it('a decoded-settings mismatch fails even when the text differs only by encoding', () => {
        // The new text spells "&" as \u0026 (the 2.1.0 encoding), but the strings are still
        // HTML-escaped: decoded, they say "Patient &amp; Carers", not "Patient & Carers".
        const stillEscaped = V20_SOURCE.replace(/&/g, '\\u0026');
        assert.deepStrictEqual(JSON.parse(stillEscaped), JSON.parse(V20_SOURCE), 'same values; only the text encoding of "&" differs');
        const { page: p } = onlyPage([[NEW, 'data-entry-default_display-r1', { source: V20_SOURCE }, { source: stillEscaped }]]);
        assert.equal(p.status, 'UNEXPECTED');
        assert.deepStrictEqual(p.unexpected.map((u) => u.aspect), ['settings']);
        assert.ok(p.unexpected[0].details.some((d) => d.path === 'value.elements.single.groups.group[0].name'
            && d.expected === 'Patient & Carers' && d.actual === 'Patient &amp; Carers'), JSON.stringify(p.unexpected[0].details));
    });

    it('settings: equal decoded values sent without the JSON hex escapes fail', () => {
        const unsafe = V21_SOURCE.replace(/\\u0026/g, '&').replace(/\\u003C/g, '<').replace(/\\u003E/g, '>');
        assert.deepStrictEqual(JSON.parse(unsafe), JSON.parse(V21_SOURCE));
        const { page: p } = onlyPage([[NEW, 'data-entry-default_display-r1', { source: V20_SOURCE }, { source: unsafe }]]);
        assert.equal(p.status, 'UNEXPECTED');
        assert.deepStrictEqual(p.unexpected[0].details.map((d) => d.path), ['source']);
    });

    it('a survey settings scope change is UNEXPECTED: the allow-list has no entry for it', () => {
        const extra = ',"matrix_single_01":{"type":"single-matrix","groups":{"prevscore":"3","current_score":"","highlight_only":false,"group":[]}}';
        const { page: p } = onlyPage([[NEW, 'survey-default_display-r1',
            { source: SOURCE(['Blah']), fields: { single: field() } },
            { source: SOURCE(['Blah'], extra), fields: { single: field(), matrix_single_01: field({ present: false }) } },
        ]]);
        assert.equal(p.status, 'UNEXPECTED');
        assert.deepStrictEqual(p.unexpected.map((u) => u.aspect).sort(), ['settings', 'signatures', 'signatures']);
    });

    it('the committed allow-list holds exactly the five intended changes', () => {
        assert.deepStrictEqual(allowList.entries.map((e) => e.id), [SETTINGS_ID, TITLE_ID, F1_ID, ECHARTS_ID, FOOTER_ID]);
        assert.deepStrictEqual(allowList.entries.map((e) => e.requiredOn), [[NEW, OLD], [], [NEW], [NEW, OLD], [NEW, OLD]]);
    });

    it('an unused required entry fails; an unused optional entry is only listed', () => {
        const list = {
            entries: [
                { id: 'needed', description: 'd', requiredOn: [NEW, OLD], match: { aspect: 'moduleScripts' }, transform: { kind: 'replace', from: '/a.js', to: '/b.js' } },
                { id: 'optional', description: 'd', match: { aspect: 'moduleScripts' }, transform: { kind: 'replace', from: '/c.js', to: '/d.js' } },
            ],
        };
        const same = { scripts: ['/x/z.js'] };
        const before = { scripts: ['/x/a.js'] };
        const after = { scripts: ['/x/b.js'] };
        const unused = run([[NEW, 'data-entry-round_1-r1', same, same], [OLD, 'data-entry-round_1-r1', same, same]], list);
        assert.equal(unused.unexpectedCount, 0);
        assert.deepStrictEqual(unused.requiredUnmatched, [{ id: 'needed', versions: [NEW, OLD] }]);
        assert.deepStrictEqual(unused.entries.filter((e) => Object.keys(e.usedOn).length === 0).map((e) => e.id), ['needed', 'optional']);
        assert.equal(unused.pass, false);

        const usedOnOne = run([[NEW, 'data-entry-round_1-r1', before, after], [OLD, 'data-entry-round_1-r1', same, same]], list);
        assert.deepStrictEqual(usedOnOne.requiredUnmatched, [{ id: 'needed', versions: [OLD] }]);
        assert.equal(usedOnOne.pass, false);

        const usedOnBoth = run([[NEW, 'data-entry-round_1-r1', before, after], [OLD, 'data-entry-round_1-r1', before, after]], list);
        assert.deepStrictEqual(usedOnBoth.requiredUnmatched, []);
        assert.equal(usedOnBoth.pass, true);
    });

    it('an invalid allow-list is rejected', () => {
        const ok = { id: 'a', description: 'd', match: { aspect: 'moduleScripts' }, transform: { kind: 'replace', from: 'x', to: 'y' } };
        assert.doesNotThrow(() => compare.validateAllowList({ entries: [ok] }));
        assert.throws(() => compare.validateAllowList({ entries: [ok, ok] }), /duplicate/);
        assert.throws(() => compare.validateAllowList({ entries: [{ ...ok, transform: { kind: 'guess' } }] }), /kind/);
        assert.throws(() => compare.validateAllowList({ entries: [{ ...ok, match: { aspect: 'formHtml' } }] }), /aspect/);
        assert.doesNotThrow(() => compare.validateAllowList({ entries: [{ ...ok, match: { aspect: 'footer' } }] }), 'replace applies to the footer part');
        assert.throws(() => compare.validateAllowList({ entries: [{ ...ok, match: { aspect: 'settings' } }] }), /does not apply/);
        assert.throws(() => compare.validateAllowList({ entries: [{ ...ok, match: { aspect: 'signatures' }, transform: { kind: 'html-decode' } }] }), /path/);
    });

    it('validating is idempotent, so a loaded allow-list with an optional entry can be compared', () => {
        const optional = { id: 'a', description: 'd', match: { aspect: 'moduleScripts' }, transform: { kind: 'replace', from: '/a.js', to: '/b.js' } };
        const once = compare.validateAllowList({ entries: [optional] });
        assert.deepStrictEqual(once.entries[0].requiredOn, []);
        assert.deepStrictEqual(compare.validateAllowList(once), once);
        assert.deepStrictEqual(compare.validateAllowList({ entries: [{ ...optional, requiredOn: [] }] }), once, 'an empty requiredOn means optional');
        const same = { scripts: ['/x/z.js'] };
        assert.doesNotThrow(() => run([[NEW, 'data-entry-round_1-r1', same, same]], once));
    });
});

describe('compare.mjs: files and command line', () => {
    function writeTree(root, pages) {
        const { old, new: neu } = sets(pages);
        for (const [label, side] of [['vA', old], ['vB', neu]]) {
            for (const [version, files] of Object.entries(side)) {
                const dir = path.join(root, version, label);
                fs.mkdirSync(dir, { recursive: true });
                for (const [file, content] of Object.entries(files)) {
                    fs.writeFileSync(path.join(dir, `${file}.json`), JSON.stringify(content));
                }
            }
        }
    }

    function cli(argv) {
        let out = '';
        let err = '';
        const code = compare.main(argv, { out: (s) => { out += s; }, err: (s) => { err += s; } });
        return { code, out, err };
    }

    it('reads <root>/<redcap>/<label>/*.json, prints a per-page table and sets the exit code', (t) => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'delphi-compare-'));
        t.after(() => fs.rmSync(root, { recursive: true, force: true }));
        const allow = path.join(root, 'allow.json');
        fs.writeFileSync(allow, JSON.stringify({
            entries: [{ id: 'scripts', description: 'd', requiredOn: [NEW], match: { aspect: 'moduleScripts' }, transform: { kind: 'replace', from: '/a.js', to: '/b.js' } }],
        }));
        writeTree(root, [
            [NEW, 'data-entry-round_1-r1', { scripts: ['/m/a.js'] }, { scripts: ['/m/b.js'] }],
            [NEW, 'data-entry-round_1-r2', {}, {}],
            [OLD, 'data-entry-round_1-r1', {}, null],
        ]);

        const pass = cli(['vA', 'vB', '--oracle', root, '--allow', allow]);
        assert.equal(pass.code, 0, pass.out + pass.err);
        assert.match(pass.out, /data-entry-round_1-r1\s+allowed\s+scripts/);
        assert.match(pass.out, /data-entry-round_1-r2\s+identical/);
        assert.match(pass.out, /17\.0\.8.*skipped/);
        assert.match(pass.out, /PASS/);

        fs.writeFileSync(path.join(root, NEW, 'vB', 'data-entry-round_1-r2.json'), JSON.stringify(capture('data-entry-round_1-r2', { fields: { single: field({ checked: null }) } })));
        const fail = cli(['vA', 'vB', '--oracle', root, '--allow', allow]);
        assert.equal(fail.code, 1);
        assert.match(fail.out, /data-entry-round_1-r2\s+UNEXPECTED/);
        assert.match(fail.out, /fields\.single\.checked/);
        assert.match(fail.out, /FAIL/);
    });

    it('usage errors exit 2: missing labels, unknown option, no REDCap version with both labels', (t) => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'delphi-compare-'));
        t.after(() => fs.rmSync(root, { recursive: true, force: true }));
        fs.mkdirSync(path.join(root, NEW, 'vA'), { recursive: true });
        assert.equal(cli(['vA']).code, 2);
        assert.equal(cli(['vA', 'vB', '--bogus']).code, 2);
        const none = cli(['vA', 'vB', '--oracle', root, '--allow', ALLOW_PATH]);
        assert.equal(none.code, 2);
        assert.match(none.err, /both/);
    });
});
