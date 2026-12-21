/**
 * signature.js: a durable, implementation-agnostic description of what the
 * REDCap Delphi module rendered on a page (dev-only, never shipped).
 *
 * The SAME function runs in three places, so expected values captured from live
 * REDCap can be compared with what the module draws in jsdom:
 *   - Node (CommonJS):  const { signature, signatureAll } = require('./signature');
 *                       signature(jsdomWindow, 'single');
 *   - a browser page:   injected as a classic script (Playwright addScriptTag), it
 *                       sets window.REDCapDelphiSignature = { signature, ... }
 *   - DevTools:         tests/capture/console-snippet.js embeds a verbatim copy of
 *                       the factory between the BEGIN/END marker lines below; a
 *                       test in tests/js/signature.test.js fails if they differ.
 *
 * Rules that keep it portable:
 *   - ES2017 syntax (plus ES2019 optional catch binding, which ESLint 9 needs for
 *     an unused catch parameter), no dependencies, plain DOM APIs only (no
 *     jQuery), so jsdom and Chrome give identical answers.
 *   - Every result is plain JSON data (strings, booleans, null, arrays, objects)
 *     built in this file's realm. DOM collections and foreign arrays go through
 *     Array.from() (never foreignArray.map(), which would build the result in the
 *     page's realm). If this file is evaluated INSIDE a jsdom window instead of
 *     required from Node, JSON round-trip the result before deepStrictEqual.
 *   - Every part tolerates missing elements: absent things are null, [], '' or
 *     false, never an exception.
 *
 * signature(win, field) returns, in this key order:
 *
 *   present          true if the page has the field's value input
 *                    (input[name="<field>"]) or any of its radios
 *                    (input[name="<field>___radio"]).
 *   checked          value of the first checked <field>___radio, else null.
 *   highlighted      values of the <field>___radio inputs whose PARENT element has
 *                    an inline background-color equal to #FFC20A (what
 *                    delphi_highlight_td() sets for the previous-round score), in
 *                    document order.
 *   yourRating       true if an element in the field's scope (see below) has the
 *                    exact text "Your rating" (the cell, span or relabelled field
 *                    label the module adds).
 *   labelText        the field's question text as displayed: the text of the row
 *                    the module moved the label into (single-matrix types insert an
 *                    id-less <tr class="labelmatrix"> directly above the field row;
 *                    REDCap's own rows always have an id), else the text of the
 *                    field label element [data-mlm-field="<field>"][data-mlm-type="label"],
 *                    else null.
 *   table            single types: the rows of the first table.nogreen among the
 *                    following siblings of the field's value input, as
 *                    [[{text, bg}]] per row and cell (row.cells, so every cell);
 *                    [] if there is no such table.
 *   groupRows        single-matrix types: only when the first radio sits in a REDCap
 *                    matrix cell (td.choicematrix), every <tr> before that radio's
 *                    row in the same table/section (REDCap renders the radio row on
 *                    its own, so these are the rows the module inserted), in
 *                    document order, as {label, colouredIdx[], colours[]}:
 *                    label = text of the first cell; colouredIdx = 0-based index,
 *                    among the cells AFTER the label cell, of each cell with an inline
 *                    background colour; colours = those colours. [] otherwise.
 *   charts           every element whose id starts with "<field>-" and ends with
 *                    "-graph" (REDCap field names contain no "-"), in document
 *                    order, read through win.echarts.getInstanceByDom(el).getOption():
 *                    {title: title[0].text or null, xAxis: xAxis[0].data as strings,
 *                     data: series[0].data as strings ({value} unwrapped),
 *                     colour: normalised color[0] or ''}.
 *                    An element without an ECharts instance gives
 *                    {title: null, xAxis: [], data: [], colour: ''}.
 *   introText        true if the scope's text contains
 *                    "You previously rated this topic".
 *   instructionText  true if the scope's text contains
 *                    "Please now consider your previous rating".
 *
 * Field scope / container. A field's "container" is the REDCap question row that
 * holds an element: the closest ancestor <tr> whose id ends in "-tr" (for a field
 * embedded in a descriptive field this is the HOST field's row), else the closest
 * <tr>, else the closest <td>, else the parent element. The scope is the container
 * of the value input plus, when different, the container of the first radio:
 * REDCap's field embedding for matrix fields moves (clones) the radios into the
 * host row but leaves the value input in the original, hidden row, so both are
 * needed to see everything the module drew for the field.
 *
 * Text is textContent with every whitespace run (including &nbsp;) collapsed to one
 * space and trimmed. Colours go through normaliseColour().
 *
 * signatureAll(win) returns {fields, footerText, settingsKeys}:
 *   settingsKeys  Object.keys(win.REDCapDelphi.elements) in order ([] if missing)
 *   fields        {[field]: signature(win, field)} for each of settingsKeys
 *   footerText    text of #footer, else of the last <td> inside #south, else ''
 *                 (where addModuleVersion() appends the module version).
 *
 * normaliseColour(value) returns:
 *   ''                    for null, undefined or an empty/blank string
 *   'rgb(r, g, b)'        for #rgb, #rrggbb, rgb(...), rgba(... , 1), and #rgba /
 *                         #rrggbbaa with full alpha (channels may be % values)
 *   'rgba(r, g, b, a)'    when alpha < 1 (a rounded to 3 decimals);
 *                         'transparent' gives 'rgba(0, 0, 0, 0)'
 *   the lower-cased, trimmed input otherwise (e.g. named colours such as 'red',
 *   which browsers and jsdom both keep as written in inline styles).
 */
(function (root, factory) {
    'use strict';
    var api = factory();
    if (typeof module === 'object' && module && module.exports) {
        module.exports = api;
    }
    if (root && typeof root === 'object' && root.document) {
        root.REDCapDelphiSignature = api;
    }
}(typeof window !== 'undefined' ? window : this,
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
));
