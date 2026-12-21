<?php

namespace Tests\Support;

/**
 * Facts about the example project that the oracle cannot show, shared by the oracle tests (dev-only).
 */
trait ExampleExpectations
{
    /**
     * "@DELPHI" fields whose JSON has no "preRound" key (the *-noprev display types), per form.
     * For each, v2.0 reads $params['preRound'] anyway and passes the null to preg_match_all().
     * Live REDCap logs these and carries on; the oracle shows the result (prevscore null,
     * current_score '').
     */
    private const FIELDS_WITHOUT_PREROUND = [
        'round_1' => [],
        'default_display' => ['single_2'],
        'default_matrix_display' => ['matrix_single_04', 'matrix_single_05'],
        'matrix_single_display' => ['bar_4'],
        'bar_matrix_display' => ['mat_bar_04', 'mat_bar_05'],
    ];

    private const WARNING_NO_PREROUND = 'Warning: Undefined array key "preRound"';
    private const DEPRECATED_NULL_SUBJECT = 'Deprecated: preg_match_all(): Passing null to parameter #2 ($subject) of type string is deprecated';

    /**
     * PHP issues v2.0 raises while building the settings of $form, in order.
     *
     * @return list<string>
     */
    private static function v20Issues(string $form): array
    {
        $issues = [];
        foreach (self::FIELDS_WITHOUT_PREROUND[$form] as $ignored) {
            $issues[] = self::WARNING_NO_PREROUND;
            $issues[] = self::DEPRECATED_NULL_SUBJECT;
        }

        return $issues;
    }

    /**
     * $settings with every string HTML-decoded, so a comparison does not depend on how strings
     * are encoded for the page. The encoding itself is pinned by C-P10 and by the
     * byte-for-byte settingsSource checks.
     */
    private static function withoutHtmlEscaping(mixed $settings): mixed
    {
        if (is_array($settings)) {
            $decoded = [];
            foreach ($settings as $key => $value) {
                $decoded[is_string($key) ? html_entity_decode($key, ENT_QUOTES) : $key] = self::withoutHtmlEscaping($value);
            }

            return $decoded;
        }

        return is_string($settings) ? html_entity_decode($settings, ENT_QUOTES) : $settings;
    }
}
