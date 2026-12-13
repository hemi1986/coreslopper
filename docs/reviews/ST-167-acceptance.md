# Acceptance – ST-167: Spike: hosting the installed Claude Code from the board's server
Date: 2026-12-13 · Tests run: none (spike; verify.ts green on the branch head, per the task) · Preview: none

## Checklist evidence
| Acceptance item | Answered in | Concrete (versions, observations)? | OK? |
|---|---|---|---|
| 1 Candidate, several turns, versions | S1, preamble | Claude Code 2.1.346, SDK 0.3.346, Node 24.13.1; 6 SDK turns and 4 raw turns; wire protocol recorded | yes |
| 2 Login without credential read; API key precedence (F6) | S2 | `apiKeySource` none (33 init events) vs `ANTHROPIC_API_KEY` (1) in the logs; invalid key failure as `is_error` result; SDK `sessionStore` credential-copy caveat | yes |
| 3 Commands, skills, hook fires | S3 | `/video-status demo` answered; `validate-artifacts.mjs` blocked `bogus: 1` | yes |
| 4 Streaming and cost, subscription (F9) | S5 | 116 text_delta in `stream-*.jsonl` (matches); cumulative `total_cost_usd` 0.118 to 0.167 (matches `main-*.jsonl`); `costBasis: list` | yes |
| 5 Permission request, allow once/always/deny, settings rule | S6, S4 | `can_use_tool` with `addRules` (localSettings, 3) and `session` (6) suggestions in the logs; settings.json rule only works in a trusted folder (S4) | yes |
| 6 Message during turn, interrupt | S7 | `aborted_tools` once in logs; session stays usable; replay echo found | yes |
| 7 Resume in terminal and from host (F5) | S8 | `-p --resume` and host resume observed; interactive picker past the trust dialog stated as not verified | yes (see remark 1) |
| 8 540 s `ask` wait | S9 | `run-wait2-a/c` waited about 522 s uncut (timeout 600000 set, or `BASH_DEFAULT_TIMEOUT_MS`); `run-wait2-b` cut at 120 s and moved to background. Matches. The earlier `run-wait-*` runs (foreground `sleep` refused) are explained in S7/S9 | yes |
| 9 Dependency, licence, size | S10 | package sizes, peer deps, 305 MB optional binary, licence text, effect on Remotion `--omit=optional` | yes |
| 10 Container | S11 | recommendation (keep the container to the command), confidence marked medium, not built | yes |
| 11 Recommendation, points of ADR 0069 and ST-168..174 | Recommendation, What this changes | listed per story; all seven stories exist and the named topics match them | yes |

## ADR 0070
Status is `proposed`, dated 2026-12-13. Its decision (spawn line, no SDK, adapter behind the host seam, trusted workspace, `addRules` only, container hosts no session) and its risk statement agree with the research recommendation and S1, S2, S4, S6, S10, S11. No contradiction found.

## Findings
**Blockers:** none.

**Remarks (no fix needed to accept):**
1. S8 quotes "No conversation found with session ID: <id>" for an unknown id. I found no trace of that string in the retained logs (jsonl, stderr, run-*.txt), so the claim cannot be checked from the evidence kept. It matters because ST-174 maps its message "Claude Code no longer has this session" onto it. Recommendation: ST-174's implementation pins the string in the fixture test, or the spike run is repeated for this one probe. No fix to the research.
2. "What this changes" says ST-173 has no change, apart from `--include-hook-events` making the hosted session's hooks visible. Consistent with the story (the claim hook belongs to terminal sessions). No fix.
3. S4 corrects the earlier caveat in the file ("hooks and allow rules run without a trust dialog") as half wrong; the section's older caveat text should be checked for removal or marking so that the file does not contradict itself. A grep shows the correction is explicit in S4, so acceptable. No fix.
4. Single platform (Linux) and single Claude Code version; both are in "Not verified". Fine for a spike.
5. S1 states the default system prompt of the direct script was "inferred ... not compared". Honestly labelled.

## Edge cases the spike leaves to the stories
| Case | Rule | Recommendation |
|---|---|---|
| Protocol change with a Claude Code update | ADR 0070 risk | covered by fixture and opt-in live test; no fix |
| Untrusted workspace | S4, ADR 0070 | ST-168 shows the warning and the trust hint; already listed |

## Verdict
**accepted with remarks** – every checklist item is answered with versions and observations; three spot-checked groups (cost series, wait runs, permission suggestions, apiKeySource) match the logs; ADR 0070 is `proposed` and agrees with the research; the change lists name the right stories. Merge blockers: 0.
