#!/usr/bin/env node
/* global window, document, DOMParser -- used only inside functions that run in the page */
/**
 * capture-oracle.mjs: capture what the REDCap Delphi module does on live REDCap
 * (dev-only, never shipped). See tests/oracle/README.md for the set-up.
 *
 * For every page in the capture matrix it logs in through REDCap's own login form,
 * opens the page in a local Chrome (playwright-core, no browser download), waits for
 * the module to finish, and writes one JSON file:
 *
 *   <out>/<redcapVersion>/v<moduleVersion>/<context>-<form>-r<record>.json
 *   {
 *     meta: { redcapVersion, moduleVersion, moduleFolder, context, form, record,
 *             eventId, uniqueEventName, url, capturedAt, browser, captureTool,
 *             captureNotes },
 *     settings,         deep copy of window.REDCapDelphi after load (null if absent)
 *     settingsSource,   the literal JSON text the hook printed after "REDCapDelphi = "
 *     formHtml,         the server's <form id="form"> without <script> elements and
 *                       with the redcap_csrf_token / __response_hash__ values blanked
 *     moduleScripts,    paths of <script src> pointing into the modules folder
 *                       (filemtime cache-buster query removed)
 *     signatures,       signatureAll(window) from tests/js/helpers/signature.js
 *     savedValues,      per Delphi field, the live value of its hidden input FIELD:
 *                       what REDCap would save if the page were submitted now
 *     errors,           uncaught page errors and console errors, in order
 *     consoleWarnings   console warnings (the module warns when its settings are missing)
 *   }
 *
 * Pages:
 *   data entry  every (form, event_id) linked from the record home page of any of the
 *               --records, times every one of the --records;
 *   survey      every survey-enabled form among those, times every --survey-records
 *               record, opened through the link from the API (content=surveyLink).
 *               Only page 1 of a multi-page survey is captured: the tool never
 *               clicks submit or next.
 *
 * Mapping event_id <-> unique event name: from the API event export (content=event),
 * which includes event_id. Survey-enabled forms and the record-id field: from the API
 * project XML export with returnMetadataOnly=true (both read-only).
 *
 * Screenshots (optional, --screenshot-dir <dir>): one full-page PNG per captured page,
 * <dir>/<same name as the JSON file>.png, taken after the page was read. They show
 * record data, so keep the directory outside the repository.
 *
 * Secrets: the password and API token are read from the env file and never printed or
 * written. Every string written is scrubbed of the survey hash (s=REDACTED), CSRF
 * tokens, survey response hashes, the password and the API token. No cookies or
 * storage state are saved.
 */

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '..', '..');
const SIGNATURE_PATH = path.join(REPO_ROOT, 'tests', 'js', 'helpers', 'signature.js');
const CAPTURE_TOOL = 'tests/capture/capture-oracle.mjs';
const REQUIRED_ENV_KEYS = ['REDCAP_URL', 'REDCAP_USER', 'REDCAP_PASSWORD', 'REDCAP_API_TOKEN', 'REDCAP_PID'];

const USAGE = `Capture the REDCap Delphi module's behaviour from live REDCap (dev-only).

Usage:
  node tests/capture/capture-oracle.mjs --env <file> --module-version <version> [options]
  npm run capture -- --env <file> --module-version <version> [options]

Required:
  --env <file>               KEY=VALUE file with ${REQUIRED_ENV_KEYS.join(', ')}
                             (git-ignored, e.g. .env.oracle.17.3)
  --module-version <v>       module version under test, e.g. 2.0 (output goes to v<v>/)

Options:
  --records <list>           data entry records, comma-separated (default: 1,2,3)
  --survey-records <list>    survey records (default: 1,3); --survey-records '' for none
  --forms <list>             only these forms (default: every form on the record home page)
  --survey-forms <list>      survey forms to capture (default: survey-enabled forms
                             from the project XML)
  --out <dir>                output root (default: tests/oracle, relative to the
                             current directory)
  --channel <name>           browser channel for playwright-core (default: chrome)
  --executable-path <path>   browser executable (overrides --channel)
  --headed                   show the browser window
  --dry-run                  log in, build the page list, print it and stop
                             (read-only: no survey links are requested)
  --screenshot-dir <dir>     also save a full-page PNG of each captured page in <dir>,
                             named like its JSON file (keep <dir> outside the repository)
  --timeout <ms>             navigation/request timeout (default: 60000)
  --settle <ms>              wait after the page is idle, before reading it
                             (default: 1200; the module clears highlights after 500)
  -h, --help                 show this help (no network access)

Example:
  npm run capture -- --env .env.oracle.17.3 --module-version 2.0 --dry-run
  npm run capture -- --env .env.oracle.17.3 --module-version 2.0
  npm run capture -- --env .env.oracle.17.0 --module-version 2.0 --records 1 --survey-records ''
`;

const OPTIONS = {
    env: { type: 'string' },
    'module-version': { type: 'string' },
    records: { type: 'string', default: '1,2,3' },
    'survey-records': { type: 'string', default: '1,3' },
    forms: { type: 'string' },
    'survey-forms': { type: 'string' },
    out: { type: 'string', default: 'tests/oracle' },
    channel: { type: 'string', default: 'chrome' },
    'executable-path': { type: 'string' },
    headed: { type: 'boolean', default: false },
    'dry-run': { type: 'boolean', default: false },
    'screenshot-dir': { type: 'string' },
    timeout: { type: 'string', default: '60000' },
    settle: { type: 'string', default: '1200' },
    help: { type: 'boolean', short: 'h', default: false },
};

class UsageError extends Error {}

/* ------------------------------------------------------------------------ */
/* Command line and env file                                                 */
/* ------------------------------------------------------------------------ */

function splitList(value) {
    return String(value || '').split(',').map((s) => s.trim()).filter((s) => s !== '');
}

function positiveInt(value, name) {
    const n = Number(value);
    if (!Number.isInteger(n) || n < 0) {
        throw new UsageError(`--${name} must be a whole number of milliseconds, got "${value}"`);
    }
    return n;
}

function parseCli(argv) {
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
    if (!v.env) {
        throw new UsageError('--env <file> is required');
    }
    if (!v['module-version'] || !/^[0-9A-Za-z][0-9A-Za-z._-]*$/.test(v['module-version'])) {
        throw new UsageError('--module-version is required, e.g. --module-version 2.0');
    }
    if (v['screenshot-dir'] !== undefined && v['screenshot-dir'].trim() === '') {
        throw new UsageError('--screenshot-dir needs a directory');
    }
    return {
        help: false,
        envFile: v.env,
        moduleVersion: v['module-version'],
        records: splitList(v.records),
        surveyRecords: splitList(v['survey-records']),
        forms: v.forms === undefined ? null : splitList(v.forms),
        surveyForms: v['survey-forms'] === undefined ? null : splitList(v['survey-forms']),
        out: path.resolve(process.cwd(), v.out),
        channel: v.channel,
        executablePath: v['executable-path'] || null,
        headed: v.headed,
        dryRun: v['dry-run'],
        screenshotDir: v['screenshot-dir'] === undefined ? null : path.resolve(process.cwd(), v['screenshot-dir']),
        timeout: positiveInt(v.timeout, 'timeout'),
        settleMs: positiveInt(v.settle, 'settle'),
    };
}

/** Minimal KEY=VALUE parser: blank lines and # comments ignored, optional "export ", optional matching quotes. */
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

function loadConfig(envFile) {
    const file = path.resolve(process.cwd(), envFile);
    if (!fs.existsSync(file)) {
        throw new UsageError(`env file not found: ${file}`);
    }
    const env = parseEnvText(fs.readFileSync(file, 'utf8'));
    const missing = REQUIRED_ENV_KEYS.filter((k) => !env[k]);
    if (missing.length) {
        throw new UsageError(`env file ${file} is missing: ${missing.join(', ')}`);
    }
    let base;
    try {
        base = new URL(env.REDCAP_URL);
    } catch {
        throw new UsageError(`REDCAP_URL is not a URL: ${env.REDCAP_URL}`);
    }
    if (base.protocol !== 'http:' && base.protocol !== 'https:') {
        throw new UsageError('REDCAP_URL must start with http:// or https://');
    }
    if (!/^\d+$/.test(env.REDCAP_PID)) {
        throw new UsageError('REDCAP_PID must be the numeric project id');
    }
    return {
        url: env.REDCAP_URL.replace(/\/+$/, ''),
        user: env.REDCAP_USER,
        password: env.REDCAP_PASSWORD,
        token: env.REDCAP_API_TOKEN,
        pid: env.REDCAP_PID,
    };
}

/* ------------------------------------------------------------------------ */
/* Oracle record helpers (shared with the DevTools fallback)                 */
/* ------------------------------------------------------------------------ */

// BEGIN oracle record helpers: tests/capture/console-snippet.js holds a verbatim copy of
// everything between these two marker lines; tests/js/signature.test.js fails if they differ.
/**
 * Runs INSIDE the page (Playwright serialises it for page.evaluate, so it must not use
 * anything outside its own body). Parses the raw server HTML with DOMParser, which
 * runs no scripts, and returns:
 *   settingsSource   text after the first "REDCapDelphi = " up to the next </script>,
 *                    without the trailing ";" (null if the hook printed no settings)
 *   settingsScripts  how many "REDCapDelphi =" assignments the HTML contains
 *   formHtml         outerHTML of <form id="form"> with every <script> removed and the
 *                    redcap_csrf_token and __response_hash__ input values blanked
 *   scriptSrcs       src of every <script src> in the document, in order
 *   secrets          the token/hash values that were blanked, plus any
 *                    redcap_csrf_token value assigned in inline JS, for scrubDeep()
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

/** Module script paths: in a modules/<prefix>_v<version>/ folder (or the EM API endpoint), origin and numeric cache-buster removed. */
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

/**
 * Folder of the Delphi module (the one serving REDCapDelphi_*.js). Other external
 * modules may load scripts first; fall back to the first module folder only when no
 * Delphi script is on the page.
 */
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

/** Replace survey hashes (s=...) and every listed secret (4+ characters) in every string. */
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

/** The oracle file, always with the same key order. */
/**
 * Runs INSIDE the page, after the module (Playwright serialises it, so it uses only its
 * own body and the page's globals). For each key of window.REDCapDelphi.elements, the
 * live value of the field's hidden <input name="FIELD" class="hiddenradio">: what
 * REDCap posts and saves for it (the radios, FIELD___radio, are not saved). A field
 * without exactly one such input is null; a page without Delphi settings gives null.
 */
function savedValuesOf() {
    var settings = window.REDCapDelphi;
    var elements = settings && settings.elements && typeof settings.elements === 'object' ? settings.elements : null;
    if (!elements) {
        return null;
    }
    var out = {};
    Object.keys(elements).forEach(function (field) {
        var inputs = Array.prototype.filter.call(document.getElementsByName(field), function (el) {
            return el.classList.contains('hiddenradio');
        });
        out[field] = inputs.length === 1 ? String(inputs[0].value) : null;
    });
    return out;
}

function buildOracleRecord(p) {
    return {
        meta: {
            redcapVersion: p.redcapVersion,
            moduleVersion: p.moduleVersion,
            moduleFolder: p.moduleFolder,
            context: p.context,
            form: p.form,
            record: p.record,
            eventId: p.eventId,
            uniqueEventName: p.uniqueEventName,
            url: p.url,
            capturedAt: p.capturedAt,
            browser: p.browser,
            captureTool: p.captureTool,
            captureNotes: p.captureNotes,
        },
        settings: p.settings,
        settingsSource: p.settingsSource,
        formHtml: p.formHtml,
        moduleScripts: p.moduleScripts,
        signatures: p.signatures,
        savedValues: p.savedValues,
        errors: p.errors,
        consoleWarnings: p.consoleWarnings,
    };
}
// END oracle record helpers

/* ------------------------------------------------------------------------ */
/* REDCap: login, API, page discovery                                        */
/* ------------------------------------------------------------------------ */

const log = (...args) => console.log(...args);

async function gotoSettled(page, url, timeout, notes) {
    try {
        return await page.goto(url, { waitUntil: 'networkidle', timeout });
    } catch (err) {
        if (err && err.name === 'TimeoutError') {
            notes.push(`network did not go idle within ${timeout} ms; read the page after "load"`);
            await page.waitForLoadState('load', { timeout }).catch(() => {});
            return null;
        }
        throw err;
    }
}

async function onLoginPage(page) {
    return (await page.locator('#username').count()) > 0 && (await page.locator('#login_btn').count()) > 0;
}

/**
 * Log in with REDCap's login form (Config/init_functions.php: #username, #password,
 * #login_btn; the form posts back to the same URL) and return the version from the
 * /redcap_vX.Y.Z/ paths in the page.
 */
async function login(page, cfg, timeout) {
    await gotoSettled(page, `${cfg.url}/`, timeout, []);
    if (await onLoginPage(page)) {
        await page.fill('#username', cfg.user);
        await page.fill('#password', cfg.password);
        await Promise.all([
            page.waitForNavigation({ waitUntil: 'load', timeout }),
            page.click('#login_btn'),
        ]);
        if (await onLoginPage(page)) {
            throw new Error('Login failed: REDCap showed the login form again. Check REDCAP_USER / REDCAP_PASSWORD (and that the account is not locked).');
        }
    }
    const html = await page.content();
    const m = /\/redcap_v(\d+\.\d+\.\d+)\//.exec(page.url()) || /\/redcap_v(\d+\.\d+\.\d+)\//.exec(html);
    if (!m) {
        throw new Error(`Could not find /redcap_vX.Y.Z/ on ${page.url()} after login (page title: "${await page.title()}"). Is two-factor login or a terms page in the way?`);
    }
    return m[1];
}

function makeApi(request, cfg, timeout) {
    const endpoint = `${cfg.url}/api/`;
    return async function call(params) {
        const form = Object.assign({ token: cfg.token, returnFormat: 'json' }, params);
        const res = await request.post(endpoint, { form, timeout, failOnStatusCode: false });
        const body = await res.text();
        if (!res.ok()) {
            const detail = scrubDeep(body.slice(0, 500), [cfg.token, cfg.password]);
            const error = new Error(`REDCap API content=${params.content} failed with HTTP ${res.status()}: ${detail}`);
            error.status = res.status();
            error.body = detail;
            throw error;
        }
        return body;
    };
}

/** Record-id field and survey-enabled forms from the project XML (metadata only). */
function parseProjectXml(xml) {
    const pk = /\bredcap:RecordIdField="([^"]+)"/.exec(xml);
    const surveyForms = [];
    const tagPattern = /<redcap:Surveys\b([^>]*)>/g;
    let m;
    while ((m = tagPattern.exec(xml)) !== null) {
        const form = /\bform_name="([^"]*)"/.exec(m[1]);
        const enabled = /\bsurvey_enabled="([^"]*)"/.exec(m[1]);
        if (form && (!enabled || enabled[1] === '1')) {
            surveyForms.push(form[1]);
        }
    }
    return { recordIdField: pk ? pk[1] : null, surveyForms };
}

async function existingRecords(api, recordIdField, records) {
    if (!records.length) {
        return new Set();
    }
    const params = { content: 'record', format: 'json', type: 'flat', 'fields[0]': recordIdField };
    records.forEach((r, i) => {
        params[`records[${i}]`] = r;
    });
    const rows = JSON.parse(await api(params));
    return new Set(rows.map((row) => String(row[recordIdField])));
}

/**
 * (form, event_id) pairs linked from the record home pages, in page order
 * (Classes/DataEntry.php renders them in #event_grid_table as
 * DataEntry/index.php?pid=..&id=..&event_id=..&page=..).
 */
async function collectFormEvents(page, versionRoot, cfg, records, timeout) {
    const pairs = [];
    const seen = new Set();
    for (const record of records) {
        const url = new URL(`DataEntry/record_home.php?pid=${cfg.pid}&id=${encodeURIComponent(record)}`, versionRoot).href;
        await gotoSettled(page, url, timeout, []);
        if (await onLoginPage(page)) {
            throw new Error(`Redirected to the login page when opening the record home page for record ${record}.`);
        }
        const hrefs = await page.evaluate(() => {
            const grid = document.querySelector('#event_grid_table');
            return Array.from((grid || document).querySelectorAll('a[href*="DataEntry/index.php"]'), (a) => a.getAttribute('href'));
        });
        for (const href of hrefs) {
            const link = new URL(href, page.url());
            const form = link.searchParams.get('page');
            const eventId = link.searchParams.get('event_id');
            if (!form || !eventId || link.searchParams.get('id') !== String(record)) {
                continue;
            }
            const key = `${eventId}|${form}`;
            if (!seen.has(key)) {
                seen.add(key);
                pairs.push({ form, eventId: Number(eventId) });
            }
        }
    }
    return pairs;
}

function fileSafe(value) {
    return String(value).replace(/[^A-Za-z0-9._-]/g, '_');
}

function buildTargets(formEvents, eventNames, cfg, versionRoot, records, surveyForms, surveyRecords) {
    const targets = [];
    for (const { form, eventId } of formEvents) {
        for (const record of records) {
            targets.push({
                context: 'data-entry',
                form,
                eventId,
                uniqueEventName: eventNames.get(String(eventId)) || null,
                record,
                url: new URL(`DataEntry/index.php?pid=${cfg.pid}&id=${encodeURIComponent(record)}&event_id=${eventId}&page=${encodeURIComponent(form)}`, versionRoot).href,
            });
        }
    }
    for (const { form, eventId } of formEvents.filter((fe) => surveyForms.includes(fe.form))) {
        for (const record of surveyRecords) {
            targets.push({
                context: 'survey',
                form,
                eventId,
                uniqueEventName: eventNames.get(String(eventId)) || null,
                record,
                url: null, // from the API at capture time
            });
        }
    }
    // File names; add the event when the same context/form/record occurs in several events.
    const counts = new Map();
    const baseName = (t) => `${t.context}-${fileSafe(t.form)}-r${fileSafe(t.record)}`;
    targets.forEach((t) => counts.set(baseName(t), (counts.get(baseName(t)) || 0) + 1));
    targets.forEach((t) => {
        const base = baseName(t);
        t.fileName = counts.get(base) > 1
            ? `${t.context}-${fileSafe(t.form)}-${fileSafe(t.uniqueEventName || `e${t.eventId}`)}-r${fileSafe(t.record)}.json`
            : `${base}.json`;
    });
    return targets;
}

async function resolveSurveyUrl(api, cfg, target) {
    const params = { content: 'surveyLink', format: 'json', instrument: target.form, record: target.record };
    if (target.uniqueEventName) {
        params.event = target.uniqueEventName;
    }
    const link = (await api(params)).trim();
    let url;
    try {
        url = new URL(link);
    } catch {
        throw new Error(`the API returned something that is not a survey link for ${target.form} record ${target.record}`);
    }
    if (!url.searchParams.get('s')) {
        throw new Error(`the survey link for ${target.form} record ${target.record} has no s= parameter`);
    }
    const notes = [];
    const base = new URL(`${cfg.url}/`);
    if (url.origin !== base.origin) {
        // REDCap builds survey links from its configured base URL, which can differ
        // from how this machine reaches a local container.
        notes.push(`survey link origin ${url.origin} replaced with ${base.origin} (REDCAP_URL)`);
        url = new URL(url.pathname + url.search, base.origin);
    }
    return { url: url.href, hash: url.searchParams.get('s'), notes };
}

/* ------------------------------------------------------------------------ */
/* Capturing one page                                                        */
/* ------------------------------------------------------------------------ */

async function capturePage(context, target, run) {
    const page = await context.newPage();
    const errors = [];
    const consoleWarnings = [];
    const notes = target.notes ? target.notes.slice() : [];
    page.on('pageerror', (err) => {
        errors.push({ source: 'pageerror', name: err.name || 'Error', message: err.message, stack: err.stack || '' });
    });
    page.on('console', (msg) => {
        const type = msg.type();
        if (type !== 'error' && type !== 'warning') {
            return;
        }
        const loc = msg.location() || {};
        const entry = {
            source: 'console',
            type,
            text: msg.text(),
            url: loc.url || '',
            line: loc.lineNumber ?? null,
            column: loc.columnNumber ?? null,
        };
        (type === 'error' ? errors : consoleWarnings).push(entry);
    });
    try {
        const response = await gotoSettled(page, target.url, run.timeout, notes);
        if (response && !response.ok()) {
            notes.push(`HTTP ${response.status()} for the page`);
        }
        if (await onLoginPage(page)) {
            throw new Error('REDCap showed the login page: the session expired or the user cannot open this page');
        }
        await page.waitForTimeout(run.settleMs);
        await page.addScriptTag({ path: SIGNATURE_PATH });
        const live = await page.evaluate(() => {
            const api = window.REDCapDelphiSignature;
            return {
                loaded: !!api && typeof api.signatureAll === 'function',
                signatures: api ? api.signatureAll(window) : null,
                settings: typeof window.REDCapDelphi === 'undefined' ? null : JSON.parse(JSON.stringify(window.REDCapDelphi)),
            };
        });
        if (!live.loaded) {
            throw new Error('tests/js/helpers/signature.js did not load into the page');
        }
        const savedValues = await page.evaluate(savedValuesOf);
        if (run.screenshotDir) {
            await page.screenshot({ path: path.join(run.screenshotDir, target.fileName.replace(/\.json$/, '.png')), fullPage: true });
        }

        const rawResponse = await page.request.get(target.url, { timeout: run.timeout, failOnStatusCode: false });
        if (!rawResponse.ok()) {
            notes.push(`HTTP ${rawResponse.status()} for the raw HTML request`);
        }
        const extracted = await page.evaluate(extractFromRawHtml, await rawResponse.text());
        const moduleScripts = moduleScriptsOf(extracted.scriptSrcs, target.url);
        const moduleFolder = moduleFolderOf(moduleScripts);
        if (extracted.formHtml === null) {
            notes.push('no <form id="form"> in the raw HTML');
        }
        if (extracted.settingsScripts > 1) {
            notes.push(`${extracted.settingsScripts} "REDCapDelphi =" assignments in the raw HTML; settingsSource is the first`);
        }
        if (moduleFolder && !moduleFolder.endsWith(`_v${run.moduleVersion}`)) {
            notes.push(`module folder ${moduleFolder} does not match --module-version ${run.moduleVersion}`);
        }

        const record = buildOracleRecord({
            redcapVersion: run.redcapVersion,
            moduleVersion: run.moduleVersion,
            moduleFolder,
            context: target.context,
            form: target.form,
            record: target.record,
            eventId: target.eventId,
            uniqueEventName: target.uniqueEventName,
            url: target.url,
            capturedAt: new Date().toISOString(),
            browser: run.browserVersion,
            captureTool: CAPTURE_TOOL,
            captureNotes: notes,
            settings: live.settings,
            settingsSource: extracted.settingsSource,
            formHtml: extracted.formHtml,
            moduleScripts,
            signatures: live.signatures,
            savedValues,
            errors,
            consoleWarnings,
        });
        return scrubDeep(record, run.secrets.concat(extracted.secrets, target.hash ? [target.hash] : []));
    } finally {
        await page.close();
    }
}

/* ------------------------------------------------------------------------ */
/* Output                                                                    */
/* ------------------------------------------------------------------------ */

function table(rows, columns) {
    const widths = columns.map((c) => Math.max(c.length, ...rows.map((r) => String(r[c]).length)));
    const line = (r) => columns.map((c, i) => String(r[c]).padEnd(widths[i])).join('  ').trimEnd();
    const header = {};
    columns.forEach((c) => {
        header[c] = c;
    });
    return [line(header), ...rows.map(line)].map((l) => `  ${l}`).join('\n');
}

function describeTarget(t) {
    const event = t.uniqueEventName ? `${t.eventId} (${t.uniqueEventName})` : String(t.eventId);
    return { context: t.context, form: t.form, record: t.record, event, file: t.fileName, url: t.url || '(survey link from the API at capture time)' };
}

/* ------------------------------------------------------------------------ */
/* Main                                                                      */
/* ------------------------------------------------------------------------ */

async function main(argv) {
    const args = parseCli(argv);
    if (args.help) {
        process.stdout.write(USAGE);
        return 0;
    }
    const cfg = loadConfig(args.envFile);
    if (!fs.existsSync(SIGNATURE_PATH)) {
        throw new Error(`missing ${SIGNATURE_PATH}`);
    }

    const { chromium } = await import('playwright-core');
    const launchOptions = { headless: !args.headed };
    if (args.executablePath) {
        launchOptions.executablePath = args.executablePath;
    } else if (args.channel) {
        launchOptions.channel = args.channel;
    }
    const browser = await chromium.launch(launchOptions);
    const browserVersion = `${launchOptions.channel || 'chromium'} ${browser.version()}`;
    try {
        // No storageState is ever saved, so no cookies leave this process.
        const context = await browser.newContext({ ignoreHTTPSErrors: true, bypassCSP: true, viewport: { width: 1366, height: 900 } });
        const page = await context.newPage();
        const redcapVersion = await login(page, cfg, args.timeout);
        log(`Logged in to ${cfg.url} (REDCap ${redcapVersion}, ${browserVersion})`);

        const api = makeApi(context.request, cfg, args.timeout);
        const apiVersion = (await api({ content: 'version' })).trim();
        if (apiVersion !== redcapVersion) {
            log(`Warning: the API reports REDCap ${apiVersion}, the pages use /redcap_v${redcapVersion}/`);
        }
        const events = JSON.parse(await api({ content: 'event', format: 'json' }));
        if (!Array.isArray(events) || events.some((e) => e.event_id === undefined)) {
            throw new Error('the API event export did not include event_id; cannot map event ids to unique event names');
        }
        const eventNames = new Map(events.map((e) => [String(e.event_id), e.unique_event_name]));
        const projectMeta = parseProjectXml(await api({ content: 'project_xml', returnMetadataOnly: 'true' }));
        if (!projectMeta.recordIdField) {
            throw new Error('could not read the record id field from the project XML');
        }

        const wanted = Array.from(new Set(args.records.concat(args.surveyRecords)));
        const existing = await existingRecords(api, projectMeta.recordIdField, wanted);
        const missing = wanted.filter((r) => !existing.has(r));
        if (missing.length) {
            log(`Warning: record(s) ${missing.join(', ')} do not exist in project ${cfg.pid} and are skipped (was tests/fixtures/example-records.csv imported?)`);
        }
        const records = args.records.filter((r) => existing.has(r));
        const surveyRecords = args.surveyRecords.filter((r) => existing.has(r));
        if (!records.length && !surveyRecords.length) {
            throw new Error('none of the requested records exist');
        }

        const versionRoot = new URL(`redcap_v${redcapVersion}/`, `${cfg.url}/`);
        let formEvents = await collectFormEvents(page, versionRoot, cfg, Array.from(new Set(records.concat(surveyRecords))), args.timeout);
        if (args.forms) {
            formEvents = formEvents.filter((fe) => args.forms.includes(fe.form));
        }
        if (!formEvents.length) {
            throw new Error('no data entry links found on the record home pages (check --forms, the records and the user rights)');
        }
        await page.close();

        const surveyForms = args.surveyForms || projectMeta.surveyForms;
        const targets = buildTargets(formEvents, eventNames, cfg, versionRoot, records, surveyForms, surveyRecords);
        const outDir = path.join(args.out, redcapVersion, `v${args.moduleVersion}`);
        const nDataEntry = targets.filter((t) => t.context === 'data-entry').length;
        log(`Pages: ${nDataEntry} data entry + ${targets.length - nDataEntry} survey (survey forms: ${surveyForms.join(', ') || 'none'})`);
        log(`Output: ${outDir}`);
        if (args.screenshotDir) {
            log(`Screenshots: ${args.screenshotDir}`);
        }

        if (args.dryRun) {
            log('Dry run: nothing captured.');
            log(table(targets.map(describeTarget), ['context', 'form', 'record', 'event', 'file', 'url']));
            return 0;
        }

        const run = {
            redcapVersion,
            moduleVersion: args.moduleVersion,
            browserVersion,
            timeout: args.timeout,
            settleMs: args.settleMs,
            secrets: [cfg.token, cfg.password],
            screenshotDir: args.screenshotDir,
        };
        fs.mkdirSync(outDir, { recursive: true });
        if (args.screenshotDir) {
            fs.mkdirSync(args.screenshotDir, { recursive: true });
        }
        const summary = [];
        for (const [i, target] of targets.entries()) {
            const row = { '#': i + 1, context: target.context, form: target.form, record: target.record, keys: '', present: '', charts: '', errors: '', notes: '', status: '' };
            process.stdout.write(`[${i + 1}/${targets.length}] ${target.context} ${target.form} r${target.record} ... `);
            try {
                if (target.context === 'survey') {
                    const link = await resolveSurveyUrl(api, cfg, target);
                    target.url = link.url;
                    target.hash = link.hash;
                    target.notes = link.notes;
                }
                const result = await capturePage(context, target, run);
                fs.writeFileSync(path.join(outDir, target.fileName), `${JSON.stringify(result, null, 2)}\n`);
                const fields = result.signatures ? Object.values(result.signatures.fields) : [];
                Object.assign(row, {
                    keys: result.signatures ? result.signatures.settingsKeys.length : 0,
                    present: fields.filter((f) => f.present).length,
                    charts: fields.reduce((n, f) => n + f.charts.length, 0),
                    errors: result.errors.length,
                    notes: result.meta.captureNotes.length,
                    status: 'ok',
                });
                log(`ok (${row.keys} settings keys, ${row.errors} errors)`);
            } catch (err) {
                row.status = `FAILED: ${scrubDeep(String(err && err.message ? err.message : err), run.secrets.concat(target.hash ? [target.hash] : []))}`;
                log(row.status);
            }
            summary.push(row);
        }

        const failed = summary.filter((r) => r.status !== 'ok');
        log(`\nCaptured ${summary.length - failed.length} of ${summary.length} pages into ${outDir}`);
        log(table(summary, ['#', 'context', 'form', 'record', 'keys', 'present', 'charts', 'errors', 'notes', 'status']));
        const withErrors = summary.filter((r) => r.status === 'ok' && r.errors > 0);
        if (withErrors.length) {
            log(`\nPages with page errors (see "errors" in their files): ${withErrors.map((r) => `${r.context} ${r.form} r${r.record}`).join('; ')}`);
        }
        return failed.length ? 1 : 0;
    } finally {
        await browser.close();
    }
}

main(process.argv.slice(2)).then(
    (code) => {
        process.exitCode = code;
    },
    (err) => {
        if (err instanceof UsageError) {
            process.stderr.write(`Error: ${err.message}\n\n${USAGE}`);
            process.exitCode = 2;
            return;
        }
        process.stderr.write(`Error: ${err && err.message ? err.message : err}\n`);
        process.exitCode = 1;
    },
);
