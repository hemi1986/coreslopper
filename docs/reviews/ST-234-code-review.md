# Code review – ST-234: A storyboard shot names the guide frames its clip passes through
Base: staffellauf/2026-12-18-2 · Round: 1 · Reviewed commit: 57049f16874e · Date: 2026-12-18

_Rendered by `kataster staffellauf` from the run's state; the findings in it are the reviewer's JSON._

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| CR-1 | minor | Domain rules / resolved shot | packages/core/src/timing.ts:725 | afterStartSeconds is stored as the raw difference `seconds - startSeconds`. The limits and messages use toMillisecond, but this value does not, so a guide frame at 14.3 s in a shot starting at 12 s resolves to 2.3000000000000007. Whoever reads the resolved shot (the queue in ST-235, a hash, a provider parameter) gets float noise. | Scenario 'A shot with guide frames validates' (seconds after the start); the code's own toMillisecond rationale | Round afterStartSeconds with toMillisecond, the same way the limits are compared, or leave it as is and let ST-235 round it at its seam. |
| CR-2 | minor | Language / message | packages/core/src/timing.ts:713 | Guide frames out of order (16 s, then 14 s) fail with 'guide frame 2 lies -2 s after guide frame 1; at least 0.5 s', and a guide frame before the shot's start reads 'lies -N s after the shot's start'. The refusal is correct, but a negative 'after' is awkward for the agent to act on. The story fixes no wording for this case. | Scenario 'Guide frames too close, out of order or too many are refused' | Optionally word a negative gap as 'lies N s before …'. This is not needed for this story. |

Verdict: ready to merge

Ready to merge. The guideFrames schema, the shot-kind invariant, the count, gap and end checks, the resolved seconds after the shot's start and the regenerated JSON Schema all match the story and the AGG-Storyboard invariant. The checks live only in resolveStoryboard, and each scenario has a test with its exact title. Two small notes remain, and neither needs a fix now. The most important one: afterStartSeconds is not rounded, so float noise like 2.3000000000000007 reaches the resolved shot that ST-235 reads. I could not run the tests or check-language because Bash was denied in this session.
