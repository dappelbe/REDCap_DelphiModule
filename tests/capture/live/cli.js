'use strict';
/* global DOMParser -- extractFromRawHtml() runs inside the page (Playwright page.evaluate) */

/**
 * Command line and pure helpers for tests/capture/live-security-check.mjs (dev-only).
 *
 * Nothing here touches the network. parseEnvText(), scrubDeep() and the page helpers
 * extractFromRawHtml(), moduleScriptsOf() and moduleFolderOf() are copies of the same
 * functions in tests/capture/capture-oracle.mjs, which runs its main() on import and so
 * cannot be imported. Keep them in step by hand.
 */

const os = require('node:os');
const path = require('node:path');
const { parseArgs } = require('node:util');

const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');
/** Where results go unless --out or DELPHI_LIVE_OUT_ROOT says otherwise (never inside the repo). */
const DEFAULT_OUT_ROOT = path.join(os.tmpdir(), 'delphi-live-security');
const REQUIRED_ENV_KEYS = ['REDCAP_URL', 'REDCAP_USER', 'REDCAP_PASSWORD', 'REDCAP_PID'];

const USAGE = `Live security check of the REDCap Delphi module on a test project (dev-only).

Usage:
  node tests/capture/live-security-check.mjs --env <file> --pid <n> [--out <dir>] [--headed]
  node tests/capture/live-security-check.mjs --env <file> --pid <n> --dry-run
  node tests/capture/live-security-check.mjs --replay-only --out <dir> [--before-scripts <dir>]

Live mode logs in to REDCap, then on project <n> (the "Delphi security test" project
imported from tests/fixtures/security-test-project.REDCap.xml):
  1. opens record 1, form round_2 in data entry and records dialogs, what each @DELPHI
     field drew, and any <img onerror> in the module's results tables;
  2. opens the round_2 survey of record 1 (link from "Survey options > Open survey")
     and checks the settings and page source for r3_choice / ROUND-3-RESULTS;
  3. save test: answers r2_save on record 2, round_2, saves, reopens and checks the
     value, the Delphi display and the console. This is the ONLY write it makes;
  4. replays the saved pages in jsdom (as --replay-only does) and prints the matrix.

Required (live mode):
  --env <file>               KEY=VALUE file with ${REQUIRED_ENV_KEYS.join(', ')}.
                             REDCAP_PID is the ORACLE project: the check refuses to
                             run when --pid equals it. No API token is needed.
  --pid <n>                  project id of the test project

Options:
  --out <dir>                output folder (default: ${DEFAULT_OUT_ROOT}/<redcapVersion>,
                             or $DELPHI_LIVE_OUT_ROOT/<redcapVersion>); never inside the repo
  --headed                   show the browser window
  --dry-run                  check the options, the env file and the project-id guard,
                             print the plan and stop (no network access)
  --replay-only              no browser: replay the captures saved in --out and print
                             the matrix
  --before-scripts <dir>     folder with the v2.0 module scripts for the "before" replay
                             (REDCapDelphi_Class_v2.0.js, REDCapDelphi_jQuery_v2.0.js);
                             default: $DELPHI_MODULE_SCRIPTS_DIR; none: "before" is not run
  --channel <name>           browser channel for playwright-core (default: chrome)
  --executable-path <path>   browser executable (overrides --channel)
  --timeout <ms>             navigation timeout (default: 60000)
  --settle <ms>              wait after the page is idle, before reading it (default: 1200)
  -h, --help                 show this help
`;

const OPTIONS = {
    env: { type: 'string' },
    pid: { type: 'string' },
    out: { type: 'string' },
    headed: { type: 'boolean', default: false },
    'dry-run': { type: 'boolean', default: false },
    'replay-only': { type: 'boolean', default: false },
    'before-scripts': { type: 'string' },
    channel: { type: 'string', default: 'chrome' },
    'executable-path': { type: 'string' },
    timeout: { type: 'string', default: '60000' },
    settle: { type: 'string', default: '1200' },
    help: { type: 'boolean', short: 'h', default: false },
};

class UsageError extends Error {}

function wholeNumber(value, name) {
    const n = Number(value);
    if (!/^\d+$/.test(String(value)) || !Number.isInteger(n)) {
        throw new UsageError(`--${name} must be a whole number of milliseconds, got "${value}"`);
    }
    return n;
}

/**
 * @param {string[]} argv
 * @param {object} [env=process.env] only DELPHI_MODULE_SCRIPTS_DIR is read
 */
function parseCli(argv, env = process.env) {
    let parsed;
    try {
        parsed = parseArgs({ args: argv, options: OPTIONS, strict: true, allowPositionals: false });
    } catch (err) {
        throw new UsageError(err.message);
    }
    const v = parsed.values;
    if (v.help) {
        return { help: true };
    }
    const beforeDir = v['before-scripts'] || env.DELPHI_MODULE_SCRIPTS_DIR || null;
    const common = {
        help: false,
        out: v.out ? path.resolve(process.cwd(), v.out) : null,
        beforeScripts: beforeDir ? path.resolve(process.cwd(), beforeDir) : null,
        headed: v.headed,
        channel: v.channel,
        executablePath: v['executable-path'] || null,
        timeout: wholeNumber(v.timeout, 'timeout'),
        settleMs: wholeNumber(v.settle, 'settle'),
    };
    if (v['replay-only']) {
        if (!common.out) {
            throw new UsageError('--replay-only needs --out <dir> (the folder holding the captures)');
        }
        return { ...common, mode: 'replay', dryRun: false, envFile: null, pid: null };
    }
    if (!v.env) {
        throw new UsageError('--env <file> is required');
    }
    if (v.pid === undefined) {
        throw new UsageError('--pid <n> (the test project) is required');
    }
    if (!/^\d+$/.test(v.pid) || Number(v.pid) < 1) {
        throw new UsageError(`--pid must be a positive whole number, got "${v.pid}"`);
    }
    return {
        ...common,
        mode: 'live',
        dryRun: v['dry-run'],
        envFile: path.resolve(process.cwd(), v.env),
        pid: String(Number(v.pid)),
    };
}

/**
 * Refuse the oracle project. The env file's REDCAP_PID is the project whose data the
 * characterization oracle depends on, so it must never be the target of a check that
 * writes. The message never repeats the env file's value.
 */
function checkPidGuard(pid, envPid) {
    const envValue = envPid === undefined || envPid === null ? '' : String(envPid).trim();
    if (!/^\d+$/.test(envValue)) {
        throw new UsageError('the env file must set REDCAP_PID (the oracle project) so the check can refuse to run against it');
    }
    if (Number(envValue) === Number(pid)) {
        throw new UsageError('--pid equals REDCAP_PID in the env file: that is the oracle project, whose data must not change. Use the pid of the imported "Delphi security test" project.');
    }
}

/** Throw unless `dir` is outside `repoRoot` (and not the repo itself). */
function assertOutsideRepo(dir, repoRoot = REPO_ROOT) {
    const target = path.resolve(dir);
    const root = path.resolve(repoRoot);
    const rel = path.relative(root, target);
    if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) {
        throw new UsageError(`the output folder must be outside the repository (${root}), got ${target}`);
    }
}

function defaultOutDir(redcapVersion, env = process.env) {
    const root = env.DELPHI_LIVE_OUT_ROOT ? path.resolve(env.DELPHI_LIVE_OUT_ROOT) : DEFAULT_OUT_ROOT;
    return path.join(root, redcapVersion);
}

/** Minimal KEY=VALUE parser: blank lines and # comments ignored, optional "export ", optional matching quotes. (Copy of capture-oracle.mjs.) */
function parseEnvText(text) {
    const out = {};
    for (const rawLine of text.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (line === '' || line.startsWith('#')) {
            continue;
        }
        const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
        if (!m) {
            continue;
        }
        let value = m[2];
        if (value.length >= 2 && (value[0] === '"' || value[0] === "'") && value[value.length - 1] === value[0]) {
            value = value.slice(1, -1);
        }
        out[m[1]] = value;
    }
    return out;
}

/** The env file as { url, user, password, envPid }; reports missing keys by name only. */
function configFromEnvText(text, file) {
    const env = parseEnvText(text);
    const missing = REQUIRED_ENV_KEYS.filter((k) => !env[k]);
    if (missing.length) {
        throw new UsageError(`env file ${file} is missing: ${missing.join(', ')}`);
    }
    let base;
    try {
        base = new URL(env.REDCAP_URL);
    } catch {
        throw new UsageError(`REDCAP_URL in ${file} is not a URL`);
    }
    if (base.protocol !== 'http:' && base.protocol !== 'https:') {
        throw new UsageError(`REDCAP_URL in ${file} must start with http:// or https://`);
    }
    return { url: env.REDCAP_URL.replace(/\/+$/, ''), user: env.REDCAP_USER, password: env.REDCAP_PASSWORD, envPid: env.REDCAP_PID };
}

/** The survey URL in the "Open survey" onclick handler (Classes/DataEntry.php: surveyOpen('<url>?s=<hash>',0)), or null. */
function extractSurveyLink(onclick) {
    const m = /surveyOpen\('([^']+)'/.exec(String(onclick || ''));
    if (!m) {
        return null;
    }
    try {
        const url = new URL(m[1]);
        return url.searchParams.get('s') ? url.href : null;
    } catch {
        return null;
    }
}

const SURVEY_SCOPE_MARKERS = Object.freeze(['r3_choice', 'ROUND-3-RESULTS']);

/** Where the round 3 field and group name appear on a survey page: in the module settings, in the page source. */
function surveyScopeFindings(settingsSource, rawHtml) {
    const scan = (text) => Object.fromEntries(SURVEY_SCOPE_MARKERS.map((m) => [m, String(text || '').includes(m)]));
    const inSettings = scan(settingsSource);
    const inSource = scan(rawHtml);
    return {
        inSettings,
        inSource,
        leakedToSettings: Object.values(inSettings).some(Boolean),
        inSourceAnywhere: Object.values(inSource).some(Boolean),
    };
}

/** Replace survey hashes (s=...) and every listed secret (4+ characters) in every string. (Copy of capture-oracle.mjs.) */
function scrubDeep(value, secrets) {
    const surveyHash = /([?&](?:amp;)?s=)[A-Za-z0-9]+/g;
    const list = (secrets || []).filter((s) => typeof s === 'string' && s.length >= 4);
    const scrub = (v) => {
        if (typeof v === 'string') {
            let out = v.replace(surveyHash, '$1REDACTED');
            list.forEach((secret) => {
                out = out.split(secret).join('REDACTED');
            });
            return out;
        }
        if (Array.isArray(v)) {
            return v.map(scrub);
        }
        if (v !== null && typeof v === 'object') {
            const out = {};
            Object.keys(v).forEach((key) => {
                out[key] = scrub(v[key]);
            });
            return out;
        }
        return v;
    };
    return scrub(value);
}

/* ------------------------------------------------------------------------ */
/* Page helpers (copies of capture-oracle.mjs; extractFromRawHtml runs IN the page) */
/* ------------------------------------------------------------------------ */


/**
 * Runs INSIDE the page: parses the raw server HTML with DOMParser (no scripts run) and
 * returns settingsSource, settingsScripts, formHtml (scripts removed, CSRF token and
 * response hash blanked), scriptSrcs and the blanked secrets. (Copy of capture-oracle.mjs.)
 */
function extractFromRawHtml(raw) {
    const starts = [];
    const startPattern = /REDCapDelphi\s*=\s*/g;
    let match;
    while ((match = startPattern.exec(raw)) !== null) {
        starts.push(match.index + match[0].length);
    }
    let settingsSource = null;
    if (starts.length) {
        const rest = raw.slice(starts[0]);
        const end = rest.search(/<\/script>/i);
        settingsSource = end === -1 ? null : rest.slice(0, end).replace(/;\s*$/, '');
    }
    const secrets = [];
    const tokenPattern = /redcap_csrf_token['"]?\s*[=:,]\s*['"]([^'"]+)['"]/g;
    while ((match = tokenPattern.exec(raw)) !== null) {
        secrets.push(match[1]);
    }
    const doc = new DOMParser().parseFromString(raw, 'text/html');
    Array.from(doc.querySelectorAll('input[name="redcap_csrf_token"], input[name="__response_hash__"]')).forEach((input) => {
        const value = input.getAttribute('value');
        if (value) {
            secrets.push(value);
        }
        input.setAttribute('value', '');
    });
    const form = doc.getElementById('form');
    let formHtml = null;
    if (form) {
        Array.from(form.querySelectorAll('script')).forEach((script) => script.remove());
        formHtml = form.outerHTML;
    }
    const scriptSrcs = Array.from(doc.querySelectorAll('script[src]'), (script) => script.getAttribute('src'));
    return { settingsSource, settingsScripts: starts.length, formHtml, scriptSrcs, secrets };
}

/** Module script paths, origin and numeric cache-buster removed. (Copy of capture-oracle.mjs.) */
function moduleScriptsOf(scriptSrcs, baseUrl) {
    return scriptSrcs
        .filter((src) => /\/modules\/[^/?#]+_v[^/?#]+\//.test(src) || /[?&]type=module(?:&|$)/.test(src))
        .map((src) => {
            const url = new URL(src, baseUrl);
            if (/^\?\d+$/.test(url.search)) {
                url.search = '';
            }
            return url.pathname + url.search;
        });
}

/** Folder of the Delphi module (the one serving REDCapDelphi_*.js). (Copy of capture-oracle.mjs.) */
function moduleFolderOf(moduleScripts) {
    const folderPattern = /\/modules\/([^/?#]+_v[^/?#]+)\//;
    let first = null;
    for (const script of moduleScripts) {
        const m = folderPattern.exec(script);
        if (!m) {
            continue;
        }
        if (/\/REDCapDelphi_[^/?#]*\.js(?:[?#]|$)/.test(script)) {
            return m[1];
        }
        if (first === null) {
            first = m[1];
        }
    }
    return first;
}

module.exports = {
    REPO_ROOT,
    DEFAULT_OUT_ROOT,
    REQUIRED_ENV_KEYS,
    USAGE,
    UsageError,
    parseCli,
    checkPidGuard,
    assertOutsideRepo,
    defaultOutDir,
    parseEnvText,
    configFromEnvText,
    extractSurveyLink,
    surveyScopeFindings,
    scrubDeep,
    extractFromRawHtml,
    moduleScriptsOf,
    moduleFolderOf,
};
