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
// stops rendering), tagged [@flip 1A]: old (v2.0) the replay threw it exactly like
// live REDCap; new (Phase 1A null guard) that page error and jQuery's
// "jQuery.Deferred exception" warning about it are gone. Signatures, footer and every
// other error or warning must still equal the live capture.
//
// The footer version is tagged [@flip 3.0]: old (v2.0) the replay appended the live
// "DelphiModule v2.0"; new (2.1.0) it appends "DelphiModule v2.1.0" and nothing else
// in the module's part of the footer changes.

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
const F1_AT = 'REDCapDelphi_Class_v2.0.js:135:17';

/**
 * [@flip 3.0] The module's footer part live v2.0 showed, with the version 2.1.0 shows.
 * null (no footer part: pages where the module does not start) stays null.
 */
function as210Footer(part) {
    if (part === null) {
        return null;
    }
    assert.match(part, /DelphiModule v2\.0$/, 'live v2.0 showed version 2.0');
    return part.replace(/v2\.0$/, 'v2.1.0');
}

/** [@flip 1A] The live entries without F1: exactly one (the F1 one) must be dropped. */
function withoutF1(entries, what) {
    const kept = entries.filter((e) => e.at !== F1_AT);
    assert.equal(entries.length - kept.length, 1, `live v2.0 recorded exactly one F1 ${what} at ${F1_AT}`);
    return kept;
}

describe('C-J1 oracle parity: jsdom replay equals live REDCap', () => {
    it('finds all 28 captured pages (17.3.37: 23, 17.0.8: 5)', () => {
        const count = (v) => FILES.filter((f) => f.version === v).length;
        assert.equal(FILES.length, 28);
        assert.equal(count('17.3.37'), 23);
        assert.equal(count('17.0.8'), 5);
    });

    for (const { version, file } of FILES) {
        const isF1 = F1_PAGES.has(file);
        const tag = isF1 ? ': as live, without the F1 page error and its jQuery.Deferred warning (v2.0: both, as captured) [@flip 1A]' : '';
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
            const liveErrors = comparableLiveErrors(oracle.errors);
            const liveWarnings = comparableLiveWarnings(oracle.consoleWarnings);
            assert.deepStrictEqual(out.errors, isF1 ? withoutF1(liveErrors, 'page error') : liveErrors, 'page errors');
            assert.deepStrictEqual(out.consoleWarnings, isF1 ? withoutF1(liveWarnings, 'warning') : liveWarnings, 'module console warnings');
            assert.equal(delphiFooterPart(out.footerText), as210Footer(delphiFooterPart(live.footerText)), 'module part of the footer, version 2.1.0 [@flip 3.0]');
            assert.deepStrictEqual(out.diagnostics, [], 'jsdom reported nothing it could not do');
        });
    }
});
