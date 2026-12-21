#!/usr/bin/env node
/* global window, document -- the functions given to page.evaluate() run inside the page */
/**
 * live-security-check.mjs: checks the REDCap Delphi module's output-encoding fixes on a
 * live REDCap instance (dev-only, never shipped). Run `--help` for usage.
 *
 * It needs a project imported from tests/fixtures/security-test-project.REDCap.xml
 * ("Delphi security test") with this module enabled. Steps (live mode):
 *
 *   1. data entry, record 1, form round_2: records every dialog (and dismisses it),
 *      runs analyseDelphiDom() (tests/capture/live/analyse.js) in the page, saves the
 *      page in the oracle file shape (tests/oracle/README.md) plus a "live" key;
 *   2. the round_2 survey of record 1, opened from the link behind "Survey options >
 *      Open survey" on that page (no API token): the same, plus whether r3_choice or
 *      its group name ROUND-3-RESULTS appear in the module settings or the page source;
 *   3. save test, record 2, form round_2: selects an r2_save answer, saves ("Save &
 *      Stay"), reopens the form and checks the value, the Delphi display and the console.
 *      This is the only write, and it goes only to --pid, which must differ from the
 *      env file's REDCAP_PID (the oracle project);
 *   4. replays the saved pages in jsdom (tests/capture/live/replay.js): "before" with the
 *      v2.0 scripts, "after" with the current ones, and prints the case matrix.
 *
 * --replay-only repeats step 4 from the files in --out, offline.
 *
 * Copied from tests/capture/capture-oracle.mjs (it runs main() on import): the login
 * (gotoSettled, onLoginPage, login), the survey-link origin rewrite and the oracle record
 * layout here; parseEnvText, scrubDeep, extractFromRawHtml, moduleScriptsOf and
 * moduleFolderOf in tests/capture/live/cli.js. Keep them in step by hand.
 *
 * The env file's values are never printed.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '..', '..');
const SIGNATURE_PATH = path.join(REPO_ROOT, 'tests', 'js', 'helpers', 'signature.js');
const TOOL = 'tests/capture/live-security-check.mjs';

const cli = require('./live/cli.js');
const { analyseDelphiDom } = require('./live/analyse.js');
const verdicts = require('./live/verdicts.js');
const replayLib = require('./live/replay.js');
const { DEFAULT_MODULE_SCRIPTS } = require('../js/helpers/dom.js');

const FILES = Object.freeze({
    ...replayLib.CAPTURE_FILES,
    saveTest: 'save-test-round_2-r2.json',
    matrix: 'security-matrix.json',
});
const FORM = 'round_2';
const CAPTURE_RECORD = '1';
const SAVE_RECORD = '2';
const SAVE_FIELD = 'r2_save';
/** The round_2 fields of the test project; the check stops before writing if the page lacks any. */
const EXPECTED_FIELDS = Object.freeze(['r2_choice', 'r2_label_test', 'r2_deep_label', 'r2_deep_piping', 'r2_amp', 'r2_amp_single', 'r2_save']);
const ANALYSED_FIELDS = Object.freeze([...EXPECTED_FIELDS, 'r3_choice']);

const log = (...args) => console.log(...args);

/* ------------------------------------------------------------------------ */
/* REDCap: login and navigation (copied from capture-oracle.mjs)             */
/* ------------------------------------------------------------------------ */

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
        throw new Error(`Could not find /redcap_vX.Y.Z/ after login (page title: "${await page.title()}"). Is two-factor login or a terms page in the way?`);
    }
    return m[1];
}

/** event_id of `form` for `record`, from the record home page links (a classic project has one event). */
async function findEventId(page, versionRoot, pid, record, form, timeout) {
    await gotoSettled(page, new URL(`DataEntry/record_home.php?pid=${pid}&id=${record}`, versionRoot).href, timeout, []);
    if (await onLoginPage(page)) {
        throw new Error(`REDCap showed the login page for the record home page of record ${record}`);
    }
    const hrefs = await page.evaluate(() => Array.from(document.querySelectorAll('a[href*="DataEntry/index.php"]'), (a) => a.getAttribute('href')));
    for (const href of hrefs) {
        const link = new URL(href, page.url());
        if (link.searchParams.get('page') === form && link.searchParams.get('id') === record && link.searchParams.get('event_id')) {
            return link.searchParams.get('event_id');
        }
    }
    throw new Error(`no ${form} link for record ${record} on the record home page of project ${pid}: is this the "Delphi security test" project, with its data imported?`);
}

/** The survey URL with REDCAP_URL's origin (REDCap builds links from its configured base URL). */
function withBaseOrigin(link, cfg, notes) {
    let url = new URL(link);
    const base = new URL(`${cfg.url}/`);
    if (url.origin !== base.origin) {
        notes.push('survey link origin replaced with the REDCAP_URL origin');
        url = new URL(url.pathname + url.search, base.origin);
    }
    return url;
}

/* ------------------------------------------------------------------------ */
/* Pages                                                                     */
/* ------------------------------------------------------------------------ */

/** A new page that records dialogs (dismissing them), page errors and console errors/warnings. */
async function openTracked(context) {
    const page = await context.newPage();
    const tracked = { page, dialogs: [], pageErrors: [], consoleErrors: [], consoleWarnings: [] };
    page.on('dialog', async (dialog) => {
        tracked.dialogs.push({ type: dialog.type(), message: dialog.message(), url: page.url() });
        try {
            if (dialog.type() === 'beforeunload') {
                await dialog.accept();
            } else {
                await dialog.dismiss();
            }
        } catch {
            // already handled or page closed
        }
    });
    page.on('pageerror', (err) => {
        tracked.pageErrors.push({ source: 'pageerror', name: err.name || 'Error', message: err.message, stack: err.stack || '' });
    });
    page.on('console', (msg) => {
        const type = msg.type();
        if (type !== 'error' && type !== 'warning') {
            return;
        }
        const loc = msg.location() || {};
        const entry = { source: 'console', type, text: msg.text(), url: loc.url || '', line: loc.lineNumber ?? null, column: loc.columnNumber ?? null };
        (type === 'error' ? tracked.consoleErrors : tracked.consoleWarnings).push(entry);
    });
    return tracked;
}

/** signatureAll() from tests/js/helpers/signature.js, evaluated in the page (no script tag, so no CSP exemption is needed). */
async function liveSignatures(page) {
    await page.evaluate(fs.readFileSync(SIGNATURE_PATH, 'utf8'));
    const out = await page.evaluate(() => {
        const api = window.REDCapDelphiSignature;
        return {
            loaded: !!api && typeof api.signatureAll === 'function',
            signatures: api ? api.signatureAll(window) : null,
            settings: typeof window.REDCapDelphi === 'undefined' ? null : JSON.parse(JSON.stringify(window.REDCapDelphi)),
        };
    });
    if (!out.loaded) {
        throw new Error('tests/js/helpers/signature.js did not load into the page');
    }
    return out;
}

/**
 * Capture one page: the oracle record (tests/oracle/README.md) plus
 * live: { dialogs, analysis, surveyScope, otherConsoleErrors, screenshot }. Returns
 * { capture (scrubbed), surveyLinks (raw onclick-derived links, not saved) }.
 */
async function capturePage(context, target, run) {
    const t = await openTracked(context);
    const { page } = t;
    const notes = target.notes ? target.notes.slice() : [];
    try {
        const response = await gotoSettled(page, target.url, run.timeout, notes);
        if (response && !response.ok()) {
            notes.push(`HTTP ${response.status()} for the page`);
        }
        if (await onLoginPage(page)) {
            throw new Error('REDCap showed the login page: the session expired or the user cannot open this page');
        }
        await page.waitForTimeout(run.settleMs);

        const live = await liveSignatures(page);
        const analysis = await page.evaluate(analyseDelphiDom, { fields: ANALYSED_FIELDS.slice() });
        const surveyLinks = (await page.evaluate(() => Array.from(document.querySelectorAll('[id="surveyoption-openSurvey"]'), (a) => a.getAttribute('onclick'))))
            .map((onclick) => cli.extractSurveyLink(onclick))
            .filter(Boolean);
        const screenshot = target.fileName.replace(/\.json$/, '.png');
        await page.screenshot({ path: path.join(run.outDir, screenshot), fullPage: true });

        let raw = null;
        if (response) {
            raw = await response.text().catch(() => null);
        }
        if (raw === null) {
            notes.push('raw HTML read with a second GET of the page');
            const again = await page.request.get(target.url, { timeout: run.timeout, failOnStatusCode: false });
            raw = await again.text();
        }
        const extracted = await page.evaluate(cli.extractFromRawHtml, raw);
        const moduleScripts = cli.moduleScriptsOf(extracted.scriptSrcs, target.url);
        const moduleFolder = cli.moduleFolderOf(moduleScripts);
        if (extracted.formHtml === null) {
            notes.push('no <form id="form"> in the raw HTML');
        }
        if (extracted.settingsScripts > 1) {
            notes.push(`${extracted.settingsScripts} "REDCapDelphi =" assignments in the raw HTML; settingsSource is the first`);
        }
        if (!moduleFolder) {
            notes.push('no Delphi module script on the page: is the module enabled in this project?');
        }

        const record = {
            meta: {
                redcapVersion: run.redcapVersion,
                moduleVersion: moduleFolder ? moduleFolder.replace(/^.*_v/, '') : null,
                moduleFolder,
                context: target.context,
                form: FORM,
                record: target.record,
                eventId: Number(target.eventId),
                uniqueEventName: null,
                url: target.url,
                capturedAt: new Date().toISOString(),
                browser: run.browserVersion,
                captureTool: TOOL,
                captureNotes: notes,
            },
            settings: live.settings,
            settingsSource: extracted.settingsSource,
            formHtml: extracted.formHtml,
            moduleScripts,
            signatures: live.signatures,
            errors: t.pageErrors.concat(t.consoleErrors.filter(verdicts.isModuleConsoleEntry)),
            consoleWarnings: t.consoleWarnings.filter(verdicts.isModuleConsoleEntry),
            live: {
                pid: run.pid,
                dialogs: t.dialogs.slice(),
                analysis,
                surveyScope: cli.surveyScopeFindings(extracted.settingsSource, raw),
                otherConsoleErrors: t.consoleErrors.filter((e) => !verdicts.isModuleConsoleEntry(e)),
                screenshot,
            },
        };
        const secrets = run.secrets.concat(extracted.secrets, target.hash ? [target.hash] : []);
        return { capture: cli.scrubDeep(record, secrets), surveyLinks };
    } finally {
        await page.close();
    }
}

/** Value of the hidden input and the checked radio of `field`. */
async function fieldState(page, field) {
    return page.evaluate((name) => {
        const input = document.querySelector(`input[name="${name}"]`);
        const checked = document.querySelector(`input[type="radio"][name="${name}___radio"]:checked`);
        return { value: input ? input.value : null, radioChecked: checked ? checked.value : null };
    }, field);
}

/**
 * Step 3: select an r2_save answer on record 2, save ("Save & Stay"), reopen the form.
 * The only write of the check.
 */
async function saveTest(context, run, url) {
    const result = { record: SAVE_RECORD, field: SAVE_FIELD, chosen: null, valueBefore: null, saved: false, afterSave: null, savePage: null, error: null };
    const first = await openTracked(context);
    try {
        await gotoSettled(first.page, url, run.timeout, []);
        if (await onLoginPage(first.page)) {
            throw new Error('REDCap showed the login page');
        }
        await first.page.waitForTimeout(run.settleMs);
        const before = await fieldState(first.page, SAVE_FIELD);
        if (before.value === null) {
            throw new Error(`${SAVE_FIELD} is not on the form`);
        }
        result.valueBefore = before.value;
        result.chosen = before.value === '3' ? '4' : '3';
        await first.page.locator(`input[type="radio"][name="${SAVE_FIELD}___radio"][value="${result.chosen}"]`).check();
        const selected = await fieldState(first.page, SAVE_FIELD);
        if (selected.value !== result.chosen) {
            throw new Error(`selecting "${result.chosen}" left the ${SAVE_FIELD} value at "${selected.value}"`);
        }
        const navigation = first.page.waitForNavigation({ waitUntil: 'load', timeout: run.timeout });
        await first.page.evaluate(() => {
            window.dataEntrySubmit('submit-btn-savecontinue');
        }).catch((err) => {
            if (!/Execution context was destroyed|navigat/i.test(String(err && err.message))) {
                throw err;
            }
        });
        await navigation;
        await first.page.waitForLoadState('networkidle', { timeout: run.timeout }).catch(() => {});
        result.saved = true;
        result.savePage = {
            dialogs: first.dialogs.filter((d) => d.type !== 'beforeunload'),
            pageErrors: first.pageErrors.map((e) => ({ name: e.name, message: e.message })),
        };
    } catch (err) {
        result.error = String(err && err.message ? err.message : err);
    } finally {
        await first.page.close();
    }
    if (!result.saved) {
        return result;
    }

    const again = await openTracked(context);
    try {
        await gotoSettled(again.page, url, run.timeout, []);
        await again.page.waitForTimeout(run.settleMs);
        const state = await fieldState(again.page, SAVE_FIELD);
        const analysis = await again.page.evaluate(analyseDelphiDom, { fields: [SAVE_FIELD] });
        await again.page.screenshot({ path: path.join(run.outDir, FILES.saveTest.replace(/\.json$/, '.png')), fullPage: true });
        result.afterSave = {
            value: state.value,
            radioChecked: state.radioChecked,
            rendered: analysis.fields[SAVE_FIELD].rendered,
            resultsTable: analysis.fields[SAVE_FIELD].resultsTable,
            pageErrors: again.pageErrors.map((e) => ({ name: e.name, message: e.message })),
            moduleConsoleErrors: again.consoleErrors.filter(verdicts.isModuleConsoleEntry).map((e) => ({ text: e.text, url: e.url })),
            otherConsoleErrors: again.consoleErrors.filter((e) => !verdicts.isModuleConsoleEntry(e)).map((e) => ({ text: e.text, url: e.url })),
            dialogs: again.dialogs.filter((d) => d.type !== 'beforeunload'),
        };
    } catch (err) {
        result.error = String(err && err.message ? err.message : err);
    } finally {
        await again.page.close();
    }
    return result;
}

/* ------------------------------------------------------------------------ */
/* Replay, matrix and output                                                 */
/* ------------------------------------------------------------------------ */

function fingerprint(scripts) {
    return scripts.map((file) => ({
        file,
        sha256: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'),
    }));
}

function writeJson(dir, name, value) {
    const file = path.join(dir, name);
    fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
    log(`  wrote ${file}`);
}

async function analyseAndReport({ outDir, captures, saveResult, beforeScripts, mode }) {
    log('\nReplaying the captures in jsdom...');
    const replays = await replayLib.runReplays(captures, { beforeScripts, afterScripts: DEFAULT_MODULE_SCRIPTS });
    const rows = verdicts.buildMatrix({ live: captures, replay: replays });
    const fidelity = {};
    const replayErrors = [];
    for (const key of Object.keys(replayLib.CAPTURE_FILES)) {
        const after = replays.after[key];
        fidelity[key] = captures[key] && after && after.signatures ? verdicts.replayFidelity(captures[key].signatures, after.signatures) : null;
        for (const side of ['before', 'after']) {
            const r = replays[side] ? replays[side][key] : null;
            if (r && r.error) {
                replayErrors.push({ side, capture: key, error: r.error });
            }
        }
    }
    const save = saveResult ? { ...saveResult, verdict: verdicts.saveTestVerdict(saveResult) } : null;
    const allRowsPass = rows.every((r) => r.pass);
    const pass = allRowsPass && (save ? save.verdict.pass : false);
    const firstMeta = (captures.dataEntry || captures.survey || { meta: {} }).meta;

    log(`\n${verdicts.formatMatrix(rows)}`);
    log('\nDetails:');
    for (const r of rows) {
        log(`  ${r.case} / ${r.context}: before ${r.before.verdict}${r.before.detail ? ` (${r.before.detail})` : ''}`);
        log(`      after (replay) ${r.afterReplay.verdict}${r.afterReplay.detail ? ` (${r.afterReplay.detail})` : ''}`);
        log(`      after (live)   ${r.afterLive.verdict}${r.afterLive.detail ? ` (${r.afterLive.detail})` : ''}`);
    }
    for (const [key, f] of Object.entries(fidelity)) {
        log(`Replay fidelity, ${key}: ${f === null ? 'n/a' : f.equal ? 'jsdom (current scripts) matches Chrome on every field' : `differs on ${f.differingFields.join(', ')}`}`);
    }
    replayErrors.forEach((e) => log(`Replay error (${e.side}, ${e.capture}): ${e.error}`));
    if (!beforeScripts) {
        log('Before column: not run (give --before-scripts or DELPHI_MODULE_SCRIPTS_DIR).');
    }
    if (save) {
        log(`Save test (record ${save.record}, ${save.field} = "${save.chosen}"): ${save.verdict.pass ? 'pass' : 'FAIL'}`);
        save.verdict.problems.forEach((p) => log(`  - ${p}`));
    } else {
        log('Save test: no result');
    }
    log(`\nOverall: ${pass ? 'PASS' : 'FAIL'}`);

    writeJson(outDir, FILES.matrix, {
        tool: TOOL,
        mode,
        generatedAt: new Date().toISOString(),
        redcapVersion: firstMeta.redcapVersion || null,
        moduleFolder: firstMeta.moduleFolder || null,
        pid: captures.dataEntry && captures.dataEntry.live ? captures.dataEntry.live.pid : null,
        scripts: {
            before: beforeScripts ? fingerprint(beforeScripts) : null,
            after: fingerprint(DEFAULT_MODULE_SCRIPTS),
        },
        rows,
        replayFidelity: fidelity,
        replayErrors,
        saveTest: save,
        pass,
    });
    return pass;
}

/* ------------------------------------------------------------------------ */
/* Modes                                                                     */
/* ------------------------------------------------------------------------ */

function loadConfig(envFile) {
    let text;
    try {
        text = fs.readFileSync(envFile, 'utf8');
    } catch {
        throw new cli.UsageError(`cannot read the env file ${envFile}`);
    }
    return cli.configFromEnvText(text, envFile);
}

function beforeScriptsOf(args) {
    return args.beforeScripts ? replayLib.moduleScriptPaths(args.beforeScripts) : null;
}

async function runReplayOnly(args) {
    cli.assertOutsideRepo(args.out);
    const captures = replayLib.loadCaptures(args.out);
    if (!captures.dataEntry && !captures.survey) {
        throw new cli.UsageError(`no captures in ${args.out} (expected ${Object.values(replayLib.CAPTURE_FILES).join(', ')})`);
    }
    const saveFile = path.join(args.out, FILES.saveTest);
    const saveResult = fs.existsSync(saveFile) ? JSON.parse(fs.readFileSync(saveFile, 'utf8')) : null;
    return analyseAndReport({ outDir: args.out, captures, saveResult, beforeScripts: beforeScriptsOf(args), mode: 'replay-only' });
}

function printPlan(args, beforeScripts) {
    log('Dry run: options, env file and project guard checked; no network access.');
    log(`  env file        ${args.envFile} (has ${cli.REQUIRED_ENV_KEYS.join(', ')})`);
    log(`  project guard   --pid ${args.pid} is not the env file's REDCAP_PID (the oracle project): ok`);
    log(`  output folder   ${args.out || `${cli.defaultOutDir('<redcapVersion>')} (version read after login)`}`);
    log(`  before scripts  ${beforeScripts ? path.dirname(beforeScripts[0]) : 'none: the "before" column will read "not run"'}`);
    log(`  browser         ${args.executablePath || `channel ${args.channel}`}, ${args.headed ? 'headed' : 'headless'}`);
    log('  would:');
    log(`    1. log in, open data entry: project ${args.pid}, record ${CAPTURE_RECORD}, form ${FORM} (read only)`);
    log(`    2. open the ${FORM} survey of record ${CAPTURE_RECORD} from "Survey options > Open survey" (read only)`);
    log(`    3. save test: set ${SAVE_FIELD} on record ${SAVE_RECORD}, form ${FORM}, project ${args.pid}, and save (the only write)`);
    log('    4. replay the saved pages in jsdom and print the matrix');
}

async function runLive(args, cfg) {
    const beforeScripts = beforeScriptsOf(args);
    if (args.out) {
        cli.assertOutsideRepo(args.out);
    }
    if (args.dryRun) {
        printPlan(args, beforeScripts);
        return true;
    }

    const { chromium } = await import('playwright-core');
    const launchOptions = { headless: !args.headed };
    if (args.executablePath) {
        launchOptions.executablePath = args.executablePath;
    } else {
        launchOptions.channel = args.channel;
    }
    const browser = await chromium.launch(launchOptions);
    try {
        // No bypassCSP: the pages run exactly as a user's browser would run them.
        const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1366, height: 900 } });
        context.setDefaultTimeout(args.timeout);
        const loginPage = await context.newPage();
        log('Logging in...');
        const redcapVersion = await login(loginPage, cfg, args.timeout);
        const versionRoot = new URL(`redcap_v${redcapVersion}/`, `${cfg.url}/`).href;
        const outDir = args.out || cli.defaultOutDir(redcapVersion);
        cli.assertOutsideRepo(outDir);
        fs.mkdirSync(outDir, { recursive: true });
        log(`REDCap ${redcapVersion}, project ${args.pid}, output ${outDir}`);

        const eventId = await findEventId(loginPage, versionRoot, args.pid, CAPTURE_RECORD, FORM, args.timeout);
        await loginPage.close();
        const run = {
            pid: args.pid,
            redcapVersion,
            browserVersion: `${launchOptions.channel || 'chromium'} ${browser.version()}`,
            timeout: args.timeout,
            settleMs: args.settleMs,
            outDir,
            secrets: [cfg.password],
        };
        const dataEntryUrl = (record) => new URL(`DataEntry/index.php?pid=${args.pid}&id=${record}&event_id=${eventId}&page=${FORM}`, versionRoot).href;

        log(`1. Data entry, record ${CAPTURE_RECORD}, ${FORM}...`);
        const dataEntry = await capturePage(context, { context: 'data-entry', record: CAPTURE_RECORD, eventId, url: dataEntryUrl(CAPTURE_RECORD), fileName: FILES.dataEntry }, run);
        const keys = dataEntry.capture.signatures ? dataEntry.capture.signatures.settingsKeys : [];
        const missing = EXPECTED_FIELDS.filter((f) => !keys.includes(f));
        writeJson(outDir, FILES.dataEntry, dataEntry.capture);
        if (missing.length) {
            throw new Error(`the module settings on this page lack ${missing.join(', ')}: project ${args.pid} does not look like the "Delphi security test" project with the module enabled. Nothing was written to REDCap.`);
        }

        log(`2. Survey ${FORM}, record ${CAPTURE_RECORD}...`);
        let survey = null;
        if (dataEntry.surveyLinks.length) {
            const notes = [];
            const url = withBaseOrigin(dataEntry.surveyLinks[0], cfg, notes);
            survey = await capturePage(context, { context: 'survey', record: CAPTURE_RECORD, eventId, url: url.href, hash: url.searchParams.get('s'), notes, fileName: FILES.survey }, run);
            writeJson(outDir, FILES.survey, survey.capture);
        } else {
            log('   no "Open survey" link on the data entry page (is round_2 enabled as a survey, and does the user have survey distribution rights?): survey rows will fail');
        }

        log(`3. Save test, record ${SAVE_RECORD}, ${FORM}, ${SAVE_FIELD}...`);
        const saveResult = await saveTest(context, run, dataEntryUrl(SAVE_RECORD));
        writeJson(outDir, FILES.saveTest, cli.scrubDeep(saveResult, run.secrets));

        const captures = { dataEntry: dataEntry.capture, survey: survey ? survey.capture : null };
        return await analyseAndReport({ outDir, captures, saveResult, beforeScripts, mode: 'live' });
    } finally {
        await browser.close();
    }
}

async function main(argv) {
    const args = cli.parseCli(argv);
    if (args.help) {
        process.stdout.write(cli.USAGE);
        return 0;
    }
    if (args.mode === 'replay') {
        return (await runReplayOnly(args)) ? 0 : 1;
    }
    const cfg = loadConfig(args.envFile);
    cli.checkPidGuard(args.pid, cfg.envPid);
    return (await runLive(args, cfg)) ? 0 : 1;
}

main(process.argv.slice(2)).then(
    (code) => {
        process.exitCode = code;
    },
    (err) => {
        if (err instanceof cli.UsageError) {
            console.error(`Error: ${err.message}\nRun with --help for usage.`);
            process.exitCode = 2;
        } else {
            console.error(err && err.stack ? err.stack : err);
            process.exitCode = 1;
        }
    },
);
