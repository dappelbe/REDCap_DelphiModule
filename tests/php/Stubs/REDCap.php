<?php

/**
 * Test stub for REDCap's global REDCap class (dev-only).
 *
 * REDCap::getData(...) records its arguments in REDCap::$calls and returns what
 * REDCap::$dataProvider returns for the same arguments (no provider: no data).
 * Tests set the provider (e.g. from tests/php/Support/SeedData) and call
 * REDCap::reset() in tearDown().
 */
class REDCap
{
    /** @var callable|null fn(...$args): array */
    public static $dataProvider = null;

    /** @var array<int, array> argument lists of every getData() call, in order */
    public static $calls = [];

    public static function getData(...$args): array
    {
        self::$calls[] = $args;

        if (self::$dataProvider === null) {
            return [];
        }

        return (self::$dataProvider)(...$args);
    }

    public static function reset(): void
    {
        self::$dataProvider = null;
        self::$calls = [];
    }
}
