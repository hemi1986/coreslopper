# Code review – ST-245: Ripple a clip from one edited frame
Base: origin/main · Commits: 1 · Date: 2026-12-19

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| 1 | major | Domain rule | packages/cli/src/ripple.ts:69-71, :116-132 | The attempt file is written whether or not it already exists. The queue names clip attempts the same way (`queue.ts:156`). Without `--shot` the attempt is always 2, so a ripple of a clip the queue made in two or more attempts overwrites the queue's attempt 2, which its verdict points to. A second ripple before the first is reviewed overwrites the first Ripple attempt. | Glossary "Attempt"; AGG-GenerationQueue invariant (attempts numbered without gaps); CMD-RippleClip rule (the next attempt) | Refuse before the dry run when the attempt file exists, naming `--attempt`/`--out`. Test: a ripple without `--shot` next to an existing `shot-004-a2.mp4` is refused before any generation. |
| 2 | major | Input validation | packages/cli/src/index.ts:1777, :1786; packages/cli/src/ripple.ts:69 | `--attempt` is `Number(options.attempt)` unchecked: `abc` gives `-aNaN.mp4`, `0`, `-1`, `2.5` give `-a0`, `-a-1`, `-a2.5`. `--at ""` parses as 0 and ripples frame 0. An uncommitted check for `attempt` had no test and did not cover `--at`. | Wrong behaviour on client input | Refuse a non-integer attempt below 2 in `rippleClip`; refuse an empty `--at` in the CLI; test a bad `--attempt`. |
| 3 | minor · fix now | Test quality | tests/ripple-clip.test.ts:76 | Scenario 1's "the frame at second 2 is edited" is checked only as a path the code chose; frame 0 would pass. | tdd | Compare `result.frame` with frame 48 of the source taken with ffmpeg. |
| 4 | minor | Design | packages/cli/src/ripple.ts:66-71, :124-151; packages/cli/src/patch.ts:76-81, :111-130 | Attempt numbering, attempt path, `--replace` and the JSONL append are about 25 lines copied from `patch`. | Duplicated Code; Shotgun Surgery | One attempt-filing module shared by patch and ripple. |
| 5 | minor | Test quality | tests/ripple-clip.test.ts:69-117; packages/cli/src/ripple.ts:31-33 | The tests use the shared generation cache; `RippleOptions` has no `cacheKey`. | Seam catalog "Generation batch" | Pass `cacheKey` through `RippleOptions`; a `randomUUID()` in the tests. |
| 6 | minor | Test quality | tests/ripple-clip.test.ts:95 | "shot-004.mp4 is the Ripple attempt" distinguishes a working `--replace` only because the fill/cut re-encodes the clip. | tdd | Also assert the attempt differs from the source. |
| 7 | minor | Data | packages/cli/src/ripple.ts:142 | The record's `edited` points into the workspace's generation cache, outside the project; ST-246 hands it to the art director. | EVT-ClipRippled data; ST-246 | Copy the edited frame to `assets/ripples/` and record that path. |
| 8 | minor | Input validation | packages/cli/src/index.ts:1788 | `--seed abc` is refused with Zod's raw issue dump. | Consistency with `--at` | Refuse a non-integer seed with a `ValidationError`. |
| 9 | minor | Scope | packages/providers/src/mock.ts:76-83 | The mock change is outside the story's `touches`. | Story frontmatter | Add the path to `touches`. |

Verdict: fix blockers first
Most important: #1 – a ripple overwrites an existing attempt file; without `--shot` it always takes attempt 2, the queue's own second attempt.

## Triage (by the implementer, delegated, not reviewed by the user)
The reviewer could not write in the worktree (hook); this file is its report, written by the implementer with the user's standing go.
- Fixed: #1 (an existing attempt file is refused before any generation; this also covers `--out` equal to `--clip`), #2 (`--attempt` a whole number of 2 or more, empty `--at` and non-integer `--seed` refused; test), #3 (frame 48 compared), #5, #6, #7 (`assets/ripples/<clip>-a<n>-edited.*`), #8, #9.
- Kept: #4, a shared attempt-filing module for `patch` and `ripple` is a refactor of its own.
