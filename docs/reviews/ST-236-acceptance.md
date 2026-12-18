# Acceptance – ST-236: An item with guide frames runs on MiniMax H3 Max in the Multiframe mode
Base: staffellauf/2026-12-18-5 · Round: 1 · Reviewed commit: 2b45f29a3166 · Date: 2026-12-18

_Rendered by `kataster staffellauf` from the run's state; the findings in it are the reviewer's JSON._

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| AT-1 | minor · fix now | input validation | packages/cli/src/generate.ts:925 | Only a guide frame beyond the clip is refused. A hand-written batch with `atSeconds: 0` (or any value that rounds to frame 0) adds a second guide at frame 0 beside the keyframe, and two guide frames that round to the same frame are accepted too. Both give the graph contradicting anchors. The queue cannot produce this, because storyboard guide frames lie at least 0.5 s apart, so it is not tagged as a merge blocker. | ST-236 story (the clip starts on its keyframe and reaches every guide frame at its second); CMD-RunGenerationBatch: the keyframe is the guide at frame 0 | Next to the beyond-the-clip check, reject a guide frame whose `h3FrameAt` is below 1 or equals another guide frame's frame, with a ValidationError naming the item and the guide frame, before any call. |

## Questions

- (technical) Should an item with guide frames keep running on a plain `prompt`, or must it give an `h3` prompt in the reference form? – evidence: The rule says the item's H3 prompt is the reference form and defines the keyframe and every guide frame as a picture. generate.ts checks that only when `h3` is given (line 1053). `queue add --kind clip` builds guide frame items with the storyboard's plain `prompts.video` (queue.ts:575), so they run Multiframe with no <Picture n> definitions unless an override supplies `h3`.
  - A (recommended): Keep accepting a plain prompt, as other plain H3 items do; ST-239 teaches the agents to give the `h3` override. – No code change. Queue-built items run as they are, but the model gets no picture definitions when the override is forgotten.
  - B: Refuse a guide frame item without an `h3` prompt. – The rule is enforced, but every queue-built guide frame clip is refused until an `h3` override is added, also after `queue retry --prompt`, which drops `h3`.

Verdict: accepted with remarks

Accepted with remarks, on reading only: I could not run the tests because `npx vitest`, `npm test -- -t` and `npm test` were all denied, so the gate must be green before the merge. All four scenarios have a test with the exact title (check-scenarios 4/4) that goes through `runBatch` and asserts its Then lines. The one gap is minor: a hand-written batch can put a guide frame on the keyframe's frame 0, or two guide frames on the same frame.
