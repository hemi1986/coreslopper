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
