'use strict';

// Unit tests for tests/capture/live/cli.js: the command line, the project-id guard and
// the other pure helpers of tests/capture/live-security-check.mjs. Nothing here touches
// the network or reads a real env file.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const {
    UsageError,
    USAGE,
    DEFAULT_OUT_ROOT,
    parseCli,
    parseEnvText,
    checkPidGuard,
    assertOutsideRepo,
    defaultOutDir,
    extractSurveyLink,
    surveyScopeFindings,
    scrubDeep,
} = require('../../capture/live/cli');

const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');

describe('live check: parseCli()', () => {
    it('--help needs no other option', () => {
        assert.equal(parseCli(['--help']).help, true);
        assert.equal(parseCli(['-h']).help, true);
    });

    it('live mode: parses --env, --pid, --out and --headed', () => {
        const opts = parseCli(['--env', '.env.oracle.17.3', '--pid', '41', '--out', '/tmp/live-x', '--headed'], {});
        assert.equal(opts.help, false);
        assert.equal(opts.mode, 'live');
        assert.equal(opts.dryRun, false);
        assert.equal(opts.envFile, path.resolve(process.cwd(), '.env.oracle.17.3'));
        assert.equal(opts.pid, '41');
        assert.equal(opts.out, path.resolve('/tmp/live-x'));
        assert.equal(opts.headed, true);
    });

    it('live mode: --out is optional (null means the default per REDCap version)', () => {
        const opts = parseCli(['--env', 'e', '--pid', '41'], {});
        assert.equal(opts.out, null);
        assert.equal(opts.headed, false);
    });

    it('live mode requires --env and --pid', () => {
        assert.throws(() => parseCli(['--pid', '41'], {}), (err) => err instanceof UsageError && /--env/.test(err.message));
        assert.throws(() => parseCli(['--env', 'e'], {}), (err) => err instanceof UsageError && /--pid/.test(err.message));
    });

    it('rejects a project id that is not a positive whole number, and normalises leading zeros', () => {
        for (const bad of ['abc', '0', '-3', '4.5', '', '12a']) {
            assert.throws(() => parseCli(['--env', 'e', '--pid', bad], {}), UsageError, `--pid ${JSON.stringify(bad)}`);
        }
        assert.equal(parseCli(['--env', 'e', '--pid', '041'], {}).pid, '41');
    });

    it('--dry-run is live mode that stops before any network access', () => {
        const opts = parseCli(['--env', 'e', '--pid', '41', '--dry-run'], {});
        assert.equal(opts.mode, 'live');
        assert.equal(opts.dryRun, true);
    });

    it('--replay-only needs --out and neither --env nor --pid', () => {
        const opts = parseCli(['--replay-only', '--out', '/tmp/live-x'], {});
        assert.equal(opts.mode, 'replay');
        assert.equal(opts.out, path.resolve('/tmp/live-x'));
        assert.throws(() => parseCli(['--replay-only'], {}), (err) => err instanceof UsageError && /--out/.test(err.message));
    });

    it('--before-scripts falls back to DELPHI_MODULE_SCRIPTS_DIR, else null', () => {
        assert.equal(parseCli(['--replay-only', '--out', '/x', '--before-scripts', '/orig'], {}).beforeScripts, path.resolve('/orig'));
        assert.equal(parseCli(['--replay-only', '--out', '/x'], { DELPHI_MODULE_SCRIPTS_DIR: '/from-env' }).beforeScripts, path.resolve('/from-env'));
        assert.equal(parseCli(['--replay-only', '--out', '/x'], {}).beforeScripts, null);
    });

    it('rejects unknown options and positional arguments', () => {
        assert.throws(() => parseCli(['--env', 'e', '--pid', '41', '--force'], {}), UsageError);
        assert.throws(() => parseCli(['--env', 'e', '--pid', '41', 'extra'], {}), UsageError);
    });

    it('the usage text documents every mode and the guard', () => {
        for (const text of ['--env', '--pid', '--out', '--headed', '--replay-only', '--dry-run', '--before-scripts', 'REDCAP_PID']) {
            assert.ok(USAGE.includes(text), `usage mentions ${text}`);
        }
    });
});

describe('live check: checkPidGuard()', () => {
    it('refuses the project id of the env file (the oracle project)', () => {
        assert.throws(() => checkPidGuard('37', '37'), (err) => err instanceof UsageError && /REDCAP_PID/.test(err.message));
    });

    it('compares numerically', () => {
        assert.throws(() => checkPidGuard('37', '037'), UsageError);
        assert.throws(() => checkPidGuard('37', ' 37 '), UsageError);
    });

    it('refuses when the env file names no project, so the guard can always be checked', () => {
        assert.throws(() => checkPidGuard('41', undefined), (err) => err instanceof UsageError && /REDCAP_PID/.test(err.message));
        assert.throws(() => checkPidGuard('41', ''), UsageError);
    });

    it('accepts any other project id', () => {
        assert.doesNotThrow(() => checkPidGuard('41', '37'));
    });

    it('never echoes the env file value in its message', () => {
        try {
            checkPidGuard('987654', '987654');
            assert.fail('expected a refusal');
        } catch (err) {
            assert.ok(!err.message.includes('987654'), err.message);
        }
    });
});

describe('live check: output folder', () => {
    it('refuses a folder inside the repository, or the repository itself', () => {
        assert.throws(() => assertOutsideRepo(path.join(REPO_ROOT, 'tests', 'out'), REPO_ROOT), UsageError);
        assert.throws(() => assertOutsideRepo(REPO_ROOT, REPO_ROOT), UsageError);
        assert.throws(() => assertOutsideRepo(path.join(REPO_ROOT, 'a', '..', 'b'), REPO_ROOT), UsageError);
    });

    it('accepts a folder outside, including a sibling that shares the name prefix', () => {
        assert.doesNotThrow(() => assertOutsideRepo(`${REPO_ROOT}-live`, REPO_ROOT));
        assert.doesNotThrow(() => assertOutsideRepo(path.join(path.dirname(REPO_ROOT), 'elsewhere'), REPO_ROOT));
    });

    it('the default is <root>/<redcapVersion>, outside the repository; DELPHI_LIVE_OUT_ROOT overrides the root', () => {
        assert.equal(defaultOutDir('17.3.37', {}), path.join(DEFAULT_OUT_ROOT, '17.3.37'));
        assert.doesNotThrow(() => assertOutsideRepo(defaultOutDir('17.3.37', {}), REPO_ROOT));
        assert.equal(defaultOutDir('17.0.8', { DELPHI_LIVE_OUT_ROOT: '/tmp/other' }), path.join(path.resolve('/tmp/other'), '17.0.8'));
    });
});

describe('live check: parseEnvText()', () => {
    it('reads KEY=VALUE lines, skips comments and strips matching quotes', () => {
        const env = parseEnvText('# c\nREDCAP_URL=http://x\nexport REDCAP_PID="12"\n\nREDCAP_USER = \'u\'\nbad line\n');
        assert.deepEqual(env, { REDCAP_URL: 'http://x', REDCAP_PID: '12', REDCAP_USER: 'u' });
    });
});

describe('live check: extractSurveyLink()', () => {
    it('reads the URL from the "Open survey" onclick handler', () => {
        const onclick = "surveyOpen('http://localhost/surveys/?s=ABC123xyz',0);simpleDialog(window.lang.data_entry_371);return false;";
        assert.equal(extractSurveyLink(onclick), 'http://localhost/surveys/?s=ABC123xyz');
    });

    it('returns null when there is no survey link', () => {
        assert.equal(extractSurveyLink(null), null);
        assert.equal(extractSurveyLink("simpleDialog('x');"), null);
        assert.equal(extractSurveyLink("surveyOpen('http://localhost/surveys/?s=',0);"), null);
    });
});

describe('live check: surveyScopeFindings()', () => {
    it('reports the round 3 field and group name separately for the settings and the page source', () => {
        const settings = '{"elements":{"r2_choice":{}}}';
        const html = '<html><script>REDCapDelphi = {"elements":{"r2_choice":{}}};</script><div>r3_choice</div></html>';
        assert.deepEqual(surveyScopeFindings(settings, html), {
            inSettings: { r3_choice: false, 'ROUND-3-RESULTS': false },
            inSource: { r3_choice: true, 'ROUND-3-RESULTS': false },
            leakedToSettings: false,
            inSourceAnywhere: true,
        });
    });

    it('flags a leak into the module settings', () => {
        const settings = '{"elements":{"r3_choice":{"groups":{"group":[{"name":"ROUND-3-RESULTS"}]}}}}';
        const out = surveyScopeFindings(settings, settings);
        assert.equal(out.leakedToSettings, true);
        assert.deepEqual(out.inSettings, { r3_choice: true, 'ROUND-3-RESULTS': true });
    });

    it('treats missing settings or source as absent', () => {
        const out = surveyScopeFindings(null, null);
        assert.equal(out.leakedToSettings, false);
        assert.equal(out.inSourceAnywhere, false);
    });
});

describe('live check: scrubDeep()', () => {
    it('blanks survey hashes and listed secrets in every string, keys untouched', () => {
        const out = scrubDeep({ url: 'http://h/surveys/?s=AbC123', list: ['token=SECRET1', 'x&amp;s=Zz9'], n: 1 }, ['SECRET1', 'ab']);
        assert.deepEqual(out, { url: 'http://h/surveys/?s=REDACTED', list: ['token=REDACTED', 'x&amp;s=REDACTED'], n: 1 });
    });
});
