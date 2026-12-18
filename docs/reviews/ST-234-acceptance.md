# Acceptance – ST-234: A storyboard shot names the guide frames its clip passes through
Base: staffellauf/2026-12-18-2 · Round: 1 · Reviewed commit: 57049f16874e · Date: 2026-12-18

_Rendered by `kataster staffellauf` from the run's state; the findings in it are the reviewer's JSON._

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| AT-1 | blocker | merge-blocker: rule-bypass – storyboard validation | packages/core/src/schema.ts:402 | `GuideFrameSchema.prompt` is `z.string().min(1)`, so `prompt: "   "` passes validation, while `""` is refused. A guide frame without a real keyframe prompt then counts as valid, and ST-235 would build an image edit from a blank prompt. This rests on reading the schema; I did not run it. | Invariant of AGG-Storyboard: each guide frame is an anchor and a keyframe prompt (story Context, events.yaml); a text of only spaces counts as empty (ST-129, `trimmedText` in schema.ts) | Refuse a blank prompt and keep the value unchanged, e.g. `z.string().min(1).refine((value) => value.trim() !== '', ...)`, so the generated JSON Schema keeps `minLength`. Add `'   '` to the test that refuses a guide frame without a prompt. |
| AT-2 | minor | error messages | packages/core/src/timing.ts:713 | A guide frame anchor that does not resolve (a time past the track, a missing line, word or beat) fails with the generic anchor message, which names neither the shot nor the guide frame. A guide frame before an earlier one reads as a negative distance (`lies -2 s after guide frame 1`). | Story scenarios 2 and 3 (refusals name the shot and the guide frame); the shot's `start` and `end` anchors behave the same way today | Noted only. If the messages are revisited, prefix anchor errors with `<shot>: guide frame <n>`. |

Verdict: not accepted

Not accepted: a guide frame whose prompt is only spaces validates, which bypasses the rule that every guide frame has a keyframe prompt (merge blocker, rule-bypass). Otherwise all 4 scenarios have exactly titled tests that assert every Then line on reading, but I could not run the tests or the typecheck (the test commands were denied in this session), so the gate has to show them green.
