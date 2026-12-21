'use strict';

// Unit tests for tests/js/helpers/oracle.js: the settings encoding contract, oracle
// file access, frame/footer reduction and the field-embedding port.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
    SETTINGS_ENCODING,
    encodeSettingsString,
    encodeSettings,
    escapeHtmlV20,
    decodeHtmlV20,
    phpJsonEncode,
    settingsSourceFor,
    listOracleFiles,
    loadOracle,
    replay,
    applyFieldEmbedding,
    moduleFrame,
    comparableLiveErrors,
    comparableLiveWarnings,
    delphiFooterPart,
} = require('../helpers/oracle');
const { matrixHeader, matrixField, radioField, embedHost, page, classEnv } = require('./fixtures');

function walkStrings(value, fn) {
    if (typeof value === 'string') {
        fn(value);
    } else if (value && typeof value === 'object') {
        for (const [k, v] of Object.entries(value)) {
            fn(k);
            walkStrings(v, fn);
        }
    }
}

describe('settings encoding contract', () => {
    it('SETTINGS_ENCODING is raw-v2.1 from Phase 1A on (was escaped-v2.0) [@flip 1A]', () => {
        assert.equal(SETTINGS_ENCODING, 'raw-v2.1');
    });

    it('escaped-v2.0 applies htmlspecialchars(ENT_QUOTES): & < > " \' and nothing else', () => {
        assert.equal(encodeSettingsString(`a & b < c > d " e ' f / g`, 'escaped-v2.0'), 'a &amp; b &lt; c &gt; d &quot; e &#039; f / g');
        assert.equal(encodeSettingsString('&amp;', 'escaped-v2.0'), '&amp;amp;', 'double-encodes, like PHP');
        assert.equal(escapeHtmlV20('Patient & Carers'), 'Patient &amp; Carers');
    });

    it('raw-v2.1 leaves strings unchanged; unknown modes throw', () => {
        assert.equal(encodeSettingsString(`a & <b> "c" 'd'`, 'raw-v2.1'), `a & <b> "c" 'd'`);
        assert.throws(() => encodeSettingsString('x', 'html'), /unknown settings encoding/);
    });

    it('encodeSettings() encodes every string and key of a settings object', () => {
        assert.deepStrictEqual(encodeSettings({ 'k&': ['<', { n: 1, b: true, z: null }] }, 'escaped-v2.0'), { 'k&amp;': ['&lt;', { n: 1, b: true, z: null }] });
    });

    it('decodeHtmlV20() is the exact inverse of the v2.0 escape', () => {
        for (const s of ['Patient & Carers', '&amp;', '&lt;b&gt;', `<'">&`, '&#039;', 'plain']) {
            assert.equal(decodeHtmlV20(escapeHtmlV20(s)), s);
        }
        assert.equal(decodeHtmlV20('&#39;'), "'");
    });

    it('every string the live hook sent is consistent with the v2.0 escape (oracle check)', () => {
        let checked = 0;
        for (const { version, file } of listOracleFiles()) {
            walkStrings(loadOracle(version, file).settings, (s) => {
                assert.equal(escapeHtmlV20(decodeHtmlV20(s)), s, `${version} ${file}: ${JSON.stringify(s)}`);
                checked++;
            });
        }
        assert.ok(checked > 1000);
        const names = loadOracle('17.3.37', 'data-entry-default_display-r1').settings.elements.single.groups.group.map((g) => g.name);
        assert.ok(names.includes('Patient &amp; Carers'), 'the example project escapes Patient & Carers');
    });

    it('phpJsonEncode() mimics json_encode with JSON_HEX_TAG|AMP|APOS|QUOT', () => {
        assert.equal(phpJsonEncode({ a: `<&'"/>`, b: [1, true, null], c: 'é' }), '{"a":"\\u003C\\u0026\\u0027\\u0022\\/\\u003E","b":[1,true,null],"c":"\\u00e9"}');
        assert.deepStrictEqual(JSON.parse(phpJsonEncode({ a: `<&'"/>\n` })), { a: `<&'"/>\n` });
    });

    it('settingsSourceFor(): captured source verbatim for escaped-v2.0, decoded raw JSON for raw-v2.1', () => {
        const oracle = loadOracle('17.3.37', 'data-entry-default_display-r1');
        assert.equal(settingsSourceFor(oracle, 'escaped-v2.0'), oracle.settingsSource);
        const raw = settingsSourceFor(oracle, 'raw-v2.1');
        assert.doesNotMatch(raw, /&amp;|[<>&]/);
        const parsed = JSON.parse(raw);
        assert.equal(parsed.elements.single.groups.group[1].name, 'Patient & Carers');
        assert.deepStrictEqual(Object.keys(parsed.elements), Object.keys(oracle.settings.elements));
        assert.equal(settingsSourceFor(loadOracle('17.3.37', 'data-entry-round_1-r1')), null);
    });

    it('raw-v2.1 replay: the page receives the decoded names; tables look the same as with v2.0 settings', async () => {
        const oracle = loadOracle('17.3.37', 'data-entry-default_display-r1');
        const out = await replay(oracle, { encoding: 'raw-v2.1', keepEnv: true });
        try {
            assert.equal(out.env.window.REDCapDelphi.elements.single.groups.group[1].name, 'Patient & Carers');
            assert.deepStrictEqual(out.signatures.fields.single.table, oracle.signatures.fields.single.table);
        } finally {
            out.env.close();
        }
    });
});

describe('oracle files', () => {
    it('listOracleFiles(): newest REDCap first, sorted names, no extension', () => {
        const files = listOracleFiles();
        assert.equal(files[0].version, '17.3.37');
        assert.equal(files[files.length - 1].version, '17.0.8');
        assert.equal(files[0].file, 'data-entry-bar_matrix_display-r1');
        assert.ok(files.every((f) => !f.file.endsWith('.json') && f.path.endsWith(`${f.file}.json`)));
    });

    it('loadOracle() accepts the name with or without .json', () => {
        assert.deepStrictEqual(loadOracle('17.0.8', 'data-entry-round_1-r1.json').meta, loadOracle('17.0.8', 'data-entry-round_1-r1').meta);
    });
});

describe('comparable errors, warnings and footer', () => {
    it('moduleFrame() reads Chrome URLs (with cache-buster) and Node paths alike', () => {
        const chrome = 'TypeError: x\n    at f (http://localhost:8081/redcap_v17.3.37/Resources/webpack/js/bundle.js?1:2:3)\n    at REDCapDelphiClass.m (http://localhost:8081/modules/REDCap_DelphiModule_v2.0/scripts/REDCapDelphi_Class_v2.0.js?1780411154:135:17)';
        const node = 'TypeError: x\n    at REDCapDelphiClass.m (/x/scripts/REDCapDelphi_Class_v2.0.js:135:17)';
        assert.equal(moduleFrame(chrome), 'REDCapDelphi_Class_v2.0.js:135:17');
        assert.equal(moduleFrame(node), 'REDCapDelphi_Class_v2.0.js:135:17');
        assert.equal(moduleFrame('no frames'), null);
    });

    it('live errors and warnings keep module ones only; Playwright locations are made 1-based', () => {
        assert.deepStrictEqual(comparableLiveErrors([
            { source: 'pageerror', name: 'TypeError', message: 'm', stack: 'TypeError: m\n    at x (http://h/modules/M/scripts/REDCapDelphi_jQuery_v2.0.js?1:5:6)' },
            { source: 'console', type: 'error', text: 'Failed to load resource: 404', url: 'http://h/favicon.ico', line: 0, column: 0 },
        ]), [{ name: 'TypeError', message: 'm', at: 'REDCapDelphi_jQuery_v2.0.js:5:6' }]);
        assert.deepStrictEqual(comparableLiveWarnings([
            { source: 'console', type: 'warning', text: 'w', url: 'http://h/modules/M/scripts/REDCapDelphi_jQuery_v2.0.js?1', line: 14, column: 16 },
            { source: 'console', type: 'warning', text: 'other module', url: 'http://h/modules/Other/x.js', line: 1, column: 1 },
        ]), [{ text: 'w', at: 'REDCapDelphi_jQuery_v2.0.js:15:17' }]);
    });

    it('delphiFooterPart() keeps what addModuleVersion() appended, from live footers', () => {
        const de = loadOracle('17.3.37', 'data-entry-default_display-r1').signatures.footerText;
        const sv = loadOracle('17.3.37', 'survey-default_display-r1').signatures.footerText;
        const none = loadOracle('17.3.37', 'data-entry-round_1-r1').signatures.footerText;
        assert.match(de, /Kadoorie Audit Module/, 'another module writes into the same footer cell');
        assert.equal(delphiFooterPart(de), '-DelphiModule v2.0');
        assert.equal(delphiFooterPart(sv), '- DelphiModule v2.0');
        assert.equal(delphiFooterPart(none), null);
        assert.equal(delphiFooterPart('x -DelphiModule v2.0-DelphiModule v2.0'), '-DelphiModule v2.0-DelphiModule v2.0', 'a second note would show');
    });
});

describe('applyFieldEmbedding() (port of REDCap doFieldEmbedding)', () => {
    function setup(t, rows) {
        const env = classEnv(page(rows));
        t.after(() => env.close());
        return env;
    }

    it('left-aligned field: moves everything after div.space into the placeholder', (t) => {
        const env = setup(t, [embedHost('host', ['f']), radioField('f', { hidden: true })]);
        assert.deepStrictEqual(applyFieldEmbedding(env.window, { isSurveyPage: false }), ['f']);
        const placeholder = env.document.querySelector('.rc-field-embed[var="f"]');
        assert.ok(placeholder.querySelector('input[name="f"]'));
        assert.equal(placeholder.querySelectorAll('input[name="f___radio"]').length, 5);
        assert.ok(placeholder.querySelector('#f_MDLabel'));
        assert.equal(env.document.querySelectorAll('input[name="f___radio"]').length, 5, 'moved, not copied');
        assert.ok(env.document.querySelector('#f-tr [data-mlm-field="f"][data-mlm-type="label"]'), 'the label stays in the hidden row');
    });

    it('matrix field: clones header and radio tables without their first cells; the value input stays behind', (t) => {
        const env = setup(t, [embedHost('host', ['m']), matrixHeader('grp'), matrixField('m', 'grp', { hidden: true })]);
        applyFieldEmbedding(env.window, { isSurveyPage: false });
        const placeholder = env.document.querySelector('.rc-field-embed[var="m"]');
        const tables = placeholder.querySelectorAll(':scope > div.clearfix > table');
        assert.equal(tables.length, 2);
        assert.equal(tables[0].className, 'headermatrix');
        assert.equal(tables[0].rows[0].cells.length, 10, 'header without its first cell');
        assert.equal(tables[1].rows[0].cells.length, 10, 'radio row without the label cell');
        assert.equal(env.document.querySelectorAll('input[name="m___radio"]').length, 10);
        assert.equal(env.document.querySelector('input[name="m"]').closest('tr').id, 'm-tr');
        assert.equal(env.document.querySelector('[data-mlm-field="m"][data-mlm-type="label"]'), null, 'the field label is gone');
        assert.ok(placeholder.querySelector('.resetLinkParent'));
    });

    it('marks a placeholder for a field that is not on the page as an error and moves nothing', (t) => {
        const env = setup(t, [embedHost('host', ['nope'])]);
        assert.deepStrictEqual(applyFieldEmbedding(env.window, { isSurveyPage: false }), []);
        assert.equal(env.document.querySelector('.rc-field-embed').getAttribute('error'), '1');
    });

    it('throws for REDCap branches no captured page needed', (t) => {
        const env = setup(t, [embedHost('host', ['f']), radioField('f', { hidden: true })]);
        env.document.querySelector('.rc-field-embed').classList.add('embed-show-icons');
        assert.throws(() => applyFieldEmbedding(env.window, { isSurveyPage: false }), /not ported/);
    });
});
