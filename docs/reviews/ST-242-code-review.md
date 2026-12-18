# Code review – ST-242: A camera shot benched on Pika runs on Pika
Base: origin/main · Commits: 1 · Date: 2026-12-19

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| 1 | question | Scope / process | docs/stories/ST-242-a-benched-camera-shot-runs-on-pika.md:29-63 | The acceptance criteria of the story the user approved as `ready` were changed during implementation, and the user did not approve them again. Scenario 2's Given changed from "a Flex prompt" to "an H3 prompt". Scenario 4 (refuse a Flex prompt for a shot without a Pika bench) is new. A new refusal rule was added to the context and to `events.yaml`, marked "delegated, not reviewed by the user". The reason for the change holds: plain MiniMax H3 refuses a Flex prompt (`generate.ts:746`), so approved scenario 2 could not pass as written. But implement's "When the story is wrong" asks for `[OPEN]`, a row in OPEN_QUESTIONS.md and a new approval. | implement SKILL "When the story is wrong"; rule of CMD-RunGenerationBatch (a plain H3 model refuses Flex) | Recommended answer: keep the revised story. Refusing before any call is the only behaviour that fits the rule; the other option, a switch that then fails on the Flex prompt, gives a worse message. Have the user confirm the revised scenarios 2 and 4 and the delegated rule. No code change. |
| 2 | minor | Design | packages/cli/src/generate.ts:665, :782 | The "runs on Pika" decision is written twice: as `onPika` in the camera-shot block, and again as `camera && resolved.pika !== undefined` 120 lines later. Today the two agree only because any Pika quote that is not `onPika` has been switched or refused before line 782. | Locality (codebase-design); Duplicated Code | Carry the one `onPika` value out of the camera-shot block and branch on it at :782. |
| 3 | minor | Design | packages/cli/src/generate.ts:677-681 | The switch reason is a nested ternary over three variables (`pikaModel`, `camera.pika`, `item.h3`) that the code tests again a few lines above and below. | Repeated Switches | Name the three switch causes (Max graph, Pika without a bench, prompt form) in one place, e.g. a small function that returns the reason or undefined. |
| 4 | minor | Test quality | tests/camera-shot-on-pika.test.ts:136 | The frame assertion goes through `pikaFrames`, the function the code itself uses, and `pikaFrames(5) === 124` as well. So the test cannot tell the rule "at least the camera shot's length" (5.17 s) from the Pika default, and no test covers an item with a shorter `durationSeconds` on Pika. The scenario's "124 frames" is still checked. | tdd: tautological assertion; rule "at least the shot library's length" | Assert the literal duration sent to the graph (5.17), and/or add an item with `durationSeconds: 3` that still renders 124 frames. |
| 5 | minor | Docs | docs/providers.md:48; workspace/AGENTS.md:255; workspace/.claude/skills/ai-clips/h3.md:179 | The local "Plain MiniMax H3" paragraph does not say that a Flex prompt for a shot without a Pika bench is refused; the vast bullet (providers.md:81) does. The workspace docs still say plainly "a Pika model switches to plain H3". That is true for the h3 and plain prompts `ai-clips` writes today; the skill writing Flex prompts is out of scope (a later chore). | Divergent docs | Add the refusal sentence to providers.md:48. Update the workspace docs with the later ai-clips chore. |
| 6 | minor | Language | packages/core/src/camera-shots.ts:21 | The field `pika?: true` reads like "this is a Pika shot", not "the bench passed this shot on Pika". | Mysterious Name | e.g. `benchedOnPika?: true`. |

Verdict: ready to merge
Most important: #1 – the approved scenarios were changed during implementation without the user approving them again; I recommend keeping them and having the user confirm.

## Triage (developer)
- #1: kept. The user gave a blanket go for this run ("du hast mein go für alles", 2026-12-19); the change is named in
  the pull request and the wrap-up.
- #2, #3, #4, #6 and the providers.md part of #5: fixed in the follow-up commit.
- #5 workspace docs: the ai-clips chore that follows ST-242.
- This file was written by the developer from the reviewer's report: a hook refuses the reviewer's writes outside the
  primary checkout; the user approved writing it.
