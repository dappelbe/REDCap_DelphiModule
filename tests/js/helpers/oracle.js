'use strict';

/**
 * Oracle replay for the JS characterization suite (dev-only).
 *
 *   const { listOracleFiles, loadOracle, replay } = require('./oracle');
 *   for (const { version, file } of listOracleFiles()) {
 *       const oracle = loadOracle(version, file);
 *       const out = await replay(oracle);
 *       // out = { signatures, errors, consoleWarnings, footerText, diagnostics }
 *   }
 *
 * The oracle files (tests/oracle/<redcapVersion>/v<moduleVersion>/*.json, see
 * tests/oracle/README.md) hold what live REDCap served and what the unmodified
 * module drew there. replay() rebuilds the same page in jsdom and runs the real
 * module scripts on it, in the order a REDCap page runs them:
 *
 *   1. Page shell: the captured server markup of <form id="form"> (formHtml: scripts
 *      removed, i.e. the markup BEFORE any REDCap or module JS ran) plus the footer
 *      container REDCap prints after it. Data entry pages get #south
 *      (Views/FooterProject.php); survey pages get #footer (HtmlPage::PrintFooter()).
 *      Those containers are where addModuleVersion() writes, and formHtml has neither.
 *   2. window.REDCapDelphi from the captured hook output (settingsSource), evaluated
 *      verbatim as `REDCapDelphi = <source>;` (see SETTINGS_ENCODING).
 *   3. REDCap's own field embedding (applyFieldEmbedding(), a port of
 *      doFieldEmbedding() in Resources/js/DataEntrySurveyCommon.js, 17.3.37). On the
 *      live page REDCap's ready handler runs it BEFORE the module's ready handler
 *      (REDCap's scripts are in <head>, the module's come later), so embedded fields
 *      have already been moved or cloned into their host field when the module runs.
 *   4. The module scripts (Class, then start-up), then document-ready, then fake
 *      time advanced by the same settle time the capture waited (LIVE_SETTLE_MS),
 *      which is past the module's 500 ms clearGreenHighlight() delay.
 *   5. signatureAll() from tests/js/helpers/signature.js (the same function the
 *      capture ran in Chrome), JSON round-tripped.
 *
 * Errors and warnings are reduced to what can be compared with the live capture
 * (comparableErrors(), comparableWarnings()): name + message + the first stack frame
 * in a module script (file:line:column), never full stacks, which differ in URLs.
 *
 * Encoding contract (see SETTINGS_ENCODING): v2.0's PHP sends HTML-escaped strings,
 * which is what the oracle captured. Phase 1A switches the constant to 'raw-v2.1',
 * which replays the captured settings entity-decoded and JSON-encoded the way the
 * 2.1.0 hook will send them.
 */

const fs = require('node:fs');
const path = require('node:path');
const util = require('node:util');
const { createEnv, MODULE_ROOT, DEFAULT_MODULE_SCRIPTS } = require('./dom');
const { signatureAll } = require('./signature');

const ORACLE_ROOT = path.join(MODULE_ROOT, 'tests', 'oracle');
const DEFAULT_MODULE_VERSION = '2.0';

/** How long the capture tool waited after the page was idle before reading it. */
const LIVE_SETTLE_MS = 1200;

/* ------------------------------------------------------------------------ */
/* Settings encoding contract                                                */
/* ------------------------------------------------------------------------ */

/**
 * How strings reach the page in `REDCapDelphi = {...}`:
 *   'escaped-v2.0'  v2.0's PHP runs every string through the EM framework's escape()
 *                   (htmlspecialchars, ENT_QUOTES): `Patient & Carers` arrives as
 *                   `Patient &amp; Carers`. This is what the oracle captured.
 *   'raw-v2.1'      2.1.0 sends raw strings as script-safe JSON
 *                   (JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT).
 * Phase 1A flipped this constant from 'escaped-v2.0' to 'raw-v2.1' in its fix commit (@flip 1A).
 */
const SETTINGS_ENCODING = 'raw-v2.1';
const SETTINGS_ENCODINGS = Object.freeze(['escaped-v2.0', 'raw-v2.1']);

function checkEncoding(encoding) {
    if (!SETTINGS_ENCODINGS.includes(encoding)) {
        throw new Error(`oracle.js: unknown settings encoding ${JSON.stringify(encoding)} (expected one of ${SETTINGS_ENCODINGS.join(', ')})`);
    }
    return encoding;
}

const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' };
const HTML_UNESCAPES = { amp: '&', lt: '<', gt: '>', quot: '"' };

/** PHP htmlspecialchars($s, ENT_QUOTES): exactly what v2.0's escape() does to a string. */
function escapeHtmlV20(s) {
    return String(s).replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]);
}

/** The exact inverse of escapeHtmlV20() (one pass, so `&amp;lt;` decodes to `&lt;`). */
function decodeHtmlV20(s) {
    return String(s).replace(/&(amp|lt|gt|quot|#0*39);/g, (m, name) => (name in HTML_UNESCAPES ? HTML_UNESCAPES[name] : "'"));
}

/**
 * A raw string as it appears in the page's settings under `encoding`: HTML-escaped
 * for 'escaped-v2.0', unchanged for 'raw-v2.1'. Unit tests that build settings from
 * raw strings must go through this, so that flipping SETTINGS_ENCODING flips them too.
 */
function encodeSettingsString(s, encoding = SETTINGS_ENCODING) {
    return checkEncoding(encoding) === 'escaped-v2.0' ? escapeHtmlV20(s) : String(s);
}

/** Apply encodeSettingsString() to every string (and key) of a JSON-like value. */
function encodeSettings(value, encoding = SETTINGS_ENCODING) {
    return mapStrings(value, (s) => encodeSettingsString(s, encoding));
}

function mapStrings(value, fn) {
    if (typeof value === 'string') {
        return fn(value);
    }
    if (Array.isArray(value)) {
        return value.map((v) => mapStrings(v, fn));
    }
    if (value !== null && typeof value === 'object') {
        const out = {};
        for (const [k, v] of Object.entries(value)) {
            out[fn(k)] = mapStrings(v, fn);
        }
        return out;
    }
    return value;
}

const PHP_HEX = { '<': '\\u003C', '>': '\\u003E', '&': '\\u0026', "'": '\\u0027', '"': '\\u0022', '/': '\\/' };

function phpJsonString(s) {
    let out = '"';
    for (const ch of String(s)) {
        if (ch in PHP_HEX) {
            out += PHP_HEX[ch];
            continue;
        }
        const code = ch.codePointAt(0);
        if (code > 0x7e) {
            // json_encode() without JSON_UNESCAPED_UNICODE: \uXXXX per UTF-16 unit, lower-case hex.
            for (let i = 0; i < ch.length; i++) {
                out += '\\u' + ch.charCodeAt(i).toString(16).padStart(4, '0');
            }
            continue;
        }
        out += JSON.stringify(ch).slice(1, -1);
    }
    return out + '"';
}

/** json_encode($value, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT), for JSON data. */
function phpJsonEncode(value) {
    if (value === null || typeof value === 'boolean' || typeof value === 'number') {
        return JSON.stringify(value);
    }
    if (typeof value === 'string') {
        return phpJsonString(value);
    }
    if (Array.isArray(value)) {
        return '[' + value.map(phpJsonEncode).join(',') + ']';
    }
    return '{' + Object.entries(value).map(([k, v]) => phpJsonString(k) + ':' + phpJsonEncode(v)).join(',') + '}';
}

/**
 * The settings source to replay for an oracle page under `encoding`, or null when
 * the hook printed no settings. 'escaped-v2.0' replays the captured hook output
 * verbatim; 'raw-v2.1' entity-decodes every captured string (keys included, as
 * escape() recursed into keys) and re-encodes the result as the 2.1.0 hook will.
 */
function settingsSourceFor(oracle, encoding = SETTINGS_ENCODING) {
    checkEncoding(encoding);
    if (oracle.settingsSource === null || oracle.settingsSource === undefined) {
        return null;
    }
    if (encoding === 'escaped-v2.0') {
        return oracle.settingsSource;
    }
    return phpJsonEncode(mapStrings(JSON.parse(oracle.settingsSource), decodeHtmlV20));
}

/* ------------------------------------------------------------------------ */
/* Oracle files                                                              */
/* ------------------------------------------------------------------------ */

function compareVersions(a, b) {
    const pa = a.split('.').map(Number);
    const pb = b.split('.').map(Number);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
        const d = (pa[i] || 0) - (pb[i] || 0);
        if (d !== 0) {
            return d;
        }
    }
    return 0;
}

/**
 * Every captured page for a module version, newest REDCap first, files sorted by
 * name: [{ version, file, path }] (`file` without the .json extension).
 */
function listOracleFiles({ moduleVersion = DEFAULT_MODULE_VERSION } = {}) {
    const out = [];
    const versions = fs.readdirSync(ORACLE_ROOT, { withFileTypes: true })
        .filter((d) => d.isDirectory() && /^\d+(\.\d+)*$/.test(d.name))
        .map((d) => d.name)
        .sort(compareVersions)
        .reverse();
    for (const version of versions) {
        const dir = path.join(ORACLE_ROOT, version, `v${moduleVersion}`);
        if (!fs.existsSync(dir)) {
            continue;
        }
        for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
            out.push({ version, file: name.slice(0, -'.json'.length), path: path.join(dir, name) });
        }
    }
    return out;
}

/** Parse one captured page: loadOracle('17.3.37', 'survey-default_display-r1'). */
function loadOracle(version, file, { moduleVersion = DEFAULT_MODULE_VERSION } = {}) {
    const name = file.endsWith('.json') ? file : `${file}.json`;
    const filePath = path.join(ORACLE_ROOT, version, `v${moduleVersion}`, name);
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

/* ------------------------------------------------------------------------ */
/* Page shell                                                                */
/* ------------------------------------------------------------------------ */

function escapeText(s) {
    return String(s).replace(/[&<>]/g, (c) => HTML_ESCAPES[c]);
}

/** #footer as HtmlPage::PrintFooter() prints it on a survey page (17.3.37). */
function surveyFooterHtml() {
    return '<div id="footer" class="d-none d-sm-block col-md-12">'
        + '<a href="https://projectredcap.org" tabindex="-1" target="_blank">Powered by REDCap</a>'
        + '<span class="mx-2">-</span>'
        + '<a href="javascript:;" onclick="showCookieUsagePolicy();"><span data-rc-lang="global_304">Cookie policy</span></a>'
        + '</div>';
}

/** #south as Views/FooterProject.php prints it on a project page (17.3.37). */
function projectFooterHtml(redcapVersion, year) {
    return `<div class="clear"></div>
            <div id="south">
                <table>
                    <tr>
                        <td>
                            <div><a href='https://projectredcap.org/' target='_blank' style='text-decoration:underline;font-size:11px;'>The REDCap Consortium</a> &nbsp;|&nbsp; <a href='https://redcap.vumc.org/consortium/cite.php' target='_blank' style='text-decoration:underline;font-size:11px;'>Citing REDCap</a></div>
                            <div style="margin-top: 2px;"></div>
                        </td>
                        <td style="text-align:right;">
                            <span class="nowrap"><a href="https://projectredcap.org" style="color:#888;" target="_blank">REDCap ${escapeText(redcapVersion)}</a></span>
                            <span class="mx-1">-</span>
                            <span class="nowrap">&copy; ${escapeText(year)} Vanderbilt University</span>
                            <span class="mx-1">-</span>
                            <span class="nowrap"><a href="javascript:;" style="color:#888;" onclick="showCookieUsagePolicy();"><span data-rc-lang="global_304">Cookie policy</span></a></span>
                        </td>
                    </tr>
                </table>
            </div>`;
}

/** The whole page replayed for an oracle file (form markup + REDCap's footer container). */
function pageHtml(oracle) {
    const meta = oracle.meta || {};
    const isSurvey = meta.context === 'survey';
    const year = String(meta.capturedAt || '').slice(0, 4) || '2026';
    const footer = isSurvey ? surveyFooterHtml() : projectFooterHtml(meta.redcapVersion || '', year);
    const title = isSurvey ? 'Survey' : 'REDCap';
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${title}</title></head><body>`
        + '<div id="outer"><div id="pagecontainer" class="container-fluid"><div id="container"><div id="pagecontent">'
        + (oracle.formHtml || '')
        + '</div></div>'
        + footer
        + '</div></div></body></html>';
}

/* ------------------------------------------------------------------------ */
/* REDCap field embedding                                                    */
/* ------------------------------------------------------------------------ */

/**
 * Port of REDCap's doFieldEmbedding() (Resources/js/DataEntrySurveyCommon.js,
 * 17.3.37 lines 206-385), limited to what changes the DOM the module reads. It runs
 * the same jQuery calls in the same order on the page's own jQuery, so moves and
 * clones are exact. Skipped, because they only touch visibility, CSS widths or
 * REDCap's own bookkeeping: DescriptivePopups flags, input width CSS,
 * displayQuestionTable(), save-button tooltips. Branches that no captured page
 * reaches (record-id field, eConsent page, survey enhanced choices, the
 * Data History / Missing Data icons) throw instead of guessing, so a new oracle
 * page that needs them fails loudly.
 *
 * @returns {string[]} the embedded field names, in page order
 */
function applyFieldEmbedding(window, { isSurveyPage }) {
    const $ = window.jQuery;
    const embeddedFields = [];
    const unsupported = (what) => {
        throw new Error(`oracle.js applyFieldEmbedding(): ${what} is not ported (no captured page needed it)`);
    };

    if ($('#econsent_confirm_checkbox_div').length) {
        unsupported('the eConsent certification page');
    }
    if (isSurveyPage && $('#questiontable .enhancedchoice .rc-field-embed').length) {
        unsupported('field embedding inside survey enhanced choices');
    }

    $('#questiontable .rc-field-embed').each(function () {
        const embed = $(this);
        const thisField = embed.attr('var');
        const sourceTr = $("tr[sq_id='" + thisField + "']");
        // REDCap shows a translated warning inside the placeholder for these; the
        // module never sees the field then.
        if (sourceTr.length === 0 || embed.hasClass('embed-other-form') || embed.hasClass('embed-other-survey-page')
            || embeddedFields.includes(thisField)
            || $("tr[sq_id='" + thisField + "'] .rc-field-embed[var='" + thisField + "']").length) {
            embed.attr('error', '1').html('<span class="text-danger fs11 rc-field-embed-error">embedding error</span>');
            return;
        }
        if ($("td.context_msg .rc-field-embed[var='" + thisField + "']").length && embed.parentsUntil('td.context_msg').length) {
            embed.removeClass('rc-field-embed');
            return;
        }
        const displayIcons = embed.hasClass('embed-show-icons');
        const displayMissingIcon = (!displayIcons && sourceTr.attr('hasmdcval') == '1');
        if (!isSurveyPage && (displayIcons || displayMissingIcon)) {
            unsupported('embedding with Data History / Missing Data icons');
        }
        embeddedFields.push(thisField);
        const align = (sourceTr.children('td').length === (isSurveyPage ? 2 : 1)) ? 'left' : 'right';
        let sourceData;
        if (sourceTr.attr('fieldtype') == 'descriptive') {
            const lastTdDesc = $('tr#' + thisField + '-tr>td:last');
            if (lastTdDesc.length) {
                lastTdDesc.html('<span>' + lastTdDesc.html() + '</span>');
            }
            sourceData = lastTdDesc.children();
        } else if (sourceTr.attr('mtxgrp')) {
            // Matrix field: CLONE the group's header table and the field's radio table
            // (minus their first cells, which hold the field label), then remove the
            // originals. The value input stays behind in the hidden source row.
            const headerTable = $('#' + sourceTr.attr('mtxgrp') + '-mtxhdr-tr').find('table:first').clone();
            headerTable.find('td:first').remove();
            const dataTable = sourceTr.find('table:first').clone();
            dataTable.find('td:first').remove();
            sourceTr.find('td:last').remove();
            sourceTr.find('table:first').remove();
            sourceData = $("<div class='clearfix'>").append('').append(headerTable).append(dataTable)
                .append(sourceTr.find('.resetLinkParent').clone());
        } else if (align === 'right') {
            sourceData = $('td.data', sourceTr).children();
        } else if ($('a.fileuploadlink, a.filedownloadlink', sourceTr).length > 0) {
            sourceData = sourceTr.find('td').not('questionnum').find('label').nextAll();
        } else {
            // Left-aligned field: everything after the div.space separator (MOVED, not cloned).
            sourceData = sourceTr.find('td').not('questionnum').find('div.space').nextAll();
        }
        if (!sourceData.length) {
            return;
        }
        if (sourceTr.hasClass('@INLINE')) {
            embed.addClass('file-upload-inline-embed');
        }
        if (sourceTr.hasClass('@READONLY')) {
            embed.addClass('@READONLY');
        }
        if (sourceTr.hasClass('@HIDDEN') || (isSurveyPage && sourceTr.hasClass('@HIDDEN-SURVEY')) || (!isSurveyPage && sourceTr.hasClass('@HIDDEN-FORM'))) {
            embed.addClass('hide');
        }
        $("input[type!='hidden']", sourceData.parent()).each(function () {
            if ($(this).hasClass('rci-left')) {
                $(this).removeClass('rci-left');
            }
        });
        embed.html(sourceData);
    });

    $('#questiontable tr.row-field-embedded .rc-field-embed').each(function () {
        unsupported('a field embedded inside another embedded field');
    });
    return embeddedFields;
}

/* ------------------------------------------------------------------------ */
/* Errors and warnings                                                       */
/* ------------------------------------------------------------------------ */

const MODULE_SCRIPT_RE = /(REDCapDelphi_[A-Za-z]+_v[0-9.]+\.js)(?:\?[^:\s)]*)?:(\d+):(\d+)/;

/** First stack frame in a module script, as `file:line:column` (1-based), or null. */
function moduleFrame(stack) {
    for (const line of String(stack || '').split('\n')) {
        const m = MODULE_SCRIPT_RE.exec(line);
        if (m) {
            return `${m[1]}:${m[2]}:${m[3]}`;
        }
    }
    return null;
}

function isModuleScriptUrl(url) {
    return /\/REDCapDelphi_[A-Za-z]+_v[0-9.]+\.js(\?|$)/.test(String(url || ''));
}

function firstLine(text) {
    return String(text === undefined || text === null ? '' : text).split('\n')[0];
}

/**
 * Live page errors (oracle.errors) reduced to what jsdom can reproduce:
 * [{ name, message, at }] for uncaught page errors, and for console errors raised
 * by module code (a module script URL or a module frame). Console errors from
 * elsewhere (e.g. Chrome reporting a 404 of another resource) are dropped.
 */
function comparableLiveErrors(liveErrors) {
    const out = [];
    for (const e of liveErrors || []) {
        if (e.source === 'pageerror') {
            out.push({ name: e.name, message: e.message, at: moduleFrame(e.stack) });
        } else if (e.source === 'console' && (isModuleScriptUrl(e.url) || moduleFrame(e.text))) {
            out.push({ name: 'console.error', message: firstLine(e.text), at: moduleFrame(e.text) || liveLocation(e) });
        }
    }
    return out;
}

/** Live console warnings that come from the module: [{ text, at }]. */
function comparableLiveWarnings(liveWarnings) {
    const out = [];
    for (const w of liveWarnings || []) {
        const at = moduleFrame(w.text) || (isModuleScriptUrl(w.url) ? liveLocation(w) : null);
        if (at) {
            out.push({ text: firstLine(w.text), at });
        }
    }
    return out;
}

/** Playwright console locations are 0-based; V8 stack frames are 1-based. */
function liveLocation(entry) {
    const m = /(REDCapDelphi_[A-Za-z]+_v[0-9.]+\.js)/.exec(String(entry.url || ''));
    if (!m || entry.line === null || entry.line === undefined) {
        return null;
    }
    return `${m[1]}:${entry.line + 1}:${(entry.column || 0) + 1}`;
}

/* ------------------------------------------------------------------------ */
/* Replay                                                                    */
/* ------------------------------------------------------------------------ */

/**
 * Wrap the page's console.warn/console.error so each call also records the call
 * site (the jsdom virtual console does not report one). Installed before any
 * module script runs.
 */
function recordConsoleCallSites(window) {
    const calls = [];
    for (const method of ['warn', 'error']) {
        const original = window.console[method];
        window.console[method] = function (...args) {
            calls.push({ method, text: util.format(...args), at: moduleFrame(new window.Error().stack) });
            return original.apply(this, args);
        };
    }
    return calls;
}

/**
 * Replay one captured page in jsdom with the real module scripts.
 *
 * @param {object} oracle a parsed oracle file (loadOracle())
 * @param {object} [opts]
 * @param {number} [opts.settleMs=LIVE_SETTLE_MS] fake time to advance after document ready
 * @param {Array<string|{filename: string, code: string}>} [opts.scripts] module scripts to
 *        load instead of the real v2.0 ones (mutation checks)
 * @param {string} [opts.encoding=SETTINGS_ENCODING] see SETTINGS_ENCODING
 * @param {boolean} [opts.embed=true] run REDCap's field embedding first
 * @param {boolean} [opts.keepEnv=false] return the live env (caller must close it)
 * @param {'outside-only'|'dangerously'} [opts.runScripts='outside-only'] see createEnv()
 * @param {(env: object) => void} [opts.prepare] called with the env before field
 *        embedding and the module scripts (e.g. to stub REDCap globals)
 * @returns {Promise<{signatures, errors, consoleWarnings, footerText, diagnostics, embeddedFields, env?}>}
 *   signatures      JSON round-tripped signatureAll(window) ({fields, footerText, settingsKeys})
 *   errors          comparable errors: [{ name, message, at }] (uncaught, then module console errors)
 *   consoleWarnings comparable module warnings: [{ text, at }]
 *   footerText      signatures.footerText
 *   diagnostics     jsdom's own diagnostics (e.g. not-implemented), as [{ type, message }]
 */
async function replay(oracle, opts = {}) {
    const {
        settleMs = LIVE_SETTLE_MS,
        scripts = DEFAULT_MODULE_SCRIPTS,
        encoding = SETTINGS_ENCODING,
        embed = true,
        keepEnv = false,
        runScripts = 'outside-only',
        prepare,
    } = opts;
    const meta = oracle.meta || {};
    const isSurveyPage = meta.context === 'survey';
    const source = settingsSourceFor(oracle, encoding);

    const env = createEnv(pageHtml(oracle), {
        url: meta.url || 'http://localhost/redcap/',
        settings: source === null ? undefined : source,
        withModule: false,
        runScripts,
    });
    try {
        if (prepare) {
            prepare(env);
        }
        const calls = recordConsoleCallSites(env.window);
        const embeddedFields = embed ? applyFieldEmbedding(env.window, { isSurveyPage }) : [];
        for (const spec of scripts) {
            env.loadScript(spec);
        }
        await env.ready();
        await env.clock.tickAsync(settleMs);

        const signatures = JSON.parse(JSON.stringify(signatureAll(env.window)));
        const errors = [];
        for (const e of env.errors) {
            if (e.source === 'uncaught') {
                const err = e.error;
                const isError = err !== null && typeof err === 'object' && typeof err.message === 'string';
                errors.push({
                    name: isError ? String(err.name) : 'Error',
                    message: isError ? err.message : String(e.message),
                    at: isError ? moduleFrame(err.stack) : null,
                });
            }
        }
        for (const c of calls.filter((x) => x.method === 'error')) {
            const at = moduleFrame(c.text) || c.at;
            if (at) {
                errors.push({ name: 'console.error', message: firstLine(c.text), at });
            }
        }
        const consoleWarnings = calls
            .filter((c) => c.method === 'warn')
            .map((c) => ({ text: firstLine(c.text), at: moduleFrame(c.text) || c.at }))
            .filter((w) => w.at !== null);
        const diagnostics = env.errors
            .filter((e) => e.source === 'jsdom')
            .map((e) => ({ type: e.type, message: e.message }));

        const result = {
            signatures,
            errors,
            consoleWarnings,
            footerText: signatures.footerText,
            diagnostics,
            embeddedFields,
        };
        if (keepEnv) {
            result.env = env;
        }
        return result;
    } finally {
        if (!keepEnv) {
            env.close();
        }
    }
}

/* ------------------------------------------------------------------------ */
/* Footer                                                                    */
/* ------------------------------------------------------------------------ */

/**
 * The part of a footer text that addModuleVersion() produced: from the "-" before
 * the first "DelphiModule" to the end, e.g. "-DelphiModule v2.0" (#south: the
 * module appends <span>-</span><span>DelphiModule v2.0</span>) or
 * "- DelphiModule v2.0" (#footer: <span> - DelphiModule v2.0</span>); null when the
 * module added nothing. The live footer also holds REDCap's own text and another
 * external module's text, which are not this module's output.
 */
function delphiFooterPart(footerText) {
    const text = String(footerText || '');
    const i = text.search(/-\s*DelphiModule\b/);
    return i === -1 ? null : text.slice(i);
}

module.exports = {
    SETTINGS_ENCODING,
    SETTINGS_ENCODINGS,
    LIVE_SETTLE_MS,
    ORACLE_ROOT,
    encodeSettingsString,
    encodeSettings,
    escapeHtmlV20,
    decodeHtmlV20,
    phpJsonEncode,
    settingsSourceFor,
    listOracleFiles,
    loadOracle,
    pageHtml,
    applyFieldEmbedding,
    replay,
    moduleFrame,
    comparableLiveErrors,
    comparableLiveWarnings,
    delphiFooterPart,
};
