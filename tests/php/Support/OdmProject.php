<?php

namespace Tests\Support;

use RuntimeException;
use SimpleXMLElement;
use Tests\Stubs\FakeProject;

/**
 * Builds a FakeProject (REDCap's global $Proj) from a REDCap ODM project XML export (dev-only).
 *
 * What REDCapDelphi.php reads from $Proj, and how it is modelled here (shapes as in
 * \Project::loadMetadata() and \Project::loadEvents(), REDCap 17.3.37):
 *   - metadata[field]['misc']       redcap:FieldAnnotation exactly as parsed from the XML, or
 *                                   null when the field has none (NULL column in redcap_metadata)
 *   - forms[form]['fields']         [field => label] in field order (FormDef -> ItemGroupRef ->
 *                                   ItemRef document order, as REDCap exports field_order)
 *   - events[arm_num]['events']     [event_id => [...]] in REDCap's order (arm_num, day_offset, descrip)
 *   - getEventIdUsingUniqueEventName() via the unique event names
 * Also filled for SeedData and the record shape: element_type, element_enum (REDCap's
 * "code, label \n code, label" with a literal backslash-n), element_label, grid_name,
 * eventsForms, eventInfo, longitudinal, firstEventId, firstForm, table_pk.
 *
 * Event ids do not exist in the XML. Pass [unique_event_name => event_id]; events not in the
 * map are numbered on from the highest given id (or from 1). The example project defaults to
 * the ids of the live oracle project (522, 523), so harness and oracle agree.
 */
final class OdmProject
{
    public const EXAMPLE_XML = __DIR__ . '/../../../ExampleDelphiProject_v2.0_02Jun2026.REDCap.xml';

    /** Event ids of the example project on the live REDCap the oracle was captured from. */
    public const EXAMPLE_EVENT_IDS = [
        'round_1__just_ques_arm_1' => 522,
        'round_2__with_grap_arm_1' => 523,
    ];

    public const ROUND_1 = 522;
    public const ROUND_2 = 523;

    private const NS_REDCAP = 'https://projectredcap.org';

    /** @var array<string, FakeProject> parsed projects, cloned on every request */
    private static array $cache = [];

    /**
     * The example project with the live event ids (or others, e.g. to prove nothing depends on them).
     *
     * @param array<string, int> $eventIds unique event name => event id
     */
    public static function example(array $eventIds = self::EXAMPLE_EVENT_IDS): FakeProject
    {
        return self::fromFile(self::EXAMPLE_XML, $eventIds);
    }

    /**
     * @param array<string, int> $eventIds unique event name => event id
     */
    public static function fromFile(string $path, array $eventIds = [], int $projectId = 1): FakeProject
    {
        $key = realpath($path) . '|' . json_encode($eventIds) . '|' . $projectId;
        if (!isset(self::$cache[$key])) {
            $xml = @file_get_contents($path);
            if ($xml === false) {
                throw new RuntimeException("Cannot read ODM file $path");
            }
            self::$cache[$key] = self::fromXml($xml, $eventIds, $projectId);
        }

        // FakeProject only holds arrays and scalars, so a shallow clone is a full copy.
        return clone self::$cache[$key];
    }

    /**
     * @param array<string, int> $eventIds unique event name => event id
     */
    public static function fromXml(string $xml, array $eventIds = [], int $projectId = 1): FakeProject
    {
        $odm = new SimpleXMLElement($xml);
        $study = $odm->Study;
        $mdv = $study->MetaDataVersion;

        $proj = new FakeProject();
        $proj->project_id = $projectId;

        self::loadMetadata($proj, $mdv);
        self::loadEvents($proj, $mdv, $eventIds);

        return $proj;
    }

    private static function loadMetadata(FakeProject $proj, SimpleXMLElement $mdv): void
    {
        $itemGroups = [];
        foreach ($mdv->ItemGroupDef as $group) {
            $itemGroups[(string) $group['OID']] = $group;
        }
        $items = [];
        foreach ($mdv->ItemDef as $item) {
            $items[(string) $item['OID']] = $item;
        }
        $codeLists = [];
        foreach ($mdv->CodeList as $codeList) {
            $choices = [];
            foreach ($codeList->CodeListItem as $choice) {
                $label = (string) $choice->Decode->TranslatedText;
                $choices[] = $choice['CodedValue'] . ', ' . $label;
            }
            $codeLists[(string) $codeList['OID']] = implode(' \n ', $choices);
        }

        $order = 0;
        $formNumber = 0;
        foreach ($mdv->FormDef as $formDef) {
            $form = (string) $formDef->attributes(self::NS_REDCAP)->FormName;
            $proj->forms[$form] = [
                'form_number' => ++$formNumber,
                'menu' => (string) $formDef['Name'],
                'has_branching' => 0,
                'fields' => [],
            ];
            $firstFieldOfForm = true;
            foreach ($formDef->ItemGroupRef as $groupRef) {
                $group = $itemGroups[(string) $groupRef['ItemGroupOID']];
                foreach ($group->ItemRef as $itemRef) {
                    $item = $items[(string) $itemRef['ItemOID']];
                    $rc = $item->attributes(self::NS_REDCAP);
                    $field = (string) $rc->Variable;
                    $label = (string) $item->Question->TranslatedText;
                    $codeListRef = $item->CodeListRef;
                    $enum = $codeListRef->count() ? ($codeLists[(string) $codeListRef['CodeListOID']] ?? null) : null;
                    $branching = isset($rc->BranchingLogic) ? (string) $rc->BranchingLogic : null;

                    $proj->metadata[$field] = [
                        'project_id' => $proj->project_id,
                        'field_name' => $field,
                        'form_name' => $form,
                        'form_menu_description' => $firstFieldOfForm ? (string) $formDef['Name'] : null,
                        'field_order' => ++$order,
                        'element_preceding_header' => isset($rc->SectionHeader) ? (string) $rc->SectionHeader : null,
                        'element_type' => (string) $rc->FieldType,
                        'element_label' => $label,
                        'element_enum' => $enum,
                        'element_validation_type' => isset($rc->TextValidationType) ? (string) $rc->TextValidationType : null,
                        'branching_logic' => $branching,
                        'field_req' => ((string) $itemRef['Mandatory']) === 'Yes' ? '1' : '0',
                        'custom_alignment' => isset($rc->CustomAlignment) ? (string) $rc->CustomAlignment : null,
                        'grid_name' => isset($rc->MatrixGroupName) ? (string) $rc->MatrixGroupName : null,
                        'misc' => isset($rc->FieldAnnotation) ? (string) $rc->FieldAnnotation : null,
                    ];
                    $proj->forms[$form]['fields'][$field] = $label;
                    if ($branching !== null && $branching !== '') {
                        $proj->forms[$form]['has_branching'] = 1;
                    }
                    if ($proj->table_pk === null) {
                        $proj->table_pk = $field;
                        $proj->firstForm = $form;
                    }
                    $firstFieldOfForm = false;
                }
            }
        }
    }

    /**
     * @param array<string, int> $eventIds
     */
    private static function loadEvents(FakeProject $proj, SimpleXMLElement $mdv, array $eventIds): void
    {
        $rows = [];
        foreach ($mdv->StudyEventDef as $eventDef) {
            $rc = $eventDef->attributes(self::NS_REDCAP);
            $forms = [];
            foreach ($eventDef->FormRef as $formRef) {
                $forms[] = (string) $formRef->attributes(self::NS_REDCAP)->FormName;
            }
            $rows[] = [
                'unique' => (string) $rc->UniqueEventName,
                'descrip' => (string) $rc->EventName,
                'custom_event_label' => (string) $rc->CustomEventLabel,
                'arm_num' => (int) $rc->ArmNum,
                'arm_name' => (string) $rc->ArmName,
                'day_offset' => (string) $rc->DayOffset,
                'offset_min' => (string) $rc->OffsetMin,
                'offset_max' => (string) $rc->OffsetMax,
                'forms' => $forms,
            ];
        }

        $isLongitudinal = $rows !== [];
        if (!$isLongitudinal) {
            // Classic project: REDCap still has one arm with one event, holding every form.
            $rows[] = [
                'unique' => 'event_1_arm_1', 'descrip' => 'Event 1', 'custom_event_label' => '',
                'arm_num' => 1, 'arm_name' => 'Arm 1', 'day_offset' => '0', 'offset_min' => '0',
                'offset_max' => '0', 'forms' => array_keys($proj->forms),
            ];
        }

        // \Project::loadEvents(): order by arm_num, day_offset, descrip.
        usort($rows, static fn (array $a, array $b): int => [$a['arm_num'], (float) $a['day_offset'], $a['descrip']]
            <=> [$b['arm_num'], (float) $b['day_offset'], $b['descrip']]);

        $nextId = $eventIds === [] ? 1 : max($eventIds) + 1;
        $armIds = [];
        $eventNumber = 0;
        $currentArm = null;
        foreach ($rows as $row) {
            $eventId = $eventIds[$row['unique']] ?? $nextId++;
            $arm = $row['arm_num'];
            $armIds[$arm] ??= count($armIds) + 1;
            $eventNumber = $currentArm === $arm ? $eventNumber + 1 : 1;
            $currentArm = $arm;

            $proj->events[$arm]['name'] = $row['arm_name'];
            $proj->events[$arm]['id'] = $armIds[$arm];
            $proj->events[$arm]['events'][$eventId] = [
                'day_offset' => $row['day_offset'],
                'offset_min' => $row['offset_min'],
                'offset_max' => $row['offset_max'],
                'descrip' => $row['descrip'],
            ];
            $proj->eventInfo[$eventId] = [
                'arm_id' => $armIds[$arm],
                'arm_num' => $arm,
                'arm_name' => $row['arm_name'],
                'day_offset' => $row['day_offset'],
                'offset_min' => $row['offset_min'],
                'offset_max' => $row['offset_max'],
                'event_number' => $eventNumber,
                'name' => $row['descrip'],
                'name_ext' => $row['descrip'],
                'custom_event_label' => $row['custom_event_label'],
            ];
            $proj->eventsForms[$eventId] = $row['forms'];
            $proj->uniqueEventNames[$row['unique']] = $eventId;
            $proj->firstEventId ??= $eventId;
        }

        $proj->numEvents = count($proj->eventInfo);
        $proj->numArms = count($proj->events);
        $proj->longitudinal = $isLongitudinal && $proj->numEvents > 1;
        $proj->multiple_arms = $isLongitudinal && $proj->numArms > 1;
    }
}
