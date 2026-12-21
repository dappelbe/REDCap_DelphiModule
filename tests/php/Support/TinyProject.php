<?php

namespace Tests\Support;

use Tests\Stubs\FakeProject;

/**
 * Small hand-made projects for unit characterization cases (dev-only).
 *
 * Same shapes as OdmProject. Every form gets REDCap's "<form>_complete" field last, the
 * first form starts with "record_id", and every non-record_id field is a radio with
 * choices 1..5. Every form is designated on every event.
 */
final class TinyProject
{
    /** Default layout: one arm, two events. */
    public const TWO_EVENTS = [1 => [10 => 'round_1_arm_1', 11 => 'round_2_arm_1']];

    /** preRound pointing at field "prev" in round 1 (see CharacterizationTestCase::runTiny()). */
    public const PREV = '[round_1_arm_1][prev]';

    /**
     * @param array<string, array<string, string|null>> $forms form => [field => annotation (misc) or null], in order
     * @param array<int, array<int, string>> $arms arm_num => [event_id => unique event name], in REDCap event order
     */
    public static function make(array $forms, array $arms = self::TWO_EVENTS): FakeProject
    {
        $proj = new FakeProject();
        $proj->project_id = 1;

        $order = 0;
        $formNumber = 0;
        foreach ($forms as $form => $fields) {
            $menu = ucwords(str_replace('_', ' ', $form));
            $proj->forms[$form] = ['form_number' => ++$formNumber, 'menu' => $menu, 'has_branching' => 0, 'fields' => []];
            if ($formNumber === 1) {
                $fields = ['record_id' => null] + $fields;
                $proj->table_pk = 'record_id';
                $proj->firstForm = $form;
            }
            $fields[$form . '_complete'] = null;

            $first = true;
            foreach ($fields as $field => $misc) {
                [$type, $enum] = match (true) {
                    $field === 'record_id' => ['text', null],
                    $field === $form . '_complete' => ['select', '0, Incomplete \n 1, Unverified \n 2, Complete'],
                    default => ['radio', '1, 1 \n 2, 2 \n 3, 3 \n 4, 4 \n 5, 5'],
                };
                $proj->metadata[$field] = [
                    'project_id' => 1,
                    'field_name' => $field,
                    'form_name' => $form,
                    'form_menu_description' => $first ? $menu : null,
                    'field_order' => ++$order,
                    'element_preceding_header' => null,
                    'element_type' => $type,
                    'element_label' => $field,
                    'element_enum' => $enum,
                    'element_validation_type' => null,
                    'branching_logic' => null,
                    'field_req' => '0',
                    'custom_alignment' => null,
                    'grid_name' => null,
                    'misc' => $misc,
                ];
                $proj->forms[$form]['fields'][$field] = $field;
                $first = false;
            }
        }

        $armId = 0;
        foreach ($arms as $armNum => $events) {
            $armId++;
            $proj->events[$armNum] = ['name' => "Arm $armNum", 'id' => $armId, 'events' => []];
            $number = 0;
            foreach ($events as $eventId => $unique) {
                $proj->events[$armNum]['events'][$eventId] = [
                    'day_offset' => (string) $number, 'offset_min' => '0', 'offset_max' => '0', 'descrip' => $unique,
                ];
                $proj->eventInfo[$eventId] = [
                    'arm_id' => $armId, 'arm_num' => $armNum, 'arm_name' => "Arm $armNum", 'day_offset' => (string) $number,
                    'offset_min' => '0', 'offset_max' => '0', 'event_number' => ++$number, 'name' => $unique,
                    'name_ext' => $unique, 'custom_event_label' => '',
                ];
                $proj->eventsForms[$eventId] = array_keys($forms);
                $proj->uniqueEventNames[$unique] = $eventId;
                $proj->firstEventId ??= $eventId;
            }
        }
        $proj->numEvents = count($proj->eventInfo);
        $proj->numArms = count($proj->events);
        $proj->longitudinal = $proj->numEvents > 1;
        $proj->multiple_arms = $proj->numArms > 1;

        return $proj;
    }

    /**
     * An "@DELPHI=" annotation for $params, as a project designer would type it.
     *
     * @param array<string, mixed> $params
     */
    public static function delphi(array $params, string $before = '', string $after = ''): string
    {
        return $before . '@DELPHI=' . json_encode($params, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) . $after;
    }

    /**
     * Two plain groups, as in the README.
     *
     * @return list<array{name: string, score: string, colour: string}>
     */
    public static function groups(): array
    {
        return [
            ['name' => 'Clinicians', 'score' => '4', 'colour' => '#0000FF'],
            ['name' => 'Patients', 'score' => '2', 'colour' => '#00FF00'],
        ];
    }
}
