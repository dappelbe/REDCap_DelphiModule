<?php

namespace Tests\Characterization;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Group;
use Tests\Support\CharacterizationTestCase;
use Tests\Support\ExampleExpectations;
use Tests\Support\Oracle;

/**
 * C-P1: redcap_data_entry_form on every captured data entry page (5 forms x records 1-3 on
 * 17.3.37, 5 forms x record 1 on 17.0.8) prints the settings live REDCap printed.
 *
 * Expected values: tests/oracle/<version>/v2.0/data-entry-*.json.
 */
#[Group('C-P1')]
#[Group('oracle')]
final class DataEntryOracleTest extends CharacterizationTestCase
{
    use ExampleExpectations;

    /**
     * v2.0 HTML-escaped every string (escape()) before json_encode(); 1B sends the raw strings
     * with JSON_HEX_TAG|AMP|APOS|QUOT. The two texts differ only where escape() wrote one of its
     * five entities, so the expected text is the oracle's with each entity replaced by the JSON
     * escape of its character.
     */
    public const HTML_ENTITY_TO_JSON_HEX = [
        '&amp;' => '\u0026',
        '&lt;' => '\u003C',
        '&gt;' => '\u003E',
        '&quot;' => '\u0022',
        '&#039;' => '\u0027',
    ];

    /**
     * @return array<string, array{0: array<string, mixed>}>
     */
    public static function pages(): array
    {
        return Oracle::pages('data-entry');
    }

    public function testEveryCapturedDataEntryPageIsCovered(): void
    {
        $this->assertCount(20, self::pages(), '15 pages on 17.3.37 + 5 on 17.0.8');
    }

    /**
     * Settings equal the oracle's (strings compared HTML-decoded; see C-P10 for the encoding),
     * with three script tags and nothing else printed. The PHP issues are the ones v2.0 raises
     * for "@DELPHI" fields without "preRound" (see ExampleExpectations).
     *
     * @param array<string, mixed> $page
     */
    #[DataProvider('pages')]
    public function testSettingsMatchTheOracle(array $page): void
    {
        $meta = $page['meta'];
        $result = $this->exampleRunner()->dataEntry($meta['form'], $meta['record'], $meta['eventId']);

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
     * The JSON text after "REDCapDelphi = " is what live REDCap printed, with v2.0's HTML
     * entities replaced by JSON escapes (HTML_ENTITY_TO_JSON_HEX); pages without such characters
     * are byte-for-byte the oracle's.
     *
     * @flip 1B old: byte-identical to the oracle (escape() then json_encode(), e.g.
     *          "Patient &amp; Carers"); new: json_encode() with JSON_HEX_TAG|AMP|APOS|QUOT of the
     *          raw strings, so pages with such characters change (e.g. "Patient \u0026 Carers")
     *          and the other pages keep the same text.
     *
     * @param array<string, mixed> $page
     */
    #[DataProvider('pages')]
    #[Group('flip-1B')]
    public function testSettingsSourceIsTheOracleTextWithJsonHexEscapes(array $page): void
    {
        $meta = $page['meta'];
        $result = $this->exampleRunner()->dataEntry($meta['form'], $meta['record'], $meta['eventId']);
        $this->assertIssues(self::v20Issues($meta['form']), $result);

        $this->assertSame(self::v21Source($page['settingsSource']), $result->settingsSource);
    }

    /**
     * The oracle's (v2.0) settings text as 1B prints it; null (no settings) stays null.
     */
    public static function v21Source(?string $v20Source): ?string
    {
        return $v20Source === null ? null : strtr($v20Source, self::HTML_ENTITY_TO_JSON_HEX);
    }

    /**
     * Pages with "@DELPHI" fields call REDCap::getData() exactly once, for the whole record
     * (no fields or events filter); pages without any do not call it.
     *
     * @quirk D7 the whole record is fetched although only the preRound/current fields are used.
     *
     * @param array<string, mixed> $page
     */
    #[DataProvider('pages')]
    #[Group('quirk')]
    #[Group('quirk-D7')]
    public function testGetDataIsCalledOnceForTheWholeRecord(array $page): void
    {
        $meta = $page['meta'];
        $result = $this->exampleRunner()->dataEntry($meta['form'], $meta['record'], $meta['eventId']);
        $this->assertIssues(self::v20Issues($meta['form']), $result);

        if ($page['settings'] === null) {
            $this->assertSame([], $result->getDataCalls);

            return;
        }
        $this->assertCount(1, $result->getDataCalls);
        [$call] = $result->getDataCalls;
        $this->assertCount(3, $call, 'getData(project_id, format, record) and nothing else');
        $this->assertEquals(37, $call[0]);
        $this->assertSame('array', $call[1]);
        $this->assertSame($meta['record'], $call[2]);
    }
}
