# Code review – ST-161: ask waits for the answer and hands it to the agent
Base: marathon/2026-12-13-2 · Commits: 7 · Date: 2026-12-13

Scope: `packages/cli/src/ask.ts` (wait loop, delivery), `packages/core/src/board-question.ts` (patience constant,
left-open rule, delivery transition, schema), `packages/cli/src/index.ts` (help text), `workspace/AGENTS.md`,
`tests/board-question.test.ts`. `tests/board-question.test.ts` was run alone: 34 tests passed. `check-language.ts`: OK.

Bug-focused pass. The wait loop ends on every path: an answer or dismissal is delivered at once, `left-open` comes
before the deadline check, and the sleep is capped by the poll interval, the deadline and the moment the question is
left open, so `--wait 0` and a question that is already 31 minutes old print at once without a sleep. An answer
written exactly at the deadline is still read, because the file is read after the last sleep and before the deadline
check. Reading the file without the lock while waiting is safe: every writer goes through `writeJsonAtomic`
(temp file plus rename), so a partly written file is never read. The delivery reads and writes under the question
lock, so two waiting asks (or a later announcer) record `delivered_at` only once. A replaced surface (another ask
with the same key) resets `asked_at`, and the loop takes the new value on its next read. A wait that is cut outside
`deliver` writes nothing.

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| 1 | minor | Design | packages/cli/src/ask.ts:120, :151-155 | The 30-minute rule is in two places. Core has `boardQuestionLeftOpen`, and ask works out `Date.parse(question.asked_at) + BOARD_QUESTION_PATIENCE_MS` itself for the sleep cap and `Date.parse(question.asked_at)` again for `waited_seconds`. The loop also reads the clock twice in each round (`now` on :151, `io.now()` again on :152), so the left-open check and the deadline check use two different instants. | Duplicated Code / Feature Envy; AGG-BoardQuestion rule "left open once 30 minutes have passed" | Let core own the question's age: one function, for example `boardQuestionLeftOpenAt(question)` or `boardQuestionAge(question, now)`, used by the left-open check, the sleep cap and `waited_seconds`. Read the clock once per round. |
| 2 | minor | Bug (delivery order) | packages/cli/src/ask.ts:112-124 | `deliver` records `delivered_at` before the result is printed, and the board probe (`io.boardRunning()`, up to 1 s) runs between the two. If the tool call is cut in that window, the question counts as delivered although the agent never saw the answer. The announcement (CMD-AnnounceBoardAnswer, ST-175) only announces an undelivered answer, so it would skip it. A later ask still prints it, so it can be recovered, but the window is longer than it has to be. The same 1 s also comes out of the 2-second margin of scenario 1. | Story "Delivered" (when ask prints, the question records it); CMD-AnnounceBoardAnswer rule "only an undelivered answer is announced" | Find out whether the board is running before delivering, or in parallel with `deliver` (`Promise.all`), so the print comes right after the write. |
| 3 | minor | Bug (race with a removal) | packages/cli/src/ask.ts:217-219 | `readQuestion` calls `existsSync` and then `readFile`. If the file is removed between the two while ask waits, `readFile` throws a raw ENOENT that goes through `printError`, instead of the intended message "was removed while ask waited for its answer". Exit code 1 either way. | Error modes of the ask interface | Catch ENOENT in `readQuestion` and return `undefined`. The `existsSync` call can then be dropped. |
| 4 | minor | Race (replaced while waiting) | packages/cli/src/ask.ts:156-158 | Ask A waits on a key while ask B replaces that key's surface. A then delivers the answer to B's surface. | CMD-AskBoardQuestion rule "with another title or surface it replaces them" | no fix – this follows the rule (a key is one question, and the latest surface is that question). In practice the same session asks both times. |

Verdict: ready to merge
Most important: #2, record the delivery right before the print, without the board probe in between, so that a cut call does not hide an answer from the later announcement.
