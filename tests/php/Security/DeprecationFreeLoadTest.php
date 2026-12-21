<?php

namespace Tests\Security;

use PHPUnit\Framework\Attributes\Group;
use PHPUnit\Framework\TestCase;
use RuntimeException;

/**
 * P6: REDCapDelphi.php compiles and loads under error_reporting=E_ALL without any "Deprecated"
 * output, checked in a separate PHP process (the file is compiled once per process, and the
 * in-process loaders of the harness catch its compile-time issues).
 *
 * Red on v2.0 (PHP 8): the hook signatures declare optional parameters before required ones
 * ("Optional parameter $record declared before required parameter ... is implicitly treated as a
 * required parameter").
 */
#[Group('security')]
#[Group('P6')]
final class DeprecationFreeLoadTest extends TestCase
{
    private const MODULE_FILE = __DIR__ . '/../../../REDCapDelphi.php';
    private const STUBS = [
        __DIR__ . '/../Stubs/AbstractExternalModule.php',
        __DIR__ . '/../Stubs/REDCap.php',
    ];
    private const INI = ['-d', 'error_reporting=E_ALL', '-d', 'display_errors=1', '-d', 'log_errors=0', '-d', 'html_errors=0'];
    private const LOADED = 'REDCapDelphi loaded';

    public function testRequireUnderEAllEmitsNoDeprecation(): void
    {
        $code = '';
        foreach ([...self::STUBS, self::MODULE_FILE] as $file) {
            $code .= 'require ' . var_export(self::path($file), true) . ';';
        }
        $code .= 'echo class_exists(' . var_export('OCTRU\\REDCapDelphi\\REDCapDelphi', true) . ', false) ? '
            . var_export(self::LOADED, true) . ' : "class missing";';

        [$exit, $output] = self::php([...self::INI, '-r', $code]);

        $this->assertStringNotContainsString(
            'Deprecated',
            $output,
            "loading REDCapDelphi.php under E_ALL must emit no deprecation; the subprocess printed:\n$output",
        );
        $this->assertSame(self::LOADED, $output, 'no other PHP output while loading the module');
        $this->assertSame(0, $exit);
    }

    public function testLintUnderEAllEmitsNoDeprecation(): void
    {
        $file = self::path(self::MODULE_FILE);
        [$exit, $output] = self::php([...self::INI, '-l', $file]);

        $this->assertStringNotContainsString(
            'Deprecated',
            $output,
            "php -l under E_ALL must report no deprecation for REDCapDelphi.php; it printed:\n$output",
        );
        $this->assertSame("No syntax errors detected in $file", trim($output));
        $this->assertSame(0, $exit);
    }

    private static function path(string $file): string
    {
        $real = realpath($file);
        if ($real === false) {
            throw new RuntimeException("Missing file $file");
        }

        return $real;
    }

    /**
     * Runs this PHP binary with $args (no shell); stdout and stderr together.
     *
     * @param list<string> $args
     * @return array{0: int, 1: string} exit code, output
     */
    private static function php(array $args): array
    {
        $process = proc_open([PHP_BINARY, ...$args], [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['redirect', 1]], $pipes);
        if (!is_resource($process)) {
            throw new RuntimeException('Cannot start ' . PHP_BINARY);
        }
        fclose($pipes[0]);
        $output = (string) stream_get_contents($pipes[1]);
        fclose($pipes[1]);

        return [proc_close($process), $output];
    }
}
