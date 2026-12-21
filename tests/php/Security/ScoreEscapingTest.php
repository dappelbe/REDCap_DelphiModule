<?php

namespace Tests\Security;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Group;
use Tests\Support\CharacterizationTestCase;
use Tests\Support\TinyProject;

/**
 * P8: the stored answers that reach the settings (the previous-round score and the current score)
 * pass through the framework's escape(), so REDCap's module security scan (Psalm taint analysis)
 * sees no unescaped project data reaching the page.
 *
 * This is a no-op for every value that can matter: the JS layer only compares these scores with
 * radio button values (it never displays them), and REDCap raw codes are integers or strings of
 * letters, digits, "_", "." and "-", which escape() leaves unchanged. A stored value containing
 * markup characters can never match a radio, escaped or not.
 *
 * Red on 2.1.0 before this change: the scores were sent raw.
 */
#[Group('security')]
final class ScoreEscapingTest extends CharacterizationTestCase
{
    /**
     * @return array<string, array{0: string}>
     */
    public static function validCodes(): array
    {
        return [
            'integer' => ['3'],
            'zero' => ['0'],
            'negative decimal' => ['-1.5'],
            'letters, digits, underscore' => ['a_B9'],
            'dot and hyphen' => ['v1.2-x'],
        ];
    }

    #[Group('P8')]
    #[DataProvider('validCodes')]
    public function testValidCodesReachTheSettingsUnchanged(string $code): void
    {
        $groups = $this->scoresFor($code);

        $this->assertSame($code, $groups['prevscore'], 'previous-round score');
        $this->assertSame($code, $groups['current_score'], 'current score');
    }

    #[Group('P8')]
    public function testMarkupInAStoredScoreArrivesHtmlEscaped(): void
    {
        $markup = '<img src=x onerror=1>"\'&';
        $groups = $this->scoresFor($markup);

        $escaped = htmlspecialchars($markup, ENT_QUOTES);
        $this->assertSame($escaped, $groups['prevscore'], 'previous-round score must arrive escaped');
        $this->assertSame($escaped, $groups['current_score'], 'current score must arrive escaped');
    }

    public function testEmptyScoresStayEmpty(): void
    {
        $result = $this->runTiny(['q' => self::field()]);
        $this->assertNoException($result);
        $groups = $result->element('q')['groups'];
        $this->assertSame('3', $groups['prevscore'], 'previous-round score from the default seed row');
        $this->assertSame('', $groups['current_score'], 'no current answer stays an empty string');
        $this->assertCompleted($result);
    }

    /**
     * @return array<string, mixed>
     */
    private function scoresFor(string $value): array
    {
        $result = $this->runTiny(['q' => self::field()], [
            ['record_id' => '1', 'redcap_event_name' => 'round_1_arm_1', 'prev' => $value],
            ['record_id' => '1', 'redcap_event_name' => 'round_2_arm_1', 'q' => $value],
        ]);
        $this->assertNoException($result);
        $this->assertCompleted($result);

        return $result->element('q')['groups'];
    }

    private static function field(): string
    {
        return TinyProject::delphi(['type' => 'single', 'preRound' => TinyProject::PREV, 'groups' => TinyProject::groups()]);
    }
}
