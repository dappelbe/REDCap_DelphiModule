<?php

namespace Tests\Support;

use Closure;
use InvalidArgumentException;
use LogicException;
use RuntimeException;
use Tests\Stubs\FakeProject;

/**
 * Seed records -> what REDCap::getData($project_id, 'array', ...) returns (dev-only).
 *
 * Input is REDCap's import format ("rows are records"): record_id, redcap_event_name (for
 * longitudinal projects), optional redcap_repeat_instrument / redcap_repeat_instance, then
 * fields. As with the Data Import Tool, blank cells are not saved.
 *
 * Output follows Records::getData() in REDCap 17.3.37 for the 'array' format with the default
 * flags (returnEmptyEvents = false, removeNonDesignatedFieldsFromArray = false):
 *   - [record][event_id][field] => value, only for events where the record has data;
 *   - each such event holds EVERY requested field: '' by default, '0' for "<form>_complete"
 *     when the form is designated for the event ('' when it is not), checkboxes as
 *     [code => '0'] ('' when not designated);
 *   - repeating rows go to [record]['repeat_instances'][event_id][instrument][instance][field];
 *   - honoured arguments: records (string or array; empty = all), fields (string or array;
 *     empty = all; the record id field is added in longitudinal projects), events (id or array;
 *     empty = all). Positional and associative-array call styles are both accepted.
 *   - any other return format throws: the module only asks for 'array'.
 */
final class SeedData
{
    public const EXAMPLE_CSV = __DIR__ . '/../../fixtures/example-records.csv';

    /** @var array<string, array<int|string, mixed>> record => saved values, same shape as the output */
    private array $saved = [];

    private function __construct(private readonly FakeProject $proj)
    {
    }

    /** The seed records of the oracle project (tests/fixtures/example-records.csv). */
    public static function example(?FakeProject $proj = null): self
    {
        return self::fromCsv($proj ?? OdmProject::example(), self::EXAMPLE_CSV);
    }

    public static function fromCsv(FakeProject $proj, string $path): self
    {
        $handle = @fopen($path, 'rb');
        if ($handle === false) {
            throw new RuntimeException("Cannot read CSV file $path");
        }
        $rows = [];
        $header = null;
        try {
            while (($line = fgetcsv($handle, null, ',', '"', '')) !== false) {
                if ($line === [null]) {
                    continue; // blank line
                }
                if ($header === null) {
                    $header = $line;
                    continue;
                }
                $rows[] = array_combine($header, array_pad($line, count($header), ''));
            }
        } finally {
            fclose($handle);
        }

        return self::fromRows($proj, $rows);
    }

    /**
     * @param list<array<string, string|int|null>> $rows import rows (see class docblock)
     */
    public static function fromRows(FakeProject $proj, array $rows): self
    {
        $seed = new self($proj);
        $pk = $proj->table_pk ?? 'record_id';
        foreach ($rows as $row) {
            $record = (string) ($row[$pk] ?? throw new InvalidArgumentException("Row without $pk"));
            $eventId = $seed->eventIdOf($row['redcap_event_name'] ?? null);
            $instrument = (string) ($row['redcap_repeat_instrument'] ?? '');
            $instance = (string) ($row['redcap_repeat_instance'] ?? '');

            if ($instance === '') {
                $slot = &$seed->saved[$record][$eventId];
            } else {
                $slot = &$seed->saved[$record]['repeat_instances'][$eventId][$instrument][(int) $instance];
            }
            $slot ??= [];
            $slot[$pk] = $record;
            foreach ($row as $field => $value) {
                if (in_array($field, [$pk, 'redcap_event_name', 'redcap_repeat_instrument', 'redcap_repeat_instance'], true)) {
                    continue;
                }
                if (!isset($proj->metadata[$field])) {
                    throw new InvalidArgumentException("Unknown field $field in seed data");
                }
                if ($value === null || (string) $value === '') {
                    continue; // blank cells are not saved
                }
                $slot[$field] = (string) $value;
            }
            unset($slot);
        }

        return $seed;
    }

    /** A callable for \REDCap::$dataProvider. */
    public function provider(): Closure
    {
        return fn (...$args): array => $this->getData(...$args);
    }

    /**
     * Emulates REDCap::getData() for the 'array' format (see class docblock).
     */
    public function getData(...$args): array
    {
        if (isset($args[0]) && is_array($args[0])) {
            $named = $args[0];
            $args = [
                $named['project_id'] ?? null, $named['return_format'] ?? 'array', $named['records'] ?? null,
                $named['fields'] ?? null, $named['events'] ?? null,
            ];
        }
        $format = $args[1] ?? 'array';
        if ($format !== 'array') {
            throw new LogicException("SeedData only models getData(..., 'array', ...); got " . var_export($format, true));
        }
        $records = $this->listArg($args[2] ?? null);
        $fields = $this->listArg($args[3] ?? null);
        $events = array_map('intval', $this->listArg($args[4] ?? null));

        $fields = $this->fieldList($fields);
        $out = [];
        foreach ($this->saved as $record => $byEvent) {
            if ($records !== [] && !in_array((string) $record, array_map('strval', $records), true)) {
                continue;
            }
            foreach ($byEvent as $eventId => $values) {
                if ($eventId === 'repeat_instances') {
                    foreach ($values as $repeatEventId => $byInstrument) {
                        if ($events !== [] && !in_array($repeatEventId, $events, true)) {
                            continue;
                        }
                        foreach ($byInstrument as $instrument => $byInstance) {
                            foreach ($byInstance as $instance => $instanceValues) {
                                $out[$record]['repeat_instances'][$repeatEventId][$instrument][$instance]
                                    = $this->fill($repeatEventId, $fields, $instanceValues);
                            }
                        }
                    }
                    continue;
                }
                if ($events !== [] && !in_array($eventId, $events, true)) {
                    continue;
                }
                $out[$record][$eventId] = $this->fill($eventId, $fields, $values);
            }
        }

        return $out;
    }

    /**
     * @param list<string> $fields
     * @param array<string, string> $values
     * @return array<string, mixed>
     */
    private function fill(int $eventId, array $fields, array $values): array
    {
        $row = [];
        foreach ($fields as $field) {
            $meta = $this->proj->metadata[$field];
            $form = $meta['form_name'];
            $designated = !$this->proj->longitudinal || in_array($form, $this->proj->eventsForms[$eventId] ?? [], true);
            if ($meta['element_type'] === 'checkbox') {
                $row[$field] = [];
                foreach ($this->choiceCodes($meta['element_enum']) as $code) {
                    $row[$field][$code] = $designated ? '0' : '';
                }
                foreach (array_filter(explode(',', $values[$field] ?? '')) as $checked) {
                    $row[$field][trim($checked)] = '1';
                }
                continue;
            }
            if ($field === $form . '_complete') {
                $row[$field] = $values[$field] ?? ($designated ? '0' : '');
                continue;
            }
            $row[$field] = $values[$field] ?? '';
        }

        return $row;
    }

    /**
     * @param list<string> $requested
     * @return list<string>
     */
    private function fieldList(array $requested): array
    {
        if ($requested === []) {
            return array_keys($this->proj->metadata);
        }
        foreach ($requested as $field) {
            if (!isset($this->proj->metadata[$field])) {
                throw new InvalidArgumentException("Unknown field $field requested from getData()");
            }
        }
        if ($this->proj->longitudinal && $this->proj->table_pk !== null) {
            $requested[] = $this->proj->table_pk;
        }

        // Records::getData() returns fields in metadata order.
        return array_values(array_filter(array_keys($this->proj->metadata), static fn ($f) => in_array($f, $requested, true)));
    }

    private function eventIdOf(?string $uniqueEventName): int
    {
        if ($uniqueEventName === null || $uniqueEventName === '') {
            if ($this->proj->longitudinal) {
                throw new InvalidArgumentException('Longitudinal seed rows need redcap_event_name');
            }

            return (int) $this->proj->firstEventId;
        }
        $eventId = $this->proj->getEventIdUsingUniqueEventName($uniqueEventName);
        if ($eventId === false) {
            throw new InvalidArgumentException("Unknown event $uniqueEventName in seed data");
        }

        return (int) $eventId;
    }

    /**
     * @return list<int|string>
     */
    private function listArg(mixed $value): array
    {
        if ($value === null || $value === '' || $value === []) {
            return [];
        }

        return is_array($value) ? array_values($value) : [$value];
    }

    /**
     * @return list<string>
     */
    private function choiceCodes(?string $enum): array
    {
        $codes = [];
        foreach (explode('\n', (string) $enum) as $choice) {
            $code = trim(explode(',', $choice, 2)[0]);
            if ($code !== '') {
                $codes[] = $code;
            }
        }

        return $codes;
    }
}
