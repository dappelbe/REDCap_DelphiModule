<?php

namespace Tests\Characterization;

use PHPUnit\Framework\Attributes\Group;
use Tests\Support\CharacterizationTestCase;
use Tests\Support\TinyProject;
use TypeError;

/**
 * C-P11: groups['group'] is rebuilt from the annotation's "groups" list: one
 * {name, score, colour} entry per item, in the annotation's order; other keys are dropped and
 * nothing is validated (colour is passed through, D2).
 */
#[Group('C-P11')]
final class GroupsTest extends CharacterizationTestCase
{
    private const UNDEFINED_GROUPS = 'Warning: Undefined array key "groups"';
    private const FOREACH_NULL = 'Warning: foreach() argument must be of type array|object, null given';

    public function testOrderIsKeptAndExtraKeysAreDropped(): void
    {
        $result = $this->runTiny(['q' => TinyProject::delphi(['type' => 'single', 'preRound' => TinyProject::PREV, 'groups' => [
            ['colour' => '#333333', 'score' => '3', 'name' => 'Zeta', 'id' => 7, 'description' => 'last'],
            ['name' => 'Alpha', 'score' => '1', 'colour' => 'not a colour', 'extra' => ['x' => 1]],
            ['name' => 'Mu', 'score' => '2,3', 'colour' => 'red'],
        ], 'extra' => 'ignored'])]);

        $this->assertCompleted($result);
        $this->assertSame([
            ['name' => 'Zeta', 'score' => '3', 'colour' => '#333333'],
            ['name' => 'Alpha', 'score' => '1', 'colour' => 'not a colour'],
            ['name' => 'Mu', 'score' => '2,3', 'colour' => 'red'],
        ], $result->element('q')['groups']['group']);
        $this->assertSame(['type', 'groups'], array_keys($result->element('q')), 'annotation keys other than these are not sent');
    }

    /**
     * A group without "colour" (or "name"/"score"): a warning per missing key, sent as null.
     *
     * @quirk D1
     */
    #[Group('quirk')]
    #[Group('quirk-D1')]
    public function testMissingGroupKeysWarnAndBecomeNull(): void
    {
        $result = $this->runTiny(['q' => TinyProject::delphi(['type' => 'single', 'preRound' => TinyProject::PREV, 'groups' => [
            ['name' => 'No colour', 'score' => '1'],
            ['colour' => '#000000'],
        ]])]);

        $this->assertCompleted($result, [
            'Warning: Undefined array key "colour"',
            'Warning: Undefined array key "name"',
            'Warning: Undefined array key "score"',
        ]);
        $this->assertSame([
            ['name' => 'No colour', 'score' => '1', 'colour' => null],
            ['name' => null, 'score' => null, 'colour' => '#000000'],
        ], $result->element('q')['groups']['group']);
    }

    /**
     * No "groups" key: two warnings, and groups has no 'group' key at all.
     *
     * @quirk D1
     */
    #[Group('quirk')]
    #[Group('quirk-D1')]
    public function testMissingGroupsWarnsAndOmitsGroup(): void
    {
        $result = $this->runTiny(['q' => TinyProject::delphi(['type' => 'single', 'preRound' => TinyProject::PREV])]);

        $this->assertCompleted($result, [self::UNDEFINED_GROUPS, self::FOREACH_NULL]);
        $this->assertSame(['prevscore' => '3', 'current_score' => '', 'highlight_only' => false], $result->element('q')['groups']);
    }

    /** An empty "groups" list: no warning, and no 'group' key either. */
    public function testEmptyGroupsOmitsGroup(): void
    {
        $result = $this->runTiny(['q' => TinyProject::delphi(['type' => 'single', 'preRound' => TinyProject::PREV, 'groups' => []])]);

        $this->assertCompleted($result);
        $this->assertArrayNotHasKey('group', $result->element('q')['groups']);
        $this->assertSame('{"elements":{"q":{"type":"single","groups":{"prevscore":"3","current_score":"","highlight_only":false}}}}', $result->settingsSource);
    }

    /**
     * A group item that is a string, not an object: TypeError, no settings for the page.
     *
     * @quirk D1
     */
    #[Group('quirk')]
    #[Group('quirk-D1')]
    public function testGroupThatIsNotAnObjectBreaksThePage(): void
    {
        $result = $this->runTiny(['q' => TinyProject::delphi(['type' => 'single', 'preRound' => TinyProject::PREV, 'groups' => ['Clinicians']])]);

        $this->assertIssues([], $result);
        $this->assertThrew(TypeError::class, 'Cannot access offset of type string on string', $result);
        $this->assertNull($result->settingsSource);
    }

    /**
     * A JSON list instead of an object: no "type" (so 'single'), then warnings for "preRound"
     * and "groups"; the element is still sent.
     *
     * @quirk D1
     */
    #[Group('quirk')]
    #[Group('quirk-D1')]
    public function testJsonListInsteadOfObject(): void
    {
        $result = $this->runTiny(['q' => '@DELPHI=["single"]']);

        $this->assertCompleted($result, [
            'Warning: Undefined array key "preRound"',
            'Deprecated: preg_match_all(): Passing null to parameter #2 ($subject) of type string is deprecated',
            self::UNDEFINED_GROUPS,
            self::FOREACH_NULL,
        ]);
        $this->assertSame(['type' => 'single', 'groups' => ['prevscore' => null, 'current_score' => '', 'highlight_only' => false]], $result->element('q'));
    }
}
