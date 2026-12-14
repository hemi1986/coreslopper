# Acceptance – ST-173: A terminal session claims the project it works on
Date: 2026-12-13 · Tests run: `npx vitest run tests/session-claim-hook.test.ts` → 12 passed, 0 failed (the 4 scenario tests plus 8 supporting tests) · Preview: none

`check-scenarios.ts ST-173`: 4/4 scenarios covered, titles exact.

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| A terminal session's edit claims the project | `tests/session-claim-hook.test.ts` | Given: temp workspace with `projects/demo-song`, no claim. When: the hook's `record` with an `Edit` payload on `projects/demo-song/brief.md`, fixed clock. Then: the claim equals the literal `{project, origin: 'terminal', session: 'terminal-1', since, lastActivity: NOW}`, parses with the core `SessionClaimSchema`, a second step refreshes `lastActivity` and keeps `since`, and only one file is written. Entry point is the hook function; the real process is run in other tests of the file. | OK |
| A terminal claim lapses after 10 quiet minutes | same | Given: a real board over a workspace with `demo-song`, claim written by the hook 11 minutes before the board's clock. When: `GET /api/production/projects/demo-song` (the board's open). Then: `next.session` is `{startable: true, claim: null}` and a start returns 201. A 3-minute claim still holds (`startable: false`, origin terminal). The words "Start in board" are not asserted here; the test checks the field behind them (the page text belongs to ST-168). | OK |
| A second session on a claimed project is warned once | same | Given: a hosted claim written as the board writes it (live pid), `since` 14:02 local. When: `npm run cli -- status projects/demo-song` as a Bash step, twice 30 s apart. Then: the first warning equals the story's sentence literally, the second is empty, the claim still has origin `board` and session `hosted-1`. The real process (stdin payload, `additionalContext` JSON on stdout, exit 0) is run as well. | OK |
| An art-director run claims nothing | same | Given: no claim on `demo-song`. When: a `Read` of a file of the project and a `cat` of a claimed project, with the headless variable set in the `env` argument or the process environment of the hook. Then: nothing claimed, no warning, no claim file, no warning marker, empty stdout. **The run is simulated: no test shows that `claudeRunner` (the art director's and the opening judge's real entry point) puts `CORESLOPPER_HEADLESS_REVIEW` into the environment of `claude -p`.** The test only compares the two constants. | Gap (see findings) |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Hook finishes within its 5-second limit and never fails a tool | yes | `settings.json` registers it with `timeout: 5`, matcher `*`; test runs the registered command from a project folder (< 2 s, exit 0); garbage stdin and a missing workspace exit 0 with no output. I also ran the hook with `null`, `{}`, array and wrongly typed `tool_input`, `cwd: 5`, `command: 5` and 100k-character commands: no throw, 0–1 ms. | OK |
| Journal entry for every command | no | The conventions have no event journal (`Commands and events`: "There is no event journal"). The claim file and the warning marker (`warnedAt`, `claimHolder`) carry EVT-TerminalSessionSeen and EVT-SecondSessionWarned. | OK |
| Texts from message catalogs | no | The hook text is the agent-facing sentence fixed by the story; it is not UI text. The board's own texts are ST-168/170. | OK |
| No personal data in logs | yes | The hook logs nothing. The claim holds a slug, a Claude session id and timestamps; the session id is checked against `^[\w-]{1,128}$` before it becomes a file name. | OK |
| Security: untrusted input | yes | Slug must match `^[a-z0-9][a-z0-9-]*$` and the folder must exist under the workspace; absolute paths count only under the workspace's own root; `../`, `x/projects/y` and `Demo_Song` name no project; a session id with `../` records nothing (tested). Claim written by temp file and rename; warning marker created with `wx`, so 8 parallel hooks warn once (tested). | OK |
| Workspace payload classification | yes | The hook lies in `workspace/.claude/hooks/`, registered in `workspace/.claude/settings.json`, documented in `workspace/CLAUDE.md`; no new top-level path. | OK |
| Usable at design size / fast lists | no | No UI, no list. | OK |
| Headless review wiring tested | yes | Only the constant is compared; the `spawn` option in `claudeRunner` is untested. The seam `CORESLOPPER_CLAUDE_BIN` makes a shim test easy. | **No** (major, below) |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation: fix now / question |
|---|---|---|
| The art director and the opening judge really run with the variable set: nothing in the tests would fail if the `env:` line in `claudeRunner` were removed, and then every review run would claim the project and warn the main session. | Yes – scenario "An art-director run claims nothing"; invariant "The headless review runs … claim nothing and are never refused or warned". | **fix now** (major): one test that points `CORESLOPPER_CLAUDE_BIN` at a small script that records `process.env.CORESLOPPER_HEADLESS_REVIEW`, runs `claudeRunner(...)` and asserts `"1"`; ideally also via `review-image` or `short-opening`, which both use it. |
| A hosted session that touches a second project (reads `projects/other` as reference) writes a `terminal` claim for it, with its own session id. | The story only says a hosted session's own tool uses keep *its* claim. | question – recommend: no fix, the session does work in that project and the claim lapses after 10 minutes; say so in HS-284's note if the user cares. |
| A terminal session that only reads a project (`Read`, `ls`) holds the claim for 10 minutes. | Yes – Context: "a file path under `projects/<slug>/`, or a command that names it". | no fix – by design. |
| Two terminal sessions write the claim at the same moment: last rename wins, no lock. | No rule. The warning of the second session follows on its next step. | no fix – the claim is rewritten on every step, so it converges within one step. |
| A hosted claim whose Claude session id is still `null` (the board writes it after the first `init` message) would make the hook warn the hosted session itself. | Not reachable in practice: no tool step happens before the id is known and written. | no fix – recorded for completeness. |
| Windows path separators in a command (`projects\demo-song`, `C:\…`). | The workspace runs under WSL/Linux/macOS per `AGENTS.md`; no rule. | no fix – a Windows-native terminal is not a supported workspace. |
| Series: `projects/<series-slug>` is recognised as any project folder. | Yes – the aggregate says "project or series". | no fix. |
| Other language | The hook text is fixed English for the agent; no catalog. | no fix. |

Merge-blocker checks (security, privacy, authorization, injection, server error, rule bypass): none found. Malformed JSON, `null`, missing fields and wrong types end in exit 0 without output; the slug and session id patterns keep untrusted input out of paths; the claim never takes a live foreign claim (case and spacing variants of a slug – `Demo_Song`, `DEMO-SONG` – are rejected by the pattern).

## Findings
| # | Severity | Finding | Fix |
|---|---|---|---|
| 1 | major | Scenario 4's real entry point (the headless run's environment) has no test; only the hook side with a hand-set variable. | Add the shim test above, in this story. |
| 2 | minor | Scenario 2 asserts `startable: true, claim: null`, not the words "Start in board"; they are ST-168's page text. | no fix – covered where the page is built. |
| 3 | question | A hosted session that touches another project claims it as `terminal`. | Recommended: no fix. |

## Verdict
**not accepted** – one scenario (An art-director run claims nothing) is only checked on the hook side; the code that must set the variable in the real run is untested, so a regression leaves all tests green and makes the review runs warn the user's session. Add the shim test (finding 1); everything else is in order, and the verdict becomes `accepted with remarks` then.

Findings: blocker 0, major 1, minor 1, question 1. Merge blockers: 0.

---

# Round 2 – 2026-12-13
Fix pass: commit f9e9b42e. Tests run: `npx vitest run tests/session-claim-hook.test.ts` → 37 passed, 0 failed (4 scenario tests plus 33 supporting tests). `check-scenarios.ts ST-173`: 4/4 covered, titles exact. Preview: none.

## Round 1 findings
| # | Finding | Status |
|---|---|---|
| 1 (major) | No test that `claudeRunner` sets `CORESLOPPER_HEADLESS_REVIEW` | **Fixed.** The new test "the real runner of the review agents starts claude with the variable the hook reads" points `CORESLOPPER_CLAUDE_BIN` at a shell shim, deletes the variable from the test process, runs the real `claudeRunner(ws, [], { agent: 'art-director' })`, and the shim records its environment (`1`) and feeds a `Read` of `projects/demo-song/...` and a `Bash cat projects/other/state.json` (a live hosted claim) to the real hook process. It asserts the recorded value `"1"`, empty hook output, no claim file and no warning marker. Removing the `env:` line in `claude-agent.ts` makes it fail, since the test process no longer has the variable. |
| 2 (minor) | Scenario 2 checks the field, not the words "Start in board" | no fix – decided; ST-168 owns the page text. |
| 3 (question) | A hosted session touching a second project claims it as `terminal` | Decided: keep. Now documented in `docs/board.md` ("its steps on another project count as terminal activity there"). OK. |

## Scenarios (still real?)
| Scenario | Result |
|---|---|
| A terminal session's edit claims the project | OK – unchanged and passing; the claim literal and refresh/keep-`since` checks stand. |
| A terminal claim lapses after 10 quiet minutes | OK – unchanged; the board's `next.session` is `{startable: true, claim: null}` at 11 minutes. The new "same liveness as the board" table (18 rows, board answer vs `hook.liveClaim`) also pins the boundary: 10 min is not live, 9:59 is live. |
| A second session on a claimed project is warned once | OK – unchanged; the literal sentence, the empty second warning and the unchanged hosted claim are asserted. The warning marker now treats an empty or unreadable marker as fresh (no repeat warning in a race), tested. |
| An art-director run claims nothing | OK – both sides are now tested: the hook's silence with the variable set, and the real runner setting it (finding 1). |

## Did the fix pass break a rule?
| Change in f9e9b42e | Rule check | OK? |
|---|---|---|
| Hook found through a symlinked workspace | Tested through the registered command from a symlinked folder, exit 0, claim written. | OK |
| Project found by any spelling (case-insensitive disk), claimed under the folder's name | A slug pattern still guards the folder name (`Mixed_Case` names nothing), two folders differing only in case name nothing, `projects/DEMO-SO` names nothing. Other case or spacing of a slug cannot create a second claim: one file `demo-song.json`. | OK |
| A command's working directory counts as touching the project | Story Context was updated in the same commit ("or runs in a folder under it"); a file tool's cwd does not count, `ws` root names nothing; tested. This adds a sentence to the story, not a scenario, so the four scenarios are unchanged. | OK |
| Claim written by temp file and rename, not over a claim the board took meanwhile; no leftover temp file when the rename fails | Tested (`beforeRename` hook; folder at the claim's place leaves only the folder). The failure still ends in exit 0 at the process level (checked: `null`, `{}`, `[]`, `{"tool_input":null}`, wrongly typed `session_id`/`cwd`/`command`, garbage, `session_id: "../x"` all exit 0 with no output and no file). | OK |
| The hook uses the board's liveness | Parity table above, including a reused pid, no board id, no pid and a session not known yet. | OK |
| A subagent's step is never warned (`agent_id` in the payload) | Tested (line 245), consistent with the aggregate rule "cannot tell a second session from a helper of the first". Still claims. It is stated only in the hook's header, not in `workspace/CLAUDE.md` or `docs/board.md`. | OK (see finding 4) |

Merge-blocker checks: none found. No personal data is logged, the hook never throws to the tool, the slug and session id patterns keep input out of paths, and case variants cannot bypass the claim's uniqueness.

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Headless review wiring tested | yes | New runner shim test (see finding 1). | OK |
| Docs match behaviour | yes | `docs/board.md`, `workspace/CLAUDE.md` and the story Context carry the cwd rule, the spelling rule and the hosted-session-on-another-project note. The "a subagent is not warned" behaviour is missing from both docs. | minor |
| Others (timeout, journal, catalogs, logs, security, payload classification) | as in round 1 | Unchanged; hook still registered with `timeout: 5`, free of imports and logging. | OK |

## New findings
| # | Severity | Finding | Fix |
|---|---|---|---|
| 4 | minor | The hook does not warn a subagent's steps (a helper cannot stop the user), but `workspace/CLAUDE.md` and `docs/board.md` do not say so, unlike for `announce-rounds`. | Optional: add "a subagent's step is not warned" to the hook paragraph of `workspace/CLAUDE.md`. no fix required – the header comment and a test state it. |

## Verdict (round 2)
**accepted with remarks** – the round-1 major is fixed with a test that fails when `claudeRunner` stops setting the variable; the four scenarios have real, passing tests; the fix pass broke no rule; no merge blocker.

Round-2 findings: blocker 0, major 0, minor 1, question 0. Merge blockers: 0.
