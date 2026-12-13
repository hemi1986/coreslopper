# Acceptance – ST-171: An agent session ends and frees its project
Date: 2026-12-13 · Tests run: `npx vitest run tests/board-agent-end.test.ts tests/agent-session.test.ts tests/board-agent-session-page.test.ts` → 3 files, 65 passed, 0 failed; `check-scenarios.ts ST-171` → 4/4 covered; `npm run typecheck` green; story linter green · Preview: none

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| The user ends an idle session | `ST-171: The user ends an idle session` (tests/board-agent-end.test.ts); the click is in tests/board-agent-session-page.test.ts ("ends an idle session with one click and no question") | Given: a real board handler over a fake Claude Code, first turn finished, state `idle`, claim of origin `board` asserted before. When: `POST /api/agent/projects/demo-song/end`, the route the panel's button posts to. Then: 201 with literals (`reason: 'user'`), `endText` "Ended by you.", SIGTERM sent and no interrupt written, claim gone, hosted count 0, conversation identical to before, total estimate 0.12, offer `startable: true`, and a new start accepted. Page side: one click, one POST, no confirm dialog. | pass |
| Ending during a running turn needs the user's confirmation | `ST-171: Ending during a running turn needs the user's confirmation` (tests/board-agent-end.test.ts); dialog text in the page test | Given: running turn with a waiting permission request and an open board question. When: End without confirmation answers 409 `confirm` with the literal question and changes nothing; `confirmed: 'yes'` and `false` are refused too; then `{confirmed: true}`. Then: interrupt written, SIGTERM, ended with "Ended by you.", claim gone, permission request gone, question still `open`. Page tests: the dialog shows "The agent is still working. End anyway?" (German too), no POST with `confirmed` when declined. | pass |
| A session without activity for 60 minutes ends by itself | `ST-171: A session without activity for 60 minutes ends by itself` (tests/board-agent-end.test.ts) | Given: injected clock, turn ended at T. When: `handler.checkSessions()` (the board's real periodic entry, which `startBoard` runs every minute). 59 minutes: nothing happens; 60 minutes: ended with "Ended after 60 minutes without activity.", `endedAt` literal, SIGTERM, claim gone, offer startable. Another test covers that a running turn is never idle and that the 60 minutes count from the turn's end. The timer wiring in `startBoard` itself has no test (see the remark below). | pass |
| A session whose Claude Code exits is ended and named | `ST-171: A session whose Claude Code exits is ended and named` (tests/board-agent-end.test.ts) | Given: live idle session. When: the fake process writes an error line and exits with code 1. Then: `endReason`, `endCode: 1`, `endText` "Claude Code exited (code 1).", the last error line as `endDetail`, claim gone, earlier conversation kept, offer startable. | pass |

Additional tests beyond the four scenarios cover the other reasons named in the story: login failure, exit by signal, 500-character cut of the error line, board stop, a claim whose board process is gone, refusals (no session, ended twice, container, non-loopback peer, array body, unknown project), only the own project is ended, and the cost total.

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Usable at the design size (G13, G14) | yes | End session sits beside Send and Stop in the message form, one `small` button; the ended note is one `role="status"` line; the reason with its detail is one sentence line. No layout test at width, but the control is a button in an existing action row. | OK |
| Lists fast with realistic data | n/a | no list is added; the check loops over at most 3 hosted sessions | OK |
| Every command writes its journal entry | n/a | `docs/engineering/conventions.md` states "There is no event journal"; the event is the persisted conversation (`endedAt`, `endReason`) and the live announcement of the claim change | OK |
| Texts from the message catalogs, both languages | yes | `addStrings` en and de: `agentEnd`, `agentEndConfirm`, `agentEndRefused`, `agentEndedAt`, `agentEndReasons`, cost texts; the German texts are tested; story texts match the English ones literally | OK |
| No personal data in logs | yes | nothing is logged; the last error line goes only to the workspace's cache conversation (cut to 500 characters), which is not committed | OK |
| Security of the new route | yes | behind the write guard, loopback peer check, object-only body (400 otherwise), `confirmed` only as the boolean `true`, slug through `scopeDir` | OK |
| Docs and rules | yes | `docs/board.md` and `.claude/rules/board.md` describe the route, the reasons, the 60-minute check | OK |
| Critical security advisories | n/a | no dependency change | OK |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation: fix now / question |
|---|---|---|
| Malformed JSON, `null`, `[]`, string, or a non-boolean `confirmed` on the end route | yes (merge blocker class). `body()` throws a `ValidationError` for invalid JSON, and `null`/array/scalar go to the same 400 branch; `confirmed: 'yes'` and `false` answer 409 and end nothing. No 5xx. | OK, no gap |
| Another computer or a foreign origin posts to the end route | yes, the write guard and `loopbackPeer`; 403 tested and nothing killed | OK, no gap |
| User clicks End on an idle session that has just started a turn, or the turn ended between the click and the confirmation | the server decides (`running` needs `confirmed`), so a stale panel cannot end a running turn unasked | no fix – correct as built |
| Ending a session of a series (the `series` scope of the same route) | no rule; the route shares its code with projects and with stop, but the tests exercise only `projects` | no fix – shared code path; a series test would be nice but the behaviour is identical |
| SIGTERM ignored by Claude Code: the claim is released at once, while the process may live up to 5 s more (then SIGKILL) | the story says "process is gone, claim released"; the window is bounded by `KILL_GRACE_MS` and a second start in the window is conceivable | no fix – bounded to 5 s, SIGKILL guarantees the end; releasing the claim late would leave a project blocked on a stuck process |
| Same slug as project and as series: the host keys sessions by slug only | no rule in this story; same key design as start, send and stop (ST-168 to ST-170) | no fix – existing design of the host, not changed by this story |
| The 60-minute timer in `startBoard` (`setInterval`, 60 s) | the scenario says "when the board next checks"; the test calls `checkSessions()` directly | no fix – one line, `unref`'d and cleared on stop; the behaviour of the check is tested |
| A board that died: the claim of a dead board process counts as ended with "board stopped", end time is the file's mtime | yes (story Context, events.yaml rule); tested | OK, no gap |
| The user is away and the computer sleeps for hours | the 60 minutes are wall-clock, so the session ends at the first check after waking | no fix – matches the story |
| Long or hostile error line from stderr shown in the panel | the line is cut to 500 characters and the page builds it with `el(... text)` (no HTML) | OK, no gap |

## Findings
- Blocker: 0
- Major: 0
- Minor: 0 (the remarks above are `no fix`)
- Question: 0
- Merge blockers: 0

## Verdict
accepted
