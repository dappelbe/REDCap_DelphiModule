<?php

namespace Tests\Support;

use Closure;
use PHPUnit\Framework\TestCase;
use Tests\Stubs\FakeProject;
use Throwable;

/**
 * Base class for the PHP characterization suite (dev-only).
 *
 * - Saves and restores $_GET, $Proj, $auth_meth and the \REDCap stub around every test.
 * - Runners made here report every HookResult back; a result with PHP issues or an exception
 *   that the test did not assert (assertIssues / assertNoIssues / assertThrew) fails the test,
 *   so nothing the module raises is swallowed silently.
 *
 * Tags used in the suite (PHPUnit groups, list them with --list-groups):
 *   C-P<n>      the plan's characterization id
 *   oracle      expected values come from the live REDCap capture (tests/oracle)
 *   quirk, quirk-D<n>   today's behaviour is a known bug that this release does NOT fix
 *                       (deferred item D<n> in the plan's appendix); do not "fix" the test
 *   flip-1B     today's behaviour that Phase 1B changes on purpose; update in the 1B fix commit
 */
abstract class CharacterizationTestCase extends TestCase
{
    /**
     * v2.0 module scripts, in the order the hooks print them (oracle moduleScripts). Only
     * ScriptTagsTest pins the ECharts file name (flip-1B); other tests use assertModuleScripts().
     */
    protected const V20_SCRIPTS = [
        'scripts/echarts-5.5.6.min.js',
        'scripts/REDCapDelphi_Class_v2.0.js',
        'scripts/REDCapDelphi_jQuery_v2.0.js',
    ];

    /** @var array<int, array{result: HookResult, checked: bool}> keyed by spl_object_id */
    private array $results = [];
    private array $savedGet = [];
    private bool $hadProj = false;
    private mixed $savedProj = null;
    private bool $hadAuth = false;
    private mixed $savedAuth = null;

    protected function setUp(): void
    {
        parent::setUp();
        $this->savedGet = $_GET;
        $this->hadProj = array_key_exists('Proj', $GLOBALS);
        $this->savedProj = $this->hadProj ? $GLOBALS['Proj'] : null;
        $this->hadAuth = array_key_exists('auth_meth', $GLOBALS);
        $this->savedAuth = $this->hadAuth ? $GLOBALS['auth_meth'] : null;
        \REDCap::reset();
        HookRunner::loadModule();
    }

    protected function tearDown(): void
    {
        $_GET = $this->savedGet;
        if ($this->hadProj) {
            $GLOBALS['Proj'] = $this->savedProj;
        } else {
            unset($GLOBALS['Proj']);
        }
        if ($this->hadAuth) {
            $GLOBALS['auth_meth'] = $this->savedAuth;
        } else {
            unset($GLOBALS['auth_meth']);
        }
        \REDCap::reset();
        $this->results = [];
        parent::tearDown();
    }

    protected function assertPostConditions(): void
    {
        foreach ($this->results as ['result' => $result, 'checked' => $checked]) {
            if ($checked || ($result->issues === [] && $result->exception === null)) {
                continue;
            }
            $this->fail(sprintf(
                "%s raised PHP issues or an exception that the test did not assert:\n%s%s",
                $result->hook,
                implode("\n", $result->issues),
                $result->exception ? "\n" . $result->exception::class . ': ' . $result->exception->getMessage() : '',
            ));
        }
    }

    /** The example project, its seed records and the live event ids. */
    protected function exampleRunner(): HookRunner
    {
        $proj = OdmProject::example();

        return $this->runner($proj, SeedData::example($proj));
    }

    protected function runner(?FakeProject $proj, SeedData|Closure|null $data = null, int|string $projectId = HookRunner::DEFAULT_PROJECT_ID): HookRunner
    {
        return (new HookRunner($proj, $data, $projectId))->withObserver(function (HookResult $result): void {
            $this->results[spl_object_id($result)] = ['result' => $result, 'checked' => false];
        });
    }

    /**
     * redcap_data_entry_form for record "1" on event 11 (round_2_arm_1) of a TinyProject with one
     * form "f": "prev" (the round 1 answer, no annotation), then $fields.
     *
     * @param array<string, string|null> $fields field => annotation
     * @param list<array<string, string>>|null $rows seed rows; default: record 1 answered prev = 3 in round 1
     */
    protected function runTiny(array $fields, ?array $rows = null): HookResult
    {
        $proj = TinyProject::make(['f' => ['prev' => null] + $fields]);
        $rows ??= [['record_id' => '1', 'redcap_event_name' => 'round_1_arm_1', 'prev' => '3']];

        return $this->runner($proj, SeedData::fromRows($proj, $rows))->dataEntry('f', '1', 11);
    }

    /**
     * @param list<string> $expected "Warning: <message>", "Deprecated: <message>", ... in order
     */
    protected function assertIssues(array $expected, HookResult $result, string $message = ''): void
    {
        $this->markChecked($result);
        $this->assertSame($expected, $result->issues, $message !== '' ? $message : 'PHP issues raised by ' . $result->hook);
    }

    protected function assertNoIssues(HookResult $result): void
    {
        $this->assertIssues([], $result);
    }

    /**
     * @param class-string<Throwable> $class
     */
    protected function assertThrew(string $class, string $message, HookResult $result): void
    {
        $this->markChecked($result);
        $this->assertInstanceOf($class, $result->exception, 'exception thrown by ' . $result->hook);
        $this->assertSame($message, $result->exception->getMessage());
    }

    protected function assertNoException(HookResult $result): void
    {
        $this->assertNull(
            $result->exception,
            $result->exception ? $result->exception::class . ': ' . $result->exception->getMessage() : '',
        );
    }

    /**
     * No exception, exactly $issues, and the output is only script tags and (maybe) settings.
     *
     * @param list<string> $issues
     */
    protected function assertCompleted(HookResult $result, array $issues = []): void
    {
        $this->assertNoException($result);
        $this->assertIssues($issues, $result);
        $this->assertSame('', $result->unparsed, 'unexpected output besides script tags and settings');
    }

    /**
     * The three module scripts, in order: an ECharts bundle (its exact file name is pinned by
     * C-P3 only), the class script, the start-up script.
     */
    protected function assertModuleScripts(HookResult $result, bool $shibboleth = false): void
    {
        $this->assertCount(3, $result->scripts, 'three module scripts');
        $this->assertMatchesRegularExpression(
            '~^URL\[scripts/echarts-\d+\.\d+\.\d+\.min\.js' . ($shibboleth ? '\|noauth\|api' : '') . '\]$~',
            $result->scripts[0],
        );
        $this->assertSame(self::urls(array_slice(self::V20_SCRIPTS, 1), $shibboleth), array_slice($result->scripts, 1));
    }

    /**
     * The script srcs the stub getUrl() produces for $paths: URL[<path>] or URL[<path>|noauth|api].
     *
     * @param list<string> $paths
     * @return list<string>
     */
    protected static function urls(array $paths, bool $shibboleth = false): array
    {
        return array_map(static fn (string $p): string => 'URL[' . $p . ($shibboleth ? '|noauth|api' : '') . ']', $paths);
    }

    private function markChecked(HookResult $result): void
    {
        if (isset($this->results[spl_object_id($result)])) {
            $this->results[spl_object_id($result)]['checked'] = true;
        }
    }
}
