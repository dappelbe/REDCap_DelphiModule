'use strict';

/**
 * Offline step of the live security check (dev-only): replays the pages that
 * live-security-check.mjs saved (oracle file shape, see tests/oracle/README.md) in jsdom
 * with tests/js/helpers/oracle.js replay(), and runs analyseDelphiDom() on the result.
 *
 *   after   the current module scripts, settings exactly as the live hook printed them;
 *   before  the v2.0 module scripts (a folder given by --before-scripts or
 *           DELPHI_MODULE_SCRIPTS_DIR), settings re-encoded the way the v2.0 hook printed
 *           them (json_encode($this->escape($settings)): every string HTML-escaped).
 *
 * "before" therefore shows what the old JavaScript would have done with the same
 * server-side labels and piped values. The server-side part of the fix (which fields
 * the survey hook puts in the settings) cannot be replayed; it is checked live.
 */

const fs = require('node:fs');
const path = require('node:path');
const { replay, encodeSettings, SETTINGS_ENCODINGS } = require('../../js/helpers/oracle');
const { analyseDelphiDom } = require('./analyse');

/** File names of the saved captures, in the output folder. */
const CAPTURE_FILES = Object.freeze({
    dataEntry: 'data-entry-round_2-r1.json',
    survey: 'survey-round_2-r1.json',
});

const SCRIPT_NAMES = Object.freeze(['REDCapDelphi_Class_v2.0.js', 'REDCapDelphi_jQuery_v2.0.js']);
const SETTINGS_MODES = Object.freeze(['captured', 'v2.0']);
// replay() with this encoding uses settingsSource verbatim.
const VERBATIM = 'escaped-v2.0';

if (!SETTINGS_ENCODINGS.includes(VERBATIM)) {
    throw new Error(`replay.js: tests/js/helpers/oracle.js no longer offers the "${VERBATIM}" (verbatim) settings encoding`);
}

/** The captured (2.1.0) settings source with every string and key HTML-escaped as the v2.0 hook did. */
function v20SettingsSource(source) {
    if (source === null || source === undefined) {
        return null;
    }
    return JSON.stringify(encodeSettings(JSON.parse(source), 'escaped-v2.0'));
}

/** [Class script, start-up script] in `dir`, in load order. */
function moduleScriptPaths(dir) {
    return SCRIPT_NAMES.map((name) => {
        const file = path.join(path.resolve(dir), name);
        if (!fs.existsSync(file)) {
            throw new Error(`module script not found: ${file} (expected ${SCRIPT_NAMES.join(' and ')} in ${dir})`);
        }
        return file;
    });
}

/**
 * Replay one capture.
 *
 * @param {object} capture a saved capture (oracle file shape)
 * @param {object} opts
 * @param {Array<string|{filename, code}>} opts.scripts module scripts to load
 * @param {'captured'|'v2.0'} opts.settings settings as captured, or re-encoded as v2.0 printed them
 * @param {number} [opts.settleMs] see replay()
 * @returns {Promise<{analysis, signatures, errors, consoleWarnings}>}
 */
async function replayCapture(capture, { scripts, settings, settleMs } = {}) {
    if (!SETTINGS_MODES.includes(settings)) {
        throw new Error(`replayCapture(): settings must be one of ${SETTINGS_MODES.join(', ')}, got ${JSON.stringify(settings)}`);
    }
    const page = settings === 'v2.0' ? { ...capture, settingsSource: v20SettingsSource(capture.settingsSource) } : capture;
    const opts = { scripts, encoding: VERBATIM, keepEnv: true };
    if (settleMs !== undefined) {
        opts.settleMs = settleMs;
    }
    const result = await replay(page, opts);
    try {
        const analysis = JSON.parse(JSON.stringify(analyseDelphiDom({ win: result.env.window })));
        return { analysis, signatures: result.signatures, errors: result.errors, consoleWarnings: result.consoleWarnings };
    } finally {
        result.env.close();
    }
}

/** { dataEntry, survey } read from `dir`; null for a file that is not there. */
function loadCaptures(dir) {
    const out = {};
    for (const [key, name] of Object.entries(CAPTURE_FILES)) {
        const file = path.join(dir, name);
        out[key] = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
    }
    return out;
}

async function replayAll(captures, scripts, settings) {
    const out = {};
    for (const key of Object.keys(CAPTURE_FILES)) {
        if (!captures[key]) {
            out[key] = null;
            continue;
        }
        try {
            out[key] = await replayCapture(captures[key], { scripts, settings });
        } catch (err) {
            out[key] = { analysis: null, error: `${err && err.name ? err.name : 'Error'}: ${err && err.message ? err.message : String(err)}` };
        }
    }
    return out;
}

/**
 * @param {{ dataEntry, survey }} captures
 * @param {{ beforeScripts: Array|null, afterScripts: Array }} scripts
 * @returns {Promise<{ before: null|{ dataEntry, survey }, after: { dataEntry, survey } }>}
 *   each replay is null (no capture), replayCapture()'s result, or { analysis: null, error }
 *   when the replay threw
 */
async function runReplays(captures, { beforeScripts, afterScripts }) {
    return {
        before: beforeScripts ? await replayAll(captures, beforeScripts, 'v2.0') : null,
        after: await replayAll(captures, afterScripts, 'captured'),
    };
}

module.exports = {
    CAPTURE_FILES,
    SCRIPT_NAMES,
    v20SettingsSource,
    moduleScriptPaths,
    replayCapture,
    loadCaptures,
    runReplays,
};
