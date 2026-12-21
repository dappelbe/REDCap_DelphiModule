<?php

/**
 * PHPUnit bootstrap (dev-only).
 *
 * Loads Composer's autoloader (Tests\ => tests/php/) and the framework stubs.
 * REDCapDelphi.php is deliberately NOT loaded here: each test requires it itself,
 * so the PHP 8 deprecations its hook signatures trigger are attributed to a test.
 */

require dirname(__DIR__, 2) . '/vendor/autoload.php';

require __DIR__ . '/Stubs/AbstractExternalModule.php';
require __DIR__ . '/Stubs/REDCap.php';
