# Acceptance – ST-169: The user talks to the agent in the agent panel
Date: 2026-12-13 · Tests run: `npx vitest run tests/board-agent-messages.test.ts tests/board-agent-session-page.test.ts tests/board-agent-start.test.ts tests/board-live.test.ts` → 4 files, 93 passed, 0 failed; `npm run typecheck` green; `lint-story ST-169` green; `check-scenarios ST-169` → 4/4 covered · Preview: none

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| The user sends a message and reads the answer as it is written | `ST-169: The user sends a message and reads the answer as it is written` (tests/board-agent-messages.test.ts) | Given: a fake Claude Code behind the host seam, session reported, no turn running. When: `POST /api/agent/projects/demo-song/messages` (the real route, not a helper). Then: literals asserted – the stdin line, the user entry "Make shot 12 warmer", the text growing "Warmer" → "Warmer, as asked" while the state is `running`, the cost entry "est. $0.42" (`usd` 0.42) at the end, state `idle`, entry kinds `['user','assistant','cost']`. | pass |
| A message sent during a running turn is queued | `ST-169: A message sent during a running turn is queued` (same file) | Given: a turn that runs a Bash call. When: the message is sent through the route. Then: `queued: true` in the answer and the conversation, written to stdin at once; a `tool_result` does not clear the mark, the echo (`isReplay`) does; no other entry changes. Exactly the scenario's two Then lines. | pass |
| A message without a session is refused and stays in the input | `ST-169: A message without a session is refused and stays in the input` (tests/board-agent-session-page.test.ts) plus the unnumbered route test "a message without a live session is refused, and nothing is started" | Given/When: the page's form is submitted (real entry point of the panel) with the board's refusal faked at `post`; the route side (409, `reason: no-session`, exact text, no process spawned, session still `null`) is a second test. Then: error text "No session is running. Start one first." and `input.value` still "Make shot 12 warmer"; German wording too. Split over two tests, both literal. | pass |
| A message that is too long is refused | `ST-169: A message that is too long is refused` (tests/board-agent-messages.test.ts) | Given a live session. When: 20,001 characters through the route. Then: 409 with the exact text, `reason: too-long`, nothing written to stdin, conversation `toEqual` what it was before. The boundary (20,000 after trimming goes through) is checked too. The page wording of the refusal is in the "words the other refusals" test. | pass |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Usable at the design size | yes (`ui: true`, panel about 420 px) | the conversation sits in a scroll box (`data-conversation`) that sticks to the newest entry; the input is a textarea. No browser run (no preview); the page logic is covered by fake-DOM tests only | OK, with the remark that no one looked at it in a browser |
| Lists fast with realistic data | yes | 200 entries shown, 1,000 kept, "Show earlier (n)" asks for 200 more; writes of the claim and conversation are coalesced (`scheduled`), so streaming pieces do not rewrite the file per piece; the page redraws the conversation in place | OK (see edge case on file size) |
| Every command writes its journal entry | n/a | conventions: "There is no event journal"; the sent and refused events are the route answer and the live channel announcement, as in ST-168 | OK |
| Texts from the message catalogs | n/a | there is no catalog (conventions "UI and texts"); the board's inline strings carry English and German, and the story's texts are literal in the tests | OK |
| No personal data in logs | yes | no `console` output in `agent-host.ts`; the message text only goes to Claude Code and to `.cache/agent-sessions/<slug>.conversation.json` in the workspace | OK |
| Security of the new route | yes | global write guard (`trustedWrite`), loopback peer check (403 otherwise), container answers `no-session` first, `/api/agent` reads need a loopback `Host`; all page text goes in through `textContent` (no `innerHTML` of entry text) | OK |
| Input a client can send (5xx) | yes | `42`, `{text}`, `null`, `['x']`, `{}`, `[1]` and an unknown slug are 400; empty is 409 `empty`; malformed JSON is a `ValidationError` 400 in `body()`; a failing stdin write is a refusal, and an async stdin error has a handler | OK |
| Critical security advisories | n/a | no dependency change in this story | OK |
| Docs | yes | `docs/board.md`, `.claude/rules/board.md` updated | OK |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation: fix now / question |
|---|---|---|
| Board questions "at their place" in the conversation | Yes: Context, "The conversation": "board questions and permission requests at their place (they are answered under 'Waiting for you')"; `RM-AgentConversation` in `events.yaml` says the same. No scenario names it, and no later story picks the board-question half up (ST-172 owns only the permission card). Not built: the conversation has no question entry. | **Fix now (major)**: draw each open or answered board question of the panel as one line in the conversation at the position of its `askedAt` ("Asked on the board: <title>", the answer under "Waiting for you" as before). If the user would rather not show it twice, the Context bullet is struck instead; that is a story change for the developer to send back to `review`, not a code decision. |
| Permission requests "at their place" in the conversation | The same Context bullet, but permission requests do not exist before ST-172 (`CMD-DecidePermissionRequest`), and ST-172's Entry says "a card under 'Waiting for you' and at its place in the conversation". | no fix – ST-172 owns it and states it; the worker's deferral is right for this half. (Minor: the Context bullet of ST-169 could say "from ST-172 on".) |
| Agent text longer than 20,000 characters | No rule; the host caps a streamed or whole agent text at `AGENT_MESSAGE_MAX` and adds "…". A long answer (a script, a list of 60 shots) is silently cut in the conversation. | Question, recommended: cap agent text at the 1,000-entry file's budget separately (e.g. 100,000) or show "(cut)" – small; `no fix` is also defensible while no user hit it. |
| Request body over 64 KB | `body()` refuses at 64 KB with a 400; 20,000 characters of control characters or escapes (`\u0001`) exceed it, so the user gets "request body too large" instead of the too-long text | no fix – absurd input, answered 400 (not a 5xx), nothing sent |
| Characters counted as UTF-16 units | the story says characters; an emoji counts 2 | no fix – the limit exists to bound size; the client and the route count the same way |
| Conversation file size | 1,000 entries of up to 20,000 characters is up to about 20 MB, rewritten (coalesced) per burst while streaming | no fix – not reachable with realistic turns; revisit if a session of long answers feels slow |
| Two messages sent at once from two tabs | `queued` is read from `state === 'running'` of the host, one process: each message is written in order and the echo clears its own first match | no fix – consistent |
| A message while the session ends in the same moment | `send` checks `isEnded`, a failed stdin write is a `no-session` refusal, the text stays in the input | no fix – covered |
| A series' session | keeps its messages in the series (tested); the other role/group concerns do not exist (single local user) | no fix |

## Findings
- Blocker: 0
- Major: 1 (board questions at their place in the conversation are asked for by the Context and not built)
- Minor: 1 (the Context of ST-169 could say that permission requests come from ST-172; agent text cut at 20,000 characters is a question)
- Question: 1 (agent text longer than 20,000 characters)
- Merge blockers: 0

## Verdict
**not accepted** until the major gap is closed: the story's Context lists board questions at their place in the conversation, and nothing builds or defers that half. All four scenarios have real, literal tests and pass; the rest of the behaviour (queueing, cost as a difference, "Show earlier", keeping, empty state, in-place redraw that keeps the draft) is built and tested well. The permission-request half is rightly left to ST-172. Either build the question line, or have the developer send the story back to `review` to move that bullet to ST-172.

---

## Round 2
Date: 2026-12-13 · Tests run: `npx vitest run tests/board-agent-messages.test.ts tests/board-agent-session-page.test.ts tests/board-agent-start.test.ts tests/board-live.test.ts` → 4 files, 104 passed, 0 failed; `npm run typecheck` green; `lint-story ST-169` green; `check-scenarios ST-169` → 4/4 covered · Preview: none · Looked at: fix pass `6fa9eac9`

### Round 1 findings
| Finding (round 1) | Fixed? | Evidence |
|---|---|---|
| Major: board questions at their place in the conversation | yes | The host's panel answer carries `asked` (every question asked and not dismissed, open or answered, oldest first; `askedQuestions` in `board-agent.ts`); `board/agent.js` draws "Asked on the board: <title>" / "Auf dem Board gefragt: <title>" before the first entry that came after `askedAt`. Tests: "lists the questions the agent asked, open or answered and not dismissed" (route; an unreadable file and a dismissed question are left out) and "puts each board question the agent asked, open or answered, at its place in the conversation" (page; literal lines in order, German wording, only-questions state, older questions dropped when entries are cut off by "Show earlier", no lines without a session). The answer stays under "Waiting for you". |
| Minor: Context says permission requests come with ST-172 | yes | The Context bullet now ends "a permission request arrives at its place with ST-172, which builds it"; `docs/board.md` says the same. Linter green. |
| Question: agent text over 20,000 characters | decided and documented | `docs/board.md` "Kept": "An agent answer longer than 20,000 characters is cut at 20,000, marked with "…"". The host does exactly that (`truncate(text, 20000)` + "…" for `user` and `assistant` entries). No test pins it (see the minor below). |

### Scenarios after the fix pass
| Scenario | Test (file) | Still really checked? | Result |
|---|---|---|---|
| The user sends a message and reads the answer as it is written | `ST-169: The user sends a message and reads the answer as it is written` (tests/board-agent-messages.test.ts) | Stricter than before: the first piece "Warmer" is read from the conversation while the state is `running`, then ", as asked" is added and "Warmer, as asked" read, then the cost "est. $0.42" and `idle`. Literals from the scenario. | pass |
| A message sent during a running turn is queued | `ST-169: A message sent during a running turn is queued` (same file) | Unchanged; a new test pins the mark first in, first out (same words twice, a command echoed in other words, a stray echo). | pass |
| A message without a session is refused and stays in the input | `ST-169: A message without a session is refused and stays in the input` (tests/board-agent-session-page.test.ts) plus the route test | Unchanged. | pass |
| A message that is too long is refused | `ST-169: A message that is too long is refused` (tests/board-agent-messages.test.ts) | Unchanged; the page now also refuses over 20,000 characters itself, in both languages, and a text over the 64 KB request limit gets the rule's words instead of "request body too large" (round-1 edge case closed). | pass |

### New behaviour of the fix pass, checked
| Item | Evidence | OK? |
|---|---|---|
| The conversation is read from the loopback only (`session: null`, waiting questions still given, whatever `Host` is sent; no peer address is no loopback) | test "gives the conversation only to a connection from the computer the board runs on"; the forged-Host case asserts the text "secrets" is not in the body. Authorization and privacy of what the user typed are closed | OK |
| Messages from a non-loopback peer: 403 with its own text, not the session wording | test "says that a message is sent from the computer the board runs on" | OK |
| A failing stdin write: 409 `not-sent`, conversation unchanged | test "refuses with its own reason when Claude Code cannot be written to" | OK |
| Claim file written only when it changes | test "writes the claim only when it changes" (mtime and inode equal while the conversation file moves on) | OK |
| The unsent text, focus and selection survive a redraw | test "draws the panel again with the unsent text, the focus and the selection" | OK |
| Newest entry kept when the cap dropped the block that stops | test "keeps the newest entry when the cap already dropped the text block that stops" | OK |

### Definition of done
Unchanged from round 1 and still met. `docs/board.md` documents `asked`, the 403, `not-sent`, the page-side length check and the cut. Still no one has looked at the panel in a browser (fake-DOM tests only); same remark as in round 1, no fix.

### Edge cases not covered by the story (new in round 2)
| Case | Expected by a rule? (cite) | Recommendation |
|---|---|---|
| The 20,000-character cut of an agent answer ("…") is documented in `docs/board.md` and built, but no test pins it | `docs/board.md` "Kept" | Minor, fix now: one host test that streams or sends an assistant text of 20,001 characters and expects 20,000 characters plus "…". Cheap; the rule is user-visible. |
| A question asked before the first loaded entry (an earlier session, or older than what "Show earlier" has not loaded) | `board/agent.js` `withQuestions`: "A question older than the entries the panel shows is left out"; the page test asserts the 13:00 question is not drawn | no fix – consistent with "during the session"; a question asked before the loaded entries is left out, and "Show earlier" brings it when its entries load |
| A question asked after the last entry (the agent asked and nothing followed) | drawn at the end; test shows "Asked on the board: Which still?" last | no fix – covered |

### Findings (round 2)
- Blocker: 0
- Major: 0
- Minor: 1 (no test for the documented 20,000-character cut of agent text)
- Question: 0
- Merge blockers (open): 0

### Verdict (round 2)
**accepted with remarks.** The major is fixed with tests in English and German, the Context is corrected, the cut of long agent text is decided and documented. All four scenarios have real, literal, passing tests; the fix pass also closed the loopback gap of the conversation read, which was a privacy risk in the reviewed code. Remaining: one test for the documented cut (minor).
