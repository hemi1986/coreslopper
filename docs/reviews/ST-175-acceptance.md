# Acceptance – ST-175: An answer nobody waited for reaches the session on the project
Date: 2026-12-14 · Tests run: `npx vitest run tests/board-answer-announcement.test.ts tests/session-claim-hook.test.ts tests/board-agent-session-page.test.ts` → 3 files, 89 tests passed, 0 failed; also `tests/runtime-files.test.ts` → 18 passed · Preview: none

Traceability: `check-scenarios.ts ST-175` → 4/4 scenarios covered; `lint-story.ts ST-175` green.

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| A hosted session is told an answer that came after it stopped waiting | `ST-175: A hosted session is told an answer that came after it stopped waiting` (tests/board-answer-announcement.test.ts) | Given: fake Claude Code behind the host seam, live idle session (state `idle` asserted), open question "s012-still" titled "Shot 12: which still?" asked 40 minutes before, so its ask has long returned `left-open` (represented by age, no ask run needed). When: the real `POST .../answer` route with action `use` and data `candidate: b`. Then: the exact line from the scenario is written to the session's stdin as a user message (literal), nothing is sent before the 5 s wait, the conversation entry carries `board: true`, and the question file holds `delivered_at` and `delivered_to: board`. | pass |
| A terminal session is told at its next tool use | `ST-175: A terminal session is told at its next tool use` (tests/session-claim-hook.test.ts) | Given: live terminal claim of "demo-song", answered question not delivered (answered 60 s ago). When: two tool steps through the real hook process (`spawnSync` of `session-claim.mjs`, stdin payload). Then: first step prints the literal line, second prints `''`, file shows `delivered_to: hook` with a fresh `delivered_at`. | pass |
| An answer that an ask call is waiting for is not announced | `ST-175: An answer that an ask call is waiting for is not announced` (tests/board-answer-announcement.test.ts) | Given: live hosted session whose agent runs the real `ask` function (stored question, polling). When: the answer comes through the board route while ask waits. Then: `ask` returns 0 and prints status `answered` with action and context, nothing was written to the session, no `board` entry in the conversation, question says `delivered_to: ask` after the announcement timer was run. | pass |
| Without a session nothing is announced and nothing starts | `ST-175: Without a session nothing is announced and nothing starts` (tests/board-answer-announcement.test.ts) | Given: no claim (asserted), open question. When: answer route, then the timers run. Then: no process was spawned, the session view is `null`, the question is `answered` with the answer and has neither `delivered_at` nor `delivered_to`. | pass |

Extra tests (not scenarios, fine): dismissal into a running turn (queued, one line), ended session, timers cancelled on board close, hook window of 5 s, other session, subagent, review run, lapsed claim, hosted claim, lock held, broken file.

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Usable at design size | Little: the only visible change is the "Board:" label of one conversation entry | `agent.js` entry label, page test with the German and English view | OK |
| Lists fast with realistic data | The hook runs after every tool step and now reads the project's question files | Measured by hand against 100 delivered questions of 100 KB each: about 37 ms in total, one undelivered question found | OK |
| Every command writes its journal entry | The project has no journal (`conventions.md`: state is the file); the event is `delivered_at`/`delivered_to` on the question | `board-agent.ts` `announceAnswer`, hook | OK |
| Texts from the message catalogs | The agent-facing line is an English protocol text, the same in `boardAnswerLine` and the hook; the panel label `agentFromBoard` is in the de and en catalogs | `agent.js` | OK |
| No personal data in logs | No logging added; a failed announcement is swallowed silently and stays undelivered | `announceAnswer` in `agent-host.ts` | OK |
| Docs | `docs/board.md`, `data-model.md`, `workspace/AGENTS.md` (ask row) and the `board-questions` skill name the announcement | diff | OK |
| Robustness against malformed input | The hook got `null`, `[]`, garbage, a non-string session id, a path-like session id and hostile question files (title as object, non-object JSON, key mismatch): always exit 0, no crash. The route announces only after a successful answer, so its input checks are unchanged | run by hand | OK |
| Tracked files are only the story's work | The branch tracks `packages/remotion/node_modules`, a symlink to `/home/hemi/development/coreslopper/packages/remotion/node_modules` (added by commit fc261404 with the first scenario) | `git ls-files -s packages/remotion/node_modules` → mode 120000; `.gitignore` `node_modules/` does not match a symlink file | **not OK** (below) |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation: fix now / question |
|---|---|---|
| (fixed, see Round 2; was merge-blocker: privacy) the branch committed the symlink `packages/remotion/node_modules` pointing to an absolute path in the developer's home folder (a leftover of the worktree setup). It puts a local user name and home path into the upstream repository, and on every other checkout it is a tracked dangling link where `npm install` creates the directory. `runtime-files.test.ts` stays green, so no gate catches it | Yes: AGENTS.md "Generated media, secrets, and copyrighted material are never committed"; the project rule that the upstream repo stays generic (no personal paths or handles) | fix now: `git rm --cached packages/remotion/node_modules` and commit (the link may stay on disk if the worktree needs it) |
| An answer longer than 20,000 characters (`AGENT_MESSAGE_MAX`): the board's message skips the limit that `send` enforces; the hook prints the line uncut. The text comes from a request of at most 64 KB, from the user's own click | No rule says the board's message is cut | no fix – the line is the user's own answer, bounded by the request limit; cutting it would hide part of the answer |
| A new terminal session that takes over the project's claim is told every older undelivered answer, also one another session asked | The story says "a session holds the project's live claim" and "not delivered yet", so yes | no fix – matches the story; the next ask would return the same answer anyway |
| The board closes inside the 5 seconds after the click: the hosted session ends with the board, the question stays undelivered | Context: "No session … the next ask of the key returns the answer" | no fix – covered by the rule |
| A second board on the same workspace holds the hosted session | Out of Scope names only another project; the code announces only to sessions of its own board, documented in `docs/board.md` | no fix – documented; the answer stays undelivered and the next ask returns it |
| Hook, board and ask race for one question | Once: each takes the question lock and re-reads `delivered_at` under it | no fix – covered by the lock and the re-read |
| The 5-second wait is not in the story text (it says only "gets the message") | Context: "an ask call that is still waiting delivers it itself (ST-161)" – the wait is how that rule is kept | no fix – same figure in core and hook (a test pins them equal), documented in `board.md` |
| Scenario 1's "whose ask call returned `left-open`" is represented by a question asked 40 minutes before, without running ask | – | no fix – the state the rule depends on is the same; scenario 3 runs the real ask |

## Verdict: not accepted

All four scenarios have a real test through the real entry point (answer route, real hook process, real `ask`), assert the story's literals, and pass; the Context rules hold in the code. One merge blocker (1) remains: the committed absolute-path symlink `packages/remotion/node_modules` (merge-blocker: privacy). Once it is untracked and the story's test files run again, the story is accepted as is.

## Round 2
Date: 2026-12-14 · Tests run: `npx vitest run tests/board-answer-announcement.test.ts tests/session-claim-hook.test.ts tests/runtime-files.test.ts tests/board-agent-session-page.test.ts` → 4 files, 109 tests passed, 0 failed · `check-scenarios.ts ST-175` → 4/4 covered · Preview: none

| Finding of round 1 | Check | Result |
|---|---|---|
| (was merge-blocker: privacy) tracked symlink `packages/remotion/node_modules` to an absolute home path | `git log origin/main..HEAD --stat -- packages/remotion/node_modules` is empty (no commit of the rewritten history touches it); `git ls-files -s \| awk '$1=="120000"'` is empty (no tracked link at all); `git ls-files packages/remotion \| grep node_modules` is empty; `git check-ignore -v` matches `.gitignore:111: node_modules`, so the link on disk stays untracked and `git status` is clean | fixed – merge-blocker lifted |

Changes of fix commit `0dbc8fd0` against the acceptance criteria:
- A click from a non-loopback peer no longer announces into a hosted session (answer and dismissal). Story context says without a session the next ask returns the answer; the same holds here, the question stays undelivered and the next ask returns it. All four scenarios use the loopback route and still pass; no scenario or rule of the story is contradicted. Remark, no fix: the story text does not name the loopback condition; it is the same rule as every message into a hosted session and is covered by the code reviewer's tests.
- The hook reads only regular question files of at most 512 KB and exits after its write is flushed: scenario 2 (real hook process, first step prints the literal line, second prints `''`) still passes. Robustness rows of round 1 (hostile or oversized files, no crash, exit 0) hold; a larger file is skipped rather than failing.
- The `announceAnswer` rename of a local variable is behaviour neutral.

No new merge blockers (0). No scenario, rule or definition-of-done item regressed.

## Verdict (round 2): accepted
