<?php

namespace OCTRU\REDCapDelphi;

use ExternalModules\AbstractExternalModule;

class REDCapDelphi
    extends AbstractExternalModule
{

    function redcap_data_entry_form($project_id, $record, $instrument, $event_id, $group_id, $repeat_instance) {
        $this->includeAssets();
        $this->process($project_id, $record, $instrument, $event_id);
    }

    function redcap_survey_page($project_id, $record, $instrument, $event_id, $group_id, $survey_hash, $response_id, $repeat_instance) {
        $this->includeAssets();
        $this->process($project_id, $record, $instrument, $event_id);
    }

    protected function includeAssets() {
        $this->includeJs('scripts/echarts-6.1.0.min.js');
        $this->includeJs('scripts/REDCapDelphi_Class_v2.0.js');
        $this->includeJs('scripts/REDCapDelphi_jQuery_v2.0.js');
    }

    function process($project_id, $record, $instrument, $current_event_id) {
        global $Proj;
        $hastag = false;

         $config = [
             'elements' => [],
         ];
        $tag = '@DELPHI';
        if ( $this->CheckForTags($Proj, $project_id, $record, $tag, (string)$instrument) ) {
            $hastag = true;
            $data = \REDCap::getData($project_id, 'array', $record);
            $fields = $Proj->forms[$instrument]['fields'];
            foreach (array_keys($fields) as $field_name) {
                $field_info = $Proj->metadata[$field_name];
                $misc = $field_info['misc'];
                $loc = strpos('__' . $misc . '__', $tag . '=');
                if ($loc > 0) {
                    //-- We have the tag that we need so remove any text before this.
                    $misc = trim(substr($misc, $loc + strlen($tag) -1));
                    //-- do we have another tag?
                    $loc = strpos($misc, '@');
                    if ( $loc > 0 ) {
                        $misc = trim(substr($misc, 0, $loc));
                    }
                    $params = json_decode(trim($misc), true);
                    $elmt = $field_name;
                    $displayType = 'single';
                    if ( array_key_exists('type', $params) ) {
                        $displayType = $params['type'];
                    }
                    $onlyHighlight = false;
                    if ( array_key_exists('onlyHighlightprevious', $params) ) {
                        if ( $params['onlyHighlightprevious'] === "1" || $params['onlyHighlightprevious'] === "true" ) {
                            $onlyHighlight = true;
                        }
                    }
                    $lastRoundVal = $params['preRound'];
                    $current_score = '';
                    if (preg_match_all('/(?:\[([a-z0-9][_a-z0-9]*)\])?\[([a-z][_a-zA-Z0-9:\(\)-]*)\](\[(\d+)\])?/',
                        $lastRoundVal,
                        $fieldMatches,
                        PREG_PATTERN_ORDER)) {
                        $event_id = $Proj->getEventIdUsingUniqueEventName($fieldMatches[1][0]);
                        if ( count($Proj->events) == 1) {
                            $event_id = array_keys($Proj->events[array_keys($Proj->events)[0]]['events'])[0];
                        }
                        if (empty($event_id)) {
                             // Fallback to current event if none specified or found
                             $event_id = $current_event_id;
                        }
                        $lastRoundVal = $data[$record][$event_id][$fieldMatches[2][0]];
                        //-- Now check if we have a value for this round, if we do, we will display that value,
                        // whilst highlighting the previous value.
                        if ( isset($data[$record][$current_event_id][$field_name]) ) {
                            $current_score = $data[$record][$current_event_id][$field_name];
                        }
                    }
                    //-- Now process groups
                    $groups = [];
                    // Stored answers pass through escape(): the JS only compares them with radio
                    // values, and REDCap codes ([A-Za-z0-9_.-] or numbers) are unchanged by it.
                    $groups['prevscore'] = $this->escape($lastRoundVal);
                    $groups['current_score'] = $this->escape($current_score);
                    $groups['highlight_only'] = $onlyHighlight;
                    foreach( $params['groups'] as $grp) {
                        $groups['group'][] = ['name' => $grp['name'], "score" => $grp['score'], "colour" => $grp['colour']];
                    }
                    $config['elements'][$elmt]['type'] = $displayType;
                    $config['elements'][$elmt]['groups'] = $groups;
                }
            }
        }

        if ( $hastag ) {
            $this->setJsSettings($config);
        }
    }


    /***
     * @param $Proj -> The data we need
     * @param $project_id -> project id
     * @param $record -> record id
     * @param $actiontags -> The tags we are looking for
     * @param $instrument -> The form to scan: the instrument REDCap passed to the hook
     * @return bool -> True/False if the tag is found; false for a form not in the project
     */
    public function CheckForTags($Proj, $project_id, $record, $actiontags, string $instrument) {
        if ( is_null($Proj)
            || empty($project_id)
            || empty($record)
            || empty($actiontags)
            || !isset($Proj->forms[$instrument])
        ) {
            return false;
        } else {
            //-- ================================================================== --//
            //-- Check if we have a field with the action tags we are interested in
            //-- ================================================================== --//
            $fields = $Proj->forms[$instrument]['fields'];
            foreach (array_keys($fields) as $field_name) {
                $field_info = $Proj->metadata[$field_name];
                $misc = $field_info['misc'];
                if (strpos('__' . $misc, $actiontags) > 0) {
                    return true;
                }
            }
            return false;
        }
    }

    protected function includeJs($path) {
        // For shib installations, it is necessary to use the API endpoint for resources
        global $auth_meth;
        $ext_path = $auth_meth == 'shibboleth' ? $this->getUrl($path, true, true) : $this->getUrl($path);
        echo '<script src="' . $ext_path . '"></script>';
    }

    /**
     * Raw strings, script-context safe: < > & ' " inside strings are sent as \u003C \u003E \u0026
     * \u0027 \u0022, so nothing in the settings can end the script. HTML safety is the JS layer's
     * job (text APIs).
     */
    protected function setJsSettings(array $settings) {
        $json = json_encode($settings, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT);
        echo '<script>REDCapDelphi = ' . ($json === false ? '{}' : $json) . ';</script>';
    }

}
