<?php

namespace Tests;

use ExternalModules\AbstractExternalModule;
use OCTRU\REDCapDelphi\REDCapDelphi;
use PHPUnit\Framework\TestCase;
use Tests\Stubs\FakeProject;

/**
 * Smoke test for the PHP harness: the module loads against the stubs, and the
 * stubs behave as documented.
 */
final class SmokeTest extends TestCase
{
    private const MODULE_FILE = __DIR__ . '/../../REDCapDelphi.php';

    // v2.0 hook signatures put optional parameters before required ones; PHP 8
    // reports that as E_DEPRECATED when the file is compiled. Plan test P6 covers it.
    private const KNOWN_DEPRECATION = '/^OCTRU\\\\REDCapDelphi\\\\REDCapDelphi::redcap_(data_entry_form|survey_page)\(\): '
        . 'Optional parameter \$\w+ declared before required parameter \$\w+ is implicitly treated as a required parameter$/';

    protected function tearDown(): void
    {
        \REDCap::reset();
    }

    public function testModuleClassLoadsAndInstantiates(): void
    {
        $issues = [];
        if (!class_exists(REDCapDelphi::class, false)) {
            set_error_handler(static function (int $errno, string $errstr) use (&$issues): bool {
                $issues[] = [$errno, $errstr];
                return true;
            });
            try {
                require_once self::MODULE_FILE;
            } finally {
                restore_error_handler();
            }
        }

        foreach ($issues as [$errno, $errstr]) {
            $this->assertSame(E_DEPRECATED, $errno, "Unexpected PHP issue while loading the module: $errstr");
            $this->assertMatchesRegularExpression(self::KNOWN_DEPRECATION, $errstr);
        }

        $this->assertTrue(class_exists(REDCapDelphi::class, false));
        $module = new REDCapDelphi();
        $this->assertInstanceOf(AbstractExternalModule::class, $module);
        $this->assertSame('redcap_delphi', $module->PREFIX);
        $this->assertSame('v2.0', $module->VERSION);
    }

    public function testGetUrlStubIsRecognisable(): void
    {
        $module = $this->stubModule();

        $this->assertSame('URL[scripts/a.js]', $module->getUrl('scripts/a.js'));
        $this->assertSame('URL[scripts/a.js|noauth|api]', $module->getUrl('scripts/a.js', true, true));
        $this->assertSame('URL[scripts/a.js|noauth]', $module->getUrl('scripts/a.js', true));
    }

    public function testEscapeMatchesTheFrameworkOnNestedArrays(): void
    {
        $input = [
            'elements' => [
                'a&b' => [
                    '<k>' => '"q" & \'s\'',
                    'int' => 7,
                    'float' => 1.5,
                    'true' => true,
                    'false' => false,
                    'null' => null,
                    'numeric' => '3',
                    'escaped' => 'Patient &amp; Carers',
                ],
            ],
            0 => 'Patient & Carers',
            'list' => [1, '<b>2</b>', [false]],
        ];

        $expected = [
            'elements' => [
                'a&amp;b' => [
                    '&lt;k&gt;' => '&quot;q&quot; &amp; &#039;s&#039;',
                    'int' => 7,
                    'float' => 1.5,
                    'true' => true,
                    'false' => false,
                    'null' => null,
                    'numeric' => '3',
                    'escaped' => 'Patient &amp;amp; Carers',
                ],
            ],
            0 => 'Patient &amp; Carers',
            'list' => [1, '&lt;b&gt;2&lt;/b&gt;', [false]],
        ];

        // assertSame on arrays compares keys, order, values and types.
        $this->assertSame($expected, $this->stubModule()->escape($input));
    }

    public function testEscapeOfScalars(): void
    {
        $module = $this->stubModule();

        $this->assertSame(0, $module->escape(0));
        $this->assertSame(0.0, $module->escape(0.0));
        $this->assertNull($module->escape(null));
        $this->assertSame('', $module->escape(''));
        $this->assertSame('&lt;img src=x onerror=alert(1)&gt;', $module->escape('<img src=x onerror=alert(1)>'));
    }

    public function testRedcapGetDataStubDelegatesAndRecordsCalls(): void
    {
        $this->assertSame([], \REDCap::getData(1, 'array', '1'));

        \REDCap::$dataProvider = static fn ($pid, $format, $record) => [$record => [10 => ['radio_1' => '3']]];
        $this->assertSame(['1' => [10 => ['radio_1' => '3']]], \REDCap::getData(1, 'array', '1'));
        $this->assertSame([[1, 'array', '1'], [1, 'array', '1']], \REDCap::$calls);
    }

    public function testFakeProjectEventLookups(): void
    {
        $proj = new FakeProject();
        $proj->events = [1 => ['events' => [10 => ['descrip' => 'Round 1'], 11 => ['descrip' => 'Round 2']]]];
        $proj->uniqueEventNames = ['round_1_arm_1' => 10, 'round_2_arm_1' => 11];
        $proj->repeatingForms = [11 => ['bar_matrix_display' => true]];

        $this->assertSame(10, $proj->getEventIdUsingUniqueEventName('round_1_arm_1'));
        $this->assertFalse($proj->getEventIdUsingUniqueEventName('nope_arm_1'));
        $this->assertFalse($proj->getEventIdUsingUniqueEventName(''));
        $this->assertSame([10 => 'round_1_arm_1', 11 => 'round_2_arm_1'], $proj->getUniqueEventNames());
        $this->assertSame('round_2_arm_1', $proj->getUniqueEventNames(11));
        $this->assertFalse($proj->isRepeatingForm(10, 'bar_matrix_display'));
        $this->assertTrue($proj->isRepeatingForm(11, 'bar_matrix_display'));
        $this->assertFalse($proj->isRepeatingEvent(11));
    }

    private function stubModule(): AbstractExternalModule
    {
        return new class extends AbstractExternalModule {
        };
    }
}
