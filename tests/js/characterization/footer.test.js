'use strict';

// C-J9 addModuleVersion(): the version note appended to REDCap's footer.
// #footer (survey pages) first, else the last td of #south (project pages),
// else nothing. Live equivalent: the footer part compared in C-J1
// ("- DelphiModule v2.0" on surveys, "-DelphiModule v2.0" on data entry).
// The version comes from a hard-coded folder name (D5). [@flip 3.0] old (v2.0):
// "v2.0" on every release; new (2.1.0): the hard-coded name is the 2.1.0 one.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { SOUTH_FOOTER, SURVEY_FOOTER, page, classEnv, call } = require('./fixtures');
const { delphiFooterPart } = require('../helpers/oracle');
const { signatureAll } = require('../helpers/signature');

function setup(t, footer) {
    const env = classEnv(page([], { footer }));
    t.after(() => env.close());
    return env;
}

describe('C-J9 addModuleVersion()', () => {
    it('#footer: appends <span> - DelphiModule v2.1.0</span> [@flip 3.0]', (t) => {
        const env = setup(t, SURVEY_FOOTER);
        call(env, 'addModuleVersion');
        const footer = env.document.getElementById('footer');
        const span = footer.lastElementChild;
        assert.equal(span.outerHTML, '<span> - DelphiModule v2.1.0</span>');
        assert.equal(footer.textContent, 'Powered by REDCap-Cookie policy - DelphiModule v2.1.0');
        assert.equal(delphiFooterPart(signatureAll(env.window).footerText), '- DelphiModule v2.1.0');
    });

    it('#south: appends <span class="mx-1">-</span><span class="nowrap">DelphiModule v2.1.0</span> to its last td [@flip 3.0]', (t) => {
        const env = setup(t, SOUTH_FOOTER);
        call(env, 'addModuleVersion');
        const cells = env.document.querySelectorAll('#south td');
        const last = cells[cells.length - 1];
        assert.deepStrictEqual(Array.from(last.children).slice(-2).map((el) => el.outerHTML),
            ['<span class="mx-1">-</span>', '<span class="nowrap">DelphiModule v2.1.0</span>']);
        assert.doesNotMatch(cells[0].textContent, /DelphiModule/);
        assert.equal(delphiFooterPart(signatureAll(env.window).footerText), '-DelphiModule v2.1.0');
    });

    it('#south: "last td" is the last td anywhere inside #south, nested tables included', (t) => {
        const nested = '<div id="south"><table><tr><td>a</td><td>b<table><tr><td id="inner">c</td></tr></table></td></tr></table></div>';
        const env = setup(t, nested);
        call(env, 'addModuleVersion');
        assert.equal(env.document.getElementById('inner').textContent, 'c-DelphiModule v2.1.0');
    });

    it('#footer and #south both present: only #footer gets the note', (t) => {
        const env = setup(t, SURVEY_FOOTER + SOUTH_FOOTER);
        call(env, 'addModuleVersion');
        assert.match(env.document.getElementById('footer').textContent, / - DelphiModule v2\.1\.0$/);
        assert.doesNotMatch(env.document.getElementById('south').textContent, /DelphiModule/);
    });

    it('neither: no-op, no error', (t) => {
        const env = setup(t, '');
        const before = env.document.body.innerHTML;
        call(env, 'addModuleVersion');
        assert.equal(env.document.body.innerHTML, before);
        assert.deepStrictEqual(env.errors, []);
    });

    it('#south without any td: nothing appended, no error', (t) => {
        const env = setup(t, '<div id="south"><p>x</p></div>');
        call(env, 'addModuleVersion');
        assert.equal(env.document.getElementById('south').outerHTML, '<div id="south"><p>x</p></div>');
        assert.deepStrictEqual(env.errors, []);
    });
});
