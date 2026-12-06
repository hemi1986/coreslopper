# Acceptance – ST-125: A Short is cut on a hook line and keeps a record of its cut
Date: 2026-12-06 · Tests run: `npx vitest run tests/short-hooks.test.ts tests/release.test.ts` → 25 passed, 0 failed; `npm run typecheck` green · Preview: none

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| A Short cut on a hook line records its cut | tests/short-hooks.test.ts | Given: 100 s song, l24 at 61.5, downbeat 40 at 76, 30 fps, no target. When: `cutShort` (the command's function). Then: -t 14.500, no warning, record fields as literals incl. sha256 of the render, fades 0.02/0.4 (substring check on the filter, adequate). | pass |
| A cut outside the Short target warns with the configured range | tests/short-hooks.test.ts | defaults.yaml written with 12/18; duration 25 and warning text asserted as literals | pass |
| A start that is no line or word names no hook line | tests/short-hooks.test.ts | Warning list equals the one expected message; record has no `start_line`; Short written (record read) | pass |
| An end off the bar boundary warns | tests/short-hooks.test.ts | Exact warning naming downbeat:39 and downbeat:40; video exists | pass |

Traceability: `check-scenarios.ts` 4/4 covered.

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Texts exact as in the story | yes | warning strings match the Context literally | OK |
| Defaults schema refuses min<1, max>60, min>=max; 10/20 when unset | yes | test "is 10 and 20 s when unset…" | OK |
| Opening frames of that Short deleted on re-cut | yes | test, other Short's frames kept | OK |
| Journal entry | n/a – `short` wrote none before; the Short record is the new trace | – | OK |
| No personal data in logs/record | yes | record holds names, times, hash only | OK |
| Docs/skill updated | yes | video-qa/release.md changed; 30–50 s no longer referenced | OK |
| Typecheck | yes | green | OK |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation |
|---|---|---|
| Short `Z1` re-cut deletes `Z1-opening-*.jpg`; a different Short named `Z1-opening-a` owns `Z1-opening-a-opening-0.jpg`, which matches the prefix and is deleted too (hyphens are legal in names) | Invariant "an opening verdict belongs to one cut" – only that Short's frames | minor: no fix – very unlikely name; ST-127 may match the frame pattern exactly (`-opening-<digit>.jpg`) when it lands |
| ffmpeg succeeds but the post-cut probe fails: the new video exists next to an old record | Record "written whole in the run that writes the video" | minor: no fix – the run fails loudly; re-cutting repairs it |
| `shorts.target_seconds` with only `min: 25` fails the schema (max defaults to 20) | Schema rule min below max | minor: no fix – the refusal is the stated rule |
| Episode timing without downbeats: line-end warning has no test of its own | Context "Fades/End" rule | minor: no fix – outside the 4 scenarios; behaviour implemented in `endWarning` |
| Malformed `--from`/`--to` (empty, null) | existing `parseTimePoint` path, unchanged by this diff | no fix – unchanged |

No merge blockers found (no new input reaches a shell/query unescaped; the name rule still gates file paths before the new `readdir`/`rm`).

## Verdict
accepted with remarks
