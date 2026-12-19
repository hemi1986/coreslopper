# Code review – ST-264: The film plays a world shot as it was rendered
Base: staffellauf/2026-12-19 · Round: 1 · Reviewed commit: 69aabbcae60b · Date: 2026-12-19

_Rendered by `kataster staffellauf` from the run's state; the findings in it are the reviewer's JSON._

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| CR-1 | minor | design | packages/remotion/src/components/MediaLayer.tsx:47 | `cropped = asRendered \|\| width / height < 1.7` puts two ideas in one flag: whether the focus applies, and whether this is a world clip. For a 16:9 clip in a 16:9 format the focus applies but crops nothing, which is harmless. Still, the comment has to explain why `asRendered` is in a condition about format width. | Smell: Mysterious Name (codebase-design) | Leave it as it is. If `MediaLayer` gets another mode, name the condition after what it decides, e.g. `focusApplies`. |

Verdict: ready to merge

Pass. The diff does what ADR 0075 decision 6 and the CMD-RenderFormat rule ask: core's `playedWorldClip` picks the clip (the format's orientation first, the other one when it is the only clip), the CLI sets it as the shot's asset before `withPublicAssets`, `MediaLayer` drops the slow zoom and the colour overlay for a world shot, and a shot without a clip falls through to the pending card. I have no blocker or major. The tests run through `buildVideoProps` and `ShotRenderer` and check each scenario's Then. I could not run them (Bash was denied for the test run), so this is a review of the code only. The most important point is for other stories: the film's render record covers the clip's path but not its bytes, so after a new world render the recorded film render still reads as current.
