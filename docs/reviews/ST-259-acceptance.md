# Acceptance – ST-259: A world direction is checked when it is written
Date: 2026-12-19 · Tests run: `npx vitest run tests/world-direction.test.ts` → 10 passed, 0 failed (plus a throw-away probe of malformed inputs, removed again) · Preview: none

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| An action that ends on a downbeat is accepted | `tests/world-direction.test.ts` | Given: fixture storyboard has shot-003 at 10–14 s (frame 300–420 at 30 fps), downbeat 11.5 s, direction with target "door" and an action ending on downbeat index 2; asserts startFrame 300 and 120 frames. When: `checkWorldDirection` and `validateChangedFile` (the real entry point of the hook). Then: accepted, `actions` equal `[{start:0,end:45}]` (literal), `validateChangedFile` returns "world direction". | OK |
| A key the storyboard owns is refused | `tests/world-direction.test.ts` | `frames: 200` written to the file; exact message `assets/worlds/shot-003.yaml: frames comes from the storyboard` compared with `toEqual` (the only problem); `shot`, `world`, `label`, `layer` checked as well. | OK |
| An anchor outside the shot is refused | `tests/world-direction.test.ts` | Downbeat at 15 s; exact message "shot-003: action 1 ends at frame 150, outside the shot's 120 frames" asserted through the check and through `validateChangedFile`. | OK |
| A world direction without a world shot is refused | `tests/world-direction.test.ts` | shot-005 is an AI clip with a direction file; exact message `assets/worlds/shot-005.yaml: shot-005 is not a world shot` asserted through both entry points. | OK |

Traceability: `check-scenarios.ts ST-259` → 4/4 covered. The hook (`workspace/.claude/hooks/validate-artifacts.mjs`) is run for real in "the artifacts hook passes a valid world direction and blocks a broken one" (exit 0, exit 2 with the message, record file skipped).

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Rules of CMD-WriteWorldDirection / AGG-WorldRender (mapping, world shot of the storyboard, target, no owned key, anchors inside the shot) | yes | `packages/core/src/world-direction.ts`, extra tests for no mapping, empty file, missing/blank target, unknown key, frame bounds, effects (stop <= frames), start < end, list/mapping shape, anchors that do not resolve | OK |
| Anchors resolved "with the code every anchor uses" at the master's frame rate | yes | `resolveAnchor` with `project.config.formats.master.fps` and sound cues, minus the shot's first frame | OK |
| Package import direction | yes | pure check in `core` (no file system), I/O in `cli` | OK |
| Hook and `validate-file` on every edit | yes | `isWorldDirectionFile` in both; hook test green | OK |
| Journal entry | no | the command only checks; writing the file is ST-268 | OK |
| Texts from message catalogs / UI | no | no UI; messages are exact per scenario | OK |
| No personal data in logs | yes | messages hold shot ids and frame numbers only | OK |
| Runtime classification (`runtime-files`) | yes | no new top-level path; hook is an existing shipped file | OK |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation: fix now / question |
|---|---|---|
| Malformed input: `null`, a scalar or a list as file, `null` or non-mapping entries in `actions`/`effects`, `end: null`, unparseable anchors, `1e308` seconds or index, `index: "a"`, duplicate YAML keys, invalid YAML | Merge-blocker rule (no 5xx or crash). Probed: every case ends in a problem line or a `ValidationError`, no throw | none, no gap |
| Key with other case or surrounding spaces (`Frames`, ` frames`, `Target`) | Rule-bypass check: refused as unknown key by name | none, no gap |
| `target` that is a number or a mapping | Story: "the values are Meridian's to check" | question (remark): accepted here, Meridian's `--plan` decides |
| An action whose start comes after a negative anchor result is reported with a negative frame ("starts at frame -150") | Story demands 0 <= start; message is accurate | none |
| Direction file for a shot id that the storyboard lacks | Not in the story; refused as "is not in the storyboard" | none, sensible |
| Direction file exists, but the storyboard is invalid or timing.json is missing | Refused with the storyboard's or timing's `ValidationError` | none |
| Other language | Messages are in English like every validation message of the project | none |

No gaps found.

## Verdict
accepted
