# REDCap Delphi

This module facilitates Delphi surveys in REDCap by adding a mechanism to display the results of a previous round
by stakeholder group and pre-populates a radio button group with the participants answer from a previous round.

## ToDo
- Auto calculate the values to display

# Requirements
- REDCap 14.6.4 or later (standard release track), or REDCap 15.0.9 or later (LTS track). The module uses External Module framework version 16.

# Installation
## REDCap Modules directory
As a REDCap Administrator:
1. Navigate to the Control Center
2. Scroll to the bottom of the page and locate the "External Modules" section
3. Click on the Manage link
4. Click on the Blue "View modules available in the REDCap Repo"
5. Use the search term Delphi
6. Click on the Download button associated with the REDCapDelphi module
7. Return to your REDCap instance
8. Navigate to the Control Center
6. Scroll to the bottom of the page and locate the "External Modules" section
7. Click on the Manage link
8. Click on the Green "Enable a module" link
9. Search for Delphi
10. Click on the enable button for the version you have just installed.
11. Access your project and verify that the module is enabled (you may need to enable it at the project level).

## Direct onto the server
You will need to have access to the modules directory on the server with your REDCap instance installed on it.
You will also need administrator access to your REDCap instance.
1. Download the latest release zip from the GitHub repository - https://github.com/dappelbe/REDCap_DelphiModule
2. Unzip the file into the modules directory on the server
3. Rename the folder to REDCapDelphi_vx.y (where the version number is that of the latest release, e.g. 1.3)
4. Log into REDCap
5. Navigate to the Control Center
6. Scroll to the bottom of the page and locate the "External Modules" section
7. Click on the Manage link
8. Click on the Green "Enable a module" link
9. Search for Delphi
10. Click on the enable button for the version you have just installed.
11. Access your project and verify that the module is enabled (you may need to enable it at the project level).


# Display Types
This module provides two different display types for Delphi questions:
Both types display in forms or survey mode.

## Single
A single point out from a list of options for each stakeholder group.

**Notes**:
- If using a "Multiple Choice - Radio Buttons (Single Answer) radio button" type field, then use the "single" types.
- If you have a matrix of fields, then you need to use the "single-matrix" types.
- All "single" types can be used in embedded fields.
- If you are embedding matrix fields, then you need to use the "matrix-****-embed" types.

| Display type                                                                        | Example output                                                                      | Actiontag to use                                                                                                                                                                                                                                                                                                                                                                                        |
|-------------------------------------------------------------------------------------|-------------------------------------------------------------------------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Radio button: Highlight and pre-select the previous value (single)                  | ![Single display (radio) select](Documents/SingleDisplayWithPrev.png)               | ```@DELPHI={"type": "single", "preRound":"[round_1__just_ques_arm_1][radio_1]", "groups":[{"name":"Blah","score":"5","colour":"#0000FF"}, {"name":"Patient & Carers","score":"3","colour":"#00FF00"}, {"name":"Consultants","score":"1","colour":"#FF0000"}, {"name":"Allied Health Professionals and Cancer specialist nurses","score":"4","colour":"#F0FFF0"}]}```                                      |
| Radio button: Highlight the previous value (single)                                 | ![Single display (radio) highlight](Documents/HighlightSingle.png)                  | ```@DELPHI={"type": "single", "preRound":"[round_1__just_ques_arm_1][radio_1]", "onlyHighlightprevious": "1", "groups":[{"name":"Blah","score":"5","colour":"#0000FF"}, {"name":"Patient & Carers","score":"3","colour":"#00FF00"}, {"name":"Consultants","score":"1","colour":"#FF0000"}, {"name":"Allied Health Professionals and Cancer specialist nurses","score":"4","colour":"#F0FFF0"}]} ```       |
| Radio button: No previous data to show (single-noprev)                              | ![Single display (radio) no previous values](Documents/SingleNoPrev.png)            | ```@DELPHI={"type": "single-noprev", "groups":[{"name":"Blah","score":"5","colour":"#0000FF"}, {"name":"Patient & Carers","score":"3","colour":"#00FF00"}, {"name":"Consultants","score":"1","colour":"#FF0000"}, {"name":"Allied Health Professionals and Cancer specialist nurses","score":"4","colour":"#F0FFF0"}]} ```                                                                                |
| Radio button: No previous data to show (single-noprev) embedded                     | ![Single display (radio) no previous values](Documents/SingleNoPrevEmbed.png)       | ```@DELPHI={"type": "single-noprev", "groups":[{"name":"Blah","score":"5","colour":"#0000FF"}, {"name":"Patient & Carers","score":"3","colour":"#00FF00"}, {"name":"Consultants","score":"1","colour":"#FF0000"}, {"name":"Allied Health Professionals and Cancer specialist nurses","score":"4","colour":"#F0FFF0"}]} ```                                                                                |
| Matrix radio button: Highlight and pre-select the previous value (single-matrix)    | ![Single display (matrix) select](Documents/MatrixSingle.png)                       | ```@DELPHI={"type": "single-matrix", "preRound":"[round_1__just_ques_arm_1][radio_1]", "groups":[{"name":"Blah","score":"5","colour":"#0000FF"}, {"name":"Patient & Carers","score":"3","colour":"#00FF00"}, {"name":"Consultants","score":"1","colour":"#FF0000"}, {"name":"Allied Health Professionals and Cancer specialist nurses","score":"4","colour":"#F0FFF0"}]}```                               |
| Matrix radio button: Highlight the previous value (single-matrix)                   | ![Single display (matrix) highlight](Documents/MatrixHighlightSingle.png)           | ```@DELPHI={"type": "single-matrix", "preRound":"[round_1__just_ques_arm_1][radio_1]"," onlyHighlightprevious": "1"," groups":[{"name":"Blah","score":"5","colour":"#0000FF"}, {"name":"Patient & Carers","score":"3","colour":"#00FF00"}, {"name":"Consultants","score":"1","colour":"#FF0000"}, {"name":"Allied Health Professionals and Cancer specialist nurses","score":"4","colour":"#F0FFF0"}]} ``` |
| Matrix radio button: No previous data to show (single-matrix-noprev)                | ![Single display (matrix) no previous values](Documents/MatrixSingleNoPrev.png)     | ```@DELPHI={"type": "single-matrix-noprev", "groups":[{"name":"Blah","score":"5","colour":"#0000FF"}, {"name":"Patient & Carers","score":"3","colour":"#00FF00"}, {"name":"Consultants","score":"1","colour":"#FF0000"}, {"name":"Allied Health Professionals and Cancer specialist nurses","score":"4","colour":"#F0FFF0"}]} ```                                                                         |
| Matrix radio button: No previous data to show (single-matrix-noprev-embed) embedded | ![Single display (matrix) no previous values](Documents/MatrixSingleNoPrevEmbed.png) | ```@DELPHI={"type": "single-matrix-noprev-embed", "groups":[{"name":"Blah","score":"5","colour":"#0000FF"}, {"name":"Patient & Carers","score":"3","colour":"#00FF00"}, {"name":"Consultants","score":"1","colour":"#FF0000"}, {"name":"Allied Health Professionals and Cancer specialist nurses","score":"4","colour":"#F0FFF0"}]} ```                                                                   |


## Bar
A bar chart showing the distribution of responses for each stakeholder group.

**Notes**:
- If using a "Multiple Choice - Radio Buttons (Single Answer) radio button" type field, then use the "bar" types.
- If you have a matrix of fields, then you need to use the "bar-matrix" types.
- All "bar" types can be used in embedded fields.
- If you are embedding matrix fields, then you need to use the "bar-matrix-****-embed" types.

| Display type                                                                    | Example output                                                                 | Actiontag to use                                                                                                                                                                                                                                                                                |
|---------------------------------------------------------------------------------|--------------------------------------------------------------------------------|-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Radio button: Highlight and pre-select the previous value (bar)                 | ![Bar display (radio) select](Documents/BarDisplayWithPrev.png)                | ``` @DELPHI={"type": "bar", "preRound":"[round_1__just_ques_arm_1][radio_1]", "groups":[{"name":"Blah","score":"9,8,7,6,5,4,3,2,1","colour":"#0000FF"}, {"name":"Oops","score":"1,2,3,4,5,4,3,2,1","colour":"#0FF0FF"}]} ```                                                                    |
| Radio button: Highlight the previous value (bar)                                | ![Bar display (radio) highlight](Documents/HighlightBar.png)                   | ``` @DELPHI={"type": "bar", "preRound":"[round_1__just_ques_arm_1][radio_1]", "onlyHighlightprevious": "1", "groups":[{"name":"Blah","score":"9,8,7,6,5,4,3,2,1","colour":"#0000FF"}, {"name":"Oops","score":"1,2,3,4,5,4,3,2,1","colour":"#0FF0FF"}]}```                                       |
| Radio button: No previous data to show (bar-noprev)                             | ![Bar display (radio) no previous values](Documents/BarNoPrev.png)             | ``` @DELPHI={"type": "bar-noprev", "groups":[{"name":"Blah","score":"9,8,7,6,5,4,3,2,1","colour":"#0000FF"}, {"name":"Oops","score":"1,2,3,4,5,4,3,2,1","colour":"#0FF0FF"}]} ```                                                                                                               |
| Radio button: No previous data to show (bar) embedded                           | ![Bar display (radio) no previous values](Documents/BarNoPrevEmbed.png)        | ``` @DELPHI={"type": "bar", "preRound":"[round_1__just_ques_arm_1][radio_1]", "onlyHighlightprevious": "1", "groups":[{"name":"Blah","score":"9,8,7,6,5,4,3,2,1","colour":"#0000FF"}, {"name":"Oops","score":"1,2,3,4,5,4,3,2,1","colour":"#0FF0FF"}]} ```                                      |
| Matrix radio button: Highlight and pre-select the previous value (matrix-bar)   | ![Bar display (matrix) select](Documents/MatrixBar.png)                        | ``` @DELPHI={"type": "matrix-bar", "preRound":"[round_1__just_ques_arm_1][radio_1]", "onlyHighlightprevious": "1", "groups":[{"name":"Blah","score":"9,8,7,6,5,4,3,2,1","colour":"#0000FF"}, {"name":"Oops","score":"1,2,3,4,5,4,3,2,1","colour":"#0FF0FF"}]} ```                               |
| Matrix radio button: Highlight the previous value (matrix-bar)                  | ![Bar display (matrix) highlight](Documents/MatrixHighlightBar.png)            | ``` @DELPHI={"type": "matrix-bar", "preRound":"[round_1__just_ques_arm_1][radio_1]", "onlyHighlightprevious": "1", "onlyHighlightprevious": "1", "groups":[{"name":"Blah","score":"9,8,7,6,5,4,3,2,1","colour":"#0000FF"}, {"name":"Oops","score":"1,2,3,4,5,4,3,2,1","colour":"#0FF0FF"}]} ``` |
| Matrix radio button: No previous data to show (matrix-bar-noprev)               | ![Bar display (matrix) no previous values](Documents/MatrixBarNoPrev.png)      | ``` @DELPHI={"type": "matrix-bar-noprev", "groups":[{"name":"Blah","score":"9,8,7,6,5,4,3,2,1","colour":"#0000FF"}, {"name":"Oops","score":"1,2,3,4,5,4,3,2,1","colour":"#0FF0FF"}]} ```                                                                                                        |
| Matrix radio button: No previous data to show (matrix-bar-noprev-embed) embedded | ![Bar display (matrix) no previous values](Documents/MatrixBarNoPrevEmbed.png) | ``` @DELPHI={"type": "matrix-bar-noprev-embed", "groups":[{"name":"Blah","score":"9,8,7,6,5,4,3,2,1","colour":"#0000FF"}, {"name":"Oops","score":"1,2,3,4,5,4,3,2,1","colour":"#0FF0FF"}]} ```                                                                                                  |
| Matrix radio button: Highlight the previous value (matrix-bar-embed) embedded | ![Bar display (matrix) highlight](Documents/MatrixBarEmbed.png)                | ``` @DELPHI={"type": "matrix-bar-embed", "preRound":"[round_1__just_ques_arm_1][radio_1]", "onlyHighlightprevious": "1", "onlyHighlightprevious": "1", "groups":[{"name":"Blah","score":"9,8,7,6,5,4,3,2,1","colour":"#0000FF"}, {"name":"Oops","score":"1,2,3,4,5,4,3,2,1","colour":"#0FF0FF"}]} ```                                                                                                         |

## Options
**Notes** 
- All options are case-sensitive.
- UK English spelling.

| Key | Description | Options                                                                           |
| --- | ----------- |-----------------------------------------------------------------------------------|
| type | The type of display being offered | single, single-noprev                                                             |
| preRound | The field in the previous round holding the participants score to this question in the format [event][field] | This option is only needed if you wish to include a score from the previous round |
| onlyHighlightprevious |If set to one only highlight the previous score, else highlight and select | This option is only needed if you wish to include a score from the previous round |
| groups | An array of the stakeholder groups, score to be assigned and colour to display the score in. | this array must contain the following options, name, score and colour |
| name | The name of the stakeholder group, used as a label in the table of previous scores. | |
| score | If using the "single" display then this is the cell of options to highlight with a single colour, if you are using the "bar" display this this should be the height of each option in the bar chart. you do not need to specify the value each score corresponds to as the system works that out. | |
| colour | The colour to display the score in, this is a hex colour code, e.g. #FF0000 for red. | |


## Example REDCap project
If you download the example [REDCap project](ExampleDelphiProject_v2.0_02Jun2026.REDCap.xml) and add to your REDCap 
instance, you can see all the options in place along with all of the options.

# Acknowledging
If you use this module in anger, please reference it as:

Barber, V.S., Calvert, C. & Appelbe, D.E. Novel way of displaying Delphi responses when collecting through the REDCap data collection system. Trials 27, 57 (2026). https://doi.org/10.1186/s13063-026-09440-w

# Troubleshooting
In the first instance please check the formatting of your JSON actiontag. If you are using embedded fields, ensure that the actiontag is correctly formatted and that the field names are correct. If you are still experiencing issues, please contact the support team.

# Third-party
This module ships the following third-party library, unmodified.

| Library | Version | Licence | Source | Shipped as |
| ------- | ------- | ------- | ------ | ---------- |
| Apache ECharts | 6.1.0 | Apache License 2.0 | npm package `echarts@6.1.0`, file `dist/echarts.min.js` | `scripts/echarts-6.1.0.min.js` |

- npm integrity of `echarts@6.1.0`: `sha512-q0yaFPggC9FUdsWH4blavRWFmxdrIodbkoKNAjJudAI6CA9gNPxHtV2RcZNEepZVlk4yvBYkOkbk6HIVpIyHZA==`
- SHA-256 of `scripts/echarts-6.1.0.min.js`: `b66b25aeb4df84e33199dc21694014d336d222cbd9deb0e5a7c14bd6aa0d0fd0` (check with `shasum -a 256 scripts/echarts-6.1.0.min.js`)
- Licence text: shipped unmodified from the npm package in `licenses/echarts-6.1.0/`: `LICENSE` (Apache License 2.0, including the list of subcomponents), `NOTICE`, and `LICENSE-d3` (BSD 3-Clause licence of the d3.js code embedded in ECharts; the package keeps it at `licenses/LICENSE-d3`). The licence header is also kept at the top of the shipped file.
- Notice: Apache ECharts, Copyright 2017-2026 The Apache Software Foundation. This product includes software developed at The Apache Software Foundation (https://www.apache.org/).

# Changelog
| Version | Date        | Description                                                                                            |
| ------- |-------------|--------------------------------------------------------------------------------------------------------|
| 2.1.0 | 21Dec2026 | Security, data and compatibility update; all users should upgrade. Fixed a pre-selected previous rating being saved as blank unless the participant clicked it (since 1.1.1), updated ECharts to 6.1.0, moved to External Module framework 16, removed the unused legacy scripts delphi.js and delphi2.js, made the page footer show the installed module version and raised the minimum REDCap version to 14.6.4 |
| 2.0 | 02Jun2026 | Added code to facilitate using these features in embedded fields and an option to display the previous selected value but NOT select it | 
| 1.3 | 27Jun2025 | Multiple bar charts and display in a Matrix question. Added in the ability not to show previous values |
| 1.2 | 03 Mar 2025 | Added a bar chart                                                                                      |
|1.1 | 24 Feb 2025 | Added matrix display                                                                                   |
| 1.0 | 16 Jan 2025 | Intial release                                                                                         |