<?php

namespace Tests\Characterization;

use PHPUnit\Framework\Attributes\Group;
use Tests\Support\CharacterizationTestCase;
use Tests\Support\ExampleExpectations;
use Tests\Support\OdmProject;
use Tests\Support\Oracle;
use Tests\Support\TinyProject;

/**
 * C-P10: setJsSettings() prints json_encode($this->escape($settings)): every string (keys
 * included) goes through htmlspecialchars(ENT_QUOTES) first, so the page receives
 * HTML-escaped text: & < > " ' become &amp; &lt; &gt; &quot; &#039;. Booleans, numbers and
 * null are kept. The JS draws some of these strings on a canvas, where "&amp;" shows as is.
 *
 * @flip 1B (the tests in group flip-1B) 1B sends the raw strings, JSON-encoded with
 *          JSON_HEX_TAG|AMP|APOS|QUOT, and the JS renders them as text: the decoded settings
 *          then equal the original strings.
 */
#[Group('C-P10')]
final class EscapingTest extends CharacterizationTestCase
{
    use ExampleExpectations;

    /** Oracle: the example's "Patient & Carers" group reaches the page as "Patient &amp; Carers". */
    #[Group('flip-1B')]
    #[Group('oracle')]
    public function testOracleGroupNameIsHtmlEscaped(): void
    {
        $proj = OdmProject::example();
        $this->assertStringContainsString('"name":"Patient & Carers"', $proj->metadata['single']['misc'], 'annotation as stored');

        $oracle = Oracle::page('17.3.37', 'data-entry-default_display-r1');
        $this->assertStringContainsString('"name":"Patient &amp; Carers"', $oracle['settingsSource']);
        $this->assertSame('Patient &amp; Carers', $oracle['settings']['elements']['single']['groups']['group'][1]['name']);

        $result = $this->exampleRunner()->dataEntry('default_display', '1', OdmProject::ROUND_2);
        $this->assertCompleted($result, self::v20Issues('default_display'));
        $this->assertSame('Patient &amp; Carers', $result->element('single')['groups']['group'][1]['name']);
        $this->assertSame(
            5,
            substr_count($result->settingsSource, '"name":"Patient &amp; Carers"'),
            'once per field of the form',
        );
    }

    /** Every string in the settings is HTML-escaped, whichever part of the annotation or data it comes from. */
    #[Group('flip-1B')]
    public function testEveryStringIsHtmlEscaped(): void
    {
        $result = $this->runTiny(
            ['q' => TinyProject::delphi([
                'type' => 'bar <x>',
                'preRound' => TinyProject::PREV,
                'groups' => [
                    ['name' => 'Tom & "Jerry" \'s <b>group</b>', 'score' => '1 < 2', 'colour' => '#fff" x=\'y\''],
                    ['name' => 'Patient &amp; Carers', 'score' => '>', 'colour' => '&'],
                ],
            ])],
            [
                ['record_id' => '1', 'redcap_event_name' => 'round_1_arm_1', 'prev' => '<3 & "4">'],
                ['record_id' => '1', 'redcap_event_name' => 'round_2_arm_1', 'q' => "'5'"],
            ],
        );

        $this->assertCompleted($result);
        $this->assertSame([
            'type' => 'bar &lt;x&gt;',
            'groups' => [
                'prevscore' => '&lt;3 &amp; &quot;4&quot;&gt;',
                'current_score' => '&#039;5&#039;',
                'highlight_only' => false,
                'group' => [
                    ['name' => 'Tom &amp; &quot;Jerry&quot; &#039;s &lt;b&gt;group&lt;/b&gt;', 'score' => '1 &lt; 2', 'colour' => '#fff&quot; x=&#039;y&#039;'],
                    ['name' => 'Patient &amp;amp; Carers', 'score' => '&gt;', 'colour' => '&amp;'],
                ],
            ],
        ], $result->element('q'));
        $strings = $this->stringsOf($result->settings);
        $this->assertDoesNotMatchRegularExpression('/[<>\'"]/', $strings);
        $this->assertDoesNotMatchRegularExpression('/&(?!amp;|lt;|gt;|quot;|#039;)/', $strings);
    }

    /**
     * A closing script tag in a group name cannot end the settings script: it arrives as
     * "&lt;\/script&gt;" (escape() then json_encode()'s "\/"). The page output has exactly one
     * "</script>" per tag.
     */
    #[Group('flip-1B')]
    public function testClosingScriptTagStaysInsideTheSettings(): void
    {
        $groups = TinyProject::groups();
        $groups[0]['name'] = 'a</script><b>b';
        $result = $this->runTiny(['q' => TinyProject::delphi(['type' => 'single', 'preRound' => TinyProject::PREV, 'groups' => $groups])]);

        $this->assertCompleted($result);
        $this->assertStringContainsString('"name":"a&lt;\/script&gt;&lt;b&gt;b"', $result->settingsSource);
        $this->assertSame(4, substr_count($result->raw, '</script>'), 'three script tags and the settings');
        $this->assertSame('a&lt;/script&gt;&lt;b&gt;b', $result->element('q')['groups']['group'][0]['name']);
    }

    /** Non-strings keep their JSON type: booleans, numbers, null (unchanged by 1B). */
    public function testNonStringsAreNotEscaped(): void
    {
        $result = $this->runTiny(['q' => TinyProject::delphi([
            'type' => 'single',
            'preRound' => TinyProject::PREV,
            'onlyHighlightprevious' => 'true',
            'groups' => [['name' => 'n', 'score' => 4, 'colour' => null], ['name' => 'm', 'score' => 2.5, 'colour' => true]],
        ])]);

        $this->assertCompleted($result);
        $this->assertStringContainsString(
            '"highlight_only":true,"group":[{"name":"n","score":4,"colour":null},{"name":"m","score":2.5,"colour":true}]',
            $result->settingsSource,
        );
    }

    /**
     * json_encode() defaults (kept by 1B): "/" is sent as "\/" and non-ASCII as \uXXXX escapes.
     */
    public function testJsonEscapesSlashesAndNonAscii(): void
    {
        $groups = TinyProject::groups();
        $groups[0]['name'] = 'Médecins/GPs';
        $result = $this->runTiny(['q' => TinyProject::delphi(['type' => 'single', 'preRound' => TinyProject::PREV, 'groups' => $groups])]);

        $this->assertCompleted($result);
        $this->assertStringContainsString('"name":"M\u00e9decins\/GPs"', $result->settingsSource);
        $this->assertSame('Médecins/GPs', $result->element('q')['groups']['group'][0]['name']);
    }

    private function stringsOf(mixed $value): string
    {
        if (is_array($value)) {
            return implode("\n", array_map(fn ($v) => $this->stringsOf($v), array_merge(array_keys($value), array_values($value))));
        }

        return is_string($value) ? $value : '';
    }
}
