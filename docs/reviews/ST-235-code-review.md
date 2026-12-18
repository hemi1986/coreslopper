# Code review – ST-235: The queue makes a keyframe item per guide frame and a clip item that carries them
Base: staffellauf/2026-12-18-2 · Round: 1 · Reviewed commit: 60ac8aba547f · Date: 2026-12-18

_Rendered by `kataster staffellauf` from the run's state; the findings in it are the reviewer's JSON._

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| CR-1 | minor | design | packages/cli/src/queue.ts:428 | validatedGuideFrames runs the full validateProject (motion registry, models config, episode and meme checks, budget, slug) only when a wanted shot names guide frames. So `queue add` refuses a project with an unrelated validation error for shots with guide frames, but still builds items from the unvalidated storyboard for every other shot (G-72). The behaviour of the command now depends on a storyboard field. | .claude/rules/storyboard.md (build from shots only through validateProject; G-72) | Accept it for this story. Note that the right fix is to close G-72 by validating once for every `queue add --kind`, not to branch on guide frames. |

Verdict: ready to merge

Pass: all four scenarios are built through validateProject and tested at the buildShotItems/addToQueue seam, and I found no blocker, major or merge blocker. One minor without fixNow: a shot with guide frames now makes `queue add` run the whole project's validation, so an unrelated validation error refuses that add. I could not run the story's tests because the sandbox denied the command.
