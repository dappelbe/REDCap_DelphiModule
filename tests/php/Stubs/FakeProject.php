<?php

namespace Tests\Stubs;

/**
 * Stand-in for REDCap's global $Proj (\Project), dev-only.
 *
 * Shapes follow REDCap:
 *   $metadata[field_name]          = ['field_name' => ..., 'form_name' => ..., 'misc' => <annotation>, ...]
 *   $forms[form_name]['fields']    = [field_name => label, ...] (in form order)
 *   $events[arm_num]['events']     = [event_id => ['descrip' => ..., ...], ...] (keyed by ARM, then event id)
 *   $eventsForms[event_id]         = [form_name, ...] (forms designated for the event)
 *   $eventInfo[event_id]           = ['arm_id' => ..., 'arm_num' => ..., 'name' => ..., ...]
 *   $uniqueEventNames              = [unique_event_name => event_id, ...]
 *   $repeatingForms[event_id]      = [form_name => true, ...]
 *   $repeatingEvents               = [event_id, ...]
 *
 * Note: \Project keeps $uniqueEventNames as [event_id => unique name]; this stub keeps
 * the flipped map, and getUniqueEventNames() returns the \Project shape. The module
 * only uses the methods.
 */
class FakeProject
{
    public $project_id = null;
    public $metadata = [];
    public $forms = [];
    public $events = [];
    public $eventsForms = [];
    public $eventInfo = [];
    public $longitudinal = false;
    public $multiple_arms = false;
    public $numArms = 1;
    public $numEvents = 0;
    public $firstEventId = null;
    public $firstForm = null;
    public $table_pk = null;
    public $uniqueEventNames = [];
    public $repeatingForms = [];
    public $repeatingEvents = [];

    /**
     * Like \Project: array_search() over [event_id => unique name], so the event id
     * (int) or false.
     */
    public function getEventIdUsingUniqueEventName($unique_event_name)
    {
        return array_search($unique_event_name, $this->getUniqueEventNames());
    }

    /**
     * Like \Project: [event_id => unique name], or one event's unique name.
     */
    public function getUniqueEventNames($event_id = null)
    {
        $names = array_flip($this->uniqueEventNames);

        if ($event_id === null) {
            return $names;
        }

        return $names[$event_id] ?? null;
    }

    public function isRepeatingForm($event_id, $form)
    {
        if ($form == '') {
            return false;
        }

        return isset($this->repeatingForms[$event_id][$form]);
    }

    public function isRepeatingEvent($event_id)
    {
        return in_array($event_id, $this->repeatingEvents, false);
    }
}
