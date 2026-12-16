# Acceptance – ST-214: The queue makes a camera-shot clip a reference-to-video item without a keyframe
Base: marathon/2026-12-16 · Round: 1 · Reviewed commit: bfacbd610096 · Date: 2026-12-16

_Rendered by `kataster run` from the run's state; the findings in it are the reviewer's JSON._

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|

No open finding.

## Questions

- (domain) May a storyboard shot combine cameraShot with chaining.enabled? Validation currently allows it, and ST-214's queue silently ignores chaining on camera-shot clips (no chainFrom, after []). – evidence: packages/core/src/timing.ts:648-665 (validateCameraShot) does not forbid chaining; packages/cli/src/queue.ts:390 and 446-461 use chaining for ordinary clips, while the camera-shot branch at 429-444 drops it, and the keyframe branch at 397-400 skips chained shots. ADR 0072 and ST-214 define the camera-shot reference order as character and prop references only, with no chain frame.
  - A (recommended): Keep the current behaviour: a camera-shot clip takes its references from characters and props only and ignores chaining; note in the ST-218 storyboard/ai-clips rules that a camera shot is not combined with chaining. – No code change now; the reference order stays exactly as ST-214 states, but storyboard validation still accepts a combination whose chaining is silently inert.
  - B: Refuse the combination in storyboard validation (validateCameraShot), as lip-sync shots are refused. – Needs a validation rule change in core (ST-212 territory) and a refusal test; the storyboard agent learns early not to combine them.
  - C: Support chaining on camera-shot clips by putting the chain start frame first, then character and prop references. – Contradicts ST-214's stated reference order and needs new behaviour and a scenario beyond this story.

Verdict: accepted

All four ST-214 scenarios have exact-named, passing tests that walk the queue entry functions (buildShotItems + addToQueue) and assert every Then with literal values; the implementation matches the story and ADR 0072 (reference-to-video from state/sheet and prop references in order, no plate or keyframe, 5.17 s / 8 s, shorter planned clip refused with the exact message, text-to-video when no character or prop references). Typecheck and the surrounding queue, generate and H3 tests are green, with no merge blockers or gaps found.
