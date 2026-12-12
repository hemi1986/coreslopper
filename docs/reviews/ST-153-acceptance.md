# Acceptance – ST-153: A storyboard plans the motion components the assets stage still has to build
Date: 2026-12-12 · Tests run: `npx vitest run tests/planned-components.test.ts` → 11 passed, 0 failed · Preview: none

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| A shot may name a planned component before the assets stage is done | tests/planned-components.test.ts | Yes: real project in a temp dir, components list plans TowerCollapse, state.json assets = running, `validateProject`; asserts the resolved shot's component | pass |
| A planned component that was never built is refused after the assets stage | same | Yes: assets = done, no registry entry; literal message asserted | pass |
| A name that is neither registered nor planned stays unknown | same | Yes: no components list; literal `uses unknown component` asserted | pass |
| A planned name equal to a built-in component is refused | same | Yes: literal `components.0.name: "KineticLyrics" is a built-in motion component` asserted | pass |

Traceability: `check-scenarios.ts ST-153` → 4/4 covered.

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Schema regenerated | yes | `schema/storyboard.schema.json` in the diff | OK |
| Domain docs / data model | yes | events.yaml rule and invariant, data-model.md updated | OK |
| Journal entry, UI, list speed, message catalogs, personal data in logs | no (validation only, no command writing state, no UI) | – | n/a |
| Tests beyond scenarios | yes | overlay, mixed layer, duplicate name, case-only built-in clash, craft shape, local-name case | OK |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation |
|---|---|---|
| Malformed `components` (wrong type, null, bad name, extra key) | Schema-rejected via strict zod; no 5xx path found | no fix – covered by schema test |
| Overlay entry that is `null` or has a non-string component | Handled (`entry?.component`, typeof check) | no fix |
| Planned name differing from a built-in only in case, or planned twice | Refused in code and tested | no fix |
| Planned component never used by any shot | Not refused; harmless | no fix – a plan may be ahead of the shots |
| Planned component names a local component already built | Story says fine; tested incl. props check | no fix |
| Renderer/queue run on a storyboard with an unregistered planned name before the assets stage is done | Not covered; render validates first and passes, then Remotion has no component | question – recommend: renders before assets done are not a supported step, so no fix |

## Verdict
accepted

Findings: blocker 0, major 0, minor 0, question 1 (no fix recommended). Merge blockers: 0.
