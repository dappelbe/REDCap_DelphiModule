<?php

namespace Tests\Support;

use Throwable;

/**
 * What one hook call did (dev-only). Built by HookRunner.
 *
 * The hook output is split into the parts the module prints, in order:
 *   <script src="..."></script> ...           -> $scripts (src values, in order)
 *   <script>REDCapDelphi = {...};</script>    -> $settingsSource (the JSON text), $settings (decoded)
 *   anything else                             -> $unparsed (expected to be '')
 */
final class HookResult
{
    /**
     * @param list<string> $scripts src of every leading <script src="..."></script>, in order
     * @param array<string, mixed>|null $settings decoded $settingsSource (assoc arrays), null when none
     * @param list<string> $issues PHP errors raised during the hook, as "Warning: <message>" etc.
     * @param list<array<int, mixed>> $getDataCalls arguments of every \REDCap::getData() call
     * @param array<string, mixed> $get the emulated $_GET the hook ran with
     * @param list<mixed> $arguments the hook arguments, as REDCap passes them
     */
    public function __construct(
        public readonly string $hook,
        public readonly string $raw,
        public readonly array $scripts,
        public readonly ?string $settingsSource,
        public readonly ?array $settings,
        public readonly string $unparsed,
        public readonly array $issues,
        public readonly ?Throwable $exception,
        public readonly array $getDataCalls,
        public readonly array $get,
        public readonly array $arguments,
    ) {
    }

    /**
     * @return list<string> element (field) names in settings order; [] when there are no settings
     */
    public function elementNames(): array
    {
        return array_keys($this->settings['elements'] ?? []);
    }

    /**
     * @return array<string, mixed>|null one element's settings
     */
    public function element(string $field): ?array
    {
        return $this->settings['elements'][$field] ?? null;
    }
}
