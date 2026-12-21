<?php

namespace Tests\Security;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Group;
use Tests\Support\CharacterizationTestCase;
use Tests\Support\ExampleExpectations;
use Tests\Support\OdmProject;
use Tests\Support\Oracle;

/**
 * P2 (hardening): both hooks build the settings from the form named by their $instrument
 * argument, whatever the request parameter $_GET['page'] says (another form, a form without
 * "@DELPHI" fields, empty or absent). The module no longer trusts a request parameter for scope.
 *
 * REDCap sets $_GET['page'] to the hook's form on data entry and survey pages, so the two agree
 * on live pages (pinned by C-P1 and C-P2); this test makes them disagree on purpose.
 *
 * P1 (survey pages get other instruments' settings) was dropped in the re-plan: with a
 * REDCap-faithful HookRunner it passes on v2.0, so it cannot be a red test. C-P2
 * (SurveyOracleTest) pins that behaviour and must stay green.
 *
 * Red on v2.0: process() and CheckForTags() read $_GET['page'], and without it scan every form
 * in $Proj->metadata.
 */
#[Group('security')]
#[Group('P2')]
final class InstrumentScopeTest extends CharacterizationTestCase
{
    use ExampleExpectations;

    private const RECORD = '1';

    /**
     * @return array<string, array{0: string, 1: string, 2: string|null}> hook, $instrument, $_GET['page'] (null: absent)
     */
    public static function pageMismatches(): array
    {
        $rows = [];
        foreach (['data entry' => 'dataEntry', 'survey' => 'survey'] as $label => $hook) {
            $rows["$label: page is another Delphi form"] = [$hook, 'bar_matrix_display', 'matrix_single_display'];
            $rows["$label: page is a form without Delphi fields"] = [$hook, 'bar_matrix_display', 'round_1'];
            $rows["$label: page absent"] = [$hook, 'bar_matrix_display', null];
            $rows["$label: page empty"] = [$hook, 'bar_matrix_display', ''];
            $rows["$label: instrument without Delphi fields, page a Delphi form"] = [$hook, 'round_1', 'default_display'];
        }

        return $rows;
    }

    /**
     * The settings are exactly those of the $instrument's own data entry page (oracle), in form
     * order; an instrument without "@DELPHI" fields gets no settings.
     */
    #[DataProvider('pageMismatches')]
    public function testHookInstrumentWinsOverThePageParameter(string $hook, string $instrument, ?string $page): void
    {
        $oracle = Oracle::page('17.3.37', 'data-entry-' . $instrument . '-r' . self::RECORD);
        $result = $this->exampleRunner()
            ->withGet(['page' => $page])
            ->$hook($instrument, self::RECORD, $oracle['meta']['eventId']);

        $this->assertNoException($result);
        $this->assertSame(
            self::delphiFieldsOf($instrument),
            $result->elementNames(),
            sprintf(
                "settings must hold the \"@DELPHI\" fields of the hook's \$instrument (%s) only, not those chosen by \$_GET['page'] (%s)",
                $instrument,
                $page === null ? 'absent' : var_export($page, true),
            ),
        );
        $this->assertSame(
            self::withoutHtmlEscaping($oracle['settings']),
            self::withoutHtmlEscaping($result->settings),
            "settings equal the $instrument data entry page's (oracle)",
        );
        $this->assertCompleted($result, self::v20Issues($instrument));
        $this->assertModuleScripts($result);
        $this->assertCount($oracle['settings'] === null ? 0 : 1, $result->getDataCalls);
    }

    /**
     * @return list<string> fields of $form with an "@DELPHI=" annotation, in form order
     */
    private static function delphiFieldsOf(string $form): array
    {
        $proj = OdmProject::example();

        return array_values(array_filter(
            array_keys($proj->forms[$form]['fields']),
            static fn (string $field): bool => str_contains((string) $proj->metadata[$field]['misc'], '@DELPHI='),
        ));
    }
}
