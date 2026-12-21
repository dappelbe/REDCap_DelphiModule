<?php

namespace Tests\Characterization;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Group;
use Tests\Support\CharacterizationTestCase;
use Tests\Support\ExampleExpectations;
use Tests\Support\HookResult;
use Tests\Support\OdmProject;
use Tests\Support\Oracle;
use Tests\Support\SeedData;
use Tests\Support\TinyProject;

/**
 * C-P7: groups['prevscore'] and groups['current_score'].
 *
 * prevscore starts as the raw "preRound" text. Only if that text matches the
 * [event][field] pattern is it replaced by the record's value of that field (in the event
 * C-P8 describes), and only then is current_score read: the field's own value in the current
 * event, or '' if that event has no data. So a field without a usable preRound always gets
 * current_score '' even when it has a saved answer.
 *
 * @quirk current_score depends on preRound; repeating instances are ignored (D4).
 */
#[Group('C-P7')]
#[Group('quirk')]
final class ScoreTest extends CharacterizationTestCase
{
    use ExampleExpectations;

    /**
     * Oracle, default_display: record 1 answered radio_1 = 3 in round 1 and single = 5,
     * single_2 = 2 in round 2; record 2 answered radio_1 = 2 in round 1 only; record 3 has a
     * round 1 row with radio_1 blank.
     *
     * @return array<string, array{0: string, 1: array<string, array{0: string|null, 1: string}>}>
     */
    public static function oracleScores(): array
    {
        return [
            'record 1' => ['1', [
                'single' => ['3', '5'],
                'single_3' => ['3', ''],
                'single_4' => ['3', ''],
                'single_2' => [null, ''],   // no preRound: its saved answer "2" is not sent
                'single_5' => ['3', ''],
            ]],
            'record 2' => ['2', [
                'single' => ['2', ''],      // no round 2 data at all
                'single_3' => ['2', ''],
                'single_4' => ['2', ''],
                'single_2' => [null, ''],
                'single_5' => ['2', ''],
            ]],
            'record 3' => ['3', [
                'single' => ['', ''],       // round 1 row exists, radio_1 blank
                'single_3' => ['', ''],
                'single_4' => ['', ''],
                'single_2' => [null, ''],
                'single_5' => ['', ''],
            ]],
        ];
    }

    /**
     * @param array<string, array{0: string|null, 1: string}> $expected field => [prevscore, current_score]
     */
    #[DataProvider('oracleScores')]
    #[Group('oracle')]
    public function testOracleScores(string $record, array $expected): void
    {
        $scores = static fn (array $elements): array => array_map(
            static fn (array $e): array => [$e['groups']['prevscore'], $e['groups']['current_score']],
            $elements,
        );
        $oracle = Oracle::page('17.3.37', "data-entry-default_display-r$record");
        $this->assertSame($expected, $scores($oracle['settings']['elements']), 'oracle');

        $result = $this->exampleRunner()->dataEntry('default_display', $record, OdmProject::ROUND_2);
        $this->assertCompleted($result, self::v20Issues('default_display'));
        $this->assertSame($expected, $scores($result->settings['elements']));
    }

    public function testCurrentScoreIsTheFieldsValueInTheCurrentEvent(): void
    {
        $result = $this->runTiny(
            ['q' => $this->annotation(TinyProject::PREV), 'r' => $this->annotation(TinyProject::PREV)],
            [
                ['record_id' => '1', 'redcap_event_name' => 'round_1_arm_1', 'prev' => '3', 'q' => '1'],
                ['record_id' => '1', 'redcap_event_name' => 'round_2_arm_1', 'q' => '4'],
            ],
        );

        $this->assertCompleted($result);
        $this->assertSame(['3', '4'], $this->scores($result, 'q'));
        $this->assertSame(['3', ''], $this->scores($result, 'r'), 'blank in the current event');
    }

    /**
     * @return array<string, array{0: string}>
     */
    public static function unmatchedPreRounds(): array
    {
        return [
            'field name without brackets' => ['prev'],
            'empty string' => [''],
            'field starting upper-case' => ['[Prev]'],
            'free text' => ['see round 1'],
        ];
    }

    /** A preRound that does not match the pattern is sent as written, and current_score stays ''. */
    #[DataProvider('unmatchedPreRounds')]
    public function testUnmatchedPreRoundIsSentAsWritten(string $preRound): void
    {
        $result = $this->runTiny(
            ['q' => $this->annotation($preRound)],
            [
                ['record_id' => '1', 'redcap_event_name' => 'round_1_arm_1', 'prev' => '3'],
                ['record_id' => '1', 'redcap_event_name' => 'round_2_arm_1', 'q' => '4'],
            ],
        );

        $this->assertCompleted($result);
        $this->assertSame([$preRound, ''], $this->scores($result, 'q'));
    }

    /**
     * The pattern is searched for, not anchored: in "[round_1_arm_1][Prev]" the field part cannot
     * match "Prev", so "[round_1_arm_1]" is taken as the FIELD (no event), giving a warning and
     * prevscore null; current_score is then read as usual.
     */
    public function testPatternIsSearchedNotAnchored(): void
    {
        $result = $this->runTiny(
            ['q' => $this->annotation('[round_1_arm_1][Prev]')],
            [
                ['record_id' => '1', 'redcap_event_name' => 'round_1_arm_1', 'prev' => '3'],
                ['record_id' => '1', 'redcap_event_name' => 'round_2_arm_1', 'q' => '4'],
            ],
        );

        $this->assertCompleted($result, ['Warning: Undefined array key "round_1_arm_1"']);
        $this->assertSame([null, '4'], $this->scores($result, 'q'));
    }

    /** No "preRound" key: a warning, a deprecation, prevscore null, current_score ''. */
    public function testMissingPreRound(): void
    {
        $result = $this->runTiny(
            ['q' => TinyProject::delphi(['type' => 'single-noprev', 'groups' => TinyProject::groups()])],
            [['record_id' => '1', 'redcap_event_name' => 'round_2_arm_1', 'q' => '4']],
        );

        $this->assertCompleted($result, [self::WARNING_NO_PREROUND, self::DEPRECATED_NULL_SUBJECT]);
        $this->assertSame([null, ''], $this->scores($result, 'q'), 'its saved answer "4" is not sent');
    }

    /** The preRound event has no data for this record: two warnings, prevscore null. */
    public function testPreRoundEventWithoutData(): void
    {
        $result = $this->runTiny(
            ['q' => $this->annotation(TinyProject::PREV)],
            [['record_id' => '1', 'redcap_event_name' => 'round_2_arm_1', 'q' => '4']],
        );

        $this->assertCompleted($result, [
            'Warning: Undefined array key 10',
            'Warning: Trying to access array offset on null',
        ]);
        $this->assertSame([null, '4'], $this->scores($result, 'q'));
    }

    /** The record has no data at all: same warnings, prevscore null, current_score ''. */
    public function testRecordWithoutData(): void
    {
        $result = $this->runTiny(['q' => $this->annotation(TinyProject::PREV)], []);

        $this->assertCompleted($result, [
            'Warning: Undefined array key 1',
            'Warning: Trying to access array offset on null',
            'Warning: Trying to access array offset on null',
        ]);
        $this->assertSame([null, ''], $this->scores($result, 'q'));
    }

    /** preRound names a field that does not exist: a warning, prevscore null. */
    public function testPreRoundFieldThatDoesNotExist(): void
    {
        $result = $this->runTiny(['q' => $this->annotation('[round_1_arm_1][nope]')]);

        $this->assertCompleted($result, ['Warning: Undefined array key "nope"']);
        $this->assertSame([null, ''], $this->scores($result, 'q'));
    }

    /**
     * Repeating instances are ignored: current_score is read from the non-repeating slot even on
     * instance 2, and a "[n]" instance suffix in preRound is matched but not used.
     *
     * @quirk D4
     */
    #[Group('quirk-D4')]
    public function testRepeatInstancesAreIgnored(): void
    {
        $proj = TinyProject::make(['f' => ['prev' => null, 'q' => $this->annotation('[round_1_arm_1][prev][2]')]]);
        $proj->repeatingForms = [10 => ['f' => true], 11 => ['f' => true]];
        $data = SeedData::fromRows($proj, [
            ['record_id' => '1', 'redcap_event_name' => 'round_1_arm_1', 'prev' => '3'],
            ['record_id' => '1', 'redcap_event_name' => 'round_1_arm_1', 'redcap_repeat_instrument' => 'f', 'redcap_repeat_instance' => '2', 'prev' => '5'],
            ['record_id' => '1', 'redcap_event_name' => 'round_2_arm_1', 'q' => '1'],
            ['record_id' => '1', 'redcap_event_name' => 'round_2_arm_1', 'redcap_repeat_instrument' => 'f', 'redcap_repeat_instance' => '2', 'q' => '4'],
        ]);

        $result = $this->runner($proj, $data)->dataEntry('f', '1', 11, 2);

        $this->assertCompleted($result);
        $this->assertSame(['3', '1'], $this->scores($result, 'q'));
    }

    private function annotation(string $preRound): string
    {
        return TinyProject::delphi(['type' => 'single', 'preRound' => $preRound, 'groups' => TinyProject::groups()]);
    }

    /**
     * @return array{0: mixed, 1: mixed} [prevscore, current_score]
     */
    private function scores(HookResult $result, string $field): array
    {
        $groups = $result->element($field)['groups'];

        return [$groups['prevscore'], $groups['current_score']];
    }
}
