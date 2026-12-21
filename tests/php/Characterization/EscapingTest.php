<?php

namespace Tests\Characterization;

use PHPUnit\Framework\Attributes\Group;
use Tests\Support\CharacterizationTestCase;
use Tests\Support\ExampleExpectations;
use Tests\Support\OdmProject;
use Tests\Support\Oracle;
use Tests\Support\TinyProject;

/**
 * C-P10: setJsSettings() prints json_encode($settings, JSON_HEX_TAG|JSON_HEX_AMP|JSON_HEX_APOS|
 * JSON_HEX_QUOT): strings (keys included) are sent raw, and inside the JSON text < > & ' " are
 * written as \u003C \u003E \u0026 \u0027 \u0022, so nothing in a string can end the settings
 * script. The decoded settings equal the original strings; the JS renders them as text.
 * Booleans, numbers and null are kept.
 *
 * @flip 1B (the tests in group flip-1B) old: json_encode($this->escape($settings)), every string
 *          HTML-escaped first (& < > " ' became &amp; &lt; &gt; &quot; &#039;, and the JS drew
 *          "&amp;" as is on the bar-chart canvas); new: as above.
 */
#[Group('C-P10')]
final class EscapingTest extends CharacterizationTestCase
{
    use ExampleExpectations;

    /**
     * The example's "Patient & Carers" group reaches the page as typed; v2.0 on live REDCap (oracle)
     * sent "Patient &amp; Carers".
     *
     * @flip 1B old: testOracleGroupNameIsHtmlEscaped, decoded "Patient &amp; Carers", text
     *          "name":"Patient &amp; Carers" once per field; new: decoded "Patient & Carers",
     *          text "name":"Patient \u0026 Carers" once per field.
     */
    #[Group('flip-1B')]
    #[Group('oracle')]
    public function testOracleGroupNameIsSentRaw(): void
    {
        $proj = OdmProject::example();
        $this->assertStringContainsString('"name":"Patient & Carers"', $proj->metadata['single']['misc'], 'annotation as stored');

        $oracle = Oracle::page('17.3.37', 'data-entry-default_display-r1');
        $this->assertStringContainsString('"name":"Patient &amp; Carers"', $oracle['settingsSource'], 'v2.0 on live REDCap');
        $this->assertSame('Patient &amp; Carers', $oracle['settings']['elements']['single']['groups']['group'][1]['name']);

        $result = $this->exampleRunner()->dataEntry('default_display', '1', OdmProject::ROUND_2);
        $this->assertCompleted($result, self::v20Issues('default_display'));
        $this->assertSame('Patient & Carers', $result->element('single')['groups']['group'][1]['name']);
        $this->assertSame(
            5,
            substr_count($result->settingsSource, '"name":"Patient \u0026 Carers"'),
            'once per field of the form',
        );
        $this->assertStringNotContainsString('&amp;', $result->settingsSource);
    }

    /**
     * Every string from the annotation arrives raw; the two stored answers (prevscore,
     * current_score) pass through escape() (see Security/ScoreEscapingTest, P8). The JSON text
     * holds no raw < > & ' and no \" escape.
     *
     * @flip 1B old: testEveryStringIsHtmlEscaped, every decoded string HTML-escaped (e.g. type
     *          "bar &lt;x&gt;", prevscore "&lt;3 &amp; &quot;4&quot;&gt;", current_score
     *          "&#039;5&#039;", name "Patient &amp;amp; Carers"); new: the original strings.
     * @flip 2.3 old: testEveryStringIsSentRawWithJsonHexEscapes, prevscore '<3 & "4">' and
     *          current_score "'5'" raw; new: both HTML-escaped by escape(), so the module
     *          security scan sees no unescaped project data (no-op for real radio codes).
     */
    #[Group('flip-1B')]
    #[Group('flip-2.3')]
    public function testAnnotationStringsAreRawAndStoredAnswersEscaped(): void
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
            'type' => 'bar <x>',
            'groups' => [
                'prevscore' => '&lt;3 &amp; &quot;4&quot;&gt;',
                'current_score' => '&#039;5&#039;',
                'highlight_only' => false,
                'group' => [
                    ['name' => 'Tom & "Jerry" \'s <b>group</b>', 'score' => '1 < 2', 'colour' => '#fff" x=\'y\''],
                    ['name' => 'Patient &amp; Carers', 'score' => '>', 'colour' => '&'],
                ],
            ],
        ], $result->element('q'));
        $this->assertDoesNotMatchRegularExpression('/[<>&\']/', $result->settingsSource);
        $this->assertStringNotContainsString('\\"', $result->settingsSource);
        $this->assertStringContainsString(
            '"type":"bar \u003Cx\u003E","groups":{"prevscore":"\u0026lt;3 \u0026amp; \u0026quot;4\u0026quot;\u0026gt;","current_score":"\u0026#039;5\u0026#039;"',
            $result->settingsSource,
        );
        $this->assertStringContainsString('"name":"Patient \u0026amp; Carers"', $result->settingsSource);
    }

    /**
     * A closing script tag in a group name cannot end the settings script: it is sent as
     * "\u003C\/script\u003E" (JSON_HEX_TAG and json_encode()'s "\/") and decodes to the original
     * name. The page output has exactly one "</script>" per tag.
     *
     * @flip 1B old: sent as "a&lt;\/script&gt;&lt;b&gt;b", decoded "a&lt;/script&gt;&lt;b&gt;b";
     *          new: sent as "a\u003C\/script\u003E\u003Cb\u003Eb", decoded "a</script><b>b".
     */
    #[Group('flip-1B')]
    public function testClosingScriptTagStaysInsideTheSettings(): void
    {
        $groups = TinyProject::groups();
        $groups[0]['name'] = 'a</script><b>b';
        $result = $this->runTiny(['q' => TinyProject::delphi(['type' => 'single', 'preRound' => TinyProject::PREV, 'groups' => $groups])]);

        $this->assertCompleted($result);
        $this->assertStringContainsString('"name":"a\u003C\/script\u003E\u003Cb\u003Eb"', $result->settingsSource);
        $this->assertSame(4, substr_count($result->raw, '</script>'), 'three script tags and the settings');
        $this->assertSame('a</script><b>b', $result->element('q')['groups']['group'][0]['name']);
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
}
