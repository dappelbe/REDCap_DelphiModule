<?php

namespace Tests\Characterization;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Group;
use Tests\Support\CharacterizationTestCase;
use Tests\Support\ExampleExpectations;
use Tests\Support\HookResult;
use Tests\Support\HookRunner;
use Tests\Support\OdmProject;
use Tests\Support\Oracle;

/**
 * C-P3: both hooks first print three <script src> tags, in this order: the ECharts bundle,
 * REDCapDelphi_Class_v2.0.js, REDCapDelphi_jQuery_v2.0.js (includeJs()). URLs come from
 * getUrl($path), or getUrl($path, true, true) when $auth_meth is exactly 'shibboleth'.
 * The stub getUrl() returns URL[<path>] / URL[<path>|noauth|api].
 *
 * Expected order: the oracle's moduleScripts (every captured page).
 */
#[Group('C-P3')]
final class ScriptTagsTest extends CharacterizationTestCase
{
    use ExampleExpectations;

    /** Module scripts since 1B, in order (V20_SCRIPTS with the ECharts 6.1.0 bundle). */
    private const V21_SCRIPTS = [
        'scripts/echarts-6.1.0.min.js',
        'scripts/REDCapDelphi_Class_v2.0.js',
        'scripts/REDCapDelphi_jQuery_v2.0.js',
    ];

    /**
     * @return array<string, array{0: array<string, mixed>}>
     */
    public static function pages(): array
    {
        return Oracle::pages('data-entry') + Oracle::pages('survey');
    }

    /**
     * Same three scripts in the same order as live REDCap, on every captured page. The ECharts
     * file name is checked separately (it changes in 1B).
     *
     * @param array<string, mixed> $page
     */
    #[DataProvider('pages')]
    #[Group('oracle')]
    public function testScriptOrderMatchesTheOracle(array $page): void
    {
        $result = $this->runPage($page);
        $oracle = Oracle::moduleScripts($page);

        $this->assertCount(3, $oracle, 'oracle: three module scripts');
        $this->assertMatchesRegularExpression('~^scripts/echarts-[\d.]+\.min\.js$~', $oracle[0]);
        $this->assertSame(['scripts/REDCapDelphi_Class_v2.0.js', 'scripts/REDCapDelphi_jQuery_v2.0.js'], array_slice($oracle, 1));

        $this->assertModuleScripts($result);
        $this->assertSame(self::urls(array_slice($oracle, 1)), array_slice($result->scripts, 1));
    }

    /**
     * The oracle's (v2.0) scripts with the ECharts bundle replaced by scripts/echarts-6.1.0.min.js.
     *
     * @flip 1B old: testScriptsAreExactlyTheOraclesScripts, exactly the oracle's scripts
     *          (scripts/echarts-5.5.6.min.js first); new: scripts/echarts-6.1.0.min.js first (plan
     *          P7; the file itself ships in 1C), the other two unchanged.
     *
     * @param array<string, mixed> $page
     */
    #[DataProvider('pages')]
    #[Group('oracle')]
    #[Group('flip-1B')]
    public function testScriptsAreTheOraclesWithTheEcharts610Bundle(array $page): void
    {
        $result = $this->runPage($page);

        $this->assertSame(self::V20_SCRIPTS, Oracle::moduleScripts($page));
        $this->assertSame(self::urls(self::V21_SCRIPTS), $result->scripts);
    }

    /**
     * @return array<string, array{0: string|null, 1: bool}>
     */
    public static function authMethods(): array
    {
        return [
            'shibboleth' => ['shibboleth', true],
            'table' => ['table', false],
            'none' => ['none', false],
            'ldap_table' => ['ldap_table', false],
            'shibboleth_table (not exactly "shibboleth")' => ['shibboleth_table', false],
            'not set' => [null, false],
        ];
    }

    /**
     * Only $auth_meth === 'shibboleth' (loose ==) switches to getUrl($path, true, true), on
     * both hooks, with and without settings.
     */
    #[DataProvider('authMethods')]
    public function testShibbolethUsesTheApiEndpoint(?string $authMeth, bool $api): void
    {
        $runner = $this->exampleRunner()->withAuthMeth($authMeth);
        $results = [
            $runner->dataEntry('default_display', '1', OdmProject::ROUND_2),
            $runner->survey('default_display', '1', OdmProject::ROUND_2),
            $runner->dataEntry('round_1', '1', OdmProject::ROUND_1),
            $runner->dataEntry('default_display', null, OdmProject::ROUND_2),
        ];

        foreach ($results as $i => $result) {
            $this->assertCompleted($result, $i < 2 ? self::v20Issues('default_display') : []);
            $this->assertModuleScripts($result, $api);
        }
        $this->assertNotNull($results[0]->settingsSource);
        $this->assertNull($results[2]->settingsSource);
    }

    /**
     * Scripts come first and settings (if any) last: raw output is exactly
     * <script src=..></script> x3 then <script>REDCapDelphi = ...;</script>.
     */
    public function testRawOutputLayout(): void
    {
        $result = $this->exampleRunner()->dataEntry('matrix_single_display', '3', OdmProject::ROUND_2);
        $this->assertCompleted($result, self::v20Issues('matrix_single_display'));

        $expected = '';
        $this->assertModuleScripts($result);
        foreach ($result->scripts as $src) {
            $expected .= '<script src="' . $src . '"></script>';
        }
        $expected .= '<script>REDCapDelphi = ' . $result->settingsSource . ';</script>';
        $this->assertSame($expected, $result->raw);
        $this->assertStringNotContainsString('<link', $result->raw, 'includeCSS() is never called');
    }

    /**
     * includeCSS() is gone: no hook called it, and it printed a malformed tag.
     *
     * @flip 1B old: testIncludeCssIsUnusedAndMalformed, includeCSS() existed, was never called,
     *          and printed <link rel="stylesheet" href=""URL[css/x.css]" /> (href="" then the
     *          URL); new: removed, the module has no method of that name.
     */
    #[Group('flip-1B')]
    public function testIncludeCssIsRemoved(): void
    {
        $this->assertFalse(method_exists(HookRunner::newModule(), 'includeCSS'));
    }

    /**
     * @param array<string, mixed> $page
     */
    private function runPage(array $page): HookResult
    {
        $meta = $page['meta'];
        $runner = $this->exampleRunner();
        $result = $meta['context'] === 'survey'
            ? $runner->survey($meta['form'], $meta['record'], $meta['eventId'])
            : $runner->dataEntry($meta['form'], $meta['record'], $meta['eventId']);
        $this->assertCompleted($result, self::v20Issues($meta['form']));

        return $result;
    }
}
