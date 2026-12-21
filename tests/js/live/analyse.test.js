'use strict';

// Unit tests for analyseDelphiDom() (tests/capture/live/analyse.js), the DOM check the
// live security check runs in Chrome and in the jsdom replay. Small synthetic REDCap
// pages, some drawn by the real module scripts (scripts/), some built by hand to hold
// exactly the markup a vulnerable version would leave behind.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createEnv } = require('../helpers/dom');
const { radioField, page, element } = require('../characterization/fixtures');
const { analyseDelphiDom } = require('../../capture/live/analyse');

const URL = 'http://localhost/redcap_v17.3.37/DataEntry/index.php?pid=99&id=1&event_id=1&page=round_2';
const PAYLOAD = "<img src=x onerror=alert('XSS-label')>";
const PAYLOAD_AS_HTML_TEXT = '&lt;img src=x onerror=alert(\'XSS-label\')&gt;';
const GROUPS = [{ name: 'Patients', score: '1', colour: '#FF0000' }, { name: 'Clinicians', score: '2', colour: '#0000FF' }];

/** A page drawn by the real module scripts (Class + start-up), settled past the 500 ms highlight delay. */
async function drawn(t, rows, elements) {
    const env = createEnv(page(rows), { url: URL, settings: { elements } });
    t.after(() => env.close());
    await env.ready();
    await env.clock.tickAsync(1200);
    return env;
}

/** A static page (no module scripts), optionally with settings. */
function staticPage(t, rows, elements) {
    const env = createEnv(page(rows), { url: URL, withModule: false, settings: elements === undefined ? undefined : { elements } });
    t.after(() => env.close());
    return env;
}

/**
 * A radio field whose value input is followed by a results table (a sibling inside the
 * field-value span, where the module puts it), as the v2.0 sink leaves it.
 */
function fieldWithTable(field, tableInnerHtml) {
    const html = radioField(field, { codes: ['1', '2'], labels: ['A', 'B'] });
    const anchor = '</span></span><div data-kind="reset-link"';
    assert.ok(html.includes(anchor), 'fixture: radioField() markup changed');
    return html.replace(anchor, `</span><table class="nogreen"><tbody>${tableInnerHtml}</tbody></table></span><div data-kind="reset-link"`);
}

describe('live check: analyseDelphiDom()', () => {
    it('describes a rendered single display: label texts, table cells, no img[onerror]', async (t) => {
        const env = await drawn(t, [radioField('f', { codes: ['1', '2'], labels: ['Option A', PAYLOAD_AS_HTML_TEXT] })],
            { f: element('single', GROUPS) });
        const out = analyseDelphiDom({ win: env.window });

        assert.deepEqual(out.settingsKeys, ['f']);
        const f = out.fields.f;
        assert.equal(f.present, true);
        assert.equal(f.type, 'single');
        assert.equal(f.rendered, true);
        assert.deepEqual(f.choiceLabels.map((c) => [c.value, c.text, c.img, c.imgOnerror.length]), [['1', 'Option A', 0, 0], ['2', PAYLOAD, 0, 0]]);
        assert.ok(f.resultsTable, 'a results table');
        assert.deepEqual(f.resultsTable.imgOnerror, []);
        assert.deepEqual(f.resultsTable.img, []);
        const cells = f.resultsTable.rows.flat();
        assert.ok(cells.includes(PAYLOAD), `the payload is shown as text in a cell: ${JSON.stringify(cells)}`);
        assert.ok(cells.includes('Patients') && cells.includes('Clinicians'), 'group names in the table');
        assert.deepEqual(out.imgOnerror, { inResults: [], elsewhere: [] });
    });

    it('flags an <img onerror> inside a field\'s results table, and attributes it to the field', (t) => {
        const env = staticPage(t, [fieldWithTable('f', '<tr><td></td><td>A</td><td><img src="x" onerror="alert(1)"></td></tr>')],
            { f: element('single', GROUPS) });
        const out = analyseDelphiDom({ win: env.window });
        const f = out.fields.f;
        assert.equal(f.rendered, true);
        assert.equal(f.resultsTable.imgOnerror.length, 1);
        assert.match(f.resultsTable.imgOnerror[0], /^<img [^>]*onerror="alert\(1\)"/);
        assert.equal(f.resultsTable.img.length, 1);
        assert.deepEqual(out.imgOnerror.inResults.map((x) => x.field), ['f']);
        assert.deepEqual(out.imgOnerror.elsewhere, []);
    });

    it('reports an <img onerror> outside the module tables (e.g. in a choice label) separately', (t) => {
        const env = staticPage(t, [radioField('f', { codes: ['1', '2'], labels: ['A', '<img src="x" onerror="alert(2)">'] })],
            { f: element('single', GROUPS) });
        const out = analyseDelphiDom({ win: env.window });
        const f = out.fields.f;
        assert.equal(f.rendered, false, 'no module output on a static page');
        assert.equal(f.resultsTable, null);
        assert.equal(f.choiceLabels[1].img, 1);
        assert.equal(f.choiceLabels[1].imgOnerror.length, 1);
        assert.deepEqual(out.imgOnerror.inResults, []);
        assert.deepEqual(out.imgOnerror.elsewhere.map((x) => x.field), ['f']);
    });

    it('a REDCap-neutralised <img> (handler renamed) in a table is listed under img, not imgOnerror', (t) => {
        const env = staticPage(t, [fieldWithTable('f', '<tr><td><img src="x" removed="alert(1)"></td></tr>')], { f: element('single', GROUPS) });
        const f = analyseDelphiDom({ win: env.window }).fields.f;
        assert.equal(f.resultsTable.img.length, 1);
        assert.deepEqual(f.resultsTable.imgOnerror, []);
    });

    it('reads the bar chart titles through ECharts', async (t) => {
        const env = await drawn(t, [radioField('b', { codes: ['1', '2', '3'] })], {
            b: element('bar', [{ name: 'Patient & Carers', score: '3,5,2', colour: '#FF8800' }, { name: 'Clinicians', score: '1,4,6', colour: '#0000FF' }]),
        });
        const b = analyseDelphiDom({ win: env.window }).fields.b;
        assert.equal(b.rendered, true);
        assert.equal(b.resultsTable, null);
        assert.deepEqual(b.charts.map((c) => [c.hasInstance, c.title]).sort(), [[true, 'Clinicians'], [true, 'Patient & Carers']]);
    });

    it('a configured field that is not on the page is present: false, rendered: false', (t) => {
        const env = staticPage(t, [radioField('f')], { f: element('single', GROUPS), r3_choice: element('single', GROUPS) });
        const out = analyseDelphiDom({ win: env.window });
        assert.deepEqual(out.settingsKeys, ['f', 'r3_choice']);
        assert.equal(out.fields.r3_choice.present, false);
        assert.equal(out.fields.r3_choice.rendered, false);
        assert.deepEqual(out.fields.r3_choice.choiceLabels, []);
    });

    it('analyses the fields asked for, even without settings', (t) => {
        const env = staticPage(t, [radioField('f'), radioField('g')]);
        const out = analyseDelphiDom({ win: env.window, fields: ['g'] });
        assert.deepEqual(out.settingsKeys, []);
        assert.deepEqual(Object.keys(out.fields), ['g']);
        assert.equal(out.fields.g.type, null);
        assert.equal(out.fields.g.present, true);
    });

    it('returns plain JSON data', async (t) => {
        const env = await drawn(t, [radioField('f')], { f: element('single', GROUPS) });
        const out = analyseDelphiDom({ win: env.window });
        assert.deepStrictEqual(JSON.parse(JSON.stringify(out)), out);
    });
});
