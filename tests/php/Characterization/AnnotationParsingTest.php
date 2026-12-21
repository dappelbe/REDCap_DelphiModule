<?php

namespace Tests\Characterization;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Group;
use Tests\Support\CharacterizationTestCase;
use Tests\Support\TinyProject;
use TypeError;

/**
 * C-P9: how the "@DELPHI=" annotation is cut out of the field annotation (misc).
 *
 * CheckForTags() looks for "@DELPHI" anywhere (case-sensitive, no "=" needed). process() then
 * takes the text after the first "@DELPHI=", cuts it at the next "@" (if not the first
 * character), trims it and json_decode()s it. Anything that does not decode to a JSON object
 * or array makes array_key_exists() throw a TypeError, which stops process(): no settings for ANY field of
 * the page (live, the External Module framework catches and logs it; the scripts are already
 * printed).
 */
#[Group('C-P9')]
final class AnnotationParsingTest extends CharacterizationTestCase
{
    private const TYPE_ERROR_NULL = 'array_key_exists(): Argument #2 ($array) must be of type array, null given';

    /**
     * @return array<string, array{0: string, 1: string}>
     */
    public static function surroundings(): array
    {
        return [
            'tag alone' => ['', ''],
            'other tags before' => ['@HIDDEN-SURVEY @READONLY ', ''],
            'text before' => ["Shown to round 2 only.\n", ''],
            'another tag after' => ['', ' @HIDDEN'],
            'another tag after, on the next line' => ['', "\n@READONLY"],
            'surrounding whitespace and newlines' => ["\n\n  ", "  \n"],
            'a second @DELPHI= after' => ['', ' @DELPHI={"type":"bar"}'],
        ];
    }

    /** Text and other action tags around "@DELPHI={...}" are ignored. */
    #[DataProvider('surroundings')]
    public function testSurroundingTextIsIgnored(string $before, string $after): void
    {
        $result = $this->runTiny(['q' => TinyProject::delphi(
            ['type' => 'single-matrix', 'preRound' => TinyProject::PREV, 'groups' => TinyProject::groups()],
            $before,
            $after,
        )]);

        $this->assertCompleted($result);
        $this->assertSame('single-matrix', $result->element('q')['type']);
        $this->assertSame('3', $result->element('q')['groups']['prevscore']);
        $this->assertSame('Clinicians', $result->element('q')['groups']['group'][0]['name']);
    }

    /** Pretty-printed JSON over several lines, as in the example project, parses. */
    public function testMultiLineJsonParses(): void
    {
        $json = json_encode(['type' => 'bar', 'preRound' => TinyProject::PREV, 'groups' => TinyProject::groups()], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
        $result = $this->runTiny(['q' => "@DELPHI=$json"]);

        $this->assertCompleted($result);
        $this->assertSame('bar', $result->element('q')['type']);
    }

    /**
     * An "@" inside the JSON (e.g. an e-mail address in a group name) cuts the JSON short, so it
     * no longer decodes: TypeError, and the valid field before it gets no settings either.
     *
     * @quirk D6 (parse by brace matching) and D1 (skip a bad field instead of failing the page).
     */
    #[Group('quirk')]
    #[Group('quirk-D1')]
    #[Group('quirk-D6')]
    public function testAtSignInsideTheJsonBreaksThePage(): void
    {
        $groups = TinyProject::groups();
        $groups[0]['name'] = 'Clinicians (ask a@b.org)';
        $result = $this->runTiny([
            'ok' => TinyProject::delphi(['type' => 'single', 'preRound' => TinyProject::PREV, 'groups' => TinyProject::groups()]),
            'q' => TinyProject::delphi(['type' => 'single', 'preRound' => TinyProject::PREV, 'groups' => $groups]),
        ]);

        $this->assertIssues([], $result);
        $this->assertThrew(TypeError::class, self::TYPE_ERROR_NULL, $result);
        $this->assertModuleScripts($result);
        $this->assertNull($result->settingsSource);
        $this->assertSame('', $result->unparsed);
        $this->assertCount(1, $result->getDataCalls, 'getData() ran before the failure');
    }

    /**
     * @return array<string, array{0: string, 1: string}>
     */
    public static function invalidJson(): array
    {
        return [
            'missing closing brace' => ['@DELPHI={"type":"single","groups":[]', self::TYPE_ERROR_NULL],
            'single quotes' => ["@DELPHI={'type':'single'}", self::TYPE_ERROR_NULL],
            'trailing comma' => ['@DELPHI={"type":"single",}', self::TYPE_ERROR_NULL],
            'nothing after =' => ['@DELPHI=', self::TYPE_ERROR_NULL],
            'next tag right after =' => ['@DELPHI=@HIDDEN {"type":"single"}', self::TYPE_ERROR_NULL],
            'a JSON string' => ['@DELPHI="single"', 'array_key_exists(): Argument #2 ($array) must be of type array, string given'],
            'a JSON number' => ['@DELPHI=5', 'array_key_exists(): Argument #2 ($array) must be of type array, int given'],
        ];
    }

    /**
     * Anything but a JSON object or array: TypeError, no settings for the page.
     *
     * @quirk D1
     */
    #[DataProvider('invalidJson')]
    #[Group('quirk')]
    #[Group('quirk-D1')]
    public function testInvalidJsonBreaksThePage(string $annotation, string $message): void
    {
        $result = $this->runTiny([
            'ok' => TinyProject::delphi(['type' => 'single', 'preRound' => TinyProject::PREV, 'groups' => TinyProject::groups()]),
            'q' => $annotation,
        ]);

        $this->assertIssues([], $result);
        $this->assertThrew(TypeError::class, $message, $result);
        $this->assertCount(3, $result->scripts);
        $this->assertNull($result->settingsSource);
    }

    /**
     * "@DELPHI" without "=" (or as part of a longer tag name) passes CheckForTags() but gives no
     * element, so the page gets settings with an empty elements list, sent as a JSON array.
     *
     * @quirk not in the plan's deferred list.
     */
    #[DataProvider('tagWithoutEquals')]
    #[Group('quirk')]
    public function testTagWithoutEqualsSendsEmptyElements(string $annotation): void
    {
        $result = $this->runTiny(['q' => $annotation]);

        $this->assertCompleted($result);
        $this->assertSame('{"elements":[]}', $result->settingsSource);
        $this->assertCount(1, $result->getDataCalls);
    }

    /**
     * @return array<string, array{0: string}>
     */
    public static function tagWithoutEquals(): array
    {
        return [
            'space before =' => ['@DELPHI = {"type":"single","groups":[]}'],
            'no JSON' => ['@DELPHI'],
            'longer tag name' => ['@DELPHI-OFF'],
            'lower-case =' => ['@DELPHI @delphi={"type":"single","groups":[]}'],
        ];
    }

    /** The tag is case-sensitive: "@delphi=" alone is not recognised (no settings at all). */
    public function testLowerCaseTagIsIgnored(): void
    {
        $result = $this->runTiny(['q' => '@delphi={"type":"single","groups":[]}']);

        $this->assertCompleted($result);
        $this->assertNull($result->settingsSource);
        $this->assertSame([], $result->getDataCalls);
    }

    /** "@DELPHI" in a field label or note does not count: only the annotation (misc) is read. */
    public function testTagOutsideTheAnnotationIsIgnored(): void
    {
        $proj = TinyProject::make(['f' => ['q' => null]]);
        $proj->metadata['q']['element_label'] = '@DELPHI={"type":"single","groups":[]}';
        $proj->metadata['q']['element_note'] = '@DELPHI={"type":"single","groups":[]}';
        $result = $this->runner($proj)->dataEntry('f', '1', 11);

        $this->assertCompleted($result);
        $this->assertNull($result->settingsSource);
    }
}
