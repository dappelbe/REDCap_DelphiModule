<?php

namespace Tests\Characterization;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Group;
use Tests\Stubs\FakeProject;
use Tests\Support\CharacterizationTestCase;
use Tests\Support\HookRunner;
use Tests\Support\OdmProject;
use Tests\Support\Oracle;
use Tests\Support\SeedData;
use Tests\Support\TinyProject;

/**
 * C-P4: when the hooks print scripts but no settings, and CheckForTags().
 *
 * process() prints settings only if CheckForTags() finds "@DELPHI" in the annotation of a
 * field on the page; CheckForTags() returns false for a null $Proj or an empty() project id,
 * record or tag. No settings also means no getData() call.
 */
#[Group('C-P4')]
final class NoSettingsTest extends CharacterizationTestCase
{
    /**
     * @return array<string, array{0: array<string, mixed>}>
     */
    public static function round1Pages(): array
    {
        return array_filter(
            Oracle::pages('data-entry'),
            static fn (array $row): bool => $row[0]['meta']['form'] === 'round_1',
        );
    }

    /**
     * A form without "@DELPHI" fields (round_1): live REDCap shows the three scripts and no
     * settings (the start-up script then warns in the console).
     *
     * @param array<string, mixed> $page
     */
    #[DataProvider('round1Pages')]
    #[Group('oracle')]
    public function testFormWithoutDelphiFieldsPrintsScriptsOnly(array $page): void
    {
        $this->assertNull($page['settings']);
        $this->assertNull($page['settingsSource']);
        $this->assertCount(3, Oracle::moduleScripts($page));

        $meta = $page['meta'];
        $result = $this->exampleRunner()->dataEntry($meta['form'], $meta['record'], $meta['eventId']);

        $this->assertCompleted($result);
        $this->assertCount(3, $result->scripts);
        $this->assertNull($result->settingsSource);
        $this->assertSame([], $result->getDataCalls);
    }

    /**
     * @return array<string, array{0: string, 1: string}>
     */
    public static function displayForms(): array
    {
        $rows = [];
        foreach (['default_display', 'default_matrix_display', 'matrix_single_display', 'bar_matrix_display'] as $form) {
            $rows["data entry $form"] = ['dataEntry', $form];
            $rows["survey $form"] = ['survey', $form];
        }

        return $rows;
    }

    /** New record (REDCap passes $record = null): scripts, no settings, no getData(). */
    #[DataProvider('displayForms')]
    public function testNewRecordPrintsScriptsOnly(string $hook, string $form): void
    {
        $result = $this->exampleRunner()->$hook($form, null, OdmProject::ROUND_2);

        $this->assertCompleted($result);
        $this->assertModuleScripts($result);
        $this->assertNull($result->settingsSource);
        $this->assertSame([], $result->getDataCalls);
    }

    /**
     * @return array<string, array{0: FakeProject|null, 1: int|string, 2: string|null}>
     */
    public static function emptyInputs(): array
    {
        $proj = OdmProject::example();

        return [
            'no $Proj' => [null, 37, '1'],
            'project id 0' => [$proj, 0, '1'],
            'record ""' => [$proj, 37, ''],
        ];
    }

    #[DataProvider('emptyInputs')]
    public function testEmptyInputsPrintScriptsOnly(?FakeProject $proj, int|string $projectId, ?string $record): void
    {
        $runner = $this->runner($proj, SeedData::example(), $projectId);
        foreach (['dataEntry', 'survey'] as $hook) {
            $result = $runner->$hook('default_display', $record, OdmProject::ROUND_2);
            $this->assertCompleted($result);
            $this->assertCount(3, $result->scripts);
            $this->assertNull($result->settingsSource, $hook);
            $this->assertSame([], $result->getDataCalls);
        }
    }

    /**
     * A record named "0" is valid in REDCap, but empty('0') is true, so it never gets settings.
     *
     * @quirk not in the plan's deferred list; found while characterizing (CheckForTags() uses empty()).
     */
    #[Group('quirk')]
    public function testRecordNamedZeroGetsNoSettings(): void
    {
        $proj = TinyProject::make(['f' => ['q' => TinyProject::delphi(['type' => 'single', 'preRound' => '[round_1_arm_1][q]', 'groups' => TinyProject::groups()])]]);
        $data = SeedData::fromRows($proj, [['record_id' => '0', 'redcap_event_name' => 'round_1_arm_1', 'q' => '3']]);

        $zero = $this->runner($proj, $data)->dataEntry('f', '0', 11);
        $this->assertCompleted($zero);
        $this->assertNull($zero->settingsSource);

        $data = SeedData::fromRows($proj, [['record_id' => '00', 'redcap_event_name' => 'round_1_arm_1', 'q' => '3']]);
        $doubleZero = $this->runner($proj, $data)->dataEntry('f', '00', 11);
        $this->assertCompleted($doubleZero);
        $this->assertSame('3', $doubleZero->element('q')['groups']['prevscore']);
    }

    /**
     * @return array<string, array{0: bool, 1: FakeProject|null, 2: mixed, 3: mixed, 4: mixed, 5: string, 6: string|null}>
     *         expected, $Proj, project id, record, tag, $instrument, $_GET['page'] (null: absent)
     */
    public static function checkForTagsCases(): array
    {
        $proj = OdmProject::example();

        return [
            'tag on the instrument form' => [true, $proj, 37, '1', '@DELPHI', 'default_display', null],
            'no tag on the instrument form' => [false, $proj, 37, '1', '@DELPHI', 'round_1', null],
            'instrument not a form' => [false, $proj, 37, '1', '@DELPHI', 'no_such_form', null],
            'instrument ""' => [false, $proj, 37, '1', '@DELPHI', '', null],
            'page ignored: tag on the page form only' => [false, $proj, 37, '1', '@DELPHI', 'round_1', 'default_display'],
            'page ignored: tag on the instrument form only' => [true, $proj, 37, '1', '@DELPHI', 'default_display', 'round_1'],
            'other tag found the same way' => [true, $proj, 37, '1', '@DELPHI=', 'bar_matrix_display', null],
            'tag not used on the instrument form' => [false, $proj, 37, '1', '@HIDDEN', 'default_display', null],
            'null $Proj' => [false, null, 37, '1', '@DELPHI', 'default_display', null],
            'project id 0' => [false, $proj, 0, '1', '@DELPHI', 'default_display', null],
            'project id ""' => [false, $proj, '', '1', '@DELPHI', 'default_display', null],
            'project id null' => [false, $proj, null, '1', '@DELPHI', 'default_display', null],
            'record null' => [false, $proj, 37, null, '@DELPHI', 'default_display', null],
            'record ""' => [false, $proj, 37, '', '@DELPHI', 'default_display', null],
            'record "0"' => [false, $proj, 37, '0', '@DELPHI', 'default_display', null],
            'tag ""' => [false, $proj, 37, '1', '', 'default_display', null],
        ];
    }

    /**
     * CheckForTags() called directly (it is public). The hook-level tests above cover the same
     * branches as black boxes.
     *
     * @flip 1B old: CheckForTags($Proj, $project_id, $record, $tag) scanned the form named by
     *          $_GET['page'], or every field of the project without it (cases "no page: any form
     *          has the tag" true, "tag not used anywhere" false); new: a required fifth parameter
     *          $instrument names the form to scan, $_GET['page'] is ignored, and a form that is not
     *          in the project gives false (cases above).
     */
    #[DataProvider('checkForTagsCases')]
    #[Group('flip-1B')]
    public function testCheckForTags(bool $expected, ?FakeProject $proj, mixed $projectId, mixed $record, mixed $tag, string $instrument, ?string $page): void
    {
        $_GET = $page === null ? [] : ['page' => $page];
        $module = HookRunner::newModule();

        $this->assertSame($expected, $module->CheckForTags($proj, $projectId, $record, $tag, $instrument));
    }
}
