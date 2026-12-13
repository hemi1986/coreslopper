# Acceptance – ST-168: The user starts an agent session on the board
Date: 2026-12-13 · Tests run: `npx vitest run -t "ST-168" tests/board-agent-start.test.ts tests/board-agent-session-page.test.ts tests/agent-session.test.ts` → 4 passed (30 skipped by the filter); plus the neighbouring board suites (`agent-session`, `board-agent-start`, `board-agent-session-page`, `board-agent-panel`, `board-agent`, `board-live`, `board-live-page`, `board-shell-characterization`, `runtime-files`) → 9 files, 131 passed, 0 failed; `npm run typecheck` green; `check-scenarios.ts ST-168` → 4/4 covered · Preview: none

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| The user starts the next step in the board | `tests/board-agent-start.test.ts` (server and entry point `POST /api/agent/projects/<slug>/sessions` through `boardHandler`, fake Claude behind the host seam); page part in `tests/board-agent-session-page.test.ts` ("Start in board" click, text, chip) | Given: real project from `createProject`, no claim, `board.agent` on (default), asserted via `next.session`. When: the route the button posts to. Then: live session with the first message on stdin (parsed JSON), claim file `{origin:'board', since}` with literals, the claim session filled once `init` arrives, `next.session` and `/api/agent` (live 1), panel with first message and state. The wording "A session is running in the board (since …)" and "Agent: 1 session" are asserted in the page test on the module, not in one end-to-end flow. Deviation: the test uses the real next action of a fresh project, `/new-video demo-song`, not the scenario's literal `/video-next demo-song`; the page test uses `/video-next demo-song`. See remark 1 | pass |
| A project a terminal session works on is not started twice | `tests/board-agent-start.test.ts` | Given: terminal claim file 3 min old (clock fixed). When: start through the route. Then: 409 with the exact text of the scenario, claim file unchanged, `spawned` empty, next action shows the claim. All lines asserted with literals | pass |
| A fourth hosted session is refused | `tests/board-agent-start.test.ts` | Given: three real starts of "demo-song", "demo-meme", "demo-episode" through the route. When: start for "demo-short". Then: exact text, `demo-short` has no claim file, 3 spawns only, `live` 3 | pass |
| With hosted sessions off the board offers only the command | `tests/board-agent-start.test.ts` | Given: `defaults.yaml` with `agent: false`. When: opens the project (GET of the overview, panel and summary) and a start is sent anyway. Then: command shown and `startable: false`, 403 with the exact text, no spawn, no claim. Same remark 1 on the command literal | pass |

Extra tests beyond the four scenarios cover: a second start on a hosted claim, no Claude Code and the container, a series and a start without a first message, first message limits, unknown project, lapse after 10 minutes, environment and arguments of ADR 0070, `findClaude`, the trust hint, login errors and the end of the session, the German texts.

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Usable at the design size, lists fast | yes (board page) | `board.css` +12 lines; the next-action offer is computed once for all projects (`agent.offers` looks up the config and binary once). Not viewed in a browser (no preview) | OK |
| Every command writes its journal entry | n/a | `docs/engineering/conventions.md` (Commands and events): "There is no event journal"; the started and refused events are announced over the live channel from the claim files | OK |
| Texts from the message catalogs | yes | The conventions say there is no catalog; the board's texts are inline in `board/agent.js` in English and German (`t(...)`), all five refusal reasons in both languages; server texts are English with `reason` and `names` for the page | OK |
| No personal data in logs | yes | Nothing is logged; claims and conversations go to `.cache/agent-sessions/` (git-ignored via `.cache/`), no credential read or stored, the board's environment is only passed on | OK |
| Security advisories | n/a | No new dependency | OK |
| Docs | yes | `docs/board.md` section "Agent sessions": login, API key precedence, open reading of Anthropic's terms, route, refusals | OK |
| Write guard | yes | the route is behind `trustedWrite` (line 525 of `release-board.ts`) like every write; slug checked by `scopeDir` before it is used as a file name | OK |
| 5xx on input a client can send | yes | A malformed JSON body to the new route answers 500, see edge case 1 | gap |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation: fix now / question |
|---|---|---|
| 1. `POST /api/agent/projects/<slug>/sessions` with a malformed JSON body (`{"message":`): `body(req)` throws a `SyntaxError`, the route has no catch for it, the handler answers 500. `docs/board.md` and the story promise a 400 only for a first message that is not text. `tests/board-shell-characterization.test.ts` pins the 500 for the shared body reader, and `release-board-routes.ts` (measurements route) already turns it into a `ValidationError`. merge-blocker: server-error | A client-sendable input must not give a 5xx (merge blockers) | fix now – catch `SyntaxError` on the route and throw `ValidationError('request body is not valid JSON')` as the measurements route does; add a case to the test of the first message |
| 2. Two clicks on the same project at the same moment: the second is refused with "A session is already running in the board." – without "(since <time>)", unlike the claim refusal in the story, and untested (`agent-host.ts`, `running.has(slug)` guard). The guard itself holds; only the text differs | Story: "A session is already running in the board (since <time>)." | fix now (minor) – use the running session's `since` in this refusal (`hosted-claim`, `names: [clock(since)]`) so the page can word it |
| 3. A `config/defaults.yaml` that cannot be read or validated leaves hosted sessions off; the refusal then says "Hosted sessions are switched off (board.agent)." although `board.agent` is not false | Context: "Not offered … `board.agent: false`" | no fix – the safe side (only the command), and the other views show their own error for a broken configuration |
| 4. On Windows `CORESLOPPER_CLAUDE_BIN` may point to `claude.cmd`, which `child_process.spawn` without a shell cannot start; the start is then answered by an ended session with "Claude Code could not be started: …" | none | question – recommendation: no fix now; the users' sandbox runs on Linux/WSL, and the error text names the cause |
| 5. After the board stopped, a claim file of a board session can stay behind if the process was killed hard; it is not live (`claimLive` needs a running process), so no start is blocked, and the panel shows the session as "ended – board stopped" | AGG-AgentSession invariant "live while its Claude Code process runs" | no fix – the rule holds |
| 6. Long text: a first message of 20,000 characters is accepted, 20,001 refused with 400; a stderr line over 4000 characters is clipped. Other-language page: refusal and claim texts exist in German | story / `AGENT_MESSAGE_MAX` | no fix – covered by tests |
| 7. A hosted session of a demo project (no next action) can be started through the route directly, with no first message of the command | Story: "Not offered" lists three cases, demo not among them | no fix – the next action is not offered, the panel's own "Start session" is allowed by the story |

## Remarks
1. Scenario literal: the tests use `/new-video demo-song` (the real next action of a freshly created project) where the scenario says `/video-next demo-song`. The behaviour (the next action's own command becomes the first message) is the same; the page test asserts the `/video-next demo-song` literal. no fix – the story's Given names a project state the fixture does not reach without more setup, and both literals are asserted in one of the two files.

## Findings
- blocker: 0
- major: 1 (edge case 1, merge-blocker: server-error)
- minor: 2 (edge case 2, remark 1 – no fix)
- question: 1 (edge case 4)
- merge blockers: 1

## Verdict
not accepted – a malformed JSON body to the new start route answers 500 (merge-blocker: server-error). The four scenarios have real, passing tests and the definition of done otherwise holds; once the route answers 400 for an unreadable body (and the second-click refusal names the start time), the story is accepted.
