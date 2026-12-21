<?php

namespace Tests\Characterization;

use LogicException;
use PHPUnit\Framework\Attributes\Group;
use Tests\Support\CharacterizationTestCase;
use Tests\Support\HookRunner;
use Tests\Support\OdmProject;
use Tests\Support\SeedData;
use Tests\Support\TinyProject;

/**
 * The characterization harness itself: OdmProject, SeedData and HookRunner model REDCap the
 * way the other tests rely on. If one of these fails, fix the harness, not an expectation.
 */
#[Group('harness')]
final class HarnessTest extends CharacterizationTestCase
{
    public function testExampleProjectShape(): void
    {
        $proj = OdmProject::example();

        $this->assertSame(['round_1', 'default_display', 'default_matrix_display', 'matrix_single_display', 'bar_matrix_display'], array_keys($proj->forms));
        $this->assertCount(54, $proj->metadata);
        $this->assertSame('record_id', $proj->table_pk);
        $this->assertSame(['record_id', 'radio_1', 'matrix_1', 'matrix_2', 'round_1_complete'], array_keys($proj->forms['round_1']['fields']));
        $this->assertSame(range(1, 54), array_column($proj->metadata, 'field_order'));
        $this->assertCount(21, array_filter($proj->metadata, static fn (array $m): bool => str_contains((string) $m['misc'], '@DELPHI=')));
        $this->assertNull($proj->metadata['radio_1']['misc']);
        $this->assertSame('radio', $proj->metadata['single']['element_type']);
        $this->assertSame('1, 1 \n 2, 2 \n 3, 3 \n 4, 4 \n 5, 5', $proj->metadata['single']['element_enum']);

        $this->assertTrue($proj->longitudinal);
        $this->assertSame(522, $proj->firstEventId);
        $this->assertSame([1], array_keys($proj->events), 'one arm');
        $this->assertSame([522, 523], array_keys($proj->events[1]['events']));
        $this->assertSame(['round_1'], $proj->eventsForms[522]);
        $this->assertSame(523, $proj->getEventIdUsingUniqueEventName('round_2__with_grap_arm_1'));
        $this->assertFalse($proj->getEventIdUsingUniqueEventName(''));
    }

    public function testEventIdsAreConfigurable(): void
    {
        $proj = OdmProject::example(['round_1__just_ques_arm_1' => 7]);

        $this->assertSame([7, 8], array_keys($proj->events[1]['events']));
        $this->assertSame(7, $proj->firstEventId);
    }

    public function testSeedDataLooksLikeGetDataArray(): void
    {
        $seed = SeedData::example();
        $all = $seed->getData(37, 'array');

        $this->assertSame([1, 2, 3], array_keys($all));
        $this->assertSame([522, 523], array_keys($all[1]));
        $this->assertSame([522], array_keys($all[2]), 'no round 2 data, so no round 2 event');
        $this->assertCount(54, $all[1][522], 'every field in every event with data');
        $this->assertSame('3', $all[1][522]['radio_1']);
        $this->assertSame('5', $all[1][523]['single']);
        $this->assertSame('', $all[3][522]['radio_1'], 'blank cells are not saved');
        $this->assertSame('0', $all[2][522]['round_1_complete'], 'form status defaults to 0 on designated events');
        $this->assertSame('', $all[2][522]['default_display_complete'], 'and to "" elsewhere');
        $this->assertSame('3', $all[3][522]['record_id']);

        $this->assertSame([2], array_keys($seed->getData(37, 'array', '2')));
        $this->assertSame([1, 3], array_keys($seed->getData(37, 'array', ['1', '3'])));
        $this->assertSame([523], array_keys($seed->getData(37, 'array', '1', null, 523)[1]));
        $this->assertSame(['record_id', 'single'], array_keys($seed->getData(37, 'array', '1', 'single')[1][523]));
        $this->assertSame($seed->getData(37, 'array', '1'), $seed->getData(['project_id' => 37, 'records' => '1']));

        $this->expectException(LogicException::class);
        $seed->getData(37, 'json');
    }

    public function testRunnerEmulatesRedcapAndRestoresGlobals(): void
    {
        $_GET = ['keep' => 'me'];
        $GLOBALS['Proj'] = 'previous';
        $GLOBALS['auth_meth'] = 'ldap';

        $runner = $this->exampleRunner();
        $dataEntry = $runner->dataEntry('default_display', '2', OdmProject::ROUND_2);
        $survey = $runner->survey('default_display', '2', OdmProject::ROUND_2);
        $this->assertIssues(['Warning: Undefined array key "preRound"', 'Deprecated: preg_match_all(): Passing null to parameter #2 ($subject) of type string is deprecated'], $dataEntry);
        $this->assertIssues(['Warning: Undefined array key "preRound"', 'Deprecated: preg_match_all(): Passing null to parameter #2 ($subject) of type string is deprecated'], $survey);

        $this->assertSame(['pid' => '37', 'id' => '2', 'page' => 'default_display', 'event_id' => '523', 'instance' => 1], $dataEntry->get);
        $this->assertSame(['37', '2', 'default_display', '523', null, 1], $dataEntry->arguments);
        $this->assertSame(['s' => HookRunner::SURVEY_HASH, 'pid' => '37', 'event_id' => '523', 'page' => 'default_display', 'id' => '2', 'instance' => 1], $survey->get);
        $this->assertSame(['37', '2', 'default_display', '523', null, HookRunner::SURVEY_HASH, '1', 1], $survey->arguments);

        $this->assertSame(['keep' => 'me'], $_GET);
        $this->assertSame('previous', $GLOBALS['Proj']);
        $this->assertSame('ldap', $GLOBALS['auth_meth']);
        $this->assertSame([], \REDCap::$calls);
        $this->assertNull(\REDCap::$dataProvider);
    }

    public function testTinyProjectShape(): void
    {
        $proj = TinyProject::make(['f' => ['q' => '@X'], 'g' => ['r' => null]]);

        $this->assertSame(['record_id', 'q', 'f_complete', 'r', 'g_complete'], array_keys($proj->metadata));
        $this->assertSame(['q', 'f_complete'], array_keys(array_slice($proj->forms['f']['fields'], 1)));
        $this->assertSame('@X', $proj->metadata['q']['misc']);
        $this->assertSame(10, $proj->firstEventId);
        $this->assertTrue($proj->longitudinal);
        $this->assertSame(11, $proj->getEventIdUsingUniqueEventName('round_2_arm_1'));
    }
}
