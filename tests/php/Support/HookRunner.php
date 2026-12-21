<?php

// No strict_types on purpose: REDCap calls hooks from non-strict code
// (ExternalModules::startHook(): $instance->$hook(...$arguments)), so numeric strings such as
// $_GET['event_id'] are coerced to the module's int parameters exactly as they are live.

namespace Tests\Support;

use Closure;
use LogicException;
use Tests\Stubs\FakeProject;
use Throwable;

/**
 * Runs the module's hooks the way REDCap 17.3.37 does, and captures what they print (dev-only).
 *
 * Emulated environment (see the cited REDCap 17.3.37 source):
 *   - redcap_data_entry_form: DataEntry/index.php sets $_GET pid, id, page, event_id, instance and
 *     calls the hook with (PROJECT_ID, $record or null for a new record, $_GET['page'],
 *     $_GET['event_id'], $group_id, $_GET['instance']) (line 2424).
 *   - redcap_survey_page: Surveys/index.php sets $_GET['page'] to the survey's form (line 1190),
 *     $_GET['event_id'], $_GET['id'] when the participant has a record (line 1711), and calls the
 *     hook with (PROJECT_ID, $record or null, $_GET['page'], $_GET['event_id'], $group_id,
 *     $_GET['s'], $response_id, $_GET['instance']) (line 4264).
 *   - globals: $Proj (FakeProject), $auth_meth ('table' unless changed).
 *   - \REDCap::getData() is answered by SeedData (or any callable), and every call is recorded.
 *   - PHP warnings/notices/deprecations raised by the hook are collected into
 *     HookResult::$issues instead of being reported (REDCap would log them), so tests can pin
 *     them. A Throwable is caught and returned, like ExternalModules::startHook() does, together
 *     with the output printed before it.
 * All globals touched are restored afterwards.
 *
 * withGet() changes the emulated $_GET (null removes a key) without changing the hook
 * arguments, e.g. to run without $_GET['page'] or with a page that differs from $instrument.
 */
final class HookRunner
{
    public const MODULE_FILE = __DIR__ . '/../../../REDCapDelphi.php';
    public const MODULE_CLASS = 'OCTRU\\REDCapDelphi\\REDCapDelphi';

    /** pid of the 17.3.37 oracle project; the module only checks that it is not empty. */
    public const DEFAULT_PROJECT_ID = 37;
    public const SURVEY_HASH = 'SURVEYHASH';

    /** v2.0 hook signatures (plan P6): the only PHP issues allowed while compiling REDCapDelphi.php. */
    private const KNOWN_LOAD_DEPRECATION = '/^OCTRU\\\\REDCapDelphi\\\\REDCapDelphi::redcap_(data_entry_form|survey_page)\(\): '
        . 'Optional parameter \$\w+ declared before required parameter \$\w+ is implicitly treated as a required parameter$/';

    private const ERROR_NAMES = [
        E_WARNING => 'Warning',
        E_NOTICE => 'Notice',
        E_DEPRECATED => 'Deprecated',
        E_USER_ERROR => 'User Error',
        E_USER_WARNING => 'User Warning',
        E_USER_NOTICE => 'User Notice',
        E_USER_DEPRECATED => 'User Deprecated',
        E_RECOVERABLE_ERROR => 'Recoverable Error',
    ];

    private ?Closure $data;
    private ?string $authMeth = 'table';
    /** @var array<string, mixed> */
    private array $getOverrides = [];
    /** @var list<Closure(HookResult): void> */
    private array $observers = [];

    public function __construct(
        private readonly ?FakeProject $project,
        SeedData|Closure|null $data = null,
        private readonly int|string $projectId = self::DEFAULT_PROJECT_ID,
    ) {
        $this->data = $data instanceof SeedData ? $data->provider() : $data;
    }

    /** The example project with its seed records and the live event ids (522, 523). */
    public static function forExample(): self
    {
        $proj = OdmProject::example();

        return new self($proj, SeedData::example($proj));
    }

    public function withAuthMeth(?string $authMeth): self
    {
        $clone = clone $this;
        $clone->authMeth = $authMeth;

        return $clone;
    }

    /**
     * @param array<string, mixed> $overrides $_GET keys to set; null removes the key
     */
    public function withGet(array $overrides): self
    {
        $clone = clone $this;
        $clone->getOverrides = $overrides + $clone->getOverrides;

        return $clone;
    }

    /**
     * @param Closure(HookResult): void $observer called with every result
     */
    public function withObserver(Closure $observer): self
    {
        $clone = clone $this;
        $clone->observers[] = $observer;

        return $clone;
    }

    public function dataEntry(string $instrument, ?string $record, int $eventId, int $repeatInstance = 1, ?int $groupId = null): HookResult
    {
        $get = ['pid' => (string) $this->projectId];
        if ($record !== null) {
            $get['id'] = $record;
        }
        $get += ['page' => $instrument, 'event_id' => (string) $eventId, 'instance' => $repeatInstance];

        return $this->run('redcap_data_entry_form', $get, [
            (string) $this->projectId, $record, $instrument, (string) $eventId, $groupId, $repeatInstance,
        ]);
    }

    public function survey(
        string $instrument,
        ?string $record,
        int $eventId,
        int $repeatInstance = 1,
        ?int $groupId = null,
        string $surveyHash = self::SURVEY_HASH,
        ?string $responseId = null,
    ): HookResult {
        $get = ['s' => $surveyHash, 'pid' => (string) $this->projectId, 'event_id' => (string) $eventId, 'page' => $instrument];
        if ($record !== null) {
            $get['id'] = $record;
        }
        $get['instance'] = $repeatInstance;
        $responseId ??= $record === null ? '' : '1';

        return $this->run('redcap_survey_page', $get, [
            (string) $this->projectId, $record, $instrument, (string) $eventId, $groupId, $surveyHash, $responseId, $repeatInstance,
        ]);
    }

    /**
     * require_once REDCapDelphi.php, allowing only the known v2.0 signature deprecations.
     */
    public static function loadModule(): void
    {
        if (class_exists(self::MODULE_CLASS, false)) {
            return;
        }
        $issues = self::collectIssues(static function (): void {
            require_once self::MODULE_FILE;
        }, $thrown);
        if ($thrown !== null) {
            throw $thrown;
        }
        foreach ($issues as [$errno, $message]) {
            if ($errno !== E_DEPRECATED || !preg_match(self::KNOWN_LOAD_DEPRECATION, $message)) {
                throw new LogicException('Unexpected PHP issue while loading REDCapDelphi.php: ' . $message);
            }
        }
    }

    /** A fresh module instance (the framework creates one per request). */
    public static function newModule(): object
    {
        self::loadModule();
        $class = self::MODULE_CLASS;

        return new $class();
    }

    /**
     * @param array<string, mixed> $get
     * @param list<mixed> $arguments
     */
    private function run(string $hook, array $get, array $arguments): HookResult
    {
        $module = self::newModule();

        foreach ($this->getOverrides as $key => $value) {
            if ($value === null) {
                unset($get[$key]);
            } else {
                $get[$key] = $value;
            }
        }

        $savedGet = $_GET;
        $hadProj = array_key_exists('Proj', $GLOBALS);
        $savedProj = $hadProj ? $GLOBALS['Proj'] : null;
        $hadAuth = array_key_exists('auth_meth', $GLOBALS);
        $savedAuth = $hadAuth ? $GLOBALS['auth_meth'] : null;

        $_GET = $get;
        $GLOBALS['Proj'] = $this->project;
        $GLOBALS['auth_meth'] = $this->authMeth;
        \REDCap::reset();
        \REDCap::$dataProvider = $this->data;

        ob_start();
        try {
            $issues = self::collectIssues(static function () use ($module, $hook, $arguments): void {
                $module->$hook(...$arguments);
            }, $thrown);
        } finally {
            $raw = (string) ob_get_clean();
            $calls = \REDCap::$calls;
            \REDCap::reset();
            $_GET = $savedGet;
            if ($hadProj) {
                $GLOBALS['Proj'] = $savedProj;
            } else {
                unset($GLOBALS['Proj']);
            }
            if ($hadAuth) {
                $GLOBALS['auth_meth'] = $savedAuth;
            } else {
                unset($GLOBALS['auth_meth']);
            }
        }

        $result = self::parse(
            $hook,
            $raw,
            array_map(static fn (array $issue): string => (self::ERROR_NAMES[$issue[0]] ?? 'Error ' . $issue[0]) . ': ' . $issue[1], $issues),
            $thrown,
            $calls,
            $get,
            $arguments,
        );
        foreach ($this->observers as $observer) {
            $observer($result);
        }

        return $result;
    }

    /**
     * Runs $fn, collecting PHP errors (all levels, regardless of error_reporting) instead of
     * letting them reach PHPUnit, and catching any Throwable into $thrown.
     *
     * @return list<array{0: int, 1: string}>
     */
    private static function collectIssues(Closure $fn, ?Throwable &$thrown = null): array
    {
        $issues = [];
        $thrown = null;
        set_error_handler(static function (int $errno, string $errstr) use (&$issues): bool {
            $issues[] = [$errno, $errstr];

            return true;
        });
        try {
            $fn();
        } catch (Throwable $e) {
            $thrown = $e;
        } finally {
            restore_error_handler();
        }

        return $issues;
    }

    /**
     * @param list<string> $issues
     * @param list<array<int, mixed>> $calls
     * @param array<string, mixed> $get
     * @param list<mixed> $arguments
     */
    private static function parse(string $hook, string $raw, array $issues, ?Throwable $thrown, array $calls, array $get, array $arguments): HookResult
    {
        $rest = $raw;
        $scripts = [];
        while (preg_match('~\A<script src="([^"]*)"></script>~', $rest, $m)) {
            $scripts[] = $m[1];
            $rest = substr($rest, strlen($m[0]));
        }
        $source = null;
        $settings = null;
        if (preg_match('~\A<script>REDCapDelphi = (.*?);</script>~s', $rest, $m)) {
            $source = $m[1];
            $settings = json_decode($source, true, 512, JSON_THROW_ON_ERROR);
            $rest = substr($rest, strlen($m[0]));
        }

        return new HookResult($hook, $raw, $scripts, $source, $settings, $rest, $issues, $thrown, $calls, $get, $arguments);
    }
}
