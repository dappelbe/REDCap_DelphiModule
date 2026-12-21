'use strict';

// Unit tests for tests/js/helpers/signature.js, on hand-built DOM shaped like the
// v2.0 module's output inside REDCap markup. Uses jsdom + jQuery directly (not the
// harness in helpers/dom.js), so it only depends on signature.js itself.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const jqueryFactory = require('jquery');

const SIGNATURE_PATH = path.join(__dirname, 'helpers', 'signature.js');
const { signature, signatureAll, normaliseColour } = require(SIGNATURE_PATH);

const BLUE = 'rgb(0, 0, 255)';
const GREEN = 'rgb(0, 255, 0)';
const RED = 'rgb(255, 0, 0)';
const HIGHLIGHT = 'rgb(255, 194, 10)';
const INTRO = 'You previously rated this topic as follows:';
const INSTRUCTION = "Please now consider your previous rating; if you wish to change this, please select your new rating. Please then click 'next page' to move to the next topic";

function page(body, { settings } = {}) {
    const dom = new JSDOM(`<!DOCTYPE html><html><head></head><body>${body}</body></html>`, {
        url: 'http://localhost/redcap_v17.3.37/DataEntry/index.php?pid=1&id=1&event_id=2&page=x',
        runScripts: 'outside-only',
    });
    const { window } = dom;
    if (settings !== undefined) {
        window.REDCapDelphi = window.JSON.parse(JSON.stringify(settings));
    }
    return { window, $: jqueryFactory(window) };
}

/** A left-aligned horizontal REDCap radio, as DataEntry::render_radio() prints it. */
function choiceSpans(field, codes, { wrapTd = false } = {}) {
    return codes.map((c) => {
        const span = `<span class="choicehoriz"><input type="radio" id="opt-${field}_${c}" name="${field}___radio" value="${c}"> <label class="mc" for="opt-${field}_${c}">${c}</label></span>`;
        return wrapTd ? `<td style="border: 1px dotted #999;">${span}</td>` : span;
    }).join('');
}

function emptyField(field, label) {
    return `<div data-kind="field-label"><div data-mlm-field="${field}" data-mlm-type="label">${label}</div></div><div class="space"></div>`;
}

const ABSENT = Object.freeze({
    present: false,
    checked: null,
    highlighted: [],
    yourRating: false,
    labelText: null,
    table: [],
    groupRows: [],
    charts: [],
    introText: false,
    instructionText: false,
});

describe('signature(): single types (table.nogreen after the value input)', () => {
    // Shape produced by delphi_display_results() for a 'single' field.
    const singleField = (field, { showText = true } = {}) => {
        const intro = showText ? `<p>${INTRO}</p>` : '<p>&#160;</p>';
        const outro = showText ? `<p>${INSTRUCTION.replace(/'/g, '&#39;')}</p>` : '<p>&#160;</p>';
        return `<table id="questiontable"><tbody><tr id="${field}-tr" sq_id="${field}"><td class="labelrc col-12" colspan="2">
            ${emptyField(field, 'Single   display ')}
            <span data-kind="field-value"><input name="${field}" value="5" class="hiddenradio"><table class="nogreen">
                <tr><td></td><td style="font-weight:normal; text-align: center;">1</td><td style="font-weight:normal; text-align: center;">2</td><td style="font-weight:normal; text-align: center;">3</td></tr>
                <tr><td>Patient &amp; Carers<br><br></td><td style="border: 1px dotted #999;"></td><td style="border: 1px dotted #999; background-color: #00FF00"></td><td style="border: 1px dotted #999;"></td></tr>
                <tr><td>Blah<br><br></td><td style="border: 1px dotted #999; background-color: #00f"></td><td style="border: 1px dotted #999;"></td><td style="border: 1px dotted #999;"></td></tr>
                <tr><td colspan="13" style="font-weight:normal;">${intro}</td></tr>
                <tr><td>Your rating</td>${choiceSpans(field, ['1', '2', '3'], { wrapTd: true })}</tr>
                <tr><td colspan="13" style="font-weight:normal;">${outro}</td></tr>
            </table></span>
            <div id="${field}_MDLabel" class="MDLabel"></div>
        </td></tr></tbody></table>`;
    };

    it('reads every row and cell of the table with normalised text and colours', () => {
        const { window } = page(singleField('single'));
        const sig = signature(window, 'single');
        assert.equal(sig.present, true);
        assert.equal(sig.labelText, 'Single display');
        assert.equal(sig.yourRating, true);
        assert.equal(sig.introText, true);
        assert.equal(sig.instructionText, true);
        assert.deepEqual(sig.groupRows, []);
        assert.deepEqual(sig.charts, []);
        assert.deepEqual(sig.table, [
            [{ text: '', bg: '' }, { text: '1', bg: '' }, { text: '2', bg: '' }, { text: '3', bg: '' }],
            [{ text: 'Patient & Carers', bg: '' }, { text: '', bg: '' }, { text: '', bg: GREEN }, { text: '', bg: '' }],
            [{ text: 'Blah', bg: '' }, { text: '', bg: BLUE }, { text: '', bg: '' }, { text: '', bg: '' }],
            [{ text: INTRO, bg: '' }],
            [{ text: 'Your rating', bg: '' }, { text: '1', bg: '' }, { text: '2', bg: '' }, { text: '3', bg: '' }],
            [{ text: INSTRUCTION, bg: '' }],
        ]);
    });

    it('treats &nbsp;-only rows as empty text and reports no intro/instruction (single-noprev)', () => {
        const { window } = page(singleField('single_2', { showText: false }));
        const sig = signature(window, 'single_2');
        assert.equal(sig.introText, false);
        assert.equal(sig.instructionText, false);
        assert.deepEqual(sig.table[3], [{ text: '', bg: '' }]);
        assert.deepEqual(sig.table[5], [{ text: '', bg: '' }]);
    });

    it('only uses a table.nogreen that follows the value input, and includes tbody rows', () => {
        const html = `<table class="nogreen"><tr><td>before the input: ignored</td></tr></table>
            <span><input name="f" class="hiddenradio"><span class="choicehoriz"></span><table class="other"><tr><td>x</td></tr></table>
            <table class="nogreen"><tbody><tr><td>A</td></tr></tbody></table></span>`;
        const { window } = page(html);
        assert.deepEqual(signature(window, 'f').table, [[{ text: 'A', bg: '' }]]);
    });
});

describe('signature(): single-matrix types (group rows before the radio row)', () => {
    const codes = ['1', '2', '3', '4'];
    // REDCap matrix row as parsed by an HTML parser (the value input is foster-parented
    // out of the presentation table), after delphi_display_results_matrix().
    const matrixField = (field, { movedLabel = true } = {}) => `<table id="questiontable"><tbody>
        <tr class="mtxfld" id="grp-mtxhdr-tr" mtxgrp="grp"><td class="labelmatrix" colspan="2"><table role="presentation"><tr><td></td>${codes.map((c) => `<td>${c}</td>`).join('')}</tr></table></td></tr>
        ${movedLabel ? '<tr class="labelmatrix col-12" style="display: table-row; border-bottom: none;"><td colspan="2"><div>Matrix  single 01</div></td></tr>' : ''}
        <tr mtxgrp="grp" class="mtxfld" id="${field}-tr" sq_id="${field}"><td class="labelmatrix col-12" colspan="2">
            <span data-kind="field-value"><input name="${field}" value="1" class="hiddenradio"></span>
            <table role="presentation"><tbody>
                <tr><td style="padding:2px 0;">Blah</td><td class="" style="border: 1px dotted black;">&#160;</td><td class="" style="border: 1px dotted black;">&#160;</td><td class="" style="border: 1px dotted black;">&#160;</td><td class="" style="border: 1px solid black; background-color: #0000FF">&#160;</td></tr>
                <tr><td style="padding:2px 0;">Patient &amp; Carers</td><td class="" style="border: 1px dotted black;">&#160;</td><td class="" style="border: 1px solid black; background-color: rgb(0,255,0)">&#160;</td><td class="" style="border: 1px dotted black;">&#160;</td><td class="" style="border: 1px dotted black;">&#160;</td></tr>
                <tr><td style="padding:2px 0;">Nobody</td><td class="" style="border: 1px dotted black;">&#160;</td><td class="" style="border: 1px dotted black;">&#160;</td><td class="" style="border: 1px dotted black;">&#160;</td><td class="" style="border: 1px dotted black;">&#160;</td></tr>
                <tr><td style="padding:2px 10px 0;"><div data-kind="field-label"><div data-mlm-field="${field}" data-mlm-type="label">Your rating</div></div></td>
                    ${codes.map((c) => `<td class="data choicematrix"><input type="radio" id="mtxopt-${field}_${c}" name="${field}___radio" value="${c}"></td>`).join('')}</tr>
                <tr><td colspan="13" style="font-weight:normal;"><p>${INSTRUCTION.replace(/'/g, '&#39;')}</p></td></tr>
            </tbody></table>
            <div id="${field}_MDLabel" class="MDLabel"></div>
        </td></tr>
        <tr mtxgrp="grp" class="mtxfld" id="other-tr" sq_id="other"><td class="labelmatrix">unrelated row</td></tr>
    </tbody></table>`;

    it('lists inserted rows in document order with 0-based coloured cell indexes', () => {
        const { window } = page(matrixField('matrix_single_01'));
        const sig = signature(window, 'matrix_single_01');
        assert.deepEqual(sig.groupRows, [
            { label: 'Blah', colouredIdx: [3], colours: [BLUE] },
            { label: 'Patient & Carers', colouredIdx: [1], colours: [GREEN] },
            { label: 'Nobody', colouredIdx: [], colours: [] },
        ]);
        assert.deepEqual(sig.table, []);
        assert.equal(sig.yourRating, true);
        assert.equal(sig.instructionText, true);
        assert.equal(sig.introText, false);
    });

    it('takes labelText from the id-less tr.labelmatrix the module moved the label into', () => {
        const { window } = page(matrixField('matrix_single_01'));
        assert.equal(signature(window, 'matrix_single_01').labelText, 'Matrix single 01');
    });

    it('falls back to the field label element when no label row was moved', () => {
        const { window } = page(matrixField('matrix_single_01', { movedLabel: false }));
        // The previous sibling is REDCap's own matrix header row (it has an id), so it is not used.
        assert.equal(signature(window, 'matrix_single_01').labelText, 'Your rating');
    });

    it('reports no group rows when the radios are not in a matrix cell', () => {
        const { window } = page(`<table><tr><td>row before</td></tr><tr id="f-tr"><td><input name="f">${choiceSpans('f', ['1', '2'])}</td></tr></table>`);
        assert.deepEqual(signature(window, 'f').groupRows, []);
    });

    it('scopes an embedded matrix field to both the hidden source row and the host row', () => {
        // REDCap field embedding clones the radio table into the host field's label and
        // leaves the value input behind in the original (hidden) row.
        const html = `<table id="questiontable"><tbody>
            <tr id="host-tr" sq_id="host"><td>Host label <span class="rc-field-embed" var="emb"><div class="clearfix">
                <table role="presentation"><tbody>
                    <tr><td style="padding:2px 0;">Blah</td><td style="border: 1px solid black; background-color: #f00">&#160;</td><td>&#160;</td></tr>
                    <tr><td class="data choicematrix" style="null">&#160;</td><td class="data choicematrix"><input type="radio" name="emb___radio" value="1"></td><td class="data choicematrix"><input type="radio" name="emb___radio" value="2"></td></tr>
                </tbody></table></div></span></td></tr>
            <tr id="emb-tr" sq_id="emb" class="row-field-embedded hide"><td class="labelmatrix"><span data-kind="field-value"><input name="emb" value="" class="hiddenradio"></span>
                <div id="emb_MDLabel" class="MDLabel"></div></td></tr>
        </tbody></table>`;
        const { window, $ } = page(html);
        // Text the module leaves in the hidden source row (as matrix-bar does before #<field>_MDLabel).
        $(`<tr><td colspan="13"><p>${INSTRUCTION}</p></td></tr>`).insertBefore('#emb_MDLabel');
        const sig = signature(window, 'emb');
        assert.equal(sig.present, true);
        assert.deepEqual(sig.groupRows, [{ label: 'Blah', colouredIdx: [0], colours: [RED] }]);
        assert.equal(sig.instructionText, true);
    });
});

describe('signature(): bar types (charts read through ECharts)', () => {
    function fakeEcharts(optionsById) {
        return {
            getInstanceByDom(el) {
                if (!Object.prototype.hasOwnProperty.call(optionsById, el.id)) {
                    return undefined;
                }
                return { getOption: () => optionsById[el.id] };
            },
        };
    }

    const html = `<table><tr id="bar_1-tr"><td class="labelrc">
        ${emptyField('bar_1', 'Bar display')}
        <span data-kind="field-value"><input name="bar_1" value="7" class="hiddenradio">
        <div id="bar_1-1-graph" class="bar_1-1-graph" style="height:300px;"></div>
        <div id="bar_1-0-graph" class="bar_1-0-graph" style="height:300px;"></div>
        <span><b>Your rating</b>&#160;&#160;&#160;&#160;</span>
        ${choiceSpans('bar_1', ['1', '2', '3'])}</span>
        <div id="bar_1-2-graph"></div>
        <div id="bar_10-0-graph"></div>
        <div id="xbar_1-0-graph"></div>
        <div id="bar_1-mx-graph-extra"></div>
        <div id="bar_1_MDLabel" class="MDLabel"></div>
    </td></tr></table>`;

    function barPage() {
        const p = page(html);
        // As delphi_display_results_bar() adds it when showPrev is true.
        p.$(`<tr><td colspan="13" style="font-weight:normal;"><p>${INSTRUCTION}</p></td></tr>`).insertBefore('#bar_1_MDLabel');
        return p;
    }

    it('reads title, x axis, data and colour of every <field>-*-graph element in DOM order', () => {
        const { window } = barPage();
        window.echarts = fakeEcharts({
            'bar_1-1-graph': {
                title: [{ left: 'center', text: 'Oops' }],
                xAxis: [{ data: ['1', '2', '3'] }],
                series: [{ name: 'Oops', type: 'bar', data: [1, { value: '2' }, { value: { value: 3 } }] }],
                color: ['#0FF0FF'],
            },
            'bar_1-0-graph': {
                title: [{ text: 'Patient &amp; Carers' }],
                xAxis: [{ data: [1, 2, 3] }],
                series: [{ data: ['9', '8', null] }],
                color: ['rgba(0, 0, 255, 1)'],
            },
            'bar_10-0-graph': { title: [{ text: 'another field' }] },
            'xbar_1-0-graph': { title: [{ text: 'another field' }] },
        });
        const sig = signature(window, 'bar_1');
        assert.deepEqual(sig.charts, [
            { title: 'Oops', xAxis: ['1', '2', '3'], data: ['1', '2', '3'], colour: 'rgb(15, 240, 255)' },
            { title: 'Patient &amp; Carers', xAxis: ['1', '2', '3'], data: ['9', '8', ''], colour: BLUE },
            { title: null, xAxis: [], data: [], colour: '' },
        ]);
        assert.equal(sig.yourRating, true);
        assert.equal(sig.instructionText, true);
        assert.equal(sig.labelText, 'Bar display');
    });

    it('tolerates no echarts, a throwing echarts, undefined options and bare-object components', () => {
        const { window } = barPage();
        const empty = { title: null, xAxis: [], data: [], colour: '' };
        assert.deepEqual(signature(window, 'bar_1').charts, [empty, empty, empty]);

        window.echarts = { getInstanceByDom() { throw new Error('boom'); } };
        assert.deepEqual(signature(window, 'bar_1').charts, [empty, empty, empty]);

        window.echarts = fakeEcharts({
            'bar_1-1-graph': undefined,
            'bar_1-0-graph': { title: { text: 7 }, xAxis: { data: ['a'] }, series: { data: ['1'] }, color: '#abc' },
        });
        assert.deepEqual(signature(window, 'bar_1').charts, [
            empty,
            { title: '7', xAxis: ['a'], data: ['1'], colour: 'rgb(170, 187, 204)' },
            empty,
        ]);
    });
});

describe('signature(): checked and highlighted radios', () => {
    const codes = ['1', '2', '3', '4', '5'];
    const html = `<table><tr id="single-tr"><td><input name="single" class="hiddenradio">${choiceSpans('single', codes)}</td></tr></table>`;

    it('reports the checked value and the radios whose parent has the #FFC20A highlight', () => {
        const { window, $ } = page(html);
        // Exactly what delphi_highlight_td('single', '3', '5') does.
        $('input[name="single___radio"][value="5"]').prop('checked', true);
        $('input[name="single___radio"][value="3"]').parent().css('background-color', '#FFC20A');
        // Another colour on a parent, and the highlight on the input itself, do not count.
        $('input[name="single___radio"][value="1"]').parent().css('background-color', '#FFC20B');
        $('input[name="single___radio"][value="2"]').css('background-color', '#FFC20A');
        const sig = signature(window, 'single');
        assert.equal(sig.checked, '5');
        assert.deepEqual(sig.highlighted, ['3']);
    });

    it('accepts the highlight in any colour notation and reports several in document order', () => {
        const { window } = page(html);
        const radios = window.document.getElementsByName('single___radio');
        radios[3].parentElement.setAttribute('style', 'background-color: rgb(255,194,10)');
        radios[0].parentElement.style.backgroundColor = '#ffc20a';
        assert.deepEqual(signature(window, 'single').highlighted, ['1', '4']);
    });

    it('reads checked from the live property, not the attribute', () => {
        const { window } = page(html.replace('value="2"', 'value="2" checked'));
        assert.equal(signature(window, 'single').checked, '2');
        window.document.getElementsByName('single___radio')[1].checked = false;
        assert.equal(signature(window, 'single').checked, null);
    });

    it('is present with only radios (no value input)', () => {
        const { window } = page(`<div>${choiceSpans('r', ['1'])}</div>`);
        const sig = signature(window, 'r');
        assert.equal(sig.present, true);
        assert.equal(sig.checked, null);
    });
});

describe('signature(): missing field', () => {
    it('returns present:false with null/empty parts', () => {
        const { window } = page('<form id="form"><table id="questiontable"><tr id="other-tr"><td><input name="other"></td></tr></table></form>');
        assert.deepEqual(signature(window, 'matrix_single_05'), ABSENT);
    });

    it('does not match fields that merely share a prefix', () => {
        const { window } = page('<input name="single_2"><input type="radio" name="single_2___radio" value="1"><div id="single_2-0-graph"></div>');
        assert.deepEqual(signature(window, 'single'), ABSENT);
    });

    it('survives an empty document', () => {
        const { window } = page('');
        assert.deepEqual(signature(window, 'x'), ABSENT);
    });
});

describe('signatureAll()', () => {
    it('signs every settings key in order and reads #footer', () => {
        const { window } = page(
            `<table><tr id="b-tr"><td><input name="b"></td></tr></table><div id="footer">REDCap 17.3.37 <span> - DelphiModule v2.0</span>\n</div>`,
            { settings: { elements: { b: { type: 'single' }, a: { type: 'bar' } } } },
        );
        const all = signatureAll(window);
        assert.deepEqual(all.settingsKeys, ['b', 'a']);
        assert.deepEqual(Object.keys(all.fields), ['b', 'a']);
        assert.equal(all.fields.b.present, true);
        assert.deepEqual(all.fields.a, ABSENT);
        assert.equal(all.footerText, 'REDCap 17.3.37 - DelphiModule v2.0');
    });

    it('falls back to the last td of #south, then to an empty string', () => {
        const south = page('<table id="south"><tr><td>left</td><td>Powered by REDCap<span class="mx-1">-</span><span class="nowrap">DelphiModule v2.0</span></td></tr></table>');
        assert.equal(signatureAll(south.window).footerText, 'Powered by REDCap-DelphiModule v2.0');
        assert.equal(signatureAll(page('<div id="south"></div>').window).footerText, '');
        assert.equal(signatureAll(page('<p>no footer</p>').window).footerText, '');
    });

    it('returns empty fields when REDCapDelphi or its elements are missing', () => {
        const expected = { fields: {}, footerText: '', settingsKeys: [] };
        assert.deepEqual(signatureAll(page('').window), expected);
        assert.deepEqual(signatureAll(page('', { settings: {} }).window), expected);
        assert.deepEqual(signatureAll(page('', { settings: { elements: [] } }).window), expected);
    });

    it('produces plain JSON data', () => {
        const { window } = page('<input name="a">', { settings: { elements: { a: {} } } });
        const all = signatureAll(window);
        assert.deepStrictEqual(JSON.parse(JSON.stringify(all)), all);
    });
});

describe('normaliseColour()', () => {
    const cases = [
        [undefined, ''],
        [null, ''],
        ['', ''],
        ['   ', ''],
        ['#abc', 'rgb(170, 187, 204)'],
        ['#AABBCC', 'rgb(170, 187, 204)'],
        ['#FFC20A', HIGHLIGHT],
        ['  #0000ff ', BLUE],
        ['rgb(0, 0, 255)', BLUE],
        ['rgb(0,0,255)', BLUE],
        ['RGB( 0 , 0 , 255 )', BLUE],
        ['rgb(0 0 255)', BLUE],
        ['rgb(100%, 0%, 0%)', RED],
        ['rgba(0, 0, 255, 1)', BLUE],
        ['rgba(0, 0, 255, 0.5)', 'rgba(0, 0, 255, 0.5)'],
        ['rgb(0 0 255 / 50%)', 'rgba(0, 0, 255, 0.5)'],
        ['rgba(300, -5, 12.6, 2)', 'rgb(255, 0, 13)'],
        ['#0000ff80', 'rgba(0, 0, 255, 0.502)'],
        ['#00ff', BLUE],
        ['transparent', 'rgba(0, 0, 0, 0)'],
        ['Red', 'red'],
        ['#12', '#12'],
        ['rgb(1, 2)', 'rgb(1, 2)'],
    ];
    for (const [input, expected] of cases) {
        it(`${JSON.stringify(input)} -> ${JSON.stringify(expected)}`, () => {
            assert.equal(normaliseColour(input), expected);
        });
    }
});

/* ------------------------------------------------------------------------ */
/* Capture tooling that shares code with signature.js                        */
/* ------------------------------------------------------------------------ */

const CAPTURE_PATH = path.join(__dirname, '..', 'capture', 'capture-oracle.mjs');
const SNIPPET_PATH = path.join(__dirname, '..', 'capture', 'console-snippet.js');

/** The lines strictly between "// BEGIN <name>" and "// END <name>". */
function markedBlock(file, name) {
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    const begin = lines.findIndex((l) => l.startsWith(`// BEGIN ${name}`));
    const end = lines.findIndex((l) => l.startsWith(`// END ${name}`));
    assert.ok(begin !== -1 && end > begin, `markers for "${name}" in ${path.basename(file)}`);
    const block = lines.slice(begin + 1, end).join('\n');
    assert.ok(block.includes('function'), `"${name}" in ${path.basename(file)} has code between its markers`);
    return block;
}

/** Evaluate the shared helpers from capture-oracle.mjs inside a page, as Playwright and DevTools do. */
function loadHelpers(window) {
    return window.eval(`${markedBlock(CAPTURE_PATH, 'oracle record helpers')}
        ;({ extractFromRawHtml, moduleScriptsOf, moduleFolderOf, scrubDeep, buildOracleRecord, savedValuesOf })`);
}

const CSRF = 'csrf0123456789abcdef';
const SETTINGS_JSON = '{"elements":{"single":{"type":"single","groups":{"prevscore":"3","current_score":"5","highlight_only":false,"group":[{"name":"Patient &amp; Carers","score":"3","colour":"#00FF00"}]}}}}';

function rawRedcapPage({ action = '/redcap_v17.3.37/DataEntry/index.php?pid=1&amp;event_id=55&amp;page=default_display&amp;instance=1', extraFormHtml = '' } = {}) {
    return `<!DOCTYPE html><html><head>
        <link rel="stylesheet" href="/redcap_v17.3.37/Resources/css/style.css">
        <script src="/redcap_v17.3.37/Resources/webpack/js/bundle.js"></script>
        <script>var redcap_csrf_token = '${CSRF}';</script>
        </head><body><div id="center">
        <form action='${action}' enctype='multipart/form-data' target='_self' method='post' name='form' id='form'>
            <input type='hidden' name='redcap_csrf_token' value='${CSRF}'>${extraFormHtml}
            <table class='form_border' id='questiontable'><tbody>
                <tr id='single-tr' sq_id='single'><td class='labelrc col-12' colspan='2'>
                    <div data-kind="field-label"><div data-mlm-field="single" data-mlm-type="label">Single display</div></div><div class='space'></div>
                    <span data-kind='field-value'><input name='single' value='5' tabindex='-1' class='hiddenradio'><span class='choicehoriz'><input type='radio' name='single___radio' value='5' checked> <label class='mc'>5</label></span></span>
                    <script>doBranching();</script>
                </td></tr>
            </tbody></table>
        </form>
        <script src="http://localhost/modules/REDCap_DelphiModule_v2.0/scripts/echarts-5.5.6.min.js?1780000000"></script>
        <script src="http://localhost/modules/REDCap_DelphiModule_v2.0/scripts/REDCapDelphi_Class_v2.0.js?1780000001"></script>
        <script src="http://localhost/modules/REDCap_DelphiModule_v2.0/scripts/REDCapDelphi_jQuery_v2.0.js?1780000002"></script>
        <script>REDCapDelphi = ${SETTINGS_JSON};</script>
        <div id="footer">REDCap 17.3.37</div>
        </div></body></html>`;
}

describe('console-snippet.js stays in sync with its sources', () => {
    it('embeds the signature factory from tests/js/helpers/signature.js verbatim', () => {
        assert.equal(markedBlock(SNIPPET_PATH, 'signature factory'), markedBlock(SIGNATURE_PATH, 'signature factory'));
    });

    it('embeds the oracle record helpers from tests/capture/capture-oracle.mjs verbatim', () => {
        assert.equal(markedBlock(SNIPPET_PATH, 'oracle record helpers'), markedBlock(CAPTURE_PATH, 'oracle record helpers'));
    });
});

describe('oracle record helpers (capture-oracle.mjs, run in a page)', () => {
    it('extracts settings source, script-free form markup with blanked tokens, and module scripts', () => {
        const { window } = page('');
        const helpers = loadHelpers(window);
        const out = JSON.parse(window.JSON.stringify(helpers.extractFromRawHtml(rawRedcapPage())));
        assert.equal(out.settingsSource, SETTINGS_JSON);
        assert.equal(out.settingsScripts, 1);
        assert.match(out.formHtml, /^<form [^>]*id="form"/);
        assert.doesNotMatch(out.formHtml, /<script/i);
        assert.doesNotMatch(out.formHtml, new RegExp(CSRF));
        assert.match(out.formHtml, /name="redcap_csrf_token" value=""/);
        assert.match(out.formHtml, /name="single___radio"/);
        assert.deepEqual(out.secrets, [CSRF, CSRF]);

        const scripts = JSON.parse(window.JSON.stringify(helpers.moduleScriptsOf(out.scriptSrcs, 'http://localhost/redcap_v17.3.37/DataEntry/index.php')));
        assert.deepEqual(scripts, [
            '/modules/REDCap_DelphiModule_v2.0/scripts/echarts-5.5.6.min.js',
            '/modules/REDCap_DelphiModule_v2.0/scripts/REDCapDelphi_Class_v2.0.js',
            '/modules/REDCap_DelphiModule_v2.0/scripts/REDCapDelphi_jQuery_v2.0.js',
        ]);
        assert.equal(helpers.moduleFolderOf(scripts), 'REDCap_DelphiModule_v2.0');
        assert.equal(helpers.moduleFolderOf([]), null);
        // Another external module's script loaded first (seen on the local 17.x instances):
        // the folder must still be the one serving the Delphi scripts.
        const withOtherModule = ['/modules/Redcap_System_Audit_Module_v0.1/resources/js/footer-injector.js', ...scripts];
        assert.equal(helpers.moduleFolderOf(withOtherModule), 'REDCap_DelphiModule_v2.0');
        // Only another module present: no Delphi folder, fall back to the first module folder.
        assert.equal(helpers.moduleFolderOf([withOtherModule[0]]), 'Redcap_System_Audit_Module_v0.1');
    });

    it('returns nulls when the page has no settings and no form', () => {
        const { window } = page('');
        const out = loadHelpers(window).extractFromRawHtml('<html><body><p>Thank you for taking the survey.</p></body></html>');
        assert.equal(out.settingsSource, null);
        assert.equal(out.settingsScripts, 0);
        assert.equal(out.formHtml, null);
    });

    it('keeps API-endpoint module URLs (shibboleth) with their query', () => {
        const { window } = page('');
        const scripts = loadHelpers(window).moduleScriptsOf(
            ['/api/?type=module&prefix=REDCapDelphi&page=scripts%2Fx.js&NOAUTH', '/redcap_v17.3.37/Resources/js/base.js', '/x/node_modules/y/z.js'],
            'http://localhost/',
        );
        assert.deepEqual(Array.from(scripts), ['/api/?type=module&prefix=REDCapDelphi&page=scripts%2Fx.js&NOAUTH']);
    });

    it('scrubs survey hashes and secrets from every string, keeping keys and non-strings', () => {
        const { window } = page('');
        const scrubbed = loadHelpers(window).scrubDeep(
            { url: 'http://localhost/surveys/?s=AbC123xyZ9', html: "<form action='?s=AbC123xyZ9&amp;new'>", nested: [{ t: 'pw=Secret99! token=0123456789ABCDEF' }, 7, null, true], s: 'xy' },
            ['Secret99!', '0123456789ABCDEF', 'ab'],
        );
        assert.deepEqual(JSON.parse(window.JSON.stringify(scrubbed)), {
            url: 'http://localhost/surveys/?s=REDACTED',
            html: "<form action='?s=REDACTED&amp;new'>",
            nested: [{ t: 'pw=REDACTED token=REDACTED' }, 7, null, true],
            s: 'xy',
        });
    });

    it('builds the oracle file with a fixed key order', () => {
        const { window } = page('');
        const built = loadHelpers(window).buildOracleRecord({ errors: [], form: 'f', redcapVersion: '17.3.37' });
        assert.deepEqual(Object.keys(built), ['meta', 'settings', 'settingsSource', 'formHtml', 'moduleScripts', 'signatures', 'savedValues', 'errors', 'consoleWarnings']);
        assert.deepEqual(Object.keys(built.meta), [
            'redcapVersion', 'moduleVersion', 'moduleFolder', 'context', 'form', 'record', 'eventId',
            'uniqueEventName', 'url', 'capturedAt', 'browser', 'captureTool', 'captureNotes',
        ]);
    });

    it('savedValuesOf(): what REDCap will save for each Delphi field, read from its live hidden input', () => {
        const hidden = (name, value) => `<input name="${name}" value="${value}" tabindex="-1" class="hiddenradio">`
            + `<input type="radio" name="${name}___radio" value="3">`;
        const { window } = page(`<form id="form" name="form">${hidden('single', '')}${hidden('bar_1', '4')}${hidden('twice', '')}${hidden('twice', '')}</form>`, {
            settings: { elements: { single: {}, bar_1: {}, twice: {}, missing: {} } },
        });
        // The module pre-selects by setting the input's value property; the attribute keeps what REDCap printed.
        window.document.getElementsByName('single')[0].value = '3';
        const out = JSON.parse(window.JSON.stringify(loadHelpers(window).savedValuesOf()));
        assert.deepStrictEqual(out, { single: '3', bar_1: '4', twice: null, missing: null });
    });

    it('savedValuesOf(): null when the page has no Delphi settings', () => {
        const { window } = page('<form id="form"></form>');
        assert.equal(loadHelpers(window).savedValuesOf(), null);
    });
});

describe('console-snippet.js end to end (jsdom stands in for DevTools)', () => {
    async function runSnippet(url, html, { prompts = [], globals = {} } = {}) {
        const dom = new JSDOM(html, { url, runScripts: 'outside-only' });
        const { window } = dom;
        window.REDCapDelphi = window.JSON.parse(SETTINGS_JSON);
        Object.assign(window, globals);
        let blob = null;
        window.fetch = async () => ({ ok: true, status: 200, text: async () => html });
        window.prompt = () => prompts.shift();
        window.URL.createObjectURL = (b) => {
            blob = b;
            return 'blob:oracle';
        };
        window.URL.revokeObjectURL = () => {};
        window.HTMLAnchorElement.prototype.click = function () {
            this.dataset.clicked = this.download;
        };
        window.console.log = () => {};
        await window.eval(fs.readFileSync(SNIPPET_PATH, 'utf8'));
        assert.ok(blob, 'the snippet created a download');
        const text = await blob.text();
        window.close();
        return text;
    }

    it('captures a data entry page in the capture script format', async () => {
        const text = await runSnippet(
            'http://localhost/redcap_v17.3.37/DataEntry/index.php?pid=1&id=1&event_id=55&page=default_display',
            rawRedcapPage(),
        );
        assert.doesNotMatch(text, new RegExp(CSRF));
        const oracle = JSON.parse(text);
        assert.deepEqual(oracle.meta.redcapVersion, '17.3.37');
        assert.equal(oracle.meta.moduleVersion, '2.0');
        assert.equal(oracle.meta.moduleFolder, 'REDCap_DelphiModule_v2.0');
        assert.equal(oracle.meta.context, 'data-entry');
        assert.equal(oracle.meta.form, 'default_display');
        assert.equal(oracle.meta.record, '1');
        assert.equal(oracle.meta.eventId, 55);
        assert.equal(oracle.meta.captureTool, 'tests/capture/console-snippet.js');
        assert.equal(oracle.settingsSource, SETTINGS_JSON);
        assert.deepEqual(oracle.settings, JSON.parse(SETTINGS_JSON));
        assert.equal(oracle.moduleScripts.length, 3);
        assert.deepEqual(oracle.signatures.settingsKeys, ['single']);
        assert.equal(oracle.signatures.fields.single.checked, '5');
        assert.deepStrictEqual(oracle.savedValues, { single: '5' });
        assert.equal(oracle.signatures.footerText, 'REDCap 17.3.37');
        assert.equal(oracle.errors, null);
    });

    it('captures a survey page with the survey hash and response hash redacted', async () => {
        const hash = 'Qw3rTy9XyZ';
        const responseHash = 'resp-hash-0123456789';
        const text = await runSnippet(
            `http://localhost/surveys/?s=${hash}`,
            rawRedcapPage({
                action: `/surveys/?s=${hash}`,
                extraFormHtml: `<input type='hidden' name='record_id' value='3'><input type='hidden' name='__response_hash__' value='${responseHash}'>`,
            }),
            { prompts: ['default_display'], globals: { event_id: 56, table_pk: 'record_id' } },
        );
        assert.doesNotMatch(text, new RegExp(`${hash}|${responseHash}|${CSRF}`));
        const oracle = JSON.parse(text);
        assert.equal(oracle.meta.context, 'survey');
        assert.equal(oracle.meta.form, 'default_display');
        assert.equal(oracle.meta.record, '3');
        assert.equal(oracle.meta.eventId, 56);
        assert.equal(oracle.meta.url, 'http://localhost/surveys/?s=REDACTED');
        assert.match(oracle.formHtml, /action="\/surveys\/\?s=REDACTED"/);
        assert.match(oracle.formHtml, /name="__response_hash__" value=""/);
    });
});

describe('signature.js as a browser script', () => {
    it('sets window.REDCapDelphiSignature when evaluated in a page, with the same results', () => {
        const { window } = page(`<input name="a" value=""><span class="choicehoriz" style="background-color:#FFC20A"><input type="radio" name="a___radio" value="9" checked></span>`,
            { settings: { elements: { a: {} } } });
        window.eval(fs.readFileSync(SIGNATURE_PATH, 'utf8'));
        const api = window.REDCapDelphiSignature;
        assert.equal(typeof api.signature, 'function');
        assert.equal(typeof api.signatureAll, 'function');
        assert.equal(typeof api.normaliseColour, 'function');
        const inPage = JSON.parse(window.JSON.stringify(api.signatureAll(window)));
        assert.deepEqual(inPage, signatureAll(window));
        assert.deepEqual(inPage.fields.a.highlighted, ['9']);
    });

    it('does not create a global when required from Node', () => {
        assert.equal(globalThis.REDCapDelphiSignature, undefined);
    });
});
