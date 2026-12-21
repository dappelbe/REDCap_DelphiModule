<?php

namespace Tests\Characterization;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Group;
use Tests\Support\CharacterizationTestCase;
use Tests\Support\TinyProject;

/**
 * C-P5: elements[field]['type'] is the annotation's "type" as written, 'single' when the key
 * is missing. PHP does not check it; the JS dispatcher decides what to draw.
 */
#[Group('C-P5')]
final class DisplayTypeTest extends CharacterizationTestCase
{
    /**
     * @return array<string, array{0: string}>
     */
    public static function types(): array
    {
        $rows = [];
        foreach ([
            'single', 'single-noprev', 'single-matrix', 'single-matrix-noprev', 'single-matrix-embed',
            'single-matrix-noprev-embed', 'bar', 'bar-noprev', 'matrix-bar', 'matrix-bar-noprev',
            'matrix-bar-embed', 'matrix-bar-noprev-embed', 'pie', 'Single', '',
        ] as $type) {
            $rows["\"$type\""] = [$type];
        }

        return $rows;
    }

    #[DataProvider('types')]
    public function testTypeIsKeptAsWritten(string $type): void
    {
        $result = $this->runTiny(['q' => TinyProject::delphi(['type' => $type, 'preRound' => TinyProject::PREV, 'groups' => TinyProject::groups()])]);

        $this->assertCompleted($result);
        $this->assertSame($type, $result->element('q')['type']);
    }

    public function testMissingTypeDefaultsToSingle(): void
    {
        $result = $this->runTiny(['q' => TinyProject::delphi(['preRound' => TinyProject::PREV, 'groups' => TinyProject::groups()])]);

        $this->assertCompleted($result);
        $this->assertSame('single', $result->element('q')['type']);
        $this->assertSame(['type', 'groups'], array_keys($result->element('q')));
    }

    /**
     * array_key_exists() is true for a null value, so "type": null is sent as null (the JS then
     * falls through to its default branch).
     *
     * @quirk not in the plan's deferred list.
     */
    #[Group('quirk')]
    public function testNullTypeIsSentAsNull(): void
    {
        $result = $this->runTiny(['q' => TinyProject::delphi(['type' => null, 'preRound' => TinyProject::PREV, 'groups' => TinyProject::groups()])]);

        $this->assertCompleted($result);
        $this->assertNull($result->element('q')['type']);
    }
}
