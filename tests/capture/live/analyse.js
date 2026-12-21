'use strict';
/* global window -- analyseDelphiDom() also runs inside a real page (Playwright page.evaluate) */

/**
 * analyseDelphiDom({ win?, fields? }): what the REDCap Delphi module drew on a page, for
 * the live security check (dev-only). The same function runs in Chrome
 * (page.evaluate(analyseDelphiDom, { fields })) and in the jsdom replay
 * (analyseDelphiDom({ win: env.window })), so it must stay self-contained: Playwright
 * serialises its source, so it may use nothing outside its own body.
 *
 * Returns plain JSON:
 *   settingsKeys   Object.keys(REDCapDelphi.elements), [] without settings
 *   fields         { [field]: {
 *                    present       the page has input[name="<field>"]
 *                    type          the display type from the settings, or null
 *                    choiceLabels  per radio: { value, text, html, img, imgOnerror[] }
 *                                  (the <label> of each <field>___radio, as displayed)
 *                    resultsTable  the first table.nogreen among the following siblings
 *                                  of the field's value input (where delphi_display_results()
 *                                  draws), as { rows: [[cell text]], img[], imgOnerror[] }
 *                                  (outerHTML of every <img> / <img onerror> in it), or null
 *                    charts        every element whose id starts with "<field>-" and ends
 *                                  with "-graph": { id, hasInstance, title } (title from
 *                                  echarts.getInstanceByDom(el).getOption())
 *                    rendered      resultsTable !== null or a chart has an ECharts instance
 *                  } }  for each of `fields` (default: settingsKeys)
 *   imgOnerror     every <img onerror> on the page: { inResults: [{ field, html }] }
 *                  inside a table.nogreen (field = the field that table belongs to, or
 *                  null), { elsewhere: [{ field, html }] } anywhere else (field = the
 *                  sq_id of the closest REDCap question row, or null)
 * Text is textContent with whitespace runs collapsed to one space and trimmed.
 */
function analyseDelphiDom(opts) {
    const options = opts || {};
    const win = options.win || window;
    const doc = win.document;

    function norm(value) {
        return value === null || value === undefined ? '' : String(value).replace(/\s+/g, ' ').trim();
    }

    function outer(list) {
        return Array.from(list, (el) => String(el.outerHTML));
    }

    function valueInput(field) {
        return Array.from(doc.getElementsByName(field)).find((el) => el.tagName === 'INPUT') || null;
    }

    function resultsTableElement(field) {
        const input = valueInput(field);
        for (let n = input ? input.nextElementSibling : null; n; n = n.nextElementSibling) {
            if (n.tagName === 'TABLE' && n.classList.contains('nogreen')) {
                return n;
            }
        }
        return null;
    }

    function labelFor(radio) {
        if (radio.id) {
            const byFor = Array.from(doc.getElementsByTagName('label')).find((l) => l.getAttribute('for') === radio.id);
            if (byFor) {
                return byFor;
            }
        }
        return radio.parentElement ? radio.parentElement.querySelector('.mc') : null;
    }

    function chartTitle(el) {
        const echarts = win.echarts;
        const instance = echarts && typeof echarts.getInstanceByDom === 'function' ? echarts.getInstanceByDom(el) : undefined;
        if (!instance) {
            return { hasInstance: false, title: null };
        }
        let option;
        try {
            option = instance.getOption();
        } catch {
            option = null;
        }
        const titles = option && option.title ? option.title : null;
        const first = Array.isArray(titles) ? titles[0] : titles;
        return { hasInstance: true, title: first && first.text !== undefined && first.text !== null ? String(first.text) : null };
    }

    const elements = win.REDCapDelphi && win.REDCapDelphi.elements ? win.REDCapDelphi.elements : null;
    const settingsKeys = elements ? Object.keys(elements) : [];
    const fields = Array.isArray(options.fields) && options.fields.length ? options.fields.map(String) : settingsKeys.slice();

    const out = { settingsKeys: settingsKeys.slice(), fields: {}, imgOnerror: { inResults: [], elsewhere: [] } };
    const tableOwner = new Map();

    for (const field of fields) {
        const table = resultsTableElement(field);
        if (table) {
            tableOwner.set(table, field);
        }
        const radios = Array.from(doc.getElementsByName(`${field}___radio`));
        const choiceLabels = radios.map((radio) => {
            const label = labelFor(radio);
            return {
                value: String(radio.value),
                text: label ? norm(label.textContent) : null,
                html: label ? String(label.innerHTML) : null,
                img: label ? label.querySelectorAll('img').length : 0,
                imgOnerror: label ? outer(label.querySelectorAll('img[onerror]')) : [],
            };
        });
        const charts = Array.from(doc.querySelectorAll('[id]'))
            .filter((el) => el.id.indexOf(`${field}-`) === 0 && /-graph$/.test(el.id))
            .map((el) => Object.assign({ id: String(el.id) }, chartTitle(el)));
        const resultsTable = table ? {
            rows: Array.from(table.rows, (row) => Array.from(row.cells, (cell) => norm(cell.textContent))),
            img: outer(table.querySelectorAll('img')),
            imgOnerror: outer(table.querySelectorAll('img[onerror]')),
        } : null;
        out.fields[field] = {
            present: valueInput(field) !== null,
            type: elements && elements[field] && elements[field].type !== undefined ? String(elements[field].type) : null,
            choiceLabels,
            resultsTable,
            charts,
            rendered: resultsTable !== null || charts.some((c) => c.hasInstance),
        };
    }

    for (const img of Array.from(doc.querySelectorAll('img[onerror]'))) {
        const table = img.closest('table.nogreen');
        if (table) {
            out.imgOnerror.inResults.push({ field: tableOwner.has(table) ? tableOwner.get(table) : null, html: String(img.outerHTML) });
        } else {
            const row = img.closest('tr[sq_id]');
            out.imgOnerror.elsewhere.push({ field: row ? String(row.getAttribute('sq_id')) : null, html: String(img.outerHTML) });
        }
    }
    return out;
}

module.exports = { analyseDelphiDom };
