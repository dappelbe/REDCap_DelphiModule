<?php

namespace Tests\Characterization;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Group;
use Tests\Support\CharacterizationTestCase;
use Tests\Support\ExampleExpectations;
use Tests\Support\OdmProject;
use Tests\Support\Oracle;
use Tests\Support\SeedData;
use Tests\Support\TinyProject;

/**
 * C-P12: the settings keep the project's order, which the JS iterates in: elements in field
 * order of the form ($Proj->forms[page]['fields'], or $Proj->metadata without a page, see
 * C-P2b), groups in annotation order, and fixed key orders inside each element.
 */
#[Group('C-P12')]
final class OrderTest extends CharacterizationTestCase
{
    use ExampleExpectations;

    /**
     * @return array<string, array{0: array<string, mixed>}>
     */
    public static function pagesWithSettings(): array
    {
        return array_filter(
            Oracle::pages('data-entry') + Oracle::pages('survey'),
            static fn (array $row): bool => $row[0]['settings'] !== null,
        );
    }

    /**
     * @param array<string, mixed> $page
     */
    #[DataProvider('pagesWithSettings')]
    #[Group('oracle')]
    public function testOracleOrderIsTheProjectOrder(array $page): void
    {
        $meta = $page['meta'];
        $proj = OdmProject::example();
        $fields = [];
        $groupNames = [];
        foreach (array_keys($proj->forms[$meta['form']]['fields']) as $field) {
            $misc = (string) $proj->metadata[$field]['misc'];
            if (str_contains($misc, '@DELPHI=')) {
                $fields[] = $field;
                $params = json_decode(substr($misc, strpos($misc, '@DELPHI=') + 8), true, 512, JSON_THROW_ON_ERROR);
                $groupNames[$field] = array_column($params['groups'], 'name');
            }
        }

        $runner = $this->exampleRunner();
        $result = $meta['context'] === 'survey'
            ? $runner->survey($meta['form'], $meta['record'], $meta['eventId'])
            : $runner->dataEntry($meta['form'], $meta['record'], $meta['eventId']);
        $this->assertCompleted($result, self::v20Issues($meta['form']));

        foreach (['oracle' => $page['settings'], 'hook' => $result->settings] as $source => $settings) {
            $this->assertSame(['elements'], array_keys($settings), $source);
            $this->assertSame($fields, array_keys($settings['elements']), "$source: field order");
            foreach ($settings['elements'] as $field => $element) {
                $this->assertSame(['type', 'groups'], array_keys($element), "$source: $field");
                $this->assertSame(['prevscore', 'current_score', 'highlight_only', 'group'], array_keys($element['groups']), "$source: $field");
                foreach ($element['groups']['group'] as $group) {
                    $this->assertSame(['name', 'score', 'colour'], array_keys($group), "$source: $field");
                }
                $this->assertSame(
                    $groupNames[$field],
                    array_map(static fn (string $n): string => html_entity_decode($n, ENT_QUOTES), array_column($element['groups']['group'], 'name')),
                    "$source: $field group order",
                );
            }
        }
    }

    /** Field order, not name order; fields of other forms are left out. */
    public function testElementsFollowFieldOrderOfThePageForm(): void
    {
        $tag = TinyProject::delphi(['type' => 'single', 'preRound' => TinyProject::PREV, 'groups' => TinyProject::groups()]);
        $proj = TinyProject::make([
            'f' => ['prev' => null, 'zeta' => $tag, 'alpha' => $tag, 'plain' => null, 'mu' => $tag],
            'other' => ['beta' => $tag],
        ]);
        $data = SeedData::fromRows($proj, [['record_id' => '1', 'redcap_event_name' => 'round_1_arm_1', 'prev' => '3']]);
        $result = $this->runner($proj, $data)->dataEntry('f', '1', 11);

        $this->assertCompleted($result);
        $this->assertSame(['zeta', 'alpha', 'mu'], $result->elementNames());
    }
}
