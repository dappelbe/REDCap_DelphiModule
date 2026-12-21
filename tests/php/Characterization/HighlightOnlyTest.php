<?php

namespace Tests\Characterization;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Group;
use Tests\Support\CharacterizationTestCase;
use Tests\Support\OdmProject;
use Tests\Support\Oracle;
use Tests\Support\TinyProject;

/**
 * C-P6: groups['highlight_only'] is true only when "onlyHighlightprevious" is the STRING "1"
 * or "true" (strict ===); anything else, including the number 1 and JSON true, gives false.
 *
 * @quirk the number 1 and JSON true are ignored (not in the plan's deferred list).
 */
#[Group('C-P6')]
#[Group('quirk')]
final class HighlightOnlyTest extends CharacterizationTestCase
{
    /**
     * @return array<string, array{0: mixed, 1: bool}>
     */
    public static function values(): array
    {
        return [
            '"1"' => ['1', true],
            '"true"' => ['true', true],
            '1 (number)' => [1, false],
            'true (JSON boolean)' => [true, false],
            '"0"' => ['0', false],
            '0 (number)' => [0, false],
            '"TRUE"' => ['TRUE', false],
            '"yes"' => ['yes', false],
            '" 1" (leading space)' => [' 1', false],
            '"" (empty)' => ['', false],
            'null' => [null, false],
        ];
    }

    #[DataProvider('values')]
    public function testOnlyTheStrings1AndTrueEnableHighlightOnly(mixed $value, bool $expected): void
    {
        $result = $this->runTiny(['q' => TinyProject::delphi([
            'type' => 'single', 'preRound' => TinyProject::PREV, 'onlyHighlightprevious' => $value, 'groups' => TinyProject::groups(),
        ])]);

        $this->assertCompleted($result);
        $this->assertSame($expected, $result->element('q')['groups']['highlight_only']);
    }

    public function testMissingKeyGivesFalse(): void
    {
        $result = $this->runTiny(['q' => TinyProject::delphi(['type' => 'single', 'preRound' => TinyProject::PREV, 'groups' => TinyProject::groups()])]);

        $this->assertCompleted($result);
        $this->assertFalse($result->element('q')['groups']['highlight_only']);
    }

    /** Oracle: fields annotated "onlyHighlightprevious": "1" are true, the others false. */
    #[Group('oracle')]
    public function testOracleExampleFields(): void
    {
        $settings = Oracle::page('17.3.37', 'data-entry-default_display-r1')['settings']['elements'];
        $this->assertSame(
            ['single' => false, 'single_3' => true, 'single_4' => true, 'single_2' => false, 'single_5' => true],
            array_map(static fn (array $e): bool => $e['groups']['highlight_only'], $settings),
        );

        $result = $this->exampleRunner()->dataEntry('default_display', '1', OdmProject::ROUND_2);
        $this->assertCompleted($result, [
            'Warning: Undefined array key "preRound"',
            'Deprecated: preg_match_all(): Passing null to parameter #2 ($subject) of type string is deprecated',
        ]);
        $this->assertSame(
            array_map(static fn (array $e): bool => $e['groups']['highlight_only'], $settings),
            array_map(static fn (array $e): bool => $e['groups']['highlight_only'], $result->settings['elements']),
        );
    }
}
