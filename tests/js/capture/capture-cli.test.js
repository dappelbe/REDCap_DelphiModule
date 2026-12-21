'use strict';

// Command-line parsing of tests/capture/capture-oracle.mjs. The script runs main()
// when it is loaded, so its parser cannot be imported; these tests run it as a
// child process with arguments that stop before any network or browser access
// (--help, or an env file that does not exist).

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const CAPTURE_PATH = path.join(__dirname, '..', '..', 'capture', 'capture-oracle.mjs');
const MISSING_ENV = path.join(os.tmpdir(), 'delphi-capture-cli-no-such-dir', '.env.oracle.none');

function capture(args) {
    const res = spawnSync(process.execPath, [CAPTURE_PATH, ...args], { encoding: 'utf8', timeout: 30000 });
    return { code: res.status, stdout: res.stdout, stderr: res.stderr };
}

describe('capture-oracle.mjs command line', () => {
    it('--help lists --screenshot-dir', () => {
        const res = capture(['--help']);
        assert.equal(res.code, 0, res.stderr);
        assert.match(res.stdout, /--screenshot-dir <dir>/);
    });

    it('accepts --screenshot-dir <dir> (parsing gets as far as the env file)', () => {
        const res = capture(['--env', MISSING_ENV, '--module-version', '2.1.0', '--screenshot-dir', path.join(os.tmpdir(), 'screens')]);
        assert.equal(res.code, 2);
        assert.match(res.stderr, /env file not found/);
        assert.doesNotMatch(res.stderr, /Unknown option/);
    });

    it('without --screenshot-dir the same arguments still parse (behaviour unchanged)', () => {
        const res = capture(['--env', MISSING_ENV, '--module-version', '2.1.0']);
        assert.equal(res.code, 2);
        assert.match(res.stderr, /env file not found/);
    });

    it('rejects an empty --screenshot-dir (it would resolve to the current directory)', () => {
        const res = capture(['--env', MISSING_ENV, '--module-version', '2.1.0', '--screenshot-dir=']);
        assert.equal(res.code, 2);
        assert.match(res.stderr, /--screenshot-dir needs a directory/);
        assert.doesNotMatch(res.stderr, /Unknown option|env file not found/);
    });
});
