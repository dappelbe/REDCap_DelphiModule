# Oracle: v2.0 behaviour captured from live REDCap

The characterization tests (PHP and JS) take their expected values from **real REDCap
running the unmodified module v2.0 (commit `8142eef`)** with the example project
`ExampleDelphiProject_v2.0_02Jun2026.REDCap.xml` and the seed records in
`tests/fixtures/example-records.csv`. This folder holds those captures.

Dev-only: `tests/` is excluded from release archives.

`v2.1.0/` folders hold the same pages captured with the 2.1.0 code (commit `da6ee78`). They
are not read by the characterization tests (those read `v2.0/` only); `tests/capture/compare.mjs`
compares them with `v2.0/` (see [Comparing two versions](#comparing-two-versions-comparemjs)).

## Layout

```
tests/oracle/<redcapVersion>/v<moduleVersion>/<context>-<form>-r<record>.json
```

`context` is `data-entry` or `survey`. Each file is written by
`tests/capture/capture-oracle.mjs`:

| Key | Content |
|---|---|
| `meta` | `redcapVersion`, `moduleVersion`, `moduleFolder` (from the module script paths), `context`, `form`, `record`, `eventId`, `uniqueEventName`, `url` (survey hash shown as `s=REDACTED`), `capturedAt`, `browser`, `captureTool`, `captureNotes` (anything odd the tool noticed: HTTP status, missing `#form`, module folder not matching `--module-version`, origin rewrite of a survey link) |
| `settings` | deep copy of `window.REDCapDelphi` after the page loaded (`null` if the hook printed none) |
| `settingsSource` | the literal JSON text the hook printed after `REDCapDelphi = ` (before `;</script>`) |
| `formHtml` | the server's `<form id="form">` from a second GET of the same URL in the same session: all `<script>` elements removed, `redcap_csrf_token` and `__response_hash__` values blanked |
| `moduleScripts` | paths of the `<script src>` tags in `modules/<folder>/` (the `?<filemtime>` cache-buster is dropped) |
| `signatures` | `signatureAll(window)` from `tests/js/helpers/signature.js` (see its header for the exact definition of every part) |
| `savedValues` | per Delphi field, the live value of its hidden `<input name="FIELD" class="hiddenradio">` after the module ran: what REDCap would save if the page were submitted (it saves that input, not the `FIELD___radio` radios). `null` for a field without exactly one such input, and instead of an object on a page without Delphi settings. Files captured before this key was added do not have it (`v2.0/`) |
| `errors` | uncaught page errors (`source: "pageerror"`) and console errors (`source: "console"`) in order. Chrome reports failed resource loads (e.g. a 404) as console errors too, so not every entry comes from the module |
| `consoleWarnings` | console warnings, e.g. the module's `REDCapDelphi or REDCapDelphi.elements object is missing.` |

## One-time set-up, per REDCap instance

Both local instances load modules from the shared `modules` folder:

| Instance | URL | Serves | Version path |
|---|---|---|---|
| `17.3.32` docker | `http://localhost:8081` | REDCap 17.3.37 | `/redcap_v17.3.37/` |
| `15.0.27` docker | `http://localhost` | **REDCap 17.0.8** (the container is named 15.0.27 but has been upgraded) | `/redcap_v17.0.8/` |

So the "LTS spot check" in the plan runs on 17.0.8 and its files go in `tests/oracle/17.0.8/`.

1. **Module exactly at `8142eef`.** In this repo, put the uncommitted `config.json` change
   (framework 11 → 16) aside if it is still there, and check:
   ```bash
   git stash push -- config.json        # only if `git status` shows config.json modified
   git diff --quiet 8142eef -- REDCapDelphi.php config.json scripts/ && echo "module = 8142eef"
   ```
2. **Enable the module system-wide:** Control Center → External Modules → Manage →
   *Enable a module* → `REDCapDelphi` **v2.0** (folder `REDCap_DelphiModule_v2.0`).
3. **Create the project:** New Project → *Upload a REDCap project XML file* →
   `ExampleDelphiProject_v2.0_02Jun2026.REDCap.xml`; title `Delphi oracle 17.3`
   (or `Delphi oracle 17.0`). Note the `pid=` in the project URL.
4. **Import the seed records:** Data Import Tool → upload `tests/fixtures/example-records.csv`
   (CSV, "rows are records", do **not** force auto-numbering) → check the preview → Import.
   Expect 3 records: record 1 in both events, records 2 and 3 in round 1 only.
5. **Enable the module in the project:** External Modules → Manage → *Enable a module* →
   `REDCapDelphi` v2.0. It has no project settings.
6. **Check surveys:** Online Designer shows the four display forms (`default_display`,
   `default_matrix_display`, `matrix_single_display`, `bar_matrix_display`) as surveys.
   They come enabled from the XML.
7. **API token:** User Rights → your user → tick **API Export**, **Survey Distribution
   Tools** (needed by `content=surveyLink`) and Data Exports **Full Data Set** → Save. Then
   API → create (or request) a token for this project.
8. **Env file** in the repo root, one per instance (`.env.oracle*` is git-ignored; never commit it):
   ```ini
   # .env.oracle.17.3
   REDCAP_URL=http://localhost:8081
   REDCAP_USER=<your REDCap username>
   REDCAP_PASSWORD=<your REDCap password>
   REDCAP_API_TOKEN=<32-character token from step 7>
   REDCAP_PID=<pid from step 3>
   ```
   Plain `KEY=VALUE` lines; `#` starts a comment only at the start of a line; surrounding
   quotes are removed. The tool never prints the password or the token.

## Capture

Google Chrome must be installed: `playwright-core` drives it with `--channel chrome`
(nothing is downloaded). Use `--executable-path <path>` for another Chromium.

```bash
# 1. log in and print the page list only (read-only: no survey links are requested)
npm run capture -- --env .env.oracle.17.3 --module-version 2.0 --dry-run
# 2. capture
npm run capture -- --env .env.oracle.17.3 --module-version 2.0
npm run capture -- --env .env.oracle.17.0 --module-version 2.0 --records 1 --survey-records ''
```

| Instance | Data entry | Survey | Files |
|---|---|---|---|
| 17.3.37 | 5 forms × records 1, 2, 3 = 15 | 4 survey forms × records 1, 3 = 8 | 23 in `17.3.37/v2.0/` |
| 17.0.8 | 5 forms × record 1 = 5 | none | 5 in `17.0.8/v2.0/` |

The tool prints a summary table at the end (settings keys, fields present, charts, errors
and notes per page) and exits 1 if any page could not be captured. `--forms a,b` re-captures
only some forms; `--headed` shows the browser; `node tests/capture/capture-oracle.mjs --help`
lists every option.

`--screenshot-dir <dir>` also saves one full-page PNG per captured page in `<dir>`, named like
its JSON file (`<dir>/survey-default_display-r1.png`), taken after the page was read. The
screenshots show record data: keep `<dir>` outside the repository. Without the option nothing
changes.

How it finds the pages: data entry pages come from the links on each record's home page
(`DataEntry/record_home.php`, `#event_grid_table`); survey forms from the project XML
(API, metadata only); event ids map to unique event names through the API event export;
survey URLs come from the API (`content=surveyLink`), which creates an empty participant
and response placeholder in REDCap but no record data. The tool **never clicks submit or
next** on a survey.

**Fallback without Playwright:** open one page, wait until it has settled, paste
`tests/capture/console-snippet.js` into the DevTools console and move the downloaded file
into place. Its `errors` and `consoleWarnings` are `null` (they cannot be read back after
the fact).

## After capturing: checks

```bash
# 28 files, each with form markup and signatures
node -e "const fs=require('fs'),p=require('path');for(const d of ['17.3.37','17.0.8']){const dir=p.join('tests/oracle',d,'v2.0');const f=fs.existsSync(dir)?fs.readdirSync(dir).filter(x=>x.endsWith('.json')):[];console.log(d,f.length,'files');for(const x of f){const j=JSON.parse(fs.readFileSync(p.join(dir,x)));if(!j.formHtml||!j.signatures||!Object.keys(j.signatures.fields).length)console.log('  check',x)}}"
# no CSRF token or survey hash values: both must print nothing
# (the blanked input keeps its name, so a plain `grep -ri csrf tests/oracle` is never empty)
grep -rlE 'redcap_csrf_token[^>]*value=\\"[^\\"]+' tests/oracle --include='*.json'
grep -rhoE '[?&](amp;)?s=[A-Za-z0-9]+' tests/oracle --include='*.json' | grep -v '=REDACTED$'
# the module under test really was the v2.0 folder: only REDCap_DelphiModule_v2.0 may appear
grep -rh '"moduleFolder"' tests/oracle --include='*.json' | sort | uniq -c
```

Then open the record 1 pages in REDCap and compare them with `Documents/*.png` by eye.

## What to expect

These come from reading the module and REDCap source. The first capture confirms or
corrects them; write what you see in **Observations**.

- **Survey pages show page 1 only.** The surveys use one page per section
  (`question_by_section=1`) and REDCap does not render other pages' fields at all
  (`Surveys/index.php`, 17.3.37 ≈3392–3397). Page 1 holds `single`
  (`default_display`), `matrix_single_01/02` (`default_matrix_display`), `bar_1`
  (`matrix_single_display`) and `mat_bar_01/02` (`bar_matrix_display`). Every other
  configured field has `present: false`.
- **F1 (plan):** if survey settings include other instruments' fields, the embed path of
  `matrix_single_05` (`single-matrix-noprev-embed`) throws a `TypeError` before the
  survey's own fields are drawn, so the `matrix_single_display` and `bar_matrix_display`
  surveys have **no charts**.
- **But:** REDCap 17.0.8 and 17.3.37 set `$_GET['page']` to the survey's instrument before
  calling `redcap_survey_page` (`Surveys/index.php` 17.3.37:1190, 17.0.8:990), so v2.0 may
  already limit survey settings to the current instrument on these versions. In that case
  F1 shows up differently: a `TypeError` on the **`default_matrix_display`** survey
  (`matrix_single_05` is in its settings but not on page 1), after `matrix_single_01/02`
  were drawn, with `matrix_single_03` to `06` not processed. Check `settings` keys and
  `errors` in the four survey files.
- **Survey record:** REDCap passes the record to the survey hook only when a response row
  exists (`Surveys/index.php` 17.3.37 ≈4262). API survey links for existing records create
  one, so settings are expected. `settings: null` plus the module's console warning means
  the hook got no record.
- **Embedded fields** (`single_4`, `single_5`, `bar_3`, `matrix_single_05/06`,
  `mat_bar_05/06`): REDCap's own `doFieldEmbedding()` moves them into the host
  descriptive field before the module runs; `formHtml` is the server markup *before* that.
  For embedded matrix fields REDCap also drops the field label, so `labelText` and
  `yourRating` differ from a non-embedded field. The jsdom replay (Phase 0D) has to
  reproduce embedding or narrow those comparisons (0D.4).
- **`footerText`** contains the REDCap version and the copyright year.

## Comparing two versions: compare.mjs

```bash
node tests/capture/compare.mjs v2.0 v2.1.0 [--oracle tests/oracle] [--allow tests/capture/intended-changes.json]
```

For every REDCap version folder that holds both labels, the captures are paired by file name
and compared on what carries module behaviour:

| Aspect | Compared value |
|---|---|
| `identity` | `meta.context`, `form`, `record`, `eventId`, `uniqueEventName` (pairing check) |
| `moduleFolder` | `meta.moduleFolder` |
| `moduleScripts` | the module script list |
| `settings` | `settingsSource` (text) and `settings` (value) |
| `signatures` | `settingsKeys` and every field signature, leaf by leaf (`fields.single.checked`) |
| `footer` | `delphiFooterPart(signatures.footerText)` |
| `errors`, `consoleWarnings` | `comparableLiveErrors()`, `comparableLiveWarnings()` |

The footer, error and warning reductions are the oracle parity test's own (imported from
`tests/js/helpers/oracle.js`); nothing else is normalised. `formHtml` is REDCap's markup and is
not compared.

`tests/capture/intended-changes.json` is the allow-list. Each entry has an `id`, a
`description`, a `match` (`aspect`, optional `path`, `pages`, `redcapVersions`), a `transform`
(the expected old → new change) and `requiredOn` (REDCap versions where it must match at least
one page; absent or empty means optional). On a page an entry matches, the new value must equal the transform of the old one.
A page is **identical**, **allowed** (with the entry ids), or **UNEXPECTED**: any other
difference, or an intended change that did not happen. The output also lists entries that
matched nothing. Exit code 0 only when nothing is UNEXPECTED and every required entry matched
(1 otherwise, 2 for a usage error).

The v2.0 → v2.1.0 entries:

| Entry | Change | Required on |
|---|---|---|
| `settings-raw-hex-json` | settings strings: HTML-escaped (v2.0) → raw, sent with `JSON_HEX_TAG\|AMP\|APOS\|QUOT`. Compared by decoding: the decoded v2.0 values must deep-equal the new values, and the new text must be exactly that encoding | 17.3.37, 17.0.8 |
| `chart-title-decoded` | chart titles `Patient &amp; Carers` → `Patient & Carers` | optional (no chart title in the example project contains `&`; the chart-title tests cover it) |
| `f1-missing-embed-error-gone` | `survey-default_matrix_display` r1/r3: the F1 `TypeError` (`REDCapDelphi_Class_v2.0.js:135:17`) and its `jQuery.Deferred` warning disappear; signatures unchanged | 17.3.37 |
| `echarts-6.1.0-script` | script list: `echarts-5.5.6.min.js` → `echarts-6.1.0.min.js` | 17.3.37, 17.0.8 |
| `footer-version-2.1.0` | the module's footer note: `DelphiModule v2.0` → `DelphiModule v2.1.0` (pages where the module does not start have none) | 17.3.37, 17.0.8 |

There is deliberately no entry for the survey settings scope: v2.0 already limited survey
settings to the survey's own form on these REDCap versions, so any scope change is a
regression. Unit tests: `tests/js/capture/compare.test.js` (synthetic captures).

## Capture log

| Date | REDCap | Module commit | Pages | Tool / browser | By |
|---|---|---|---|---|---|
| 2026-12-21 | 17.3.37 | 8142eef | 23 of 23 (15 data entry, 8 survey) | capture-oracle.mjs / chrome 159.0.8154.110 | Claude, run for the maintainer |
| 2026-12-21 | 17.0.8 | 8142eef | 5 of 5 (data entry, record 1) | capture-oracle.mjs / chrome 159.0.8154.110 | Claude, run for the maintainer |
| 2026-12-21 | 17.3.37 | da6ee78 (`v2.1.0/`) | 23 of 23 (15 data entry, 8 survey) | capture-oracle.mjs `--module-version 2.1.0` / chrome 159.0.8154.110 | Claude, run for the maintainer |
| 2026-12-21 | 17.0.8 | da6ee78 (`v2.1.0/`) | 5 of 5 (data entry, record 1) | capture-oracle.mjs `--module-version 2.1.0` / chrome 159.0.8154.110 | Claude, run for the maintainer |
| 2026-12-21 | 17.3.37 | 2.1.0 with the footer version fix (`v2.1.0/`, replaces the da6ee78 capture) | 23 of 23 (15 data entry, 8 survey) | capture-oracle.mjs `--module-version 2.1.0` / chrome 159.0.8154.110 | Claude, run for the maintainer |
| 2026-12-21 | 17.0.8 | 2.1.0 with the footer version fix (`v2.1.0/`, replaces the da6ee78 capture) | 5 of 5 (data entry, record 1) | capture-oracle.mjs `--module-version 2.1.0` / chrome 159.0.8154.110 | Claude, run for the maintainer |
| 2026-12-21 | 17.3.37 | 2.1.0 with the saved pre-selected rating fix, 4b38e74 (`v2.1.0/`, replaces the footer re-capture; first with `savedValues`) | 23 of 23 (15 data entry, 8 survey) | capture-oracle.mjs `--module-version 2.1.0` / chrome 159.0.8154.110 | Claude, run for the maintainer |
| 2026-12-21 | 17.0.8 | 2.1.0 with the saved pre-selected rating fix, 4b38e74 (`v2.1.0/`, replaces the footer re-capture; first with `savedValues`) | 5 of 5 (data entry, record 1) | capture-oracle.mjs `--module-version 2.1.0` / chrome 159.0.8154.110 | Claude, run for the maintainer |

## Observations

Record anomalies here: page, what was seen, what was expected, and whether it is a REDCap
or a module behaviour. Do not "fix" an expectation to make a test pass; change it only if
the capture shows it was wrong.

| Page | Observation | Expected | Notes |
|---|---|---|---|
| `17.0.8` vs `17.3.37`, record 1 data entry | `settings`, `settingsSource`, every field signature, the Delphi footer, errors and warnings are identical on all 5 pages | Same module behaviour on both versions | Only REDCap's own `formHtml` differs (about 230 characters per page), so tests must not compare raw `formHtml` across versions |
| All 4 surveys | `settings.elements` holds exactly the survey form's own `@DELPHI` fields, the same keys as its data entry page | Scoped to the current form | REDCap sets `$_GET['page']` to the survey's form before `redcap_survey_page` (`Surveys/index.php` 1190 in 17.3.37). Settings still cover fields on later survey pages |
| Surveys, page 1 only | Rendered fields: `single`; `matrix_single_01/02`; `bar_1`; `mat_bar_01/02`. Every other field has `present: false` | Question-by-section surveys show one section per page | The tool never clicks Next, so later pages are not captured |
| `survey-default_matrix_display-r1/r3` | `TypeError: Cannot read properties of null (reading 'closest')` at `REDCapDelphi_Class_v2.0.js:135` in `delphi_display_results_matrix`; also logged as a `jQuery.Deferred exception` warning | No page error | Module bug: `matrix_single_05` (`single-matrix-noprev-embed`) is in the settings but not on page 1, so the embed lookup returns null and the `$.each` loop stops. `matrix_single_01/02` (processed before it) still render; `_06` is never processed. The version footer still renders |
| `data-entry-round_1-r1..r3` | The three module scripts and ECharts load; console warning `REDCapDelphi or REDCapDelphi.elements object is missing.`; no settings, no footer | Module inactive on a form without `@DELPHI` fields | Characterises the start-up warning path on a real page |
| All pages | Another external module (`Redcap_System_Audit_Module_v0.1`) also loads a script and adds its own text to `#footer` | Not part of this module | Compare footers on the `DelphiModule v2.0` part only. The capture tool now reports the Delphi folder in `meta.moduleFolder` even when another module's script comes first |
| Bar chart pages | No chart title contains `&`, `<`, `>` or quotes | | The example project's labels do not exercise entity encoding of titles; the characterization tests need their own fixture for that |
| jsdom replay (Phase 0D), all 28 pages | `tests/js/helpers/oracle.js` `replay()` gives the live signatures, errors, module warnings and Delphi footer part on every page (C-J1). `signature.js` needed no narrowing | Same as live | REDCap's other page JS (branching, MLM, floating matrix headers, `displayQuestionTable()`) does not run in jsdom and does not change anything `signature()` reads on these pages |
| jsdom replay: embedded fields | REDCap's `doFieldEmbedding()` runs before the module. **Reproduced**: `applyFieldEmbedding()` ports it (`Resources/js/DataEntrySurveyCommon.js` 206-385, 17.3.37) and runs it before the module scripts. Without it, `matrix_single_05/06` and `mat_bar_05/06` differ on the 8 matrix data entry pages; the left-aligned `single_4/5` and `bar_3` give the same signature either way | Same as live | REDCap behaviour. Branches no captured page reaches (icons, eConsent, enhanced choices, nested embedding) throw "not ported" instead of guessing |
| jsdom replay: footer | Only the text `addModuleVersion()` appended is compared (`delphiFooterPart()`): `-DelphiModule v2.0` on data entry (`#south`), `- DelphiModule v2.0` on surveys (`#footer`). The replay adds the footer container REDCap prints (`Views/FooterProject.php`, `HtmlPage::PrintFooter()`), which `formHtml` does not contain | | **Narrowed**: the live data entry footer cell also holds the audit module's text, and REDCap's own footer text differs by page type |
| jsdom replay: errors and warnings | Compared as name + message (warnings: first line) + first module stack frame `file:line:column`; F1 matches live to the column (`REDCapDelphi_Class_v2.0.js:135:17`), the round_1 warning too (`REDCapDelphi_jQuery_v2.0.js:15:17`) | | **Narrowed**: full stacks differ in URLs and in REDCap's bundled jQuery frames. Playwright console locations are 0-based, so the comparison adds 1. Live console errors from other resources (e.g. a 404) would be dropped; there were none |
| `default_display` (C-J3) | `single` group rows are drawn in **reverse** settings order (each row is inserted at the top of the table) | Settings order (assumed before the capture) | Module behaviour (`@quirk`), confirmed by every `single` signature in the oracle |
| `bar_matrix_display` (C-J6) | `matrix-bar*` never shows "Your rating" (it targets the td after the value input, and REDCap's matrix markup has none); non-embedded charts are in reverse order, embedded ones in settings order | A "Your rating" cell (assumed before the capture) | Module behaviour (`@quirk`), matches `yourRating: false` and the chart order in the oracle |
| `v2.1.0/`, all 28 pages | `meta.moduleFolder` is `REDCap_DelphiModule_v2.0` and `captureNotes` says it does not match `--module-version 2.1.0` | | Expected: the enabled `v2.0` folder is this repository, which served the 2.1.0 code; no version switch in REDCap. The re-capture with the footer version fix differs from the da6ee78 one only in the module's footer note, `meta.capturedAt` and REDCap's per-load survey `__start_time__` / `__start_time_hash__` values |
| `v2.1.0/`, `savedValues` (the 4b38e74 re-capture) | Every Delphi field with a checked radio has that value as its saved value, on data entry and survey pages of both versions. The 15 pre-selected previous ratings (REDCap printed no saved answer; 12 on 17.3.37, 3 on 17.0.8) are among them. `round_1` pages have no Delphi settings, so `savedValues` is `null` | Before the fix, REDCap's hidden input stayed empty for a pre-selected rating, so it was saved blank (found while preparing 2.1.0; a replay of REDCap's own submit on all 28 pages posted `""` for all 15) | Checked by `tests/js/regression/preselect-saved.test.js`. Apart from `savedValues`, the re-capture differs from the footer one only in `meta.capturedAt` and the per-load survey `__start_time__` / `__start_time_hash__` values: signatures, errors and warnings are identical in Chrome |
| `v2.1.0/` vs `v2.0/` (compare.mjs) | 0 UNEXPECTED on both versions; every page `allowed`: `echarts-6.1.0-script` on all 28, `settings-raw-hex-json` on the 12 pages whose settings hold `Patient &amp; Carers`, `f1-missing-embed-error-gone` on `survey-default_matrix_display` r1/r3 (no page errors or Delphi warnings left there), `footer-version-2.1.0` on the 24 pages where the module starts (the 4 `round_1` data entry pages have no settings and no footer note). Signatures, settings keys and module folder unchanged everywhere. Without the footer entry, exactly those 24 pages are UNEXPECTED | | `chart-title-decoded` matched nothing: the example project's chart titles are only `Blah` and `Oops`; `Patient & Carers` is a `single`/`single-matrix` group name, drawn in tables, which show `&` in both versions. Chart titles with `&` are covered by C-J12 only |
| `default_matrix_display` data entry, embedded `matrix_single_05/06` (C-J4) | The embed spacer td gets `style="null"`: REDCap prints no `style` on the td holding the value input, and v2.0 concatenates `getAttribute('style')` | | Module behaviour, not visible in `signature()`. Phase 1A's null guard drops the attribute, so the C-J4 test is tagged `@flip 1A` (add it to 1A's flip list) |
