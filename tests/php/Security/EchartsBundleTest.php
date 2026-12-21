<?php

namespace Tests\Security;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Group;
use Tests\Support\CharacterizationTestCase;
use Tests\Support\ExampleExpectations;
use Tests\Support\OdmProject;

/**
 * P7: both hooks load the ECharts bundle scripts/echarts-6.1.0.min.js (the file name agreed with
 * Phase 1C, which ships the file) first, and nothing in their output refers to an ECharts 5
 * bundle. Checked with and without settings, and for the Shibboleth URL variant.
 *
 * Red on v2.0: the hooks load scripts/echarts-5.5.6.min.js (whose content is ECharts 5.6.0).
 */
#[Group('security')]
#[Group('P7')]
final class EchartsBundleTest extends CharacterizationTestCase
{
    use ExampleExpectations;

    private const ECHARTS = 'scripts/echarts-6.1.0.min.js';

    /**
     * @return array<string, array{0: string, 1: string, 2: string|null, 3: int, 4: string}>
     */
    public static function pages(): array
    {
        $rows = [];
        foreach (['table', 'shibboleth'] as $authMeth) {
            $rows["data entry with settings ($authMeth)"] = ['dataEntry', 'default_display', '1', OdmProject::ROUND_2, $authMeth];
            $rows["survey with settings ($authMeth)"] = ['survey', 'default_display', '1', OdmProject::ROUND_2, $authMeth];
            $rows["data entry, form without Delphi fields ($authMeth)"] = ['dataEntry', 'round_1', '1', OdmProject::ROUND_1, $authMeth];
            $rows["survey, new record ($authMeth)"] = ['survey', 'default_display', null, OdmProject::ROUND_2, $authMeth];
        }

        return $rows;
    }

    #[DataProvider('pages')]
    public function testHooksLoadEcharts610AndNoEcharts5(string $hook, string $form, ?string $record, int $eventId, string $authMeth): void
    {
        $shibboleth = $authMeth === 'shibboleth';
        $result = $this->exampleRunner()->withAuthMeth($authMeth)->$hook($form, $record, $eventId);

        $this->assertNoException($result);
        $this->assertSame(
            self::urls([self::ECHARTS], $shibboleth)[0],
            $result->scripts[0] ?? null,
            'the first module script must be ' . self::ECHARTS,
        );
        $this->assertStringNotContainsString('echarts-5', $result->raw, 'the hook output must not reference an ECharts 5 bundle');
        $this->assertModuleScripts($result, $shibboleth);
        $this->assertCompleted($result, $record !== null && $form === 'default_display' ? self::v20Issues($form) : []);
    }
}
