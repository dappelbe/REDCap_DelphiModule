'use strict';

// C-J8 Start-up without usable settings: REDCapDelphi undefined, or without an
// `elements` key, gives one console warning, renders nothing and does not throw.
// Live equivalent: the round_1 pages in C-J1 (a form without @DELPHI fields).

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { CLASS_METHODS, MISSING_SETTINGS_WARNING, radioField, page, moduleEnv, spyOnClass } = require('./fixtures');

async function start(t, options) {
    const env = moduleEnv(page([radioField('f')]), options);
    t.after(() => env.close());
    const before = env.document.body.innerHTML;
    await env.ready();
    await env.clock.tickAsync(1000);
    return { env, before };
}

describe('C-J8 start-up without usable settings', () => {
    const cases = [
        ['REDCapDelphi is not defined', {}],
        ['REDCapDelphi has no elements key', { settings: {} }],
        ['REDCapDelphi.elements is undefined', { settings: '{ "elements": undefined }' }],
    ];
    for (const [what, options] of cases) {
        it(`${what}: one console.warn, nothing rendered, no error`, async (t) => {
            const { env, before } = await start(t, options);
            assert.deepStrictEqual(env.console.warn, [[MISSING_SETTINGS_WARNING]]);
            assert.equal(env.document.body.innerHTML, before, 'page unchanged (no footer version either)');
            assert.deepStrictEqual(env.errors, []);
        });
    }

    it('no REDCapDelphiClass method is called (not even addModuleVersion)', async (t) => {
        const env = moduleEnv(page([]));
        t.after(() => env.close());
        const calls = spyOnClass(env, CLASS_METHODS);
        await env.ready();
        assert.deepStrictEqual(calls(), []);
    });

    it('elements: null passes the check (typeof null is "object"): footer version added, nothing else, no warning [@quirk]', async (t) => {
        const { env } = await start(t, { settings: { elements: null } });
        assert.deepStrictEqual(env.console.warn, []);
        assert.deepStrictEqual(env.errors, []);
        assert.match(env.document.getElementById('south').textContent, /DelphiModule v2\.1\.0$/);
        assert.equal(env.document.querySelectorAll('table.nogreen').length, 0);
    });

    it('elements: {} gives no warning and only the footer version', async (t) => {
        const { env } = await start(t, { settings: { elements: {} } });
        assert.deepStrictEqual(env.console.warn, []);
        assert.match(env.document.getElementById('south').textContent, /DelphiModule v2\.1\.0$/);
    });
});
