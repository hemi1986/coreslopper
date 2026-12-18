# Code review – ST-236: An item with guide frames runs on MiniMax H3 Max in the Multiframe mode
Base: staffellauf/2026-12-18-5 · Round: 1 · Reviewed commit: 2b45f29a3166 · Date: 2026-12-18

_Rendered by `kataster staffellauf` from the run's state; the findings in it are the reviewer's JSON._

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| CR-1 | minor | domain rule | packages/cli/src/generate.ts:1058 | The Multiframe reference form and the <Picture 1>…<Picture n+1> check run only when the item has `h3`. Max also takes a plain `prompt` (generate.ts:727, and the test at line 236 uses one), so a guide-frame item with a plain prompt runs Multiframe without picture definitions. docs/providers.md says this on purpose ('when it gives one'), but the rule of CMD-RunGenerationBatch reads as if every such item carries the ref-form H3 prompt. | CMD-RunGenerationBatch rule 'the item's H3 prompt is the reference form and defines the keyframe and every guide frame as a picture'; story Context | Either keep it as documented and let ST-239/ST-241 make sure the queue's clip items carry an h3 prompt, or refuse a guide-frame item without `h3` on a Max model. That needs a decision; it is not a change for this pass. |
| CR-2 | minor | input validation | packages/cli/src/generate.ts:921 | Only the upper bound of a guide frame is checked. A hand-written batch can give `atSeconds: 0` (ClipGuideFrameSchema allows min 0), which puts a guide on frame 0 on top of the keyframe. It can also give guide frames out of order or two on the same frame. The storyboard rule (≥0.5 s after the start and after the guide frame before it) protects only the frames the queue builds. | BatchItemSchema `guideFrames` doc 'in playing order'; AGG-Storyboard guide frame invariant | If wanted later, refuse a guide frame whose frame is 0 or not after the previous guide's frame, in the same check as 'beyond the clip'. |

Verdict: ready to merge

Pass: all four scenarios are built at the runBatch seam with real tests, and each refusal comes before any provider call. Most important: a guide-frame item with a plain prompt passes without any reference-form check, so the rule that the item's H3 prompt defines the keyframe and every guide frame as a picture applies only when the item gives an h3 prompt. I could not run the tests or check-language here; the Bash permission was denied.
