<?php

/**
 * Test stub for the REDCap External Module framework base class (dev-only).
 *
 * Only what REDCapDelphi.php uses is provided: $PREFIX, $VERSION, getUrl() and
 * escape(). escape() must stay byte-for-byte equivalent to the real framework
 * (REDCap 17.3.37, ExternalModules\ExternalModules::escape()), because the
 * characterization suite compares hook output with settings captured from live
 * REDCap.
 */

namespace ExternalModules;

abstract class AbstractExternalModule
{
    public $PREFIX = 'redcap_delphi';
    public $VERSION = 'v2.0';

    public function __construct()
    {
    }

    /**
     * Recognisable stand-in for the framework URL: URL[<path>|noauth|api].
     */
    public function getUrl($path, $noAuth = false, $useApiEndpoint = false)
    {
        return 'URL[' . $path . ($noAuth ? '|noauth' : '') . ($useApiEndpoint ? '|api' : '') . ']';
    }

    /**
     * Same algorithm as ExternalModules::escape() in REDCap 17.3.37:
     * booleans, integers, floats and null are returned as-is (cast to their own
     * type); arrays are escaped recursively, keys included; everything else goes
     * through htmlspecialchars('' . $value, ENT_QUOTES).
     */
    public function escape($value)
    {
        $type = gettype($value);

        if ($type === 'boolean') {
            return (bool) $value;
        } elseif ($type === 'integer') {
            return (int) $value;
        } elseif ($type === 'double') {
            return (float) $value;
        } elseif ($type === 'array') {
            $newValue = [];
            foreach ($value as $key => $subValue) {
                $key = $this->escape($key);
                $subValue = $this->escape($subValue);
                $newValue[$key] = $subValue;
            }

            return $newValue;
        } elseif ($type === 'NULL') {
            return null;
        } else {
            return htmlspecialchars('' . $value, ENT_QUOTES);
        }
    }
}
