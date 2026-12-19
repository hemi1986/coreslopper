# Acceptance – ST-257: world plates plans, renders a canon, and skips current plates
Date: 2026-12-19 · Tests run: `npx vitest run tests/world-plates.test.ts tests/set-world-skill.test.ts` → 2 files, 29 passed, 0 failed; `npm run typecheck` green; `lint-story ST-257` green · Preview: none

Reviewed together with ST-255 (task: the set-world skill) as one diff against `marathon/2026-12-19-2`. Findings carry their story ID.

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| ST-257: A plan renders nothing and writes the plan viewer | `ST-257: A plan renders nothing and writes the plan viewer` (tests/world-plates.test.ts) | Given: fixture "hangar" with a world and two plates with a view. When: `renderWorldPlates(..., {plan: true})`, the function behind the CLI action. Then: `review/worlds/plates.html` content, no `sets/hangar/plates`, no record, `sets.yaml` unchanged, no `frame` call, one `stage` call, output lines literal. | OK |
| ST-257: The plates of a canon are rendered into the canon | `ST-257: The plates of a canon are rendered into the canon` | Given: series "orbit", set "bridge", plate "helm" with a view (9:16 master). When: `renderCanonWorldPlates`. Then: the canon's `sets/bridge/plates/helm.png` is written with 1080x1920, `--portrait` passed, ref and record written in the canon. | OK |
| ST-257: Current plates are not rendered again | `ST-257: Current plates are not rendered again` | Given: a first run. When: second run. Then: Meridian is called for nothing (`calls` empty), the images are unchanged, the line is the literal `world plates: 2 plates current`. | OK |
| ST-257: A changed plate view renders that plate only | `ST-257: A changed plate view renders that plate only` | Given: both rendered, `deck-high` gets `yaw: 90` (the scenario says the yaw changed; the test adds one). When: run with `{set: 'hangar'}`. Then: only `deck-high` is staged and framed, `door-wide` is byte-identical, the record is right, a further run is current. | OK |

The tests call the render function, not the commander action. The CLI wiring (`--series`, `--set`, `--plan`, the two argument refusals) is covered by no test. I ran the refusals by hand: no argument → "needs a project or --series <series>"; both → "not both"; a missing series → "not found". All are `ValidationError`, not a crash. Remark only, because the behaviour is correct.

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Traceability of the scenarios | yes | `check-scenarios.ts ST-257`: 4/4 covered | OK |
| ST-255 task checklist has evidence | yes | `workspace/.claude/skills/set-world/SKILL.md` holds every item (when it applies, steps, 3-attempt limit, `ref-add` media rule, wish for Meridian); `stages.ts` lists `set-world` for style-character and `tests/set-world-skill.test.ts` pins that (4 tests green); style-bible, new-series and `workspace/AGENTS.md` link it; frontmatter only name, description, license | OK |
| Gate: typecheck, tests | yes | typecheck green; the two test files green; the full verify was reported green by the worker | OK |
| Journal entry for every command | no | `docs/engineering/conventions.md`: "There is no event journal" | n/a |
| Messages and texts | yes | CLI lines are English literals, like the rest of the CLI; the story fixes the text "world plates: N plates current" | OK |
| No personal data in logs | yes | logs name sets and plates only | OK |
| Size and list speed | n/a | a CLI run over a few plates | n/a |
| Security and input | yes | `--series` goes through `seriesDirFromArg` (needs a `series.yaml`); `--set` is only compared with ids; set and plate ids are `ScriptIdSchema`; `world` path is checked with `isSetWorldPath`; Meridian is called with an argument array, not a shell; a plate view cannot override `mode`, `frames`, `world` or `shot` (they are set after the spread) | OK |
| Crash on malformed input | yes | missing arguments, both arguments, unknown or world-less set, missing series, missing `sets.yaml`, a broken record (read back as "no record") all end in a `ValidationError` or `nothing`, not a 5xx | OK |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation: fix now / question |
|---|---|---|
| ST-257: a plate loses its `view` after it was rendered; its image and `ref` stay in `sets.yaml`, but the record drops it | The aggregate invariant says only that a rendered plate is current while its set world and view are unchanged. Nothing is said about a plate whose view was removed. | question (the image stays as a generated-plate reference, which is defensible; no code change) |
| ST-257: a series canon's `--plan` and `--set` on the canon | Covered by the test "plans a canon, one set of it..." | none |
| ST-257: `world plates <episode>` of a series | Refused with a pointer to `--series` (code and the canon rule, HS-130) | none |
| ST-257: no commander-level test for `--series`, `--set`, `--plan` and the two argument refusals | The 1-command rule asks for a real entry point in the *When*; the function behind the action is the same code path, and the wiring is 10 lines, checked by hand | remark |
| ST-257: two runs at once on the same project share `.cache/meridian/<slug>-world-plates` and one removes the other's build folder | No rule; this is a single-user local CLI | question (not a blocker) |
| ST-257: the "world plates: N plates current" line follows the story's text in English only | The CLI has no message catalog; the other lines are English as well | none |
| ST-255: a reader needs the skill only when Meridian is ready; a skill that is not read cannot be tested further | The checklist is met by the text test | none |

## Verdict
accepted

No scenario without a real test, no failing test, no violated rule, no merge blocker. One remark (the CLI wiring is tested by hand, not by a test) and two questions that need no code change.

Findings: blocker 0 · major 0 · minor 1 (remark, no fix needed) · question 2 · merge blockers 0.
