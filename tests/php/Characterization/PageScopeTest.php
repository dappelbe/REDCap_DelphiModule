<?php

namespace Tests\Characterization;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Group;
use Tests\Support\CharacterizationTestCase;
use Tests\Support\ExampleExpectations;
use Tests\Support\OdmProject;
use Tests\Support\Oracle;
use TypeError;

/**
 * C-P2b: v2.0 chooses the fields to scan from $_GET['page'], not from the hook's $instrument
 * argument (REDCapDelphi.php lines 42 and 126):
 *   - $_GET['page'] empty or missing -> every field in $Proj->metadata (all forms);
 *   - $_GET['page'] set -> that form, whatever $instrument says;
 *   - $_GET['page'] not a form -> PHP warnings, then a TypeError (no settings).
 * REDCap always sets $_GET['page'] to the current form on data entry and survey pages, so none
 * of this shows on a live page today (C-P1, C-P2).
 *
 * @flip 1B 1B makes both hooks use their $instrument argument (hardening): the fallback to
 *          $Proj->metadata and the $_GET['page'] lookup go away, and an unknown instrument gives
 *          no settings and no warnings.
 */
#[Group('C-P2b')]
#[Group('flip-1B')]
final class PageScopeTest extends CharacterizationTestCase
{
    use ExampleExpectations;

    private const DISPLAY_FORMS = ['default_display', 'default_matrix_display', 'matrix_single_display', 'bar_matrix_display'];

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
     * Without $_GET['page'] the settings hold every form's "@DELPHI" fields in metadata order,
     * with the values each form's data entry page shows (oracle, same record).
     */
    #[DataProvider('withoutPage')]
    public function testWithoutPageEveryFormsFieldsAreSent(string $hook, string $record, ?string $page): void
    {
        $result = $this->exampleRunner()
            ->withGet(['page' => $page])
            ->$hook('bar_matrix_display', $record, OdmProject::ROUND_2);

        $expected = ['elements' => []];
        $issues = [];
        foreach (self::DISPLAY_FORMS as $form) {
            $oracle = Oracle::page('17.3.37', "data-entry-$form-r$record");
            $expected['elements'] += $oracle['settings']['elements'];
            $issues = array_merge($issues, self::v20Issues($form));
        }

        $this->assertNoException($result);
        $this->assertIssues($issues, $result);
        $this->assertCount(21, $result->elementNames());
        $this->assertSame(array_keys($expected['elements']), $result->elementNames(), 'metadata order');
        $this->assertSame($expected, $result->settings);
    }

    /**
     * @return array<string, array{0: string}>
     */
    public static function hooks(): array
    {
        return ['data entry' => ['dataEntry'], 'survey' => ['survey']];
    }

    /** $_GET['page'] wins over the $instrument argument. */
    #[DataProvider('hooks')]
    public function testPageWinsOverTheInstrumentArgument(string $hook): void
    {
        $result = $this->exampleRunner()
            ->withGet(['page' => 'matrix_single_display'])
            ->$hook('bar_matrix_display', '1', OdmProject::ROUND_2);

        $this->assertCompleted($result, self::v20Issues('matrix_single_display'));
        $this->assertSame(['bar_1', 'bar_2', 'bar_3', 'bar_4'], $result->elementNames());
        $this->assertSame(
            Oracle::page('17.3.37', 'data-entry-matrix_single_display-r1')['settingsSource'],
            $result->settingsSource,
        );
    }

    /** A page that is not a form: two warnings, then CheckForTags() throws; scripts only. */
    #[DataProvider('hooks')]
    public function testUnknownPageThrows(string $hook): void
    {
        $result = $this->exampleRunner()
            ->withGet(['page' => 'no_such_form'])
            ->$hook('no_such_form', '1', OdmProject::ROUND_2);

        $this->assertIssues([
            'Warning: Undefined array key "no_such_form"',
            'Warning: Trying to access array offset on null',
        ], $result);
        $this->assertThrew(TypeError::class, 'array_keys(): Argument #1 ($array) must be of type array, null given', $result);
        $this->assertModuleScripts($result);
        $this->assertNull($result->settingsSource);
        $this->assertSame([], $result->getDataCalls);
    }
}
