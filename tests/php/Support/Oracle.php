<?php

namespace Tests\Support;

use RuntimeException;

/**
 * Read-only access to the v2.0 behaviour captured from live REDCap (tests/oracle, dev-only).
 * See tests/oracle/README.md for the file format.
 */
final class Oracle
{
    public const ROOT = __DIR__ . '/../../oracle';
    public const MODULE_VERSION = 'v2.0';
    public const REDCAP_VERSIONS = ['17.3.37', '17.0.8'];

    /**
     * Every captured page of one context, as PHPUnit data provider rows keyed
     * "<redcapVersion>/<file name>".
     *
     * @param 'data-entry'|'survey' $context
     * @return array<string, array{0: array<string, mixed>}>
     */
    public static function pages(string $context): array
    {
        $rows = [];
        foreach (self::REDCAP_VERSIONS as $version) {
            $files = glob(self::ROOT . "/$version/" . self::MODULE_VERSION . "/$context-*.json") ?: [];
            sort($files);
            foreach ($files as $file) {
                $rows[$version . '/' . basename($file, '.json')] = [self::load($file)];
            }
        }

        return $rows;
    }

    /**
     * @return array<string, mixed>
     */
    public static function page(string $redcapVersion, string $name): array
    {
        return self::load(self::ROOT . "/$redcapVersion/" . self::MODULE_VERSION . "/$name.json");
    }

    /**
     * Script paths of this module, in page order, relative to the module folder
     * ("/modules/REDCap_DelphiModule_v2.0/scripts/x.js" -> "scripts/x.js"). Other modules'
     * scripts on the page are left out.
     *
     * @param array<string, mixed> $page
     * @return list<string>
     */
    public static function moduleScripts(array $page): array
    {
        $prefix = '/modules/' . $page['meta']['moduleFolder'] . '/';
        $paths = [];
        foreach ($page['moduleScripts'] as $src) {
            if (str_starts_with($src, $prefix)) {
                $paths[] = substr($src, strlen($prefix));
            }
        }

        return $paths;
    }

    /**
     * @return array<string, mixed>
     */
    private static function load(string $file): array
    {
        $json = @file_get_contents($file);
        if ($json === false) {
            throw new RuntimeException("Missing oracle file $file");
        }
        $page = json_decode($json, true, 512, JSON_THROW_ON_ERROR);
        $page['meta']['file'] = basename($file);

        return $page;
    }
}
