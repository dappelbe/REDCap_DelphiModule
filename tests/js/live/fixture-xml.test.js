'use strict';

// Checks tests/fixtures/security-test-project.REDCap.xml, the REDCap project the live
// security check (tests/capture/live-security-check.mjs) runs against.
//
// The risk in this file is the encoding layers: REDCap stores a string (a choice label
// may itself contain "&lt;"), and the XML escapes it once more. These tests parse the
// file with a real XML parser (jsdom's, in XML mode) and compare every decoded string
// with the value REDCap must store, computed here from first principles. They also
// check the things REDCap's XML import (Classes/ODM.php parseOdm()) and the module's
// annotation parser are sensitive to.

const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');
const FIXTURE = path.join(REPO_ROOT, 'tests', 'fixtures', 'security-test-project.REDCap.xml');
// Imports on REDCap 17.0.8 and 17.3.37 (the oracle projects): its survey attributes and
// project settings are known to be accepted there.
const EXAMPLE = path.join(REPO_ROOT, 'ExampleDelphiProject_v2.0_02Jun2026.REDCap.xml');

/* ------------------------------------------------------------------------ */
/* Intended stored values                                                    */
/* ------------------------------------------------------------------------ */

/** PHP htmlspecialchars($s, ENT_QUOTES). */
function htmlspecialchars(s) {
    return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' })[c]);
}

function encodeTimes(s, n) {
    let out = s;
    for (let i = 0; i < n; i++) {
        out = htmlspecialchars(out);
    }
    return out;
}

const DEEP = encodeTimes('<img src=x onerror=alert("XSS-deep")>', 7);
// Printed by: php -r '$s="<img src=x onerror=alert(\"XSS-deep\")>"; for($i=0;$i<7;$i++) $s=htmlspecialchars($s, ENT_QUOTES); echo $s;'
const DEEP_FROM_PHP = '&amp;amp;amp;amp;amp;amp;lt;img src=x onerror=alert(&amp;amp;amp;amp;amp;amp;quot;XSS-deep&amp;amp;amp;amp;amp;amp;quot;)&amp;amp;amp;amp;amp;amp;gt;';
const PIPING_PAYLOAD = "<img src=x onerror=alert('XSS-piping')>";
const LABEL_PAYLOAD = "&lt;img src=x onerror=alert('XSS-label')&gt;";

const delphi = (value) => `@DELPHI=${JSON.stringify(value)}`;
const TWO_GROUPS = [{ name: 'Patients', score: '1', colour: '#FF0000' }, { name: 'Clinicians', score: '2', colour: '#0000FF' }];
const SINGLE = delphi({ type: 'single', groups: TWO_GROUPS });

const FORMS = {
    round_1: { name: 'Round 1', fields: ['record_id', 'r1_suggestion', 'r1_deep', 'round_1_complete'] },
    round_2: { name: 'Round 2', fields: ['r2_choice', 'r2_label_test', 'r2_deep_label', 'r2_deep_piping', 'r2_amp', 'r2_amp_single', 'r2_save', 'round_2_complete'] },
    round_3: { name: 'Round 3', fields: ['r3_choice', 'round_3_complete'] },
};

const TEXT_FIELDS = ['record_id', 'r1_suggestion', 'r1_deep'];

/** Every radio field with an @DELPHI annotation: [code, stored label] pairs and the stored annotation. */
const RADIOS = {
    r2_choice: {
        choices: [['1', 'Quality of life'], ['2', 'Pain'], ['3', 'Your suggestion: [r1_suggestion]']],
        annotation: SINGLE,
    },
    r2_label_test: {
        choices: [['1', 'Option A'], ['2', LABEL_PAYLOAD]],
        annotation: SINGLE,
    },
    r2_deep_label: {
        choices: [['1', 'Option A'], ['2', DEEP]],
        annotation: SINGLE,
    },
    r2_deep_piping: {
        choices: [['1', 'Quality of life'], ['2', 'Pain'], ['3', 'Your suggestion: [r1_deep]']],
        annotation: SINGLE,
    },
    r2_amp: {
        choices: [['1', 'Low'], ['2', 'Medium'], ['3', 'High']],
        annotation: delphi({ type: 'bar', groups: [{ name: 'Patient & Carers', score: '3,5,2', colour: '#FF8800' }, { name: 'Clinicians', score: '1,4,6', colour: '#0000FF' }] }),
    },
    r2_amp_single: {
        choices: [['1', '1'], ['2', '2'], ['3', '3']],
        annotation: delphi({ type: 'single', groups: [{ name: 'Patient & Carers', score: '1', colour: '#FF8800' }, { name: 'Clinicians', score: '3', colour: '#0000FF' }] }),
    },
    r2_save: {
        choices: [['1', '1'], ['2', '2'], ['3', '3'], ['4', '4'], ['5', '5']],
        annotation: delphi({ type: 'single', groups: [{ name: 'Patients', score: '2', colour: '#FF0000' }, { name: 'Clinicians', score: '4', colour: '#0000FF' }] }),
    },
    r3_choice: {
        choices: [['1', 'Yes'], ['2', 'No']],
        annotation: delphi({ type: 'single', groups: [{ name: 'ROUND-3-RESULTS', score: '1', colour: '#00FF00' }] }),
    },
};

const RECORDS = {
    1: { record_id: '1', r1_suggestion: PIPING_PAYLOAD, r1_deep: DEEP, round_1_complete: '2' },
    2: { record_id: '2', r1_suggestion: 'Fewer side effects', round_1_complete: '2' },
};

/* ------------------------------------------------------------------------ */
/* XML helpers                                                               */
/* ------------------------------------------------------------------------ */

/** Parse as XML (not HTML): jsdom's XML mode throws on anything that is not well-formed. */
function parseXml(text) {
    return new JSDOM(text, { contentType: 'application/xml' }).window.document;
}

function byTag(root, tag) {
    return Array.from(root.getElementsByTagName(tag));
}

function oneByTag(root, tag) {
    const found = byTag(root, tag);
    assert.equal(found.length, 1, `expected exactly one <${tag}>, found ${found.length}`);
    return found[0];
}

function byAttr(root, tag, attr, value) {
    const found = byTag(root, tag).filter((el) => el.getAttribute(attr) === value);
    assert.equal(found.length, 1, `expected exactly one <${tag} ${attr}="${value}">, found ${found.length}`);
    return found[0];
}

function childElements(el, tag) {
    return Array.from(el.children).filter((c) => c.tagName === tag);
}

/* ------------------------------------------------------------------------ */
/* Tests                                                                     */
/* ------------------------------------------------------------------------ */

describe('security test project XML (tests/fixtures/security-test-project.REDCap.xml)', () => {
    let text;
    let doc;
    let example;

    before(() => {
        text = fs.readFileSync(FIXTURE, 'utf8');
        doc = parseXml(text);
        example = parseXml(fs.readFileSync(EXAMPLE, 'utf8'));
    });

    it('the deep payload is the 7x htmlspecialchars() encoding, as PHP prints it', () => {
        assert.equal(DEEP, DEEP_FROM_PHP);
        assert.equal(DEEP.length, 149);
    });

    it('is a well-formed UTF-8 ODM document that ends with </ODM> (REDCap checks this)', () => {
        assert.match(text, /^<\?xml version="1\.0" encoding="UTF-8" \?>\n<ODM /);
        assert.ok(text.trim().endsWith('</ODM>'));
        assert.equal(doc.documentElement.tagName, 'ODM');
        assert.equal(byTag(doc, 'parsererror').length, 0);
    });

    it('no tab or line break inside any value (REDCap strips every tab from the file before parsing)', () => {
        assert.ok(!text.includes('\r'), 'carriage return found');
        for (const el of byTag(doc, '*')) {
            for (const attr of Array.from(el.attributes)) {
                assert.ok(!/[\t\r\n]/.test(attr.value), `${el.tagName} ${attr.name}=${JSON.stringify(attr.value)}`);
            }
            if (el.children.length === 0) {
                assert.ok(!/[\t\r\n]/.test(el.textContent), `${el.tagName} text ${JSON.stringify(el.textContent)}`);
            }
        }
    });

    it('project: title, Practice purpose, surveys enabled, classic (no events)', () => {
        assert.equal(oneByTag(doc, 'StudyName').textContent, 'Delphi security test');
        assert.equal(oneByTag(doc, 'redcap:Purpose').textContent, '0', 'Practice / Just for fun is purpose 0 (RedCapDB::PURPOSE_PRACTICE)');
        assert.equal(oneByTag(doc, 'redcap:SurveysEnabled').textContent, '1');
        assert.equal(byTag(doc, 'Protocol').length, 0, 'a classic project has no Protocol');
        assert.equal(byTag(doc, 'StudyEventDef').length, 0);
        assert.equal(byTag(doc, 'StudyEventData').length, 0);
        assert.equal(oneByTag(doc, 'MetaDataVersion').getAttribute('redcap:RecordIdField'), 'record_id');
    });

    it('uses only project settings tags that the example project also uses', () => {
        const tags = (d) => Array.from(oneByTag(d, 'GlobalVariables').children, (c) => c.tagName);
        const known = new Set(tags(example));
        assert.deepEqual(tags(doc).filter((t) => !known.has(t)), []);
    });

    it('forms in order, each with its fields in order (ItemGroupRef -> ItemGroupDef -> ItemRef)', () => {
        const formDefs = byTag(doc, 'FormDef');
        assert.deepEqual(formDefs.map((f) => f.getAttribute('redcap:FormName')), Object.keys(FORMS));
        for (const formDef of formDefs) {
            const form = formDef.getAttribute('redcap:FormName');
            assert.equal(formDef.getAttribute('OID'), `Form.${form}`);
            assert.equal(formDef.getAttribute('Name'), FORMS[form].name);
            const fields = [];
            for (const ref of childElements(formDef, 'ItemGroupRef')) {
                const group = byAttr(doc, 'ItemGroupDef', 'OID', ref.getAttribute('ItemGroupOID'));
                for (const itemRef of childElements(group, 'ItemRef')) {
                    assert.equal(itemRef.getAttribute('redcap:Variable'), itemRef.getAttribute('ItemOID'));
                    fields.push(itemRef.getAttribute('ItemOID'));
                }
            }
            assert.deepEqual(fields, FORMS[form].fields, `fields of ${form}`);
        }
    });

    it('text fields', () => {
        for (const name of TEXT_FIELDS) {
            const def = byAttr(doc, 'ItemDef', 'OID', name);
            assert.equal(def.getAttribute('redcap:FieldType'), 'text', name);
            assert.equal(def.getAttribute('redcap:FieldAnnotation'), null, name);
            assert.equal(childElements(def, 'CodeListRef').length, 0, name);
        }
    });

    for (const [name, spec] of Object.entries(RADIOS)) {
        it(`${name}: radio, alignment RH, annotation and choice labels exactly as REDCap must store them`, () => {
            const def = byAttr(doc, 'ItemDef', 'OID', name);
            assert.equal(def.getAttribute('redcap:Variable'), name);
            assert.equal(def.getAttribute('redcap:FieldType'), 'radio');
            assert.equal(def.getAttribute('redcap:CustomAlignment'), 'RH');
            assert.equal(def.getAttribute('redcap:MatrixGroupName'), null);

            const annotation = def.getAttribute('redcap:FieldAnnotation');
            assert.equal(annotation, spec.annotation);
            // The module reads the JSON after "@DELPHI=" up to the next "@", then json_decode()s it.
            assert.equal(annotation.split('@').length, 2, 'exactly one "@" in the annotation');
            assert.deepEqual(JSON.parse(annotation.slice('@DELPHI='.length)), JSON.parse(spec.annotation.slice('@DELPHI='.length)));

            const codeListOid = oneByTag(def, 'CodeListRef').getAttribute('CodeListOID');
            assert.equal(codeListOid, `${name}.choices`);
            const codeList = byAttr(doc, 'CodeList', 'OID', codeListOid);
            assert.equal(codeList.getAttribute('redcap:Variable'), name);
            // A FormattedTranslatedText would replace the TranslatedText label on import.
            assert.equal(byTag(codeList, 'redcap:FormattedTranslatedText').length, 0);
            const choices = childElements(codeList, 'CodeListItem').map((item) => [
                item.getAttribute('CodedValue'),
                oneByTag(item, 'TranslatedText').textContent,
            ]);
            assert.deepEqual(choices, spec.choices);
            for (const [, label] of choices) {
                // "|" separates choices and a line break turns into <br> on import.
                assert.ok(!/[|\n]/.test(label), `label ${JSON.stringify(label)} contains "|" or a line break`);
            }
            assert.equal(def.getAttribute('Length'), String(Math.max(...spec.choices.map(([code]) => code.length))));
        });
    }

    it('the label payloads are stored with their entities, not as markup', () => {
        const label = (field, code) => byTag(byAttr(doc, 'CodeList', 'OID', `${field}.choices`), 'CodeListItem')
            .find((item) => item.getAttribute('CodedValue') === code).textContent;
        assert.equal(label('r2_label_test', '2'), '&lt;img src=x onerror=alert(\'XSS-label\')&gt;');
        assert.ok(!label('r2_label_test', '2').includes('<'));
        assert.ok(label('r2_deep_label', '2').startsWith('&amp;amp;amp;amp;amp;amp;lt;img'));
        // ... which the XML itself escapes once more.
        assert.ok(text.includes('&amp;lt;img src=x onerror=alert(\'XSS-label\')&amp;gt;'));
    });

    it('surveys: round_1 and round_2 enabled, one page each; round_3 is not a survey', () => {
        const surveys = byTag(doc, 'redcap:Surveys');
        assert.deepEqual(surveys.map((s) => s.getAttribute('form_name')), ['round_1', 'round_2']);
        for (const survey of surveys) {
            assert.equal(survey.getAttribute('survey_enabled'), '1');
            assert.equal(survey.getAttribute('question_by_section'), '0');
            assert.equal(survey.getAttribute('title'), FORMS[survey.getAttribute('form_name')].name);
        }
    });

    it('survey attributes: the same set the example project uses (REDCap refuses unknown ones)', () => {
        const attrs = (el) => Array.from(el.attributes, (a) => a.name).sort();
        const exampleAttrs = attrs(byTag(example, 'redcap:Surveys')[0]);
        for (const survey of byTag(doc, 'redcap:Surveys')) {
            assert.deepEqual(attrs(survey), exampleAttrs);
        }
    });

    it('records: exactly the intended values; record 2 exists with every round_2 field empty', () => {
        const clinical = oneByTag(doc, 'ClinicalData');
        assert.equal(clinical.getAttribute('StudyOID'), oneByTag(doc, 'Study').getAttribute('OID'));
        assert.equal(clinical.getAttribute('MetaDataVersionOID'), oneByTag(doc, 'MetaDataVersion').getAttribute('OID'));
        const records = {};
        for (const subject of childElements(clinical, 'SubjectData')) {
            const key = subject.getAttribute('SubjectKey');
            assert.equal(subject.getAttribute('redcap:RecordIdField'), 'record_id');
            records[key] = {};
            for (const form of childElements(subject, 'FormData')) {
                assert.equal(form.getAttribute('FormRepeatKey'), '1');
                for (const item of byTag(form, 'ItemData')) {
                    const field = item.getAttribute('ItemOID');
                    const formName = Object.keys(FORMS).find((f) => FORMS[f].fields.includes(field));
                    assert.equal(form.getAttribute('FormOID'), `Form.${formName}`, `${field} sits in its own form`);
                    records[key][field] = item.getAttribute('Value');
                }
            }
        }
        assert.deepStrictEqual(records, RECORDS);
    });

    it('the piped payloads are stored raw (the XML escapes them once)', () => {
        assert.ok(text.includes('Value="&lt;img src=x onerror=alert(&#039;XSS-piping&#039;)&gt;"'));
        assert.ok(text.includes(`Value="${htmlspecialchars(DEEP)}"`));
    });
});
