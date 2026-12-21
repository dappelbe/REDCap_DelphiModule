<?php

namespace Tests\Characterization;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Group;
use Tests\Support\CharacterizationTestCase;
use Tests\Support\ExampleExpectations;
use Tests\Support\OdmProject;
use Tests\Support\Oracle;

/**
 * C-P2: redcap_survey_page on every captured survey page (4 display forms x records 1 and 3,
 * 17.3.37) prints the settings live REDCap printed: the survey form's own "@DELPHI" fields
 * only, because REDCap sets $_GET['page'] to the survey's form before the hook
 * (Surveys/index.php line 1190 in 17.3.37). HookRunner does the same.
 *
 * Not a flip: this must stay green through 1B. The fallback used when $_GET['page'] is missing
 * is pinned separately (C-P2b, PageScopeTest).
 *
 * Expected values: tests/oracle/17.3.37/v2.0/survey-*.json.
 */
#[Group('C-P2')]
#[Group('oracle')]
final class SurveyOracleTest extends CharacterizationTestCase
{
    use ExampleExpectations;

    /**
     * @return array<string, array{0: array<string, mixed>}>
     */
    public static function pages(): array
    {
        return Oracle::pages('survey');
    }

    public function testEveryCapturedSurveyPageIsCovered(): void
    {
        $this->assertCount(8, self::pages(), '4 survey forms x records 1 and 3 on 17.3.37');
    }

    /**
     * @param array<string, mixed> $page
     */
    #[DataProvider('pages')]
    public function testSettingsMatchTheOracle(array $page): void
    {
        $meta = $page['meta'];
        $result = $this->exampleRunner()->survey($meta['form'], $meta['record'], $meta['eventId']);

        $this->assertNoException($result);
        $this->assertIssues(self::v20Issues($meta['form']), $result);
        $this->assertSame('', $result->unparsed);
        $this->assertCount(3, $result->scripts);
        $this->assertSame(
            self::withoutHtmlEscaping($page['settings']),
            self::withoutHtmlEscaping($result->settings),
        );
    }

    /**
     * Survey settings hold exactly the "@DELPHI" fields of the survey's own form, in form order,
     * and are identical to the same record's data entry settings for that form.
     *
     * @param array<string, mixed> $page
     */
    #[DataProvider('pages')]
    public function testSettingsAreScopedToTheSurveyForm(array $page): void
    {
        $meta = $page['meta'];
        $proj = OdmProject::example();
        $ownFields = array_keys(array_filter(
            $proj->forms[$meta['form']]['fields'],
            static fn (string $label, string $field): bool => str_contains((string) $proj->metadata[$field]['misc'], '@DELPHI='),
            ARRAY_FILTER_USE_BOTH,
        ));
        $this->assertSame($ownFields, array_keys($page['settings']['elements']), 'oracle: own form only');

        $runner = $this->exampleRunner();
        $survey = $runner->survey($meta['form'], $meta['record'], $meta['eventId']);
        $dataEntry = $runner->dataEntry($meta['form'], $meta['record'], $meta['eventId']);
        $this->assertIssues(self::v20Issues($meta['form']), $survey);
        $this->assertIssues(self::v20Issues($meta['form']), $dataEntry);

        $this->assertSame($ownFields, $survey->elementNames());
        $this->assertSame($dataEntry->settingsSource, $survey->settingsSource);
        $this->assertSame(
            $page['settingsSource'],
            Oracle::page('17.3.37', 'data-entry-' . $meta['form'] . '-r' . $meta['record'])['settingsSource'],
            'oracle: survey and data entry settings are the same text',
        );
    }

    /**
     * @flip 1B old: byte-identical to the oracle; new: the oracle text with v2.0's HTML entities
     *          replaced by JSON escapes, see
     *          DataEntryOracleTest::testSettingsSourceIsTheOracleTextWithJsonHexEscapes.
     *
     * @param array<string, mixed> $page
     */
    #[DataProvider('pages')]
    #[Group('flip-1B')]
    public function testSettingsSourceIsTheOracleTextWithJsonHexEscapes(array $page): void
    {
        $meta = $page['meta'];
        $result = $this->exampleRunner()->survey($meta['form'], $meta['record'], $meta['eventId']);
        $this->assertIssues(self::v20Issues($meta['form']), $result);

        $this->assertSame(DataEntryOracleTest::v21Source($page['settingsSource']), $result->settingsSource);
    }
}
