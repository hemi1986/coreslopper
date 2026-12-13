# Acceptance – ST-174: The user resumes an ended agent session
Date: 2026-12-13 · Tests run: `npx vitest run tests/board-agent-resume.test.ts tests/board-agent-resume-page.test.ts tests/board-agent-session-page.test.ts` → 3 files, 59 passed, 0 failed (the opt-in `tests/claude-live.test.ts` and the full suite not run, as instructed) · Preview: none

Traceability: `check-scenarios.ts ST-174` → 3/3 scenarios covered. Probed by hand against the board handler (throwaway script outside the repo, deleted): malformed JSON, `null`, a JSON string, `{ "session": null }`, an unknown project and series, `?session=%00` and an over-long `?session=`, a remote peer, a foreign `Origin`. Every answer is a 4xx with a message and none is a 5xx.

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| The user resumes an ended session in the board | `ST-174: The user resumes an ended session in the board` in `tests/board-agent-resume.test.ts` (route, fake Claude Code behind the host seam) and in `tests/board-agent-resume-page.test.ts` (the click, the panel) | Given: a real session started through the route, a turn with cost, ended by the user at 14:31 (14:02 + 29 min), no claim, project offered as startable, Claude Code not started again. When: POST `/api/agent/projects/demo-song/resume`, answered the way the installed Claude Code answers (`initialize.json` replay). Then: 201 with the literal body; spawn args end in `--resume <id>` and keep the ADR 0070 arguments; cwd is the workspace root; only `initialize` is written, no message. Claim has the same session id and `since` = resume time; chip counts 1 live; offer is no longer startable; the earlier conversation is kept in order, followed by one entry `Resumed 15:40`-style text and `resumed: true`; `endedAt`/`endReason` are gone; the cost carries on (0.12 + 0.05 = 0.17); a second resume is refused `hosted-claim`. Page: one click sends `{ session }`, panel shows `You: Render`, `Resumed 15:40`, "Idle · resumed 15:40", English and German. Expected values are literals. | pass |
| A session is not resumed while another one works on the project | `ST-174: A session is not resumed while another one works on the project` in both files | Given: ended session plus a terminal claim last active 2 min ago (clock fixed). When: POST resume. Then: 409 with the exact text of the scenario, `reason: terminal-claim`; nothing spawned; claim file and conversation file byte-identical; no live chip. Page: the click shows the text in an alert, in German too. | pass |
| A session Claude Code no longer has cannot be resumed | `ST-174: A session Claude Code no longer has cannot be resumed` in both files | Given: ended session whose resume Claude Code answers with the recorded `resume-gone.json` (real output of Claude Code 2.1.346: the error result, `resume_target_not_found`, exit 1). When: POST resume. Then: 409, the exact text, `reason: gone`; the panel is identical to before; conversation file unchanged; no claim, no live session; a new start goes through afterwards. Page: alert with the text (German too), conversation still shown, Resume offered again. | pass |

The open point from the ST-167 review (the "No conversation found" string was never seen in retained logs) is closed: it is now recorded in `resume-gone.json` from the installed binary and the board also keys on `startup_failure_reason`.

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Usable at the design size (G13 panel) | yes | Resume and the copyable `claude --resume <id>` sit under the ended session's conversation; a small `board.css` addition; no DOM or screenshot test exists (fake DOM only), same as the stories before it | OK |
| Lists fast with realistic data | yes | The list is capped at 10, with one small index file; the conversation file is read only on demand (`?session=`); a test pushes 11 sessions through and checks the oldest goes | OK |
| Every command writes its journal entry | n/a | The conventions say "There is no event journal". Session state lives in the cache (claim, conversation, history), written only after Claude Code took the session up; a refusal writes nothing (tested byte-for-byte) | OK |
| Texts from the message catalogs | yes | English and German strings in `addStrings` for Resume, the terminal line, "Resumed", "Earlier sessions", "Open" and the three new refusals. German is asserted in the page tests. The server's refusal texts come from `core` (`sessionGoneRefusal` etc.) | OK |
| No personal data in logs | yes | A session id and a Claude Code error line are returned to the loopback caller only. Nothing is logged. The conversation and history sit in the cache, never in the project's files. A remote peer gets `session: null` and `earlierSessions: []` | OK |
| Security of the route | yes | Write guard (a foreign `Origin` gets 403), loopback only (403), the container refusal comes first. The session id must match `^[A-Za-z0-9][A-Za-z0-9-]{7,63}$` (no leading hyphen, so no option injection into `--resume`, and no path characters in the history file name). A body that is not an object is 400 | OK |
| No resume without a click | yes | Test "a click is the only way a session is resumed": a board started over an ended session spawns nothing. Resume is reachable from the route only | OK |
| Concurrency | yes | The check and the registration have no await between them, so two clicks cannot both start. The second sees the first as `hosted-claim` (tested after the first has resumed). A failed resume is `discarded` and writes nothing | OK |
| Docs | yes | `docs/board.md`, `docs/architecture/data-model.md`; the types and refusals in `core` are documented | OK |
| Critical advisories | yes | `npm audit --omit=dev --audit-level=critical` → 0 vulnerabilities | OK |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation: fix now / question |
|---|---|---|
| Claude Code does not answer within 30 s (`RESUME_WAIT_MS`) | The event description says a refused resume starts nothing; the code refuses with "Claude Code did not answer within 30 seconds." and ends the process. The timer path has no test (the fake process always answers or exits). | no fix – a one-line timer around the tested `settle` path; the other failure ends (exit, error line) are tested |
| A resume pending for up to 30 s counts toward the limit of 3 and holds the project against a second click, but writes no claim until Claude Code answers. A terminal session that starts during those seconds is not warned by the board. | Invariant "at most one live session per project": only a race of seconds against a terminal session, which the session hook warns about separately | no fix – seconds-wide window, and the second session warning (ST-173) covers the other side |
| Resume of an older session replaces the project's last conversation file; the replaced one stays among the earlier sessions (tested) | Story: "lists the last 10 hosted sessions" | no fix – tested and as documented |
| Terminal copy `claude --resume <id>` works only from the workspace root, where Claude Code keeps the session. The panel text does not say so. | Story: "to copy, `claude --resume <session id>`"; the aggregate says "in the workspace root" | no fix – the story fixes the exact command; the terminal the user opens for a project is already the workspace root |
| Claude Code keeps the same session id on `--resume` in the installed version (the live test `resumes an ended session under its id with its history` checks it) | Story: "live again under its id" | question: not run here (opt-in, spends a turn). The recorded fixtures show only the refusal side. Recommendation: the worker runs the live test once before the merge and notes the result in the PR. Not a gap in the code |
| Read-only panel for a remote peer shows no session, so no Resume for it | Existing rule (ST-169): the conversation is local only | no fix – consistent |
| Series sessions | The route and the scope are the same code (`/series/<slug>/resume`, tested for the page call and the unknown series answer) | no fix |

## Findings
Blocker: 0 · Major: 0 · Minor: 2 (the untested 30 s timeout path; the live resume check not run) · Question: 1 (the same live check, recommendation above) · Merge blockers: 0

## Verdict
accepted
