'use strict';

// C-J1 Oracle parity: every page captured from live REDCap running unmodified v2.0
// (tests/oracle/**/v2.0/*.json) is replayed in jsdom with the real module scripts
// (tests/js/helpers/oracle.js), and what the module drew must equal what live
// REDCap showed: per-field signatures, page errors (name, message, module frame),
// the module's console warnings, and the module's part of the footer.
//
// What is compared, and why only that (see tests/oracle/README.md, Observations):
//   - signatures: signatureAll() from tests/js/helpers/signature.js, the same
//     function that ran in Chrome during the capture, field by field;
//   - errors: uncaught errors and module console errors as {name, message, at},
//     where `at` is the first stack frame in a module script (file:line:column).
//     Full stacks differ in URLs and in REDCap's bundled jQuery frames;
//   - warnings: console warnings from module code as {text (first line), at};
//   - footer: only the text addModuleVersion() appended. The live footer also holds
//     REDCap's own text and another external module's text.
//
// The two survey-default_matrix_display pages record finding F1 (a TypeError that
// stops rendering): Phase 1A changes them, so they are tagged [@flip 1A].

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
    listOracleFiles,
    loadOracle,
    replay,
    comparableLiveErrors,
    comparableLiveWarnings,
    delphiFooterPart,
} = require('../helpers/oracle');
const { moduleScripts } = require('./fixtures');

const FILES = listOracleFiles();
const F1_PAGES = new Set(['survey-default_matrix_display-r1', 'survey-default_matrix_display-r3']);

describe('C-J1 oracle parity: jsdom replay equals live REDCap', () => {
    it('finds all 28 captured pages (17.3.37: 23, 17.0.8: 5)', () => {
        const count = (v) => FILES.filter((f) => f.version === v).length;
        assert.equal(FILES.length, 28);
        assert.equal(count('17.3.37'), 23);
        assert.equal(count('17.0.8'), 5);
    });

    for (const { version, file } of FILES) {
        const tag = F1_PAGES.has(file) ? ' [@flip 1A]' : '';
        it(`${version} ${file}${tag}`, async () => {
            const oracle = loadOracle(version, file);

            // The replay input is the hook output the page received.
            if (oracle.settingsSource === null) {
                assert.equal(oracle.settings, null, 'no settings source, so no settings');
            } else {
                assert.deepStrictEqual(JSON.parse(oracle.settingsSource), oracle.settings, 'settingsSource parses to the captured window.REDCapDelphi');
            }

            const out = await replay(oracle, { scripts: moduleScripts() });
            const live = oracle.signatures;

            assert.deepStrictEqual(out.signatures.settingsKeys, live.settingsKeys, 'settings keys (field order)');
            for (const field of live.settingsKeys) {
                assert.deepStrictEqual(out.signatures.fields[field], live.fields[field], `signature of ${field}`);
            }
            assert.deepStrictEqual(out.errors, comparableLiveErrors(oracle.errors), 'page errors');
            assert.deepStrictEqual(out.consoleWarnings, comparableLiveWarnings(oracle.consoleWarnings), 'module console warnings');
            assert.equal(delphiFooterPart(out.footerText), delphiFooterPart(live.footerText), 'module part of the footer');
            assert.deepStrictEqual(out.diagnostics, [], 'jsdom reported nothing it could not do');
        });
    }
});
