'use strict';

/**
 * Hand-built REDCap page fragments for the JS characterization tests (dev-only).
 *
 * Every builder mirrors the markup REDCap 17.3.37 serves for a data entry form
 * (DataEntry::render_form(), as captured in tests/oracle/17.3.37/v2.0/*.json
 * formHtml), trimmed to the elements the module and signature() read: row ids
 * (`<field>-tr`), sq_id/mtxgrp/fieldtype attributes, the value input, the radios,
 * the choice labels (`.mc`), the field label element
 * ([data-mlm-field][data-mlm-type="label"]), the reset link (`.smalllink`) and
 * the hidden `<field>_MDLabel` div.
 *
 * Mutation checks: set DELPHI_MODULE_SCRIPTS_DIR to a folder holding (mutated)
 * copies of REDCapDelphi_Class_v2.0.js and REDCapDelphi_jQuery_v2.0.js, and every
 * characterization test loads those instead of scripts/. Never edit scripts/ for this.
 */

const path = require('node:path');
const { createEnv, DEFAULT_MODULE_SCRIPTS } = require('../helpers/dom');
const { signature, signatureAll } = require('../helpers/signature');

const CODES_1_TO_5 = Object.freeze(['1', '2', '3', '4', '5']);
const CODES_1_TO_9_0 = Object.freeze(['1', '2', '3', '4', '5', '6', '7', '8', '9', '0']);
const HIGHLIGHT = 'rgb(255, 194, 10)'; // #FFC20A
const INTRO = 'You previously rated this topic as follows:';
const INSTRUCTION = "Please now consider your previous rating; if you wish to change this, please select your new rating. Please then click 'next page' to move to the next topic";
const MISSING_SETTINGS_WARNING = 'REDCapDelphi or REDCapDelphi.elements object is missing.';
const URL = 'http://localhost/redcap_v17.3.37/DataEntry/index.php?pid=37&id=1&event_id=523&page=test_form';

/* ------------------------------------------------------------------------ */
/* Module scripts                                                            */
/* ------------------------------------------------------------------------ */

/** [Class script, start-up script]: the real ones, or copies from DELPHI_MODULE_SCRIPTS_DIR. */
function moduleScripts() {
    const dir = process.env.DELPHI_MODULE_SCRIPTS_DIR;
    if (!dir) {
        return DEFAULT_MODULE_SCRIPTS.slice();
    }
    return DEFAULT_MODULE_SCRIPTS.map((p) => path.join(path.resolve(dir), path.basename(p)));
}

/** Only the Class script: render functions can be called without the start-up dispatcher. */
function classScript() {
    return [moduleScripts()[0]];
}

/* ------------------------------------------------------------------------ */
/* Markup builders                                                           */
/* ------------------------------------------------------------------------ */

function esc(s) {
    return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}

/** The field label as REDCap prints it (the label HTML is trusted, as REDCap filter_tags() it). */
function fieldLabel(field, labelHtml) {
    return `<label class="label-fl fl" id="label-${field}"><table class="form-label-table" role="presentation" cellspacing="0" cellpadding="0"><tbody><tr>`
        + `<td><div data-kind="field-label"><div data-mlm-field="${field}" data-mlm-type="label">${labelHtml}</div></div></td>`
        + '</tr></tbody></table></label>';
}

function resetAndMdLabel(field) {
    return `<div data-kind="reset-link" class="resetLinkParent d-print-none"><a href="javascript:;" class="smalllink " tabindex="0" onclick="return false;"><span data-rc-lang="form_renderer_20">reset</span></a></div>`
        + `<div id="${field}_MDLabel" class="MDLabel" style="display:none" code="" label=""></div>`;
}

/**
 * The onclick REDCap prints on every radio of FIELD (DataEntry.php, 17.3.37 lines
 * 8013-8038): it copies the clicked value into the hidden <input name="FIELD"
 * class="hiddenradio">, which is what REDCap saves, then runs calculate() and
 * doBranching() when the field feeds a calculation or branching logic.
 */
function redcapRadioOnclick(field, { calc = false, branching = false } = {}) {
    const set = `document.forms['form'].${field}.value=this.value;`;
    if (!calc && !branching) {
        return set;
    }
    return `${set}${calc ? `window.calculate('${field}');` : ''}doBranching('${field}');`;
}

/** ` onclick="..."` for a radio, or nothing (REDCap always prints one; old fixtures leave it out). */
function onclickAttr(onclick) {
    return onclick === null ? '' : ` onclick="${esc(onclick)}"`;
}

/**
 * A left-aligned horizontal radio field (single and bar types use these).
 *   codes     choice codes, in order
 *   labels    choice label HTML per code (defaults to the code, as in the example project)
 *   label     field label HTML
 *   checked   code checked by the server (saved value), or null
 *   rowId     false to omit the `<field>-tr` id
 *   onclick   each radio's onclick (redcapRadioOnclick()), or null for none
 */
function radioField(field, { codes = CODES_1_TO_5, labels = codes, label = `Label ${field}`, checked = null, rowId = true, hidden = false, onclick = null } = {}) {
    const choices = codes.map((code, i) => `<span class="choicehoriz"><input type="radio" id="opt-${field}_${code}" tabindex="0" name="${field}___radio"${onclickAttr(onclick)} value="${esc(code)}"${code === checked ? ' checked=""' : ''}> `
        + `<label data-mlm-field="${field}" data-mlm-type="enum" data-mlm-value="${esc(code)}" id="label-${field}-${code}" for="opt-${field}_${code}" class="mc">${labels[i]}</label></span>`).join('');
    const rowAttrs = `${rowId ? ` id="${field}-tr"` : ''}${hidden ? ' class="hide row-field-embedded"' : ''} sq_id="${field}" fieldtype="radio"`;
    return `<tr${rowAttrs}><td class="labelrc col-12" colspan="2">${fieldLabel(field, label)}<div class="space"></div>`
        + `<span data-kind="field-value"><input name="${field}" value="${checked === null ? '' : esc(checked)}" tabindex="-1" class="hiddenradio">${choices}</span>`
        + `${resetAndMdLabel(field)}</td></tr>`;
}

/** The header row of a matrix group. */
function matrixHeader(group, codes = CODES_1_TO_9_0, { firstField = '' } = {}) {
    const cells = codes.map((code) => `<td id="matrixheader-${group}-${code}" style="width:6.6%;" data-mlm-field="${firstField}" data-mlm-type="enum" data-mlm-value="${esc(code)}">${esc(code)}</td>`).join('');
    return `<tr id="${group}-mtxhdr-tr" mtxgrp="${group}"><td class="labelmatrix col-12" colspan="2" style="padding:10px 0 0;vertical-align:bottom;">`
        + `<table role="presentation" cellspacing="0" class="headermatrix" hdrmtxgrp="${group}"><tbody><tr><td class="matrix_first_col_hdr"></td>${cells}</tr></tbody></table></td></tr>`;
}

/**
 * One matrix field row (single-matrix and matrix-bar types use these).
 *   labelCellStyle  style attribute of the outer td.labelmatrix (REDCap prints none)
 */
function matrixField(field, group, { codes = CODES_1_TO_9_0, label = `Label ${field}`, checked = null, rowId = true, hidden = false, labelCellStyle = null, onclick = null } = {}) {
    const radios = codes.map((code) => `<td class="data choicematrix" style="width:6.6%;"><input type="radio" id="mtxopt-${field}_${code}" tabindex="0" name="${field}___radio"${onclickAttr(onclick)} value="${esc(code)}" label="${esc(code)}"${code === checked ? ' checked=""' : ''}></td>`).join('');
    const rowAttrs = `mtxgrp="${group}" class="${hidden ? 'hide row-field-embedded ' : ''}mtxfld"${rowId ? ` id="${field}-tr"` : ''} sq_id="${field}" fieldtype="radio"`;
    return `<tr ${rowAttrs}><td class="labelmatrix col-12" colspan="2"${labelCellStyle === null ? '' : ` style="${esc(labelCellStyle)}"`}>`
        + `<span data-kind="field-value"><input name="${field}" value="${checked === null ? '' : esc(checked)}" tabindex="-1" class="hiddenradio"></span>`
        + `<table role="presentation" cellspacing="0" width="100%"><tbody><tr><td style="padding:2px 10px 0;">${fieldLabel(field, label)}</td>${radios}</tr></tbody></table>`
        + `${resetAndMdLabel(field)}</td></tr>`;
}

/** A descriptive field whose label embeds other fields with REDCap's {field} placeholder span. */
function embedHost(name, fields) {
    const spans = fields.map((f) => `<td><span class="rc-field-embed" var="${f}" req="0"></span></td>`).join('');
    return `<tr id="${name}-tr" sq_id="${name}" fieldtype="descriptive"><td class="labelrc col-12" colspan="2"><div data-kind="field-label"><div data-mlm-field="${name}" data-mlm-type="label">`
        + `<div class="rich-text-field-label"><table><tbody><tr><td>Question</td>${spans}</tr></tbody></table></div></div></div></td></tr>`;
}

/** #south as on a REDCap project page (Views/FooterProject.php). */
const SOUTH_FOOTER = '<div id="south"><table><tr><td><div>The REDCap Consortium</div></td>'
    + '<td style="text-align:right;"><span class="nowrap">REDCap 17.3.37</span> <span class="mx-1">-</span> <span class="nowrap">Cookie policy</span></td></tr></table></div>';
/** #footer as on a REDCap survey page (HtmlPage::PrintFooter()). */
const SURVEY_FOOTER = '<div id="footer" class="d-none d-sm-block col-md-12"><a href="https://projectredcap.org">Powered by REDCap</a><span class="mx-2">-</span><a href="javascript:;">Cookie policy</a></div>';

/** A whole page: rows inside form#form #questiontable, then an optional footer. */
function page(rows, { footer = SOUTH_FOOTER, after = '' } = {}) {
    return '<!DOCTYPE html><html><head><title>REDCap</title></head><body><div id="pagecontainer"><div id="center">'
        + `<form id="form" name="form" method="post"><div><table id="questiontable" class="form_border"><tbody>${rows.join('')}</tbody></table></div></form>`
        + `${after}</div>${footer}</div></body></html>`;
}

/* ------------------------------------------------------------------------ */
/* Settings                                                                  */
/* ------------------------------------------------------------------------ */

/** One `elements` entry, in the shape REDCapDelphi.php process() emits. */
function element(type, group, { prevscore = null, current_score = '', highlight_only = false } = {}) {
    const out = { groups: { prevscore, current_score, highlight_only, group } };
    return type === undefined ? out : { type, ...out };
}

/* ------------------------------------------------------------------------ */
/* Environments                                                              */
/* ------------------------------------------------------------------------ */

/** jsdom page with only the Class script (no start-up dispatcher). */
function classEnv(html, options = {}) {
    return createEnv(html, { url: URL, scripts: classScript(), ...options });
}

/** jsdom page with both module scripts, as on a REDCap page. */
function moduleEnv(html, options = {}) {
    return createEnv(html, { url: URL, scripts: moduleScripts(), ...options });
}

/**
 * Call a REDCapDelphiClass method in the page on a fresh instance. Arguments are
 * passed as JSON (so omit trailing arguments to get the defaults).
 */
function call(env, method, ...args) {
    return env.evaluate(`(function () { var rcd = new REDCapDelphiClass(); return rcd[${JSON.stringify(method)}].apply(rcd, ${JSON.stringify(args)}); })()`);
}

/** signature() for one field, JSON round-tripped. */
function sig(env, field) {
    return JSON.parse(JSON.stringify(signature(env.window, field)));
}

/** signatureAll(), JSON round-tripped. */
function sigAll(env) {
    return JSON.parse(JSON.stringify(signatureAll(env.window)));
}

/** Plain JSON copy of a value built in the page (arrays and objects from another realm). */
function plain(value) {
    return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

/**
 * Replace REDCapDelphiClass prototype methods with recording spies, so the start-up
 * dispatcher can be observed. Call after the Class script loaded and before
 * env.ready(). By default the spies are no-ops; with { callThrough: true } they
 * record and then run the real method. Returns a getter for the recorded calls:
 * [{ method, args, instance }], `instance` numbering the REDCapDelphiClass objects.
 */
function spyOnClass(env, methods, { callThrough = false } = {}) {
    env.evaluate(`(function (methods, callThrough) {
        var P = REDCapDelphiClass.prototype;
        var nextId = 1;
        window.__delphiCalls = [];
        methods.forEach(function (m) {
            var original = P[m];
            P[m] = function () {
                if (!this.__spyId) { this.__spyId = nextId++; }
                window.__delphiCalls.push({ method: m, args: Array.prototype.slice.call(arguments), instance: this.__spyId });
                return callThrough ? original.apply(this, arguments) : undefined;
            };
        });
    })(${JSON.stringify(methods)}, ${JSON.stringify(callThrough)});`);
    return () => plain(env.window.__delphiCalls);
}

const CLASS_METHODS = Object.freeze([
    'delay',
    'clearGreenHighlight',
    'delphi_highlight_td',
    'delphi_display_results',
    'delphi_display_results_matrix',
    'delphi_display_results_bar',
    'delphi_display_results_matrix_bar',
    'addModuleVersion',
]);

module.exports = {
    CODES_1_TO_5,
    CODES_1_TO_9_0,
    HIGHLIGHT,
    INTRO,
    INSTRUCTION,
    MISSING_SETTINGS_WARNING,
    URL,
    SOUTH_FOOTER,
    SURVEY_FOOTER,
    CLASS_METHODS,
    moduleScripts,
    classScript,
    redcapRadioOnclick,
    radioField,
    matrixHeader,
    matrixField,
    embedHost,
    page,
    element,
    classEnv,
    moduleEnv,
    call,
    sig,
    sigAll,
    plain,
    spyOnClass,
};
