/**
 * REDCapDelphi_Class_v2.0.js
 *
 * This file contains the REDCapDelphi class definition.
 * It provides a framework for managing REDCapDelphi functionality.
 *
 * This file replaces the file delphi2.js in previous releases of this module.
 *
 * @class REDCapDelphiClass
 * @author Duncan Appelbe (duncan.appelbe@ndorms.ox.ac.uk)
 * @version 2.0
 */

class REDCapDelphiClass {
     delay(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }
     async clearGreenHighlight() {
        await this.delay(500);
        $('form#form #questiontable tr td.greenhighlight').removeClass('greenhighlight');
    }
     delphi_highlight_td(elmt, previous_score, current_score, highlight_only = false) {
        if (!elmt) {
            return;
        }

        if (current_score !== null && current_score != null && current_score !== '') {
            $('input[name="' + elmt + '___radio"][value="' + current_score + '"]').prop("checked", true);
        } else if (previous_score !== null && previous_score != null && previous_score !== '' && highlight_only === false) {
            $('input[name="' + elmt + '___radio"][value="' + previous_score + '"]').prop("checked", true);
        }

        if (previous_score !== null && previous_score != null && previous_score !== '') {
            $('input[name="' + elmt + '___radio"][value="' + previous_score + '"]').parent().css('background-color', '#FFC20A');
        }
    }

     delphi_display_results(elmt, groups, showText = true) {
        let tdCtr = 0;
        let values = [];
        //-- put the TD's in place
        $('[name='+elmt+']').nextAll('.choicehoriz')
            .each(function() {
                $(this).wrap('<td style="border: 1px dotted #999;"></td>')
                tdCtr++;
                let val = $(this).find('.mc').first().text();
                values.push(val);
            })
        //-- now add the "You" element
        $('<td>Your rating</td>').insertBefore($('[name='+elmt+']').next('td'));
        //--Now wrap in a tr
        $('[name='+elmt+']').nextAll('td').wrapAll('<tr></tr>')

        let rowText = '';
        if ( showText ) {
            rowText = '<tr><td colspan="13" style="font-weight:normal;"><p>You previously rated this topic as follows:</p></td></tr>';
        } else {
             rowText = '<tr><td colspan="13" style="font-weight:normal;"><p>&#160;</p></td></tr>';
         }
         $(rowText).insertBefore($('[name=' + elmt + ']').next('tr'));

        $.each(groups, function(key, value){
            rowText = '<tr><td>' + value.name + '<br/><br/></td>';
            for (let i = 0; i < tdCtr; i++ ) {
                if ( values[i] == value.score ) {
                    rowText += '<td style="border: 1px dotted #999; background-color: ' + value.colour + '"></td>';
                } else {
                    rowText += '<td style="border: 1px dotted #999;"></td>';
                }
            }
            rowText += '</tr>';
            $(rowText).insertBefore($('[name='+elmt+']').next('tr'));
        });

        let rowText2 = '<tr><td></td>';
        for (let i = 0; i < tdCtr; i++ ) {
            rowText2 += '<td style="font-weight:normal; text-align: center;">' + values[i] + '</td>';
        }
        rowText2 += '</tr>';

        $(rowText2).insertBefore($('[name='+elmt+']').next('tr'));
        //-- Now wrap in a table
        $('[name='+elmt+']').nextAll('tr').wrapAll('<table class="nogreen"></table>');

        if ( showText ) {
            rowText = '<tr><td colspan="13" style="font-weight:normal;"><p>Please now consider your previous rating; if you wish to change this, please select your new rating. Please then click \'next page\' to move to the next topic</p></td></tr>';
        } else {
            rowText = '<tr><td colspan="13" style="font-weight:normal;"><p>&#160;</p></td></tr>';
        }
         $(rowText).insertAfter($('[name=' + elmt + ']').next('table').find('tr:last'));
        //-- now disable the greenhighlight
        $('.nogreen, .smalllink').on('click', function(){
            $('form#form #questiontable tr td.greenhighlight').removeClass('greenhighlight');
        });

        this.clearGreenHighlight();

    }

     delphi_display_results_matrix(elmt,groups, showPrev = true, embedded = false) {
        let locRow = $('#' + elmt + '-tr');
        if (locRow.length === 0) {
            locRow = $('[name="' + elmt + '"]').closest('tr');
        }
        let labelHtml = $('[data-mlm-field="' + elmt + '"][data-mlm-type="label"]').html();
        if (typeof labelHtml === 'undefined') {
            labelHtml = '';
        }
        $('<tr class="labelmatrix col-12" style="display: table-row; border-bottom: none;"><td colspan="2">' + labelHtml + '</td></tr>').insertBefore(locRow);

        let tdCtr = $('[name='+elmt+'___radio]').length;
        let values = [];

        $('[name='+elmt+'___radio]').each( function() { values.push($(this).prop('value'))});

        let rowText = '';
        $.each(groups, function(key, value){
            rowText = '<tr><td style="padding:2px 0;">'
                + value.name
                + '</td>';
            for (let i = 0; i < tdCtr; i++ ) {
                if ( values[i] == value.score ) {
                    rowText += '<td  class="" style="border: 1px solid black; background-color: ' + value.colour + '">&#160;</td>';
                } else {
                    rowText += '<td  class="" style="border: 1px dotted black;">&#160;</td>';
                }
            }
            rowText += '</tr>';
            $(rowText).insertBefore($('[name="' + elmt + '___radio"]').first().parent().parent());
        });

        if (embedded) {
            const style = document
                .querySelector('input[name="' + elmt + '"]')
                .closest('td')
                .getAttribute('style');

            $('<td class="data choicematrix" style="' + style + '">&#160;</td>').insertBefore($('[name="' + elmt + '___radio"]').first().parent());
        }

        $('[data-mlm-field="' + elmt + '"][data-mlm-type="label"]').html('Your rating')
        if ( showPrev) {
            rowText = '<tr><td colspan="13" style="font-weight:normal;"><p>Please now consider your previous rating; if you wish to change this, please select your new rating. Please then click \'next page\' to move to the next topic</p></td></tr>';
            let locRow = $('#' + elmt + '-tr');
            if (locRow.length === 0) {
                locRow = $('[name="' + elmt + '"]').closest('tr');
            }
            locRow.find('table').first().append(rowText)
        }
        this.clearGreenHighlight();
    }

     delphi_display_results_bar(elmt,groups, showPrev = true) {
        let tdCtr = $('[name='+elmt+'___radio]').length;
        let values = [];

        $('[name='+elmt+'___radio]').each( function() { values.push($(this).prop('value'))});

        $('[name='+elmt+']').nextAll('.choicehoriz').each(function() {
            $(this).wrap('<td style="border: 1px dotted #999;"></td>')
        });

        $('<span><b>Your rating</b>&#160;&#160;&#160;&#160;</span>').insertAfter('[name="' + elmt + '"]');

        //$('[data-mlm-field="' + elmt + '"][data-mlm-type="label"]').html('Your rating')
        //rowText = '<tr><td colspan="13" style="font-weight:normal;"><p>Please now consider your previous rating; if you wish to change this, please select your new rating. Please then click \'next page\' to move to the next topic</p></td></tr>';
        $.each(groups, function(key, value) {
            let graph = '<div id="' + elmt + '-' + key + '-graph" class="' + elmt + '-' + key + '-graph" style="height:300px;"></div>';
            $(graph).insertAfter('[name="' + elmt + '"]');
            let data = value.score.split(',');
            let graphClass = elmt + '-' + key + '-graph';
            let chartEl = $('.' + graphClass)[0];
            if (!chartEl) {
                //console.error('Could not find graph element using class: .' + graphClass);
                // Try finding by ID
                chartEl = document.getElementById(elmt + '-' + key + '-graph');
                if (chartEl) {
                    //console.log('Found graph element by ID instead of class');
                } else {
                    //console.error('Still could not find graph element by ID: #' + elmt + '-' + key + '-graph');
                    //console.log('DOM around locRow:', locRow.html());
                    return;
                }
            }
            let myChart = echarts.init(chartEl);
            let option = {
                title: [
                    {
                        left: 'center',
                        text: value.name,
                    },
                ],
                tooltip: {},
                xAxis: {
                    data: values,
                },
                yAxis: {},
                color: [value.colour],
                series: [
                    {
                        name: value.name,
                        type: 'bar',
                        data: data,
                    }
                ]
            };
            // Display the chart using the configuration items and data just specified.
            myChart.setOption(option);
        });


        if ( showPrev ) {
            let rowText = '<tr><td colspan="13" style="font-weight:normal;"><p>Please now consider your previous rating; if you wish to change this, please select your new rating. Please then click \'next page\' to move to the next topic</p></td></tr>';
            $(rowText).insertBefore('#' + elmt + '_MDLabel')
        }

        this.clearGreenHighlight();
    }

     delphi_display_results_matrix_bar(elmt,groups, show_prev = true, embed = false) {
        let tdCtr = $('[name='+elmt+'___radio]').length;
        let values = [];

        $('[name='+elmt+'___radio]').each( function() { values.push($(this).prop('value'))});

        $('[name='+elmt+']').nextAll('.choicehoriz').each(function() {
            $(this).wrap('<td style="border: 1px dotted #999;"></td>')
        });
        $('<td>Your rating</td>').insertBefore($('[name='+elmt+']').next('td'));

        //$('[data-mlm-field="' + elmt + '"][data-mlm-type="label"]').html('Your rating')
        //rowText = '<tr><td colspan="13" style="font-weight:normal;"><p>Please now consider your previous rating; if you wish to change this, please select your new rating. Please then click \'next page\' to move to the next topic</p></td></tr>';
        $.each(groups, function(key, value) {
            let locRow = '';
            if (embed) {
                locRow = $('[name="' + elmt + '___radio"]').first().closest('table');
                locRow.before(
                    '  <table role="presentation" cellspacing="0" class="headermatrix" style="width:100%" >' +
                    '   <tbody>' +
                    '    <tr>' +
                    '     <td class="matrix_first_col_hdr"></td>' +
                    '     <td style="width:75%;">' +
                    '      <div id="' + elmt + '-m' + key + '-graph" class="' + elmt + '-m' + key + '-graph" style="height:300px; width: 100%;"></div>' +
                    '     </td>' +
                    '    </tr>' +
                    '   </tbody>' +
                    '  </table>');
            } else {
                locRow = $('[name="' + elmt + '"]').closest('td.labelmatrix');
                locRow.prepend('<tr style="display: table-row;">' +
                    ' <td class="labelmatrix col-12" colspan="2" style="padding:10px 0 0;vertical-align:bottom;">' +
                    '  <table role="presentation" cellspacing="0" class="headermatrix" style="width:100%" >' +
                    '   <tbody>' +
                    '    <tr>' +
                    '     <td class="matrix_first_col_hdr"></td>' +
                    '     <td style="width:75%;">' +
                    '      <div id="' + elmt + '-m' + key + '-graph" class="' + elmt + '-m' + key + '-graph" style="height:300px; width: 100%;"></div>' +
                    '     </td>' +
                    '    </tr>' +
                    '   </tbody>' +
                    '  </table>' +
                    ' </td>' +
                    '</tr>');
            }

            let data = value.score.split(',');
            //console.log('Initializing matrix bar chart for ' + elmt + '-m' + key + ' with data: ', data);
            let graphClass = elmt + '-m' + key + '-graph';
            let chartEl = $('.' + graphClass)[0];
            if (!chartEl) {
                //console.error('Could not find matrix graph element using class: .' + graphClass);
                // Try finding by ID
                chartEl = document.getElementById(elmt + '-m' + key + '-graph');
                if (chartEl) {
                    //console.log('Found matrix graph element by ID instead of class');
                } else {
                    //console.error('Still could not find matrix graph element by ID: #' + elmt + '-m' + key + '-graph');
                    return;
                }
            }
            let myChart = echarts.init(chartEl);
            let option = {
                title: [
                    {
                        left: 'center',
                        text: value.name,
                    },
                ],
                tooltip: {},
                xAxis: {
                    data: values,
                },
                yAxis: {},
                color: [value.colour],
                series: [
                    {
                        name: value.name,
                        type: 'bar',
                        data: data,
                    }
                ]
            };
            // Display the chart using the configuration items and data just specified.
            myChart.setOption(option);
        });
        if ( show_prev ) {
            let rowText = '<tr><td colspan="13" style="font-weight:normal;"><p>Please now consider your previous rating; if you wish to change this, please select your new rating. Please then click \'next page\' to move to the next topic</p></td></tr>';
            $(rowText).insertBefore('#' + elmt + '_MDLabel')
        }

        this.clearGreenHighlight();
    }

    addModuleVersion() {
        let footer = $('#footer');
        if (footer.length) {
            let moduleDir = 'REDCap_DelphiModule_v2.0';
            let version = moduleDir.split('_v')[1];
            footer.append('<span> - DelphiModule v' + version + '</span>');
        } else {
            let south = $('#south');
            if (south.length) {
                let moduleDir = 'REDCap_DelphiModule_v2.0';
                let version = moduleDir.split('_v')[1];
                south.find('td:last').append('<span class="mx-1">-</span><span class="nowrap">DelphiModule v' + version + '</span>');
            }
        }
    }

}