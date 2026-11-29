# Acceptance – ST-086: The agent answers shot rounds, also in a running session
Date: 2026-11-29 · Tests run: `npx vitest run tests/announce-rounds.test.ts tests/review-apply.test.ts tests/runtime-files.test.ts` → 20 passed, 0 failed · Preview: none

Story type is `task`: no Gherkin scenarios (check-scenarios: 0/0, OK). The four checklist items are the acceptance criteria.

## Checklist items
| Item | Evidence (file) | Really checked? | Result |
|---|---|---|---|
| Fixture round with a prompt change and two marks: prompt verbatim in storyboard, replies answer both notes (mock provider) | tests/review-apply.test.ts, first test | The prompt is a literal with quotes, a dash and trailing spaces. The test asserts it verbatim in the YAML, keeps the comment, and checks the plan's changes, repairs (box literals) and regenerate. The clip is generated again on the mock provider with the new prompt. The replies file for both notes passes `validateChangedFile`. Region repair via `patch` is tested separately (skipped only without ffmpeg). | ok |
| Hook prints the round once in the main session, nothing on the next step | tests/announce-rounds.test.ts, test 1 | Real spawn of the hook script with a stdin payload. Asserts the exact line, the state file and an empty second step. A later round is announced separately. | ok |
| Hook silent for a subagent step and without an open round | tests/announce-rounds.test.ts, tests 2 and 3 | `agent_id` payload gives no output and writes no state. The main session still gets the round afterwards. Answered rounds give no output. A partly answered or unreadable round counts as open. | ok |
| `npm test` covers the hook; runtime-files test green | tests/announce-rounds.test.ts, tests/runtime-files.test.ts | The runtime-files test passes. The 100 ms check times the in-process `announce()` with 30 rounds, not the node start. The wording says "stays far below 100 ms", so I accept it. | ok |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Hook registered for any tool (`PostToolUse`, matcher `*`) | yes | workspace/.claude/settings.json diff | ok |
| New files classified | yes | runtime-files test green | ok |
| Skills, command and docs updated (assembly-render, ai-clips, video-next, workspace AGENTS/CLAUDE, docs/pipeline.md) | yes | diff stat | ok |
| Invalid storyboard never left behind | yes | test "writes nothing when a change leaves the storyboard invalid" | ok |
| Journal entry / message catalogs / UX size | n/a | no board command or UI added | n/a |
| No personal data in logs | yes | the hook prints only project name, round number and video name | ok |
| Hook never breaks a tool step | yes | exits 0 on bad stdin or an error (test: garbage payload) | ok |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation |
|---|---|---|
| Two main-session steps run the hook at the same time: the state file is written atomically via rename, but a round could be announced twice | No rule | question (harmless: a duplicate line) |
| Several workspaces or sessions share one `.claude/state` file: the second session never hears of a round the first announced | Story says "this workspace has not announced yet" | question |
| An open round that is announced but never answered is not announced again, even after a session restart | Story: "once per round" | question |
| `review-apply` on a note whose shot has no `prompts` map creates it. `validateProject` guards the result. | CMD rule: written verbatim | none |
| The round's `video` name goes unescaped into the context line. The board writes the file, so the user controls it. | No rule | question |

No merge blockers found: the hook only reads local files, exits 0 on any bad input, and `review-apply` validates the storyboard and rolls back.

Verdict: **accepted**
