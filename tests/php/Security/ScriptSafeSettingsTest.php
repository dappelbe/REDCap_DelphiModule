<?php

namespace Tests\Security;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Group;
use Tests\Support\CharacterizationTestCase;
use Tests\Support\ExampleExpectations;
use Tests\Support\OdmProject;
use Tests\Support\TinyProject;

/**
 * Encoding contract, PHP side: the settings carry the raw strings (the JS layer renders them as
 * text), encoded so that nothing in them can end or break out of the settings <script>:
 * json_encode() with JSON_HEX_TAG|JSON_HEX_AMP|JSON_HEX_APOS|JSON_HEX_QUOT, so < > & ' " inside
 * strings are sent as \u003C \u003E \u0026 \u0027 \u0022.
 *
 * P4: hostile group names round-trip unchanged and stay inside the settings script.
 * P5: the example project's "Patient & Carers" reaches the page as typed.
 *
 * Red on v2.0: setJsSettings() HTML-escapes every string with escape() first, so the page decodes
 * "&lt;/script&gt;..." and "Patient &amp; Carers" (drawn as-is on the bar-chart canvas).
 */
#[Group('security')]
final class ScriptSafeSettingsTest extends CharacterizationTestCase
{
    use ExampleExpectations;

    private const SCRIPT_BREAKOUT = '</script><img src=x onerror=1>';
    private const QUOTES_AND_AMPERSAND = 'a"b\'c&d';

    #[Group('P4')]
    public function testHostileGroupNamesRoundTripAndStayInsideTheSettingsScript(): void
    {
        $groups = TinyProject::groups();
        $groups[0]['name'] = self::SCRIPT_BREAKOUT;
        $groups[1]['name'] = self::QUOTES_AND_AMPERSAND;
        $result = $this->runTiny(['q' => TinyProject::delphi(['type' => 'single', 'preRound' => TinyProject::PREV, 'groups' => $groups])]);

        $this->assertNoException($result);
        $this->assertNotNull($result->settingsSource, 'settings printed');
        $this->assertSame(
            [self::SCRIPT_BREAKOUT, self::QUOTES_AND_AMPERSAND],
            array_column($result->element('q')['groups']['group'], 'name'),
            'decoded settings must equal the original group names (raw strings, no server-side HTML escaping)',
        );

        $settingsScript = substr($result->raw, (int) strpos($result->raw, '<script>REDCapDelphi = '));
        $this->assertSame(
            1,
            substr_count(strtolower($settingsScript), '</script'),
            'the settings script must contain exactly one "</script": its own closing tag',
        );
        $this->assertStringEndsWith(';</script>', $settingsScript);
        $this->assertSame(4, substr_count($result->raw, '</script>'), 'three module scripts and the settings');
        $this->assertDoesNotMatchRegularExpression(
            '/[<>&\']/',
            $result->settingsSource,
            'no raw < > & \' anywhere in the settings JSON',
        );
        $this->assertStringNotContainsString('\\"', $result->settingsSource, 'a " inside a string is sent as \u0022, never as \"');
        $this->assertStringContainsString('"name":"\u003C\/script\u003E\u003Cimg src=x onerror=1\u003E"', $result->settingsSource);
        $this->assertStringContainsString('"name":"a\u0022b\u0027c\u0026d"', $result->settingsSource);
        $this->assertCompleted($result);
    }

    /**
     * @return array<string, array{0: string, 1: string}>
     */
    public static function patientAndCarersPages(): array
    {
        $rows = [];
        foreach (['data entry' => 'dataEntry', 'survey' => 'survey'] as $label => $hook) {
            foreach (['default_display', 'default_matrix_display'] as $form) {
                $rows["$label $form"] = [$hook, $form];
            }
        }

        return $rows;
    }

    /**
     * Every group name of every "@DELPHI" field reaches the page exactly as typed in the field
     * annotation: "Patient & Carers", not "Patient &amp; Carers".
     */
    #[Group('P5')]
    #[DataProvider('patientAndCarersPages')]
    public function testPatientAndCarersRoundTrips(string $hook, string $form): void
    {
        $proj = OdmProject::example();
        $result = $this->exampleRunner()->$hook($form, '1', OdmProject::ROUND_2);

        $typed = [];
        $received = [];
        foreach (array_keys($proj->forms[$form]['fields']) as $field) {
            $misc = (string) $proj->metadata[$field]['misc'];
            if (!str_contains($misc, '@DELPHI=')) {
                continue;
            }
            $params = json_decode(substr($misc, strpos($misc, '@DELPHI=') + strlen('@DELPHI=')), true, 512, JSON_THROW_ON_ERROR);
            $typed[$field] = array_column($params['groups'], 'name');
            $received[$field] = array_column($result->element($field)['groups']['group'] ?? [], 'name');
        }
        $this->assertContains('Patient & Carers', array_merge(...array_values($typed)), 'example annotation as stored');

        $this->assertNoException($result);
        $this->assertSame($typed, $received, 'group names must arrive as typed ("Patient & Carers", not "Patient &amp; Carers")');
        $this->assertStringContainsString('"name":"Patient \u0026 Carers"', (string) $result->settingsSource);
        $this->assertCompleted($result, self::v20Issues($form));
    }
}
