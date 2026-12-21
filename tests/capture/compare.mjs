#!/usr/bin/env node
/**
 * compare.mjs: compare the live captures of two module versions (dev-only, never shipped).
 *
 *   node tests/capture/compare.mjs <oldLabel> <newLabel> [--oracle tests/oracle]
 *                                  [--allow tests/capture/intended-changes.json]
 *
 * For every REDCap version folder under the oracle root that holds both
 * <oldLabel>/ and <newLabel>/ (e.g. tests/oracle/17.3.37/v2.0 and .../v2.1.0), the
 * captures written by capture-oracle.mjs are paired by file name and compared on
 * everything that carries module behaviour ("aspects"):
 *
 *   identity        meta.context, form, record, eventId, uniqueEventName (pairing check)
 *   moduleFolder    meta.moduleFolder
 *   moduleScripts   the module <script src> list
 *   settings        { source: settingsSource (the hook's JSON text), value: settings }
 *   signatures      { settingsKeys, fields } from signatureAll(), compared leaf by leaf
 *   footer          delphiFooterPart(signatures.footerText)
 *   errors          comparableLiveErrors(errors)
 *   consoleWarnings comparableLiveWarnings(consoleWarnings)
 *
 * The footer, error and warning reductions are the ones the oracle parity test
 * (tests/js/characterization/oracle-parity.test.js) uses, imported from
 * tests/js/helpers/oracle.js; nothing else is normalised. formHtml is REDCap's own
 * server markup (no module output) and is not compared.
 *
 * Allow-list (intended-changes.json): { entries: [{ id, description, requiredOn?,
 * match: { aspect, path?, pages?, redcapVersions? }, transform: { kind, ... } }] }.
 * On a page an entry matches, the expected new value is the transform of the old one
 * (entries applied in list order). A page is
 *   identical   every aspect equal;
 *   allowed     every aspect equal to its expected value, and some entry changed one;
 *   UNEXPECTED  anything else, including an intended change that did not happen.
 * An entry is used on a page when its transform changed something there and the new
 * capture matches the result. requiredOn lists the REDCap versions on which an entry
 * must be used at least once.
 *
 * Transform kinds:
 *   settings-raw-v2.1  settings: the v2.0 strings (HTML-escaped by the hook) decoded with
 *                      decodeHtmlV20() (the exact inverse of htmlspecialchars(ENT_QUOTES)),
 *                      keys included, and the text re-encoded as json_encode with
 *                      JSON_HEX_TAG|AMP|APOS|QUOT (settingsSourceFor(..., 'raw-v2.1')).
 *                      The decoded values must deep-equal the new values, and the new
 *                      text must be exactly that encoding of them.
 *   html-decode        a string leaf at match.path (e.g. fields.*.charts.*.title), decoded
 *                      with decodeHtmlV20().
 *   remove             errors / consoleWarnings: drop the entries whose `at` equals
 *                      transform.at and whose message (errors) or text (warnings) matches
 *                      transform.pattern; with transform.count, only when exactly that
 *                      many are found.
 *   replace            moduleScripts: replace transform.from with transform.to in each path;
 *                      footer: the same in the module's footer part (null stays null).
 *
 * Exit code: 0 when nothing is UNEXPECTED and every required entry was used;
 * 1 otherwise; 2 for a usage or input error.
 */

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual, parseArgs } from 'node:util';

const require = createRequire(import.meta.url);
const {
    decodeHtmlV20,
    settingsSourceFor,
    comparableLiveErrors,
    comparableLiveWarnings,
    delphiFooterPart,
} = require('../js/helpers/oracle.js');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '..', '..');
const DEFAULT_ORACLE = path.join(REPO_ROOT, 'tests', 'oracle');
const DEFAULT_ALLOW = path.join(HERE, 'intended-changes.json');

const USAGE = `Compare the live captures of two module versions (dev-only).

Usage:
  node tests/capture/compare.mjs <oldLabel> <newLabel> [options]

  <oldLabel>, <newLabel>   capture folder names under each REDCap version folder,
                           e.g. v2.0 v2.1.0

Options:
  --oracle <dir>           oracle root (default: tests/oracle in this repository)
  --allow <file>           allow-list (default: tests/capture/intended-changes.json)
  -h, --help               show this help

Exit code: 0 nothing unexpected and every required allow-list entry used; 1 otherwise;
2 usage or input error.
`;

export const ASPECTS = Object.freeze(['identity', 'moduleFolder', 'moduleScripts', 'settings', 'signatures', 'footer', 'errors', 'consoleWarnings']);
const LEAF_ASPECTS = new Set(['identity', 'signatures']);
const VERSION_DIR = /^\d+(\.\d+)*$/;

class InputError extends Error {}

/* ------------------------------------------------------------------------ */
/* Small helpers                                                             */
/* ------------------------------------------------------------------------ */

function isPlainObject(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** Apply fn to every string and object key of a JSON-like value (as oracle.js does). */
function mapStrings(value, fn) {
    if (typeof value === 'string') {
        return fn(value);
    }
    if (Array.isArray(value)) {
        return value.map((v) => mapStrings(v, fn));
    }
    if (isPlainObject(value)) {
        const out = {};
        for (const [k, v] of Object.entries(value)) {
            out[fn(k)] = mapStrings(v, fn);
        }
        return out;
    }
    return value;
}

function formatPath(segs) {
    let out = '';
    for (const s of segs) {
        out += typeof s === 'number' ? `[${s}]` : (out === '' ? s : `.${s}`);
    }
    return out;
}

function isPrefix(prefix, segs) {
    return prefix.length <= segs.length && prefix.every((s, i) => s === segs[i]);
}

function getAt(value, segs) {
    let v = value;
    for (const s of segs) {
        if (v === null || typeof v !== 'object' || !Object.hasOwn(v, s)) {
            return undefined;
        }
        v = v[s];
    }
    return v;
}

/** Differences between two JSON-like values, as [{segs, expected, actual}] at the deepest comparable level. */
function leafDiffs(expected, actual, segs = [], out = []) {
    if (isPlainObject(expected) && isPlainObject(actual)) {
        const keys = Object.keys(expected).concat(Object.keys(actual).filter((k) => !Object.hasOwn(expected, k)));
        for (const k of keys) {
            if (Object.hasOwn(expected, k) && Object.hasOwn(actual, k)) {
                leafDiffs(expected[k], actual[k], segs.concat(k), out);
            } else {
                out.push({ segs: segs.concat(k), expected: expected[k], actual: actual[k] });
            }
        }
    } else if (Array.isArray(expected) && Array.isArray(actual) && expected.length === actual.length) {
        expected.forEach((v, i) => leafDiffs(v, actual[i], segs.concat(i), out));
    } else if (!isDeepStrictEqual(expected, actual)) {
        out.push({ segs, expected, actual });
    }
    return out;
}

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

function globToRegExp(glob) {
    return new RegExp(`^${glob.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);
}

/* ------------------------------------------------------------------------ */
/* Aspects                                                                   */
/* ------------------------------------------------------------------------ */

/** The compared aspects of one capture file. */
function aspectValues(capture) {
    const meta = capture.meta || {};
    const sig = capture.signatures || {};
    const orNull = (v) => (v === undefined ? null : v);
    return {
        identity: {
            context: orNull(meta.context),
            form: orNull(meta.form),
            record: orNull(meta.record),
            eventId: orNull(meta.eventId),
            uniqueEventName: orNull(meta.uniqueEventName),
        },
        moduleFolder: orNull(meta.moduleFolder),
        moduleScripts: capture.moduleScripts || [],
        settings: { source: orNull(capture.settingsSource), value: orNull(capture.settings) },
        signatures: { settingsKeys: sig.settingsKeys || [], fields: sig.fields || {} },
        footer: delphiFooterPart(sig.footerText),
        errors: comparableLiveErrors(capture.errors),
        consoleWarnings: comparableLiveWarnings(capture.consoleWarnings),
    };
}

/* ------------------------------------------------------------------------ */
/* Transforms and the allow-list                                             */
/* ------------------------------------------------------------------------ */

const TRANSFORMS = {
    'settings-raw-v2.1': {
        aspects: ['settings'],
        validate() {},
        apply(value) {
            return {
                source: value.source === null ? null : settingsSourceFor({ settingsSource: value.source }, 'raw-v2.1'),
                value: value.value === null ? null : mapStrings(value.value, decodeHtmlV20),
            };
        },
    },
    'html-decode': {
        aspects: ['signatures'],
        needsPath: true,
        validate() {},
        applyLeaf(value) {
            return typeof value === 'string' ? decodeHtmlV20(value) : value;
        },
    },
    remove: {
        aspects: ['errors', 'consoleWarnings'],
        validate(t, where) {
            if (t.at === undefined && t.pattern === undefined) {
                throw new InputError(`${where}: transform "remove" needs "at" or "pattern"`);
            }
            if (t.at !== undefined && typeof t.at !== 'string') {
                throw new InputError(`${where}: transform.at must be a string`);
            }
            if (t.pattern !== undefined) {
                try {
                    new RegExp(t.pattern);
                } catch (err) {
                    throw new InputError(`${where}: transform.pattern is not a regular expression: ${err.message}`);
                }
            }
            if (t.count !== undefined && !(Number.isInteger(t.count) && t.count > 0)) {
                throw new InputError(`${where}: transform.count must be a positive whole number`);
            }
        },
        apply(list, t, aspect) {
            const re = t.pattern === undefined ? null : new RegExp(t.pattern);
            const text = (e) => String(aspect === 'errors' ? e.message : e.text);
            const hit = (e) => (t.at === undefined || e.at === t.at) && (re === null || re.test(text(e)));
            const n = list.filter(hit).length;
            if (n === 0 || (t.count !== undefined && n !== t.count)) {
                return list;
            }
            return list.filter((e) => !hit(e));
        },
    },
    replace: {
        aspects: ['moduleScripts', 'footer'],
        validate(t, where) {
            if (typeof t.from !== 'string' || t.from === '' || typeof t.to !== 'string') {
                throw new InputError(`${where}: transform "replace" needs a non-empty string "from" and a string "to"`);
            }
        },
        apply(value, t) {
            const swap = (s) => (typeof s === 'string' ? s.split(t.from).join(t.to) : s);
            return Array.isArray(value) ? value.map(swap) : swap(value);
        },
    },
};

function stringList(value, name, where) {
    if (value === undefined || value === null) {
        return null;
    }
    const list = Array.isArray(value) ? value : [value];
    if (!list.length || list.some((v) => typeof v !== 'string' || v === '')) {
        throw new InputError(`${where}: ${name} must be a non-empty string or list of strings`);
    }
    return list.slice();
}

/** Check an allow-list object and return it normalised: { entries } with match.aspect always a list. */
export function validateAllowList(raw) {
    if (!isPlainObject(raw) || !Array.isArray(raw.entries)) {
        throw new InputError('allow-list: expected an object with an "entries" list');
    }
    const ids = new Set();
    const entries = raw.entries.map((e, i) => {
        const where = `allow-list entry ${i + 1}${e && typeof e.id === 'string' ? ` (${e.id})` : ''}`;
        if (!isPlainObject(e) || typeof e.id !== 'string' || e.id === '') {
            throw new InputError(`${where}: needs a string "id"`);
        }
        if (ids.has(e.id)) {
            throw new InputError(`${where}: duplicate id "${e.id}"`);
        }
        ids.add(e.id);
        if (typeof e.description !== 'string' || e.description === '') {
            throw new InputError(`${where}: needs a "description"`);
        }
        if (!isPlainObject(e.match) || !isPlainObject(e.transform)) {
            throw new InputError(`${where}: needs "match" and "transform" objects`);
        }
        const kind = TRANSFORMS[e.transform.kind];
        if (!kind) {
            throw new InputError(`${where}: unknown transform kind ${JSON.stringify(e.transform.kind)} (known: ${Object.keys(TRANSFORMS).join(', ')})`);
        }
        const aspects = stringList(e.match.aspect, 'match.aspect', where) || [];
        if (!aspects.length || aspects.some((a) => !ASPECTS.includes(a))) {
            throw new InputError(`${where}: match.aspect must be one or more of ${ASPECTS.join(', ')}`);
        }
        const wrong = aspects.filter((a) => !kind.aspects.includes(a));
        if (wrong.length) {
            throw new InputError(`${where}: transform kind "${e.transform.kind}" does not apply to aspect ${wrong.join(', ')}`);
        }
        let pathSegments = null;
        if (kind.needsPath) {
            if (typeof e.match.path !== 'string' || e.match.path === '') {
                throw new InputError(`${where}: transform kind "${e.transform.kind}" needs match.path, e.g. fields.*.charts.*.title`);
            }
            pathSegments = e.match.path.split('.');
        } else if (e.match.path !== undefined) {
            throw new InputError(`${where}: match.path only applies to transform kind html-decode`);
        }
        kind.validate(e.transform, where);
        // Absent or empty means optional; [] is also what this function returns for it, so
        // validating an already validated list (as compareCaptures does) gives the same list.
        const requiredOn = Array.isArray(e.requiredOn) && e.requiredOn.length === 0
            ? []
            : stringList(e.requiredOn, 'requiredOn', where) || [];
        return {
            id: e.id,
            description: e.description,
            requiredOn,
            match: {
                aspect: aspects,
                path: pathSegments === null ? undefined : e.match.path,
                pages: stringList(e.match.pages, 'match.pages', where),
                redcapVersions: stringList(e.match.redcapVersions, 'match.redcapVersions', where),
            },
            transform: { ...e.transform },
            pathSegments,
        };
    });
    return { entries };
}

export function loadAllowList(file) {
    let raw;
    try {
        raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (err) {
        throw new InputError(`cannot read the allow-list ${file}: ${err.message}`);
    }
    return validateAllowList(raw);
}

function entryMatchesPage(entry, version, file) {
    const { redcapVersions, pages } = entry.match;
    return (redcapVersions === null || redcapVersions.includes(version))
        && (pages === null || pages.some((p) => globToRegExp(p).test(file)));
}

function pathMatches(pattern, segs) {
    return pattern.length === segs.length && pattern.every((p, i) => p === '*' || p === String(segs[i]));
}

/** Apply the leaf transforms of `entries` to every leaf of `value`; changed leaves go to `changed`. */
function applyLeafTransforms(value, entries, segs, changed) {
    if (Array.isArray(value)) {
        return value.map((v, i) => applyLeafTransforms(v, entries, segs.concat(i), changed));
    }
    if (isPlainObject(value)) {
        const out = {};
        for (const [k, v] of Object.entries(value)) {
            out[k] = applyLeafTransforms(v, entries, segs.concat(k), changed);
        }
        return out;
    }
    let v = value;
    for (const e of entries) {
        if (pathMatches(e.pathSegments, segs)) {
            const next = TRANSFORMS[e.transform.kind].applyLeaf(v, e.transform);
            if (!isDeepStrictEqual(next, v)) {
                changed.push({ segs, id: e.id });
                v = next;
            }
        }
    }
    return v;
}

function noteFor(ids, oldValue, actual) {
    if (!ids.length) {
        return 'not on the allow-list';
    }
    if (isDeepStrictEqual(oldValue, actual)) {
        return `intended change did not happen (${ids.join(', ')})`;
    }
    return `differs from the allowed change (${ids.join(', ')})`;
}

/* ------------------------------------------------------------------------ */
/* Comparison                                                                */
/* ------------------------------------------------------------------------ */

function comparePage(version, file, oldCapture, newCapture, entries, labels) {
    const page = { file, status: 'identical', entries: [], unexpected: [] };
    if (!oldCapture || !newCapture) {
        page.status = 'UNEXPECTED';
        page.unexpected.push({
            aspect: 'page',
            path: null,
            note: newCapture ? `only in ${labels.new}, not in ${labels.old}` : `missing in ${labels.new}`,
        });
        return page;
    }
    const oldValues = aspectValues(oldCapture);
    const newValues = aspectValues(newCapture);
    const used = new Set();
    for (const aspect of ASPECTS) {
        const applicable = entries.filter((e) => e.match.aspect.includes(aspect) && entryMatchesPage(e, version, file));
        const oldValue = oldValues[aspect];
        const actual = newValues[aspect];
        if (LEAF_ASPECTS.has(aspect)) {
            const changed = [];
            const expected = applyLeafTransforms(oldValue, applicable, [], changed);
            const diffs = leafDiffs(expected, actual);
            for (const d of diffs) {
                const old = getAt(oldValue, d.segs);
                const ids = Array.from(new Set(changed.filter((c) => isPrefix(d.segs, c.segs)).map((c) => c.id)));
                page.unexpected.push({ aspect, path: formatPath(d.segs), old, expected: d.expected, actual: d.actual, note: noteFor(ids, old, d.actual) });
            }
            for (const c of changed) {
                if (!diffs.some((d) => isPrefix(d.segs, c.segs))) {
                    used.add(c.id);
                }
            }
        } else {
            const ids = [];
            let expected = oldValue;
            for (const e of applicable) {
                const next = TRANSFORMS[e.transform.kind].apply(expected, e.transform, aspect);
                if (!isDeepStrictEqual(next, expected)) {
                    ids.push(e.id);
                    expected = next;
                }
            }
            if (isDeepStrictEqual(expected, actual)) {
                ids.forEach((id) => used.add(id));
            } else {
                page.unexpected.push({
                    aspect,
                    path: null,
                    old: oldValue,
                    expected,
                    actual,
                    note: noteFor(ids, oldValue, actual),
                    details: leafDiffs(expected, actual).map((d) => ({ path: formatPath(d.segs), expected: d.expected, actual: d.actual })),
                });
            }
        }
    }
    page.entries = entries.filter((e) => used.has(e.id)).map((e) => e.id);
    page.status = page.unexpected.length ? 'UNEXPECTED' : (page.entries.length ? 'allowed' : 'identical');
    return page;
}

/**
 * Compare two capture sets: old/new = { [redcapVersion]: { [fileName]: capture } }.
 * Returns { oldLabel, newLabel, versions: [{version, pages, counts}], skipped,
 * entries: [{id, description, requiredOn, usedOn: {version: [files]}, missingOn}],
 * requiredUnmatched: [{id, versions}], unexpectedCount (pages), pass }.
 */
export function compareCaptures({ oldLabel, newLabel, old, new: neu, allowList }) {
    const { entries } = validateAllowList(allowList);
    const labels = { old: oldLabel, new: newLabel };
    const allVersions = Array.from(new Set(Object.keys(old).concat(Object.keys(neu)))).sort(compareVersions).reverse();
    const versions = [];
    const skipped = [];
    for (const version of allVersions) {
        if (!old[version] || !neu[version]) {
            skipped.push({ version, only: old[version] ? oldLabel : newLabel });
            continue;
        }
        const files = Array.from(new Set(Object.keys(old[version]).concat(Object.keys(neu[version])))).sort();
        const pages = files.map((file) => comparePage(version, file, old[version][file], neu[version][file], entries, labels));
        const counts = { identical: 0, allowed: 0, unexpected: 0 };
        pages.forEach((p) => {
            counts[p.status === 'UNEXPECTED' ? 'unexpected' : p.status]++;
        });
        versions.push({ version, pages, counts });
    }
    const entryResults = entries.map((e) => {
        const usedOn = {};
        for (const v of versions) {
            const files = v.pages.filter((p) => p.entries.includes(e.id)).map((p) => p.file);
            if (files.length) {
                usedOn[v.version] = files;
            }
        }
        return { id: e.id, description: e.description, requiredOn: e.requiredOn, usedOn, missingOn: e.requiredOn.filter((v) => !usedOn[v]) };
    });
    const requiredUnmatched = entryResults.filter((e) => e.missingOn.length).map((e) => ({ id: e.id, versions: e.missingOn }));
    const unexpectedCount = versions.reduce((n, v) => n + v.counts.unexpected, 0);
    return {
        oldLabel,
        newLabel,
        versions,
        skipped,
        entries: entryResults,
        requiredUnmatched,
        unexpectedCount,
        pass: versions.length > 0 && unexpectedCount === 0 && requiredUnmatched.length === 0,
    };
}

/** { [redcapVersion]: { [fileName]: capture } } for every <root>/<version>/<label>/*.json. */
export function loadCaptures(root, label) {
    const out = {};
    if (!fs.existsSync(root)) {
        throw new InputError(`oracle root not found: ${root}`);
    }
    for (const d of fs.readdirSync(root, { withFileTypes: true })) {
        const dir = path.join(root, d.name, label);
        if (!d.isDirectory() || !VERSION_DIR.test(d.name) || !fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
            continue;
        }
        out[d.name] = {};
        for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
            try {
                out[d.name][name.slice(0, -'.json'.length)] = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
            } catch (err) {
                throw new InputError(`cannot read ${path.join(dir, name)}: ${err.message}`);
            }
        }
    }
    return out;
}

/* ------------------------------------------------------------------------ */
/* Output                                                                    */
/* ------------------------------------------------------------------------ */

function show(value, max = 300) {
    const s = value === undefined ? 'undefined' : JSON.stringify(value);
    return s.length > max ? `${s.slice(0, max)}... (${s.length} chars)` : s;
}

/** expected/actual for output; long strings are shown around their first difference. */
function showPair(expected, actual) {
    if (typeof expected === 'string' && typeof actual === 'string' && (expected.length > 120 || actual.length > 120)) {
        let i = 0;
        while (i < expected.length && i < actual.length && expected[i] === actual[i]) {
            i++;
        }
        const from = Math.max(0, i - 40);
        const cut = (s) => `${from > 0 ? '...' : ''}${s.slice(from, i + 60)}${s.length > i + 60 ? '...' : ''}`;
        return [`first difference at character ${i}`, `expected: ${JSON.stringify(cut(expected))}`, `actual:   ${JSON.stringify(cut(actual))}`];
    }
    return [`expected: ${show(expected)}`, `actual:   ${show(actual)}`];
}

function pad(s, n) {
    return String(s).padEnd(n);
}

/** Plain-text summary: per-version page tables, allow-list use, UNEXPECTED details, result. */
export function formatResult(result, { oracleRoot = '', allowPath = '' } = {}) {
    const lines = [];
    lines.push(`Compare ${result.oldLabel} -> ${result.newLabel}`);
    if (oracleRoot) {
        lines.push(`  oracle:     ${oracleRoot}`);
    }
    if (allowPath) {
        lines.push(`  allow-list: ${allowPath}`);
    }
    for (const v of result.versions) {
        const { identical, allowed, unexpected } = v.counts;
        lines.push('', `REDCap ${v.version}: ${v.pages.length} pages paired (identical ${identical}, allowed ${allowed}, UNEXPECTED ${unexpected})`);
        const width = Math.max(4, ...v.pages.map((p) => p.file.length)) + 2;
        lines.push(`  ${pad('page', width)}${pad('result', 12)}allow-list entries / unexpected aspects`);
        for (const p of v.pages) {
            let detail = p.entries.join(', ');
            if (p.status === 'UNEXPECTED') {
                const aspects = Array.from(new Set(p.unexpected.map((u) => u.aspect))).join(', ');
                detail = `${aspects}${p.entries.length ? `; allowed: ${p.entries.join(', ')}` : ''}`;
            }
            lines.push(`  ${pad(p.file, width)}${pad(p.status, 12)}${detail}`.trimEnd());
        }
    }
    for (const s of result.skipped) {
        lines.push('', `REDCap ${s.version}: skipped (only ${s.only})`);
    }

    lines.push('', 'Allow-list entries');
    for (const e of result.entries) {
        const required = e.requiredOn.length ? `required on ${e.requiredOn.join(', ')}` : 'optional';
        const status = e.missingOn.length ? `NEVER MATCHED on ${e.missingOn.join(', ')}` : (Object.keys(e.usedOn).length ? 'ok' : 'matched nothing');
        lines.push(`  ${e.id} (${required}): ${status}`);
        for (const [version, files] of Object.entries(e.usedOn)) {
            lines.push(`    ${version} (${files.length}): ${files.join(', ')}`);
        }
    }
    const unused = result.entries.filter((e) => !Object.keys(e.usedOn).length).map((e) => e.id);
    lines.push(`  matched nothing: ${unused.length ? unused.join(', ') : '(none)'}`);

    const withUnexpected = [];
    for (const v of result.versions) {
        for (const p of v.pages.filter((x) => x.status === 'UNEXPECTED')) {
            withUnexpected.push([v.version, p]);
        }
    }
    if (withUnexpected.length) {
        lines.push('', 'UNEXPECTED differences');
        for (const [version, p] of withUnexpected) {
            lines.push(`  ${version} ${p.file}`);
            for (const u of p.unexpected) {
                lines.push(`    ${u.aspect}${u.path ? ` ${u.path}` : ''}: ${u.note}`);
                if (u.aspect === 'page') {
                    continue;
                }
                if (u.path) {
                    lines.push(`      old:      ${show(u.old)}`);
                    showPair(u.expected, u.actual).forEach((l) => lines.push(`      ${l}`));
                } else {
                    for (const d of u.details) {
                        lines.push(`      at ${d.path || '(whole value)'}`);
                        showPair(d.expected, d.actual).forEach((l) => lines.push(`        ${l}`));
                    }
                }
            }
        }
    }

    lines.push('');
    if (result.pass) {
        lines.push('Result: PASS (nothing unexpected; every required allow-list entry used)');
    } else {
        const why = [];
        if (!result.versions.length) {
            why.push('nothing compared');
        }
        if (result.unexpectedCount) {
            why.push(`${result.unexpectedCount} UNEXPECTED page(s)`);
        }
        if (result.requiredUnmatched.length) {
            why.push(`required entries never matched: ${result.requiredUnmatched.map((r) => `${r.id} on ${r.versions.join(', ')}`).join('; ')}`);
        }
        lines.push(`Result: FAIL (${why.join('; ')})`);
    }
    return `${lines.join('\n')}\n`;
}

/* ------------------------------------------------------------------------ */
/* Command line                                                              */
/* ------------------------------------------------------------------------ */

/** Run the command line; returns the exit code. io.out / io.err receive text. */
export function main(argv, io = {}) {
    const out = io.out || ((s) => process.stdout.write(s));
    const err = io.err || ((s) => process.stderr.write(s));
    let parsed;
    try {
        parsed = parseArgs({
            args: argv,
            options: { oracle: { type: 'string' }, allow: { type: 'string' }, help: { type: 'boolean', short: 'h', default: false } },
            allowPositionals: true,
            strict: true,
        });
    } catch (e) {
        err(`Error: ${e.message}\n\n${USAGE}`);
        return 2;
    }
    if (parsed.values.help) {
        out(USAGE);
        return 0;
    }
    if (parsed.positionals.length !== 2) {
        err(`Error: expected <oldLabel> <newLabel>\n\n${USAGE}`);
        return 2;
    }
    const [oldLabel, newLabel] = parsed.positionals;
    const oracleRoot = parsed.values.oracle === undefined ? DEFAULT_ORACLE : path.resolve(process.cwd(), parsed.values.oracle);
    const allowPath = parsed.values.allow === undefined ? DEFAULT_ALLOW : path.resolve(process.cwd(), parsed.values.allow);
    try {
        const allowList = loadAllowList(allowPath);
        const old = loadCaptures(oracleRoot, oldLabel);
        const neu = loadCaptures(oracleRoot, newLabel);
        if (!Object.keys(old).some((v) => neu[v])) {
            throw new InputError(`no REDCap version folder under ${oracleRoot} has both ${oldLabel}/ and ${newLabel}/`);
        }
        const result = compareCaptures({ oldLabel, newLabel, old, new: neu, allowList });
        out(formatResult(result, { oracleRoot: path.relative(process.cwd(), oracleRoot) || '.', allowPath: path.relative(process.cwd(), allowPath) }));
        return result.pass ? 0 : 1;
    } catch (e) {
        if (e instanceof InputError) {
            err(`Error: ${e.message}\n`);
            return 2;
        }
        throw e;
    }
}

function isMainModule() {
    if (!process.argv[1]) {
        return false;
    }
    try {
        return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
    } catch {
        return false;
    }
}

if (isMainModule()) {
    process.exitCode = main(process.argv.slice(2));
}
