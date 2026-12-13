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
| 5xx on input a client can send | yes | A malformed JSON body to the new route answered 500 (round 1, edge case 1); fixed in round 2: 400, tested | OK (round 2) |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation: fix now / question |
|---|---|---|
| 1. `POST /api/agent/projects/<slug>/sessions` with a malformed JSON body (`{"message":`): `body(req)` throws a `SyntaxError`, the route has no catch for it, the handler answers 500. `docs/board.md` and the story promise a 400 only for a first message that is not text. `tests/board-shell-characterization.test.ts` pins the 500 for the shared body reader, and `release-board-routes.ts` (measurements route) already turns it into a `ValidationError`. Fixed in round 2 (commit 7d15a8cb). | A client-sendable input must not give a 5xx (merge blockers) | fixed – (was: fix now – catch `SyntaxError` on the route and throw `ValidationError('request body is not valid JSON')` as the measurements route does; add a case to the test of the first message) |
| 2. Two clicks on the same project at the same moment: the second is refused with "A session is already running in the board." – without "(since <time>)", unlike the claim refusal in the story, and untested (`agent-host.ts`, `running.has(slug)` guard). The guard itself holds; only the text differs | Story: "A session is already running in the board (since <time>)." | fixed in round 2: the refusal names the start time, tested (was: fix now, minor) |
| 3. A `config/defaults.yaml` that cannot be read or validated leaves hosted sessions off; the refusal then says "Hosted sessions are switched off (board.agent)." although `board.agent` is not false | Context: "Not offered … `board.agent: false`" | no fix – the safe side (only the command), and the other views show their own error for a broken configuration |
| 4. On Windows `CORESLOPPER_CLAUDE_BIN` may point to `claude.cmd`, which `child_process.spawn` without a shell cannot start; the start is then answered by an ended session with "Claude Code could not be started: …" | none | question – recommendation: no fix now; the users' sandbox runs on Linux/WSL, and the error text names the cause |
| 5. After the board stopped, a claim file of a board session can stay behind if the process was killed hard; it is not live (`claimLive` needs a running process), so no start is blocked, and the panel shows the session as "ended – board stopped" | AGG-AgentSession invariant "live while its Claude Code process runs" | no fix – the rule holds |
| 6. Long text: a first message of 20,000 characters is accepted, 20,001 refused with 400; a stderr line over 4000 characters is clipped. Other-language page: refusal and claim texts exist in German | story / `AGENT_MESSAGE_MAX` | no fix – covered by tests |
| 7. A hosted session of a demo project (no next action) can be started through the route directly, with no first message of the command | Story: "Not offered" lists three cases, demo not among them | no fix – the next action is not offered, the panel's own "Start session" is allowed by the story |

## Remarks
1. Scenario literal: the tests use `/new-video demo-song` (the real next action of a freshly created project) where the scenario says `/video-next demo-song`. The behaviour (the next action's own command becomes the first message) is the same; the page test asserts the `/video-next demo-song` literal. no fix – the story's Given names a project state the fixture does not reach without more setup, and both literals are asserted in one of the two files.

## Findings
- blocker: 0
- major: 1 (edge case 1) – fixed in round 2
- minor: 2 (edge case 2, remark 1 – no fix)
- question: 1 (edge case 4)
- merge blockers: 1 – fixed in round 2, 0 open

## Verdict (round 1)
not accepted – a malformed JSON body to the new start route answered 500. See Round 2 below for the current verdict.

## Round 2
Date: 2026-12-13 · Fix pass: commit 7d15a8cb · Tests run: `npx vitest run -t "ST-168" tests/board-agent-start.test.ts tests/board-agent-session-page.test.ts tests/agent-session.test.ts` → 4 passed (51 skipped by the filter); the story's files plus `board-shell-characterization`, `board-live`, `board-agent`, `runtime-files` (7 files) → 105 passed, 0 failed; `npm run typecheck` green; `check-scenarios.ts ST-168` → 4/4 covered · Preview: none

| Round-1 finding | Fixed? | Evidence |
|---|---|---|
| Malformed JSON body → 500 (a server-error blocker in round 1) | yes | `body()` in `board-http.ts` now throws `ValidationError('request body is not valid JSON')` for every route; `tests/board-agent-start.test.ts` "answers a malformed JSON body, and a body that is no object, with 400 and starts nothing" asserts 400 and the text for `{"message":`, and 400 "Starting a session takes a JSON object." for `null`, `"x"`, `[1]`, `42`, with nothing spawned. `board-shell-characterization` now pins 400 for the shared reader; the measurements route lost its own catch and still answers 400 |
| Second click names no start time | yes | "names the start time when two clicks race for one project" (`Promise.all` of two starts: one 201, one 409 with `A session is already running in the board (since 15:02).`, `reason: hosted-claim`, `names: ['15:02']`, one spawn) |

The four scenarios keep real tests, unchanged in intent: the Given (project, claim file with fixed clock, three real starts, `defaults.yaml` with `agent: false`) is set up, the When goes through the route `POST /api/agent/projects/<slug>/sessions` through `boardHandler`, and every Then is asserted with literals. After the fix pass the first scenario also asserts the claim format `{project, origin: 'board', session: null, since, pid, board}` and the session id filled once `init` arrives; the refusal order did not change what the scenarios see (terminal text, limit text and off text exactly as in the story). The trimmed first message is covered ("checks the first message ... the trimmed text is what is sent").

New in the fix pass, checked and sound: the start route needs a loopback peer (403 for other addresses, `::ffff:192.168.x`, a missing address; 127.0.0.0/8, `::1`, `::ffff:127.x` accepted), `/api/agent` reads need a loopback Host and no cross-site origin (403 without leaking the message), the session ends on close, on EPIPE (the board survives), on a spawn error and on board stop (claim removed, conversation kept as "ended – board stopped"), and a hosted session removes only its own claim file. Each has a test. Container and unreadable `defaults.yaml` now have their own refusal reasons with tests, which settles edge case 3 of round 1.

Round-2 findings:
- Merge blockers: none open.
- Remark 1 (scenario literal `/new-video demo-song` instead of `/video-next demo-song` in the server test; the page test asserts the story's literal) – unchanged, no fix.
- Question (edge case 4, `claude.cmd` on Windows) – unchanged; recommendation: no fix now.
- Nothing new found.

### Findings (round 2)
- blocker: 0
- major: 0
- minor: 1 (remark 1, no fix)
- question: 1 (edge case 4, recommendation: no fix)
- merge blockers open: 0

## Verdict
accepted with remarks – the malformed-body blocker and the second-click refusal are fixed with tests, and the four scenarios still have real, passing tests. Remaining: the scenario-literal remark and the Windows `claude.cmd` question, both with a "no fix" recommendation.
