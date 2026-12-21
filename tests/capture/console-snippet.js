/**
 * console-snippet.js: DevTools fallback for tests/capture/capture-oracle.mjs
 * (dev-only, never shipped). Use it when Playwright cannot run.
 *
 * How to use, for ONE page:
 *   1. Log in to REDCap and open the page (a data entry form, or a survey link from
 *      the API / Survey Distribution Tools). Never click submit or next on a survey.
 *   2. Wait until the page has fully loaded, then two more seconds (the module clears
 *      its green highlight after 500 ms).
 *   3. Open DevTools (Console), paste this whole file, press Enter. On a survey page it
 *      asks for the instrument name and, if it cannot find it, the record.
 *   4. Chrome downloads <context>-<form>-r<record>.json. Move it to
 *      tests/oracle/<redcapVersion>/v<moduleVersion>/ (the console says where).
 *
 * The file has the same shape as the capture script's output, with these differences:
 *   - errors and consoleWarnings are null: anything logged before the paste cannot be
 *     read back. Copy page errors from the console into meta.captureNotes by hand.
 *   - meta.uniqueEventName is null unless set in OVERRIDES (it is not in the page).
 *   - meta.browser is navigator.userAgent.
 *
 * Keep in sync: the two marked blocks below are verbatim copies of
 *   BEGIN/END signature factory       from tests/js/helpers/signature.js
 *   BEGIN/END oracle record helpers   from tests/capture/capture-oracle.mjs
 * tests/js/signature.test.js fails if either copy differs from its original. After
 * editing an original, paste its block (the lines between the markers) over the copy.
 */
(async function captureOracleFromDevTools() {
'use strict';

// Set any of these to skip auto-detection / the prompts.
const OVERRIDES = { moduleVersion: '', form: '', record: '', eventId: '', uniqueEventName: '' };

const REDCapDelphiSignatureApi = (
// BEGIN signature factory: tests/capture/console-snippet.js holds a verbatim copy of
// everything between these two marker lines; tests/js/signature.test.js fails if they differ.
function () {
    'use strict';

    /** Inline background set by delphi_highlight_td() on the previous score's radio parent. */
    var HIGHLIGHT_COLOUR = 'rgb(255, 194, 10)'; // #FFC20A
    var YOUR_RATING = 'Your rating';
    var INTRO_MARKER = 'You previously rated this topic';
    var INSTRUCTION_MARKER = 'Please now consider your previous rating';

    /* -------------------------------------------------------------------- */
    /* Small helpers                                                         */
    /* -------------------------------------------------------------------- */

    function normText(value) {
        return value === null || value === undefined ? '' : String(value).replace(/\s+/g, ' ').trim();
    }

    function textOf(node) {
        return node ? normText(node.textContent) : '';
    }

    /** Copy any array-like (NodeList, HTMLCollection, foreign array) into an array of this realm. */
    function toArray(list, mapFn) {
        if (!list) {
            return [];
        }
        return mapFn ? Array.from(list, mapFn) : Array.from(list);
    }

    /** ECharts getOption() returns components as arrays; accept a bare object too. */
    function first(value) {
        return Array.isArray(value) ? value[0] : value;
    }

    /** A chart datum as a string: unwrap {value: x} (possibly nested), null/undefined -> ''. */
    function datumString(value) {
        var v = value;
        while (v !== null && typeof v === 'object' && !Array.isArray(v) && 'value' in v) {
            v = v.value;
        }
        return v === null || v === undefined ? '' : String(v);
    }

    /** Escape a value for use inside a double-quoted CSS attribute selector. */
    function cssString(value) {
        return String(value).replace(/[\\"]/g, '\\$&').replace(/\n/g, '\\a ');
    }

    function inlineBackground(el) {
        return el && el.style ? normaliseColour(el.style.backgroundColor) : '';
    }

    function closestAncestor(el, predicate) {
        for (var n = el ? el.parentElement : null; n; n = n.parentElement) {
            if (predicate(n)) {
                return n;
            }
        }
        return null;
    }

    function isTag(el, tagName) {
        return !!el && typeof el.tagName === 'string' && el.tagName.toUpperCase() === tagName;
    }

    function hasClass(el, className) {
        return !!el && !!el.classList && el.classList.contains(className);
    }

    /* -------------------------------------------------------------------- */
    /* Colours                                                               */
    /* -------------------------------------------------------------------- */

    function clamp(n, lo, hi) {
        return Math.min(hi, Math.max(lo, n));
    }

    function parseChannel(part) {
        var n = parseFloat(part);
        if (!isFinite(n)) {
            return NaN;
        }
        if (/%$/.test(part)) {
            n = n * 2.55;
        }
        return clamp(Math.round(n), 0, 255);
    }

    function parseAlpha(part) {
        var n = parseFloat(part);
        if (!isFinite(n)) {
            return NaN;
        }
        if (/%$/.test(part)) {
            n = n / 100;
        }
        return clamp(n, 0, 1);
    }

    function formatRgb(r, g, b, a) {
        if (a >= 1) {
            return 'rgb(' + r + ', ' + g + ', ' + b + ')';
        }
        return 'rgba(' + r + ', ' + g + ', ' + b + ', ' + String(Number(a.toFixed(3))) + ')';
    }

    function normaliseColour(value) {
        if (value === null || value === undefined) {
            return '';
        }
        var s = String(value).trim().toLowerCase();
        if (s === '') {
            return '';
        }
        if (s === 'transparent') {
            return 'rgba(0, 0, 0, 0)';
        }
        var hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(s);
        if (hex) {
            var h = hex[1];
            if (h.length <= 4) {
                h = h.split('').map(function (c) { return c + c; }).join('');
            }
            var alpha = h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1;
            return formatRgb(parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), alpha);
        }
        var fn = /^rgba?\(([^)]*)\)$/.exec(s);
        if (fn) {
            var parts = fn[1].split(/[\s,/]+/).filter(function (p) { return p !== ''; });
            if (parts.length === 3 || parts.length === 4) {
                var r = parseChannel(parts[0]);
                var g = parseChannel(parts[1]);
                var b = parseChannel(parts[2]);
                var a = parts.length === 4 ? parseAlpha(parts[3]) : 1;
                if (isFinite(r) && isFinite(g) && isFinite(b) && isFinite(a)) {
                    return formatRgb(r, g, b, a);
                }
            }
        }
        return s.replace(/\s+/g, ' ');
    }

    /* -------------------------------------------------------------------- */
    /* Locating the field                                                    */
    /* -------------------------------------------------------------------- */

    function inputsNamed(doc, name) {
        return toArray(doc.getElementsByName(name)).filter(function (el) { return isTag(el, 'INPUT'); });
    }

    /** See "Field scope / container" in the header comment. */
    function containerOf(el) {
        if (!el) {
            return null;
        }
        return closestAncestor(el, function (n) { return isTag(n, 'TR') && /-tr$/.test(n.id || ''); })
            || closestAncestor(el, function (n) { return isTag(n, 'TR'); })
            || closestAncestor(el, function (n) { return isTag(n, 'TD'); })
            || el.parentElement
            || null;
    }

    /** Distinct, non-nested scope roots (a root inside another root is dropped). */
    function scopeOf(elements) {
        var roots = [];
        elements.forEach(function (node) {
            if (!node) {
                return;
            }
            if (roots.some(function (r) { return r === node || r.contains(node); })) {
                return;
            }
            roots = roots.filter(function (r) { return !node.contains(r); });
            roots.push(node);
        });
        return roots;
    }

    function scopeHasExactText(roots, text) {
        return roots.some(function (root) {
            return toArray(root.querySelectorAll('*')).some(function (el) { return textOf(el) === text; });
        });
    }

    function scopeContainsText(roots, text) {
        return roots.some(function (root) { return textOf(root).indexOf(text) !== -1; });
    }

    /* -------------------------------------------------------------------- */
    /* Parts of the signature                                                */
    /* -------------------------------------------------------------------- */

    function labelTextOf(doc, field, valueInput) {
        var fieldRow = doc.getElementById(field + '-tr') || closestAncestor(valueInput, function (n) { return isTag(n, 'TR'); });
        var prev = fieldRow ? fieldRow.previousElementSibling : null;
        if (isTag(prev, 'TR') && !prev.id && hasClass(prev, 'labelmatrix')) {
            return textOf(prev);
        }
        var label = doc.querySelector('[data-mlm-field="' + cssString(field) + '"][data-mlm-type="label"]');
        return label ? textOf(label) : null;
    }

    function rowsOf(table) {
        return toArray(table.rows, function (row) {
            return toArray(row.cells, function (cell) {
                return { text: textOf(cell), bg: inlineBackground(cell) };
            });
        });
    }

    function tableOf(valueInput) {
        for (var n = valueInput ? valueInput.nextElementSibling : null; n; n = n.nextElementSibling) {
            if (isTag(n, 'TABLE') && hasClass(n, 'nogreen')) {
                return rowsOf(n);
            }
        }
        return [];
    }

    function groupRowsOf(radios) {
        var cell = radios.length ? radios[0].parentElement : null;
        if (!isTag(cell, 'TD') || !hasClass(cell, 'choicematrix')) {
            return [];
        }
        var radioRow = cell.parentElement;
        if (!isTag(radioRow, 'TR')) {
            return [];
        }
        var rows = [];
        for (var n = radioRow.previousElementSibling; n; n = n.previousElementSibling) {
            if (isTag(n, 'TR')) {
                rows.unshift(n);
            }
        }
        return rows.map(function (row) {
            var cells = toArray(row.cells);
            var out = { label: textOf(cells[0]), colouredIdx: [], colours: [] };
            cells.slice(1).forEach(function (c, i) {
                var bg = inlineBackground(c);
                if (bg !== '') {
                    out.colouredIdx.push(i);
                    out.colours.push(bg);
                }
            });
            return out;
        });
    }

    function readChart(win, el) {
        var option = null;
        try {
            var ec = win.echarts;
            var instance = ec && typeof ec.getInstanceByDom === 'function' ? ec.getInstanceByDom(el) : null;
            option = instance && typeof instance.getOption === 'function' ? instance.getOption() : null;
        } catch {
            // A broken or foreign ECharts instance reads as "no chart options".
            option = null;
        }
        option = option || {};
        var title = first(option.title);
        var xAxis = first(option.xAxis);
        var series = first(option.series);
        return {
            title: title && title.text !== undefined && title.text !== null ? String(title.text) : null,
            xAxis: xAxis && Array.isArray(xAxis.data) ? toArray(xAxis.data, datumString) : [],
            data: series && Array.isArray(series.data) ? toArray(series.data, datumString) : [],
            colour: normaliseColour(first(option.color)),
        };
    }

    function chartsOf(win, field) {
        var selector = '[id^="' + cssString(field + '-') + '"][id$="-graph"]';
        return toArray(win.document.querySelectorAll(selector), function (el) { return readChart(win, el); });
    }

    /* -------------------------------------------------------------------- */
    /* Public API                                                            */
    /* -------------------------------------------------------------------- */

    function signature(win, field) {
        var doc = win.document;
        var name = String(field);
        var valueInput = inputsNamed(doc, name)[0] || null;
        var radios = inputsNamed(doc, name + '___radio');
        var scope = scopeOf([containerOf(valueInput), containerOf(radios[0] || null)]);
        var checkedRadio = radios.filter(function (r) { return r.checked; })[0];

        return {
            present: !!valueInput || radios.length > 0,
            checked: checkedRadio ? String(checkedRadio.value) : null,
            highlighted: radios
                .filter(function (r) { return inlineBackground(r.parentElement) === HIGHLIGHT_COLOUR; })
                .map(function (r) { return String(r.value); }),
            yourRating: scopeHasExactText(scope, YOUR_RATING),
            labelText: labelTextOf(doc, name, valueInput),
            table: tableOf(valueInput),
            groupRows: groupRowsOf(radios),
            charts: chartsOf(win, name),
            introText: scopeContainsText(scope, INTRO_MARKER),
            instructionText: scopeContainsText(scope, INSTRUCTION_MARKER),
        };
    }

    function footerTextOf(doc) {
        var footer = doc.getElementById('footer');
        if (footer) {
            return textOf(footer);
        }
        var south = doc.getElementById('south');
        if (south) {
            var cells = south.querySelectorAll('td');
            if (cells.length) {
                return textOf(cells[cells.length - 1]);
            }
        }
        return '';
    }

    function signatureAll(win) {
        var settings = win ? win.REDCapDelphi : undefined;
        var elements = settings && settings.elements && typeof settings.elements === 'object' ? settings.elements : null;
        var keys = elements ? Object.keys(elements) : [];
        var fields = {};
        keys.forEach(function (key) {
            fields[key] = signature(win, key);
        });
        return {
            fields: fields,
            footerText: footerTextOf(win.document),
            settingsKeys: keys,
        };
    }

    return {
        signature: signature,
        signatureAll: signatureAll,
        normaliseColour: normaliseColour,
    };
}
// END signature factory
)();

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

const params = new URLSearchParams(window.location.search);
const context = params.has('s') || /\/surveys\/?$/.test(window.location.pathname) ? 'survey' : 'data-entry';
const pageHtml = document.documentElement.outerHTML;
const versionMatch = /\/redcap_v(\d+\.\d+\.\d+)\//.exec(window.location.pathname) || /\/redcap_v(\d+\.\d+\.\d+)\//.exec(pageHtml);
const redcapVersion = versionMatch ? versionMatch[1] : window.prompt('REDCap version (e.g. 17.3.37)?', '');

function surveyRecord() {
    const pk = typeof window.table_pk === 'string' ? window.table_pk : '';
    const input = pk ? document.querySelector('#form [name="' + pk.replace(/["\\]/g, '\\$&') + '"]') : null;
    return input && input.value ? input.value : window.prompt('Record ID of this survey response?', '');
}

const form = OVERRIDES.form || (context === 'data-entry' ? params.get('page') : window.prompt('Instrument (form) name of this survey?', ''));
const record = OVERRIDES.record || (context === 'data-entry' ? params.get('id') : surveyRecord());
const eventIdText = OVERRIDES.eventId || (context === 'data-entry' ? params.get('event_id') : String(window.event_id || ''));
const eventId = /^\d+$/.test(eventIdText || '') ? Number(eventIdText) : null;

const response = await fetch(window.location.href, { credentials: 'same-origin', cache: 'no-store' });
const raw = await response.text();
const extracted = extractFromRawHtml(raw);
const moduleScripts = moduleScriptsOf(extracted.scriptSrcs, window.location.href);
const moduleFolder = moduleFolderOf(moduleScripts);
const moduleVersion = OVERRIDES.moduleVersion || (moduleFolder ? moduleFolder.replace(/^.*_v/, '') : window.prompt('Module version (e.g. 2.0)?', ''));

const notes = ['captured with tests/capture/console-snippet.js: errors and console warnings were not recorded'];
if (!response.ok) {
    notes.push('HTTP ' + response.status + ' for the raw HTML request');
}
if (extracted.formHtml === null) {
    notes.push('no <form id="form"> in the raw HTML');
}
if (extracted.settingsScripts > 1) {
    notes.push(extracted.settingsScripts + ' "REDCapDelphi =" assignments in the raw HTML; settingsSource is the first');
}

const oracle = scrubDeep(buildOracleRecord({
    redcapVersion,
    moduleVersion,
    moduleFolder,
    context,
    form,
    record,
    eventId,
    uniqueEventName: OVERRIDES.uniqueEventName || null,
    url: window.location.href,
    capturedAt: new Date().toISOString(),
    browser: window.navigator.userAgent,
    captureTool: 'tests/capture/console-snippet.js',
    captureNotes: notes,
    settings: typeof window.REDCapDelphi === 'undefined' ? null : JSON.parse(JSON.stringify(window.REDCapDelphi)),
    settingsSource: extracted.settingsSource,
    formHtml: extracted.formHtml,
    moduleScripts,
    signatures: REDCapDelphiSignatureApi.signatureAll(window),
    savedValues: savedValuesOf(),
    errors: null,
    consoleWarnings: null,
}), extracted.secrets.concat(params.get('s') ? [params.get('s')] : []));

const safe = (value) => String(value).replace(/[^A-Za-z0-9._-]/g, '_');
const fileName = context + '-' + safe(form) + '-r' + safe(record) + '.json';
const blob = new Blob([JSON.stringify(oracle, null, 2) + '\n'], { type: 'application/json' });
const link = document.createElement('a');
link.href = URL.createObjectURL(blob);
link.download = fileName;
document.body.appendChild(link);
link.click();
link.remove();
setTimeout(() => URL.revokeObjectURL(link.href), 10000);
console.log('Saved ' + fileName + ': move it to tests/oracle/' + redcapVersion + '/v' + moduleVersion + '/', oracle);
})();
