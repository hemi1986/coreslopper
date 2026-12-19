# Acceptance – ST-253: A set names its set world and a plate its plate view
Date: 2026-12-19 · Tests run: `npx vitest run tests/set-world.test.ts` → 15 passed, 0 failed; `npm run typecheck` green; `npm run schema` leaves `git status` clean · Preview: none

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| A set with a set world and a plate view is accepted | `ST-253: A set with a set world and a plate view is accepted` (tests/set-world.test.ts) | Given: set "hangar", world `sets/hangar/world/venue.yaml`, plate "door-wide" with view target "door", yaw 20. When: `validateChangedFile` on a written `sets.yaml` (the hook's entry point). Then: accepted (returns `sets`) and the parsed view is `{ target: 'door', yaw: 20 }`. Literals from the scenario. | pass |
| A world outside the set's world folder is refused | `ST-253: A world outside the set's world folder is refused` | World `sets/bridge/world/venue.yaml` for "hangar"; through `validateChangedFile`; asserts the literal message `set hangar: world is a YAML file in sets/hangar/world/`. | pass |
| A plate view without a set world is refused | `ST-253: A plate view without a set world is refused` | Set without world, plate with a view; asserts `set hangar, plate door-wide: a plate view needs a set world`. | pass |
| A plate view with a camera move is refused | `ST-253: A plate view with a camera move is refused` | World set, view with mode "orbit"; asserts `set hangar, plate door-wide: a plate view is a held camera and has no mode`. | pass |

Traceability: `check-scenarios.ts ST-253` → 4/4 scenarios covered.

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Rules of the story and AGG-SetBible invariants (world path, set id as Meridian name, view keys, no view without world) | yes | `packages/core/src/set-world.ts`, wired into `SetBibleSchema.superRefine`; extra tests cover path variants (`..`, subfolder, `.json`, backslash, absolute, other set), id rule (48 chars, digit start, uppercase), key lists (move, actions, effects, owned keys, unknown key, missing target) | yes |
| `npm run schema` regenerated | yes | `schema/sets.schema.json` has `view` and `world`; re-running the generator leaves the tree clean | yes |
| File check does not look for the venue file | yes | test "is not looked for on disk by the file check" | yes |
| Typecheck | yes | `npm run typecheck` green | yes |
| Journal entry / message catalogs / logs with personal data / list performance / UI size | no | no command with a journal, no UI, no list, no log output | n/a |
| Package import direction | yes | `set-world.ts` is in `core` and imports nothing | yes |

## Malformed input tried (through `validateChangedFile`)
`world: null`, `5`, `""`, a leading space; `view: null`; view keys `Mode` and ` mode` (case and whitespace variants); `plates: [null]`, `plates: null`, plates missing; `mode` together with `shot`. Every one ends in a `ValidationError` with a readable path, or is accepted where it is valid (missing `plates`, a view with a value of the wrong type such as `yaw: "abc"`, which the story leaves to Meridian). No crash, no 5xx path. Case and whitespace variants of the forbidden keys are refused as unknown keys, so there is no rule bypass.

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation |
|---|---|---|
| A view with a wrong-typed value (`yaw: "abc"`) is accepted | Context: "coreslopper checks the keys only; Meridian checks the values" | none – decided in the story |
| A set that names a library set (`library`) and a `world`: the world is copied or not | ST-272 builds it (interaction list) | none – other story |
| A set whose world is renamed while plates keep their views | not a rule; the path check applies on every write | none |
| Venue file missing on disk | Context: `world plates` checks it | none |

## Verdict
accepted

Findings: blocker 0, major 0, minor 0, question 0. Merge blockers: 0.
