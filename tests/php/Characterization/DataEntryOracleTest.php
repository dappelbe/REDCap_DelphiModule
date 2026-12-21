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
     * The JSON text after "REDCapDelphi = " is byte-for-byte what live REDCap printed.
     *
     * @flip 1B 1B encodes the settings with JSON_HEX_TAG|AMP|APOS|QUOT instead of escape(), so
     *          the text of pages with such characters changes (e.g. "Patient &amp; Carers" ->
     *          "Patient \u0026 Carers"); the other pages keep the same text.
     *
     * @param array<string, mixed> $page
     */
    #[DataProvider('pages')]
    #[Group('flip-1B')]
    public function testSettingsSourceIsByteIdenticalToTheOracle(array $page): void
    {
        $meta = $page['meta'];
        $result = $this->exampleRunner()->dataEntry($meta['form'], $meta['record'], $meta['eventId']);
        $this->assertIssues(self::v20Issues($meta['form']), $result);

        $this->assertSame($page['settingsSource'], $result->settingsSource);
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
