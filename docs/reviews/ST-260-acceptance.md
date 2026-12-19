# Acceptance – ST-260: world render renders the world shots into their clips
Date: 2026-12-19 · Tests run: `npx vitest run tests/world-render.test.ts` → 13 passed, 0 failed (4 scenario tests, 9 further) · Preview: none

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| World shots are rendered in both orientations | `ST-260: World shots are rendered in both orientations` (tests/world-render.test.ts) | Given: workspace with 1920x1080 master + 1080x1920, shot-003 (120 frames) and shot-007 (90 frames) in set hangar, each with a direction. When: `renderWorldShots`, the function behind the `world render` command, with a Meridian stand-in that answers as F4/F10/F11 describe. Then: all four clips filed with content (mapped through production.json), record quality "final", version "0.3.0", frames 120 and 90, settings 1080/48/512/14, stage.json and plan viewer filed. Literals taken from the scenario. | pass |
| A world shot without a world direction is refused | `ST-260: A world shot without a world direction is refused` | Given: only shot-003 has a direction. Then: exact text "shot-007: no world direction (assets/worlds/shot-007.yaml)"; no stage or produce call; no render.json. | pass |
| A negative check of Meridian keeps the earlier world render | `ST-260: A negative check of Meridian keeps the earlier world render` | Given: a real first run, then `produce` answers exit 3 "s001: flat frames 12 to 40". Then: refusal names "shot-003" (storyboard id, not `s001`) and "flat frames 12 to 40"; every file in assets/worlds (clips, render.json, stage.json) is identical to before. | pass |
| A project without a world shot is refused | `ST-260: A project without a world shot is refused` | Given: storyboard with only AI clips. Then: "no world shot in the storyboard"; Meridian not run. | pass |

Traceability: `check-scenarios.ts ST-260` → 4/4 covered. The CLI wiring (`world render <project>` in packages/cli/src/index.ts) is a thin call of the tested function.

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Journal entry per command | no | conventions.md: there is no event journal | n/a |
| Texts from message catalogs | no | CLI text of this repository, as in the sibling command `world plates` | n/a |
| No personal data in logs | yes | Output holds shot ids, set ids and Meridian's own messages only | OK |
| Nothing spent, no provider | yes | Only Meridian is called; test asserts the calls | OK |
| Technical decisions of the context (600-char note, `--profile master`, `--height`, `--samples/--rays/--crf` from defaults, shared `--cache`, `portrait` in production.yaml, rename install, removal of stale clips, credits, progress) | yes | the extra tests (`hands Meridian the storyboard…`, `cuts the note to 600 characters…`, `files the 9:16 clip alone…`, `removes clips…`, `records the credits…`, `prints Meridian's progress…`) assert each with literals | OK |
| Refusal with every reason at once, before Meridian runs | yes | `names every reason at once before Meridian runs` | OK |
| Earlier render kept on every refusal | yes | clips, stage record and record are installed only after every clip is checked | OK |
| Lists fast / design size | no | no list, no UI | n/a |
| Security advisories | no | no dependency change | n/a |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation: fix now / question |
|---|---|---|
| Malformed world direction (empty file, `null`, array, scalar, `actions: null`, `effects: 5`, `[null, 3, 'x']` as actions, `world`/`shot`/`frames` keys) | Merge blocker class "crash on input". Probed in a throw-away test: every case ends in a `ValidationError` with the refusal lines of ST-259's check, no crash, no Meridian call | none needed – holds |
| Direction file for a shot that is no world shot, or not in the storyboard | story context: "refused before Meridian runs" | holds (`shot-001 is not a world shot`, `zzz is not in the storyboard`) |
| Refusal after the build folder was made (`.cache/meridian/<slug>-world-render`) leaves the set copies behind until the next run | no rule | remark: harmless, the next run removes it first. Not fixed |
| Clip installs are renames one after another; a crash mid-install (power loss) could mix old and new clips | none; the story only promises the earlier render on a refusal | question for later (not blocking): the record is written last, so a later `world render` re-renders |
| A project whose only format is portrait: only the 9:16 clip is filed | HS-308, context | holds (test `files the 9:16 clip alone…`) |
| Two runs at once on the same project share the build folder and cache | none | question: no lock exists in sibling commands either |

## Verdict
accepted

Findings: 0 blockers, 0 major, 1 minor (the leftover build folder after a refusal, remark, not fixed), 2 questions. Merge blockers: 0.
