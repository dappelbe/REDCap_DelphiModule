<?php

namespace Tests\Characterization;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Group;
use Tests\Support\CharacterizationTestCase;
use Tests\Support\HookResult;
use Tests\Support\SeedData;
use Tests\Support\TinyProject;

/**
 * C-P8: which event preRound's value is read from (REDCapDelphi.php lines 73-80).
 *
 *   1. the event named in "[event][field]" (getEventIdUsingUniqueEventName());
 *   2. then, if the project has ONE ARM (count($Proj->events) counts arms), the arm's first
 *      event, whatever step 1 found;
 *   3. then, if still empty (no event part, or an unknown name), the current event.
 *
 * So in a single-arm project every preRound reads the first event: right for the usual
 * two-round design, wrong for a third round that points at round 2.
 *
 * Every event here has its own value of "prev" (event 10 -> "1", 11 -> "2", 12 -> "3",
 * 20 -> "4", 21 -> "5"), so prevscore shows which event was read.
 */
#[Group('C-P8')]
final class PreRoundEventTest extends CharacterizationTestCase
{
    private const SINGLE_ARM = [1 => [10 => 'round_1_arm_1', 11 => 'round_2_arm_1', 12 => 'round_3_arm_1']];
    private const TWO_ARMS = [1 => [10 => 'round_1_arm_1', 11 => 'round_2_arm_1'], 2 => [20 => 'round_1_arm_2', 21 => 'round_2_arm_2']];
    private const CLASSIC = [1 => [10 => 'event_1_arm_1']];
    private const PREV_BY_EVENT = [10 => '1', 11 => '2', 12 => '3', 20 => '4', 21 => '5'];

    /**
     * @return array<string, array{0: string, 1: int, 2: string}>
     */
    public static function singleArm(): array
    {
        return [
            'named round 2, on round 3' => ['[round_2_arm_1][prev]', 12, '1'],
            'named round 3, on round 3' => ['[round_3_arm_1][prev]', 12, '1'],
            'named round 1, on round 2' => ['[round_1_arm_1][prev]', 11, '1'],
            'no event part, on round 3' => ['[prev]', 12, '1'],
            'unknown event, on round 2' => ['[nope_arm_1][prev]', 11, '1'],
        ];
    }

    /**
     * Single arm: always the arm's first event.
     *
     * @quirk D3 count($Proj->events) counts arms, so the named event is overridden.
     */
    #[DataProvider('singleArm')]
    #[Group('quirk')]
    #[Group('quirk-D3')]
    public function testSingleArmAlwaysReadsTheFirstEvent(string $preRound, int $currentEvent, string $expected): void
    {
        $result = $this->runWith(self::SINGLE_ARM, $currentEvent, $preRound);

        $this->assertCompleted($result);
        $this->assertSame($expected, $result->element('q')['groups']['prevscore']);
    }

    /**
     * @return array<string, array{0: string, 1: int, 2: string}>
     */
    public static function twoArms(): array
    {
        return [
            'named round 1 arm 1, on arm 1' => ['[round_1_arm_1][prev]', 11, '1'],
            'named round 2 arm 1, on arm 1' => ['[round_2_arm_1][prev]', 11, '2'],
            'named round 1 arm 2, on arm 2' => ['[round_1_arm_2][prev]', 21, '4'],
            'named event of the other arm' => ['[round_1_arm_2][prev]', 11, '4'],
            'no event part: current event' => ['[prev]', 11, '2'],
            'unknown event: current event' => ['[nope_arm_1][prev]', 21, '5'],
        ];
    }

    /** Two or more arms: the named event, else the current event. */
    #[DataProvider('twoArms')]
    public function testMultipleArmsReadTheNamedEventOrTheCurrentOne(string $preRound, int $currentEvent, string $expected): void
    {
        $result = $this->runWith(self::TWO_ARMS, $currentEvent, $preRound);

        $this->assertCompleted($result);
        $this->assertSame($expected, $result->element('q')['groups']['prevscore']);
    }

    /** Classic (non-longitudinal) project: its only event, which is also the current one. */
    public function testClassicProjectReadsItsOnlyEvent(): void
    {
        $result = $this->runWith(self::CLASSIC, 10, '[prev]');

        $this->assertCompleted($result);
        $this->assertSame(['1', '9'], [$result->element('q')['groups']['prevscore'], $result->element('q')['groups']['current_score']]);
    }

    /**
     * @param array<int, array<int, string>> $arms
     */
    private function runWith(array $arms, int $currentEvent, string $preRound): HookResult
    {
        $proj = TinyProject::make(
            ['f' => ['prev' => null, 'q' => TinyProject::delphi(['type' => 'single', 'preRound' => $preRound, 'groups' => TinyProject::groups()])]],
            $arms,
        );
        $rows = [];
        foreach ($arms as $events) {
            foreach ($events as $eventId => $unique) {
                $row = ['record_id' => '1', 'prev' => self::PREV_BY_EVENT[$eventId], 'q' => '9'];
                if ($proj->longitudinal) {
                    $row['redcap_event_name'] = $unique;
                }
                $rows[] = $row;
            }
        }

        return $this->runner($proj, SeedData::fromRows($proj, $rows))->dataEntry('f', '1', $currentEvent);
    }
}
