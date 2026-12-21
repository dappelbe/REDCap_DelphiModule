<?php

namespace Tests\Security;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Group;
use Tests\Support\CharacterizationTestCase;
use Tests\Support\OdmProject;

/**
 * P3: a hook called for an instrument that is not a form of the project (with $_GET['page'] equal
 * to it, as REDCap would set it) prints the module scripts and nothing else: no settings, no
 * getData() call, no PHP warnings and no exception.
 *
 * Red on v2.0: $Proj->forms['no_such_form'] raises two warnings, then array_keys(null) throws a
 * TypeError in CheckForTags() (the framework catches and logs it).
 */
#[Group('security')]
#[Group('P3')]
final class UnknownInstrumentTest extends CharacterizationTestCase
{
    private const UNKNOWN = 'no_such_form';

    /**
     * @return array<string, array{0: string}>
     */
    public static function hooks(): array
    {
        return ['data entry' => ['dataEntry'], 'survey' => ['survey']];
    }

    #[DataProvider('hooks')]
    public function testUnknownInstrumentPrintsScriptsOnly(string $hook): void
    {
        $result = $this->exampleRunner()->$hook(self::UNKNOWN, '1', OdmProject::ROUND_2);
        $this->assertSame(self::UNKNOWN, $result->get['page'], 'HookRunner sets $_GET[page] to the instrument, as REDCap does');

        $this->assertSame(
            ['issues' => [], 'exception' => null],
            [
                'issues' => $result->issues,
                'exception' => $result->exception ? $result->exception::class . ': ' . $result->exception->getMessage() : null,
            ],
            'an unknown $instrument must raise no PHP warnings and no exception',
        );
        $this->assertCompleted($result);
        $this->assertModuleScripts($result);
        $this->assertNull($result->settingsSource, 'no settings for an unknown instrument');
        $this->assertSame([], $result->getDataCalls, 'no getData() call for an unknown instrument');
    }
}
