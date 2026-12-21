<?php

namespace Tests\Characterization;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Group;
use Tests\Support\CharacterizationTestCase;
use Tests\Support\ExampleExpectations;
use Tests\Support\OdmProject;
use Tests\Support\Oracle;

/**
 * C-P2b: both hooks choose the fields to scan from their $instrument argument; the request
 * parameter $_GET['page'] plays no part:
 *   - $_GET['page'] empty or missing -> the $instrument form's fields only;
 *   - $_GET['page'] set to another form -> still the $instrument form;
 *   - $instrument not a form of the project -> scripts only: no settings, no PHP warnings, no
 *     exception.
 * REDCap always sets $_GET['page'] to the current form on data entry and survey pages, so live
 * pages show the same settings as before (C-P1, C-P2). Security tests P2 and P3 check the same.
 *
 * @flip 1B old (v2.0, REDCapDelphi.php lines 42 and 126): $_GET['page'] chose the form, whatever
 *          $instrument said; without it every field in $Proj->metadata (all forms) was scanned; a
 *          page that is not a form gave two warnings, then a TypeError (no settings).
 *          new: as above (hardening: the hooks use their $instrument argument).
 */
#[Group('C-P2b')]
#[Group('flip-1B')]
final class PageScopeTest extends CharacterizationTestCase
{
    use ExampleExpectations;

    /**
     * @return array<string, array{0: string, 1: string, 2: string|null}>
     */
    public static function withoutPage(): array
    {
        return [
            'survey, record 1, no page' => ['survey', '1', null],
            'survey, record 3, no page' => ['survey', '3', null],
            'survey, record 1, empty page' => ['survey', '1', ''],
            'data entry, record 1, no page' => ['dataEntry', '1', null],
            'data entry, record 3, empty page' => ['dataEntry', '3', ''],
        ];
    }

    /**
     * Without $_GET['page'] the settings hold the $instrument form's "@DELPHI" fields only, in
     * form order, with the values that form's data entry page shows (oracle, same record).
     *
     * @flip 1B old: testWithoutPageEveryFormsFieldsAreSent, every form's fields (21, metadata
     *          order); new: the 6 fields of bar_matrix_display.
     */
    #[DataProvider('withoutPage')]
    public function testWithoutPageOnlyTheInstrumentFormsFieldsAreSent(string $hook, string $record, ?string $page): void
    {
        $result = $this->exampleRunner()
            ->withGet(['page' => $page])
            ->$hook('bar_matrix_display', $record, OdmProject::ROUND_2);
        $oracle = Oracle::page('17.3.37', "data-entry-bar_matrix_display-r$record");

        $this->assertCompleted($result, self::v20Issues('bar_matrix_display'));
        $this->assertCount(6, $result->elementNames());
        $this->assertSame(array_keys($oracle['settings']['elements']), $result->elementNames(), 'form order');
        $this->assertSame(self::withoutHtmlEscaping($oracle['settings']), $result->settings);
    }

    /**
     * @return array<string, array{0: string}>
     */
    public static function hooks(): array
    {
        return ['data entry' => ['dataEntry'], 'survey' => ['survey']];
    }

    /**
     * The $instrument argument wins over $_GET['page'].
     *
     * @flip 1B old: testPageWinsOverTheInstrumentArgument, the page's form (matrix_single_display:
     *          bar_1..bar_4); new: the instrument's form (bar_matrix_display: mat_bar_01..06),
     *          byte-identical to its oracle data entry page.
     */
    #[DataProvider('hooks')]
    public function testInstrumentArgumentWinsOverThePage(string $hook): void
    {
        $result = $this->exampleRunner()
            ->withGet(['page' => 'matrix_single_display'])
            ->$hook('bar_matrix_display', '1', OdmProject::ROUND_2);

        $this->assertCompleted($result, self::v20Issues('bar_matrix_display'));
        $this->assertSame(['mat_bar_01', 'mat_bar_02', 'mat_bar_03', 'mat_bar_04', 'mat_bar_05', 'mat_bar_06'], $result->elementNames());
        $this->assertSame(
            Oracle::page('17.3.37', 'data-entry-bar_matrix_display-r1')['settingsSource'],
            $result->settingsSource,
        );
    }

    /**
     * An instrument that is not a form of the project (with $_GET['page'] equal to it): scripts
     * only, no settings, no getData() call, no PHP issues.
     *
     * @flip 1B old: testUnknownPageThrows, two warnings ("Undefined array key", "Trying to access
     *          array offset on null"), then a TypeError from array_keys(null) in CheckForTags();
     *          new: no warnings, no exception.
     */
    #[DataProvider('hooks')]
    public function testUnknownInstrumentPrintsScriptsOnly(string $hook): void
    {
        $result = $this->exampleRunner()
            ->withGet(['page' => 'no_such_form'])
            ->$hook('no_such_form', '1', OdmProject::ROUND_2);

        $this->assertCompleted($result);
        $this->assertModuleScripts($result);
        $this->assertNull($result->settingsSource);
        $this->assertSame([], $result->getDataCalls);
    }
}
