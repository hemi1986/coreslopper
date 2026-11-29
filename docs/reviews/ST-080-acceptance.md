# Acceptance – ST-080: Generation runs on the project's model choice, a shot may override it
Date: 2026-11-29 · Tests run: `npx vitest run tests/model-choice-generation.test.ts` → 6 passed; `npm test` → 1379 passed, 2 skipped; `npm run typecheck` green · Preview: none

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| A clip runs on the project's clip choice whatever tier it names | tests/model-choice-generation.test.ts | Yes. Given via project config, fast-tier item; When via runBatch. Asserts provider fal, model slug, premium params, price 0.3/s and cost 1.5, manifest line, plus dry-run/quote and `--provider` precedence. | pass |
| A shot's model choice overrides the project's | same | Yes. Literal provider/model asserted, manifest checked, another shot keeps the project choice. | pass |
| A project without a model choice resolves as before | same | Yes. higgsfield, `kling-video/v3.0/std/image-to-video`, price asserted. | pass |
| A shot override with a model outside the catalog is refused | same | Yes. Real `validateProject` on a demo copy rejects with the scenario text. "No generation runs" is checked by runBatch throwing before any provider is created. | pass |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Estimate, dry run and budget check use the same resolution | yes | quoteRole and dry run asserted in test 1 | OK |
| Manifest records the provider and model that ran | yes | manifest asserted | OK |
| Skills and docs updated (ai-clips, storyboard, providers.md) | yes | diff read; the shot field and the "never --provider" rule are documented | OK |
| Schema regenerated | yes | schema/storyboard.schema.json changed | OK |
| Queue items carry their shot | yes | queueBatchItem test | OK |
| Journal, personal data, UI size | no | no UI; no new personal data | n/a |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation |
|---|---|---|
| Real validation message adds ` in config/models.yaml; allowed: …` after the scenario text; the test checks a substring | Scenario text is a prefix | question (remark): acceptable as informative, or tighten the scenario |
| A batch item whose `shot` id is not in the storyboard silently falls back to the project choice | No | question |
| A shot override for lip-sync or keyframe purposes has no dedicated test (only clip and keyframe project choice) | Out of scope list covers three purposes | question |
| Malformed shot id in an item is rejected by the schema regex (BatchSchema) | Rejected via the existing invalid path | no action |

No merge blockers found: no personal data, no unchecked input path (a pick outside the catalog throws ConfigError before any provider is created).

Verdict: accepted with remarks
