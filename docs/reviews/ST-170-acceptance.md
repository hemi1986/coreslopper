# Acceptance – ST-170: The user stops the agent's turn
Date: 2026-12-13 · Tests run: `npx vitest run tests/board-agent-stop.test.ts tests/board-agent-session-page.test.ts tests/agent-session.test.ts tests/board-agent-start.test.ts` → 89 passed, 0 failed (4 files); `npm run typecheck` green; `check-scenarios.ts ST-170` → 3/3 covered · Preview: none

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| The user stops a running turn and the session stays | `ST-170: The user stops a running turn and the session stays` in `tests/board-agent-stop.test.ts` (route, fake Claude Code behind the host seam) and again in `tests/board-agent-session-page.test.ts` (the Stop button) | Given: a hosted session started with a first message, so its turn runs, plus the open question file `s012-still` written to the project's `review/questions/`. When: `POST /api/agent/projects/demo-song/stop`, the real entry point. Then: one `interrupt` control request goes to stdin, `state` is `idle`, the last conversation entry is the notice "Stopped by you", the process is not killed, and the claim and `hosted.live` stay 1. Claude Code's later `error_during_execution` result adds no error line (entries `user, tool, notice, cost`). The question file still reads `status: open`, and a new message starts a new turn. The page test covers one click with no confirmation, the button sitting in the form beside the input, the POST to `/stop` and the chip being read again. All expected values are literals from the scenario. | pass |
| A waiting permission request goes with its turn | `ST-170: A waiting permission request goes with its turn` in `tests/board-agent-stop.test.ts` | Given: a real `can_use_tool` control request arrives from the fake Claude Code, and `hosted.waiting` is 1 (a per-session `waiting: 1` too). That is the same count the chip shows. When: the stop route. Then: `waiting` is 0 for the host and the session, `live` stays 1, the board writes only the interrupt (the request is not decided), and the session is idle. The receiving side is tested through the real protocol message, not a helper. The chip literals "Agent: 1 session · 1 waiting" and "Agent: 1 session" are asserted in the sibling test "counts a waiting permission request in the Agent chip" in `tests/board-agent-session-page.test.ts`, which does not carry the ST title (remark R1). | pass (with remark) |
| A stop with nothing running changes nothing | `ST-170: A stop with nothing running changes nothing` in `tests/board-agent-stop.test.ts` and in `tests/board-agent-session-page.test.ts` | Given: a live session that has had no turn (`idle`). When: the stop route. Then: 409 with the body `{ error: 'Nothing is running.', reason: 'nothing-running', names: [] }`, nothing written to stdin, the whole session view `toEqual` what it was before, and `live` stays 1. The page test shows "Nothing is running." in the error line, leaves the conversation as it was and shows "Nichts läuft." in German. Companion tests cover no session, an ended session and the container. | pass |

Judging scenario 2 as asked: the worker built only the receiving side, and that is enough for this scenario. Its Given needs the request to be waiting, and the Then needs it to stop counting. Both are checked through the host's real `can_use_tool` handling, the real stop route and the `/api/agent` summary the chip reads. ST-172 supplies the card and the decisions. Until then a request is only counted, and the turn can leave that state only through Stop (see the question on the ST-172 hand-over). The scenario is really tested.

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Traceability | yes | 3/3 scenarios have a test with the exact title | yes |
| Usable at the design size, `ui: true` (G13) | yes | Stop sits in the message form beside Send and is hidden unless `state === 'running'`. The conversation redraws in place and the input stays (page test "is shown only while a turn runs"). The CSS has `[hidden]` handling. | yes |
| Journal entry per command | yes | The stop adds the conversation entry "Stopped by you" and persists the session, which is the event's record (EVT-AgentTurnStopped, with project, session and stoppedAt in the answer). The project journal is not involved: session state lives in the cache by design (AGG-AgentSession invariant). | yes |
| Texts from the message catalogs | yes | Button, refusal and chip texts are in the `en` and `de` catalogs. The notice "Stopped by you" comes from the host as English text, like every other host notice (see Q1). | yes, with question |
| No personal data in logs | yes | Nothing is logged. The permission request keeps the tool input only in memory. | yes |
| Authorization and write guard | yes | The global `trustedWrite` gate covers every non-GET request, and `loopbackPeer` gives 403 for a remote peer (tested). The slug goes through `scopeDir`. The body is ignored, so malformed JSON cannot reach it. The container answers 409 before the peer check, as for a message. | yes |
| Fast lists with realistic data | n/a | Nothing is listed. | n/a |
| Docs and rules | yes | `docs/board.md` and `.claude/rules/board.md` describe the route, the reasons and the count. | yes |
| Security advisories | n/a | No dependency change. | n/a |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation: fix now / question |
|---|---|---|
| R1: the chip literals of scenario 2 are asserted in a test without the ST title. | Context pack: every Then should be asserted in the scenario's test. The literals are asserted, one test over. | no fix – both tests run in the same suite and the scenario's observable (the count) is asserted in the titled test. |
| Q1: "Stopped by you" is English in a German board. All host notices are English today (trust hint, exit notices). | UX: UI words from the catalog. No rule names conversation notices. | question – recommended answer: leave it for now (consistent with every other host notice) and translate notices by kind in one later pass. |
| Q2: a second Stop click while a message is queued. After the stop the state is `running` again because of the queued message, so the button stays, and a second click sends a second interrupt (and a second "Stopped by you"). That could kill the queued message's turn. | Context: "Messages still queued reach the agent after the stop." The story does not say whether the next turn may be stopped at once. | question – recommended answer: allowed. It is the user's explicit click on a running turn, and Stop on the next turn is legitimate. |
| Q3: the `stopped` flag stays set if an interrupt finds no turn at Claude Code (a race: the turn ended just as the click arrived). Until the next `result` the board ignores new permission requests and shows no `running` from background work. | None. | question – recommended answer: no fix. The window is milliseconds, the next `result` clears the flag, and the research (S7) shows `interrupt` always ends a running turn. |
| Q4: after ST-170 and before ST-172, a permission request is counted but cannot be answered, so the turn waits until the user stops it. | ADR 0069 and the story sequence: ST-172 builds the card. | no fix – ST-172 covers it; the stop is the way out meanwhile. |

## Findings
Blocker 0 · major 0 · minor 1 (R1) · question 3 (Q1–Q3; Q4 is no fix) · merge blockers 0

Verdict: **accepted with remarks**
