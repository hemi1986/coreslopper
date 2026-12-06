# Acceptance – ST-126: A loop cut lasts whole bars and has no fade-out
Date: 2026-12-06 · Tests run: `npm test -- tests/short-hooks.test.ts` → 12 passed, 0 failed; `npm run typecheck` green; `check-scenarios.ts` 4/4 · Preview: none

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| A loop cut lasts whole bars from its start | tests/short-hooks.test.ts | Yes: downbeat every 2 s, l24 at 61.5, real `cutShort`; literals 61.5/77.5/16/true/8, the printed line, no warning | pass |
| A loop cut has no fade-out | tests/short-hooks.test.ts | Yes: the ffmpeg `-af` argument has `min(1,t/0.02)` and no `max(0,` | pass |
| A timing without downbeats refuses a loop cut | tests/short-hooks.test.ts | Mostly: real `cutShort`, message and no output asserted. The Given is the music-video fixture with empty downbeats, not an episode over 180 s | pass (remark) |
| A moved end after the song is refused | tests/short-hooks.test.ts | Partly: calls `shortWindow` directly, not the entry point. The "no file written" line is not asserted (refusal happens before ffmpeg, so true by code) | pass (remark) |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Journal entry per command | n/a here | the command writes the Short record, not a journal | OK |
| Messages | yes | texts exactly as in the story | OK |
| Schema regenerated | yes | `schema/short-record.schema.json` updated, `bars` refine | OK |
| Product doc | yes | `workspace/AGENTS.md` lists `--loop` | OK |
| Personal data in logs | no | none | OK |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation |
|---|---|---|
| Scenario 4 test goes through `shortWindow`, not `cutShort` | story: When is the real entry point | no fix – the song-end check lives in `shortWindow` and `cutShort` passes it unchanged; a cutShort test would be cheaper than the gap, optional |
| Scenario 3 Given is not an episode fixture | no | no fix – the refusal depends only on empty downbeats |
| Start after the last downbeat or on the last one is refused with an own message | not named in the story | no fix – conservative refusal (`ValidationError`), no crash |
| `--to` before `--from` with `--loop` | story: at least one bar | no fix – moves to one bar, covered by code |
| Loop cut longer than 60 s after moving | story: obeys the 60 s limit | no fix – the existing check runs after the move |

Merge blockers: 0. Findings: blocker 0, major 0, minor 2, question 0.

Verdict: accepted with remarks
