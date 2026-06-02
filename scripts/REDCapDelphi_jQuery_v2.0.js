/**
 * REDCapDelphi_jQuery.js
 *
 * This file contains custom jQuery functions for REDCapDelphi.
 * It provides additional functionality to enhance the user experience.
 *
 * This file replaces the file delphi2.js in previous releases of this module.
 *
 * @author Duncan Appelbe (duncan.appelbe@ndorms.ox.ac.uk)
 * @version 2.0
 */

$(document).ready(function(){
    if (typeof REDCapDelphi === 'undefined' || typeof REDCapDelphi.elements === 'undefined') {
        console.warn('REDCapDelphi or REDCapDelphi.elements object is missing.');
        return;
    }

    let elmts = REDCapDelphi.elements;
    const rcd = new REDCapDelphiClass();
    rcd.addModuleVersion();
    $.each(elmts, function(key, value){
        switch(value.type){
            case 'bar-noprev':
                rcd.delphi_display_results_bar(key,value.groups.group, false);
                break;
            case 'bar':
                rcd.delphi_highlight_td(key,value.groups.prevscore, value.groups.current_score, value.groups.highlight_only);
                rcd.delphi_display_results_bar(key,value.groups.group);
                break;
            case 'matrix-bar-noprev':
                rcd.delphi_display_results_matrix_bar(key,value.groups.group, false);
                break;
            case 'matrix-bar':
                rcd.delphi_highlight_td(key,value.groups.prevscore, value.groups.current_score, value.groups.highlight_only);
                rcd.delphi_display_results_matrix_bar(key,value.groups.group);
                break;
            case 'matrix-bar-noprev-embed':
                rcd.delphi_display_results_matrix_bar(key,value.groups.group, false, true);
                break;
            case 'matrix-bar-embed':
                rcd.delphi_highlight_td(key,value.groups.prevscore, value.groups.current_score, value.groups.highlight_only);
                rcd.delphi_display_results_matrix_bar(key,value.groups.group, false, true);
                break;
            case 'single-matrix-noprev':
                rcd.delphi_display_results_matrix(key,value.groups.group, false);
                break;
            case 'single-matrix':
                rcd.delphi_highlight_td(key,value.groups.prevscore, value.groups.current_score, value.groups.highlight_only);
                rcd.delphi_display_results_matrix(key,value.groups.group);
                break;
            case 'single-matrix-noprev-embed':
                rcd.delphi_display_results_matrix(key,value.groups.group, false, true);
                break;
            case 'single-matrix-embed':
                rcd.delphi_highlight_td(key,value.groups.prevscore, value.groups.current_score, value.groups.highlight_only);
                rcd.delphi_display_results_matrix(key,value.groups.group, false, true);
                break;
            case 'single-noprev':
                rcd.delphi_display_results(key,value.groups.group, false, true);
                break;
            case 'single':
            default:
                rcd.delphi_highlight_td(key,value.groups.prevscore, value.groups.current_score, value.groups.highlight_only);
                rcd.delphi_display_results(key,value.groups.group);
                break;
        }
    });
})