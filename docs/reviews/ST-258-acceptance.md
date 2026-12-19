# Acceptance – ST-258: A storyboard shot can be a world shot
Date: 2026-12-19 · Tests run: `npx vitest run tests/storyboard-world-shot.test.ts` → 10 passed, 0 failed (full verify run by the worker, green; `tests/model-catalog-workflows.test.ts` excluded on instruction) · Preview: none

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| A world shot in a set with a set world validates | `ST-258: A world shot in a set with a set world validates` (tests/storyboard-world-shot.test.ts) | Given: set bible with `hangar` (has `world`), shot-003 of source `world` naming it. When: `resolveStoryboard`, the single check of the aggregate that `validateProject` calls. Then: no throw, source `world`, 240 frames. | pass |
| A world shot in a set without a set world is refused | `ST-258: A world shot in a set without a set world is refused` | `street` has no `world`; the whole message list is compared with the literal from the scenario. | pass |
| A world shot that shows a character is refused | `ST-258: A world shot that shows a character is refused` | Literal `shot-003: a world shot shows no character (mara)` is the only problem. | pass |
| A world shot with a camera shot is refused | `ST-258: A world shot with a camera shot is refused` | Literal with the dash text matches. `crane-rise` is a known shot-library entry, so the refusal is not from an unknown name. | pass |

Six more tests cover the rest of the invariant: one set, lip-sync, props, prompts, asset, layers, blockout, guide frames, chaining, clipIn, the 2-frame minimum, every broken rule reported with the shot id, and no queue item or AI shot. `check-scenarios.ts`: 4/4 covered. The tests call `resolveStoryboard` and not the `validate` command. That is the documented single place for the checks (rules/storyboard.md), so I accept it.

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| `npm run schema` regenerated | yes | `schema/storyboard.schema.json` has `world`; re-running `npm run schema` leaves the tree clean | OK |
| Glossary and terms | yes | `World Shot` is in `docs/glossary.md` (ST-253/ADR 0075); no `_Avoid_` synonym used | OK |
| Not an AI shot: no keyframe, queue item or batch | yes | `buildShotItems` skips `world`; `isAiShot` false (test) | OK |
| Every broken rule reported, with shot id | yes | one `ValidationError` carries message plus details; asserted | OK |
| Journal entry, UI, list speed, logs, message catalog | no | A pure validation rule, with no command that writes and no UI. The messages are error literals fixed by the scenarios. | n/a |
| Security and untrusted input | yes | Input goes through Zod (`ShotSourceSchema`); the new check only reads parsed fields. A `world` layer in a mixed shot is still refused by `LayerSchema`. No crash path found (no refs, many refs, `lipSync` and others tried through the tests). | OK |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation |
|---|---|---|
| An AI clip shot chains from a world shot (`chaining.from: shot-003`) validates, but a world shot has no keyframe or clip to continue from | Invariant "a chained shot chains from an existing shot that ends before it starts" is met formally. The story says nothing about it. | Question: refuse it, or let ST-260/264 decide what a world render offers as a last frame. Not a merge blocker, since validation only passes it through and the generation queue reads the chained item. |
| A world shot carries a `motion` block (component) | Story: description, section, anchors, `focus`, text and overlays stay as for every shot. `motion.props.overlay` is allowed; a `motion.component` is not named. | Question: leave it (ignored) or refuse it |
| A world shot in an episode whose scene set differs from the one named | Invariant "in an episode a shot's set is the set of its scene" already applies through `validateContinuity`. | None |
| A world shot with a `text` or highlight | Story: text stays as for every shot. | None |
| A `world` shot where the treatment does not plan it | Out of scope (ST-268, skill rule) | None |
| Other lifecycle consumers (renderer, QA, board detail) meeting `source: world` | Built by ST-260, 264, 265, 269. Remotion's `ShotRenderer` draws nothing for it until ST-264. | None for this story |

## Verdict
accepted with remarks – no blocker, no merge blocker. Two questions (chaining from a world shot, a `motion.component` on a world shot) are left to the developer; neither contradicts a rule of the story.
