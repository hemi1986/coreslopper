# Code review – ST-233: The Max adapter runs the Extend and Multiframe modes
Base: staffellauf/2026-12-18-4 · Round: 1 · Reviewed commit: fd1e296a05a3 · Date: 2026-12-18

_Rendered by `kataster staffellauf` from the run's state; the findings in it are the reviewer's JSON._

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| CR-1 | minor | domain rules | packages/providers/src/comfyui-h3-max.ts:358 | checkGuideFrames refuses only a negative or non-finite second. A guide frame at or past durationSeconds is still wired, so its picture lands at a frame the clip never reaches. Guide frames out of order are also passed on unchecked, and the graph would anchor them out of sequence. | Glossary: Guide Frame ('a moment inside its shot'); Acceptance Criterion 2 | Refuse an atSeconds at or beyond durationSeconds, and guide frames that are not in ascending order, with a ValidationError in checkGuideFrames. Alternatively, leave this to ST-236, which resolves the moments from the storyboard. |
| CR-2 | minor | design | packages/providers/src/comfyui-h3-max.ts:81 | h3MaxWarnings builds the guide tags again from string literals ('cs_guide_${index}', 'cs_guide_at_${index}'). setGuides, the filled set and indexedLoaders build the same names a fourth time. So the Multiframe tag names live in several places outside H3_MAX_TAGS. | Smell: Duplicated Code / Shotgun Surgery | Add one helper next to H3_MAX_TAGS that returns the guide loader and time tags for an index, and use it at every one of these sites. |

Verdict: ready to merge

Pass: nothing has to be fixed before the merge. The Max graph and its adapter run Multiframe and Extend as the acceptance criteria describe. Both modes refuse inputs they cannot run with a ConfigError or ValidationError, never a crash. The guide chain is rewired correctly, since a MiniMaxH3AddGuide's only output in use is positive (0) and latent comes from the pass's reference node. The most notable point is a minor: a guide frame's second is not checked against the clip's length or against the order of the other guide frames. Bash was denied, so I could not run the tests and did not confirm the green suite here.
