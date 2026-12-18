# Acceptance – ST-237: A chained clip on a MiniMax H3 Max model continues the clip it chains from
Base: staffellauf/2026-12-18-5 · Round: 1 · Reviewed commit: 6205fd0b4645 · Date: 2026-12-18

_Rendered by `kataster staffellauf` from the run's state; the findings in it are the reviewer's JSON._

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| AT-1 | major | frame chaining / Extend precondition | packages/cli/src/generate.ts:969 | Extend is chosen whenever the clip to continue exists as a file; nothing checks that it has a sound track, which Extend needs. A silent predecessor is reachable (Wan 2.2 makes no sound, and a shot's model_choice can differ from the next shot's). The Max successor then fails only at the ComfyUI call, is retried with a ComfyUI restart and ends as `error`, whereas before this story it chained from the last frame. | comfyui/README.md, Extend: 'the clip to continue needs a sound track' (repeated in the docs/providers.md text of this diff); CMD-RunGenerationBatch rule on chained clips; ai-clips frame chaining, which worked for this pair before | In resolveItem, probe the predecessor for an audio stream before choosing Extend. Without one, chain from the last frame and add a `<id>: ... chained from the last frame` note, like the too-long case, and add a test. The tests that use a text file as the predecessor then need a real small clip. |

## Questions

- (domain) A chained first/last-frame item on a Max model is not continued with Extend: it starts from the last frame and logs that. Is this extra exception to the chaining rule right? – evidence: packages/cli/src/generate.ts:960-962. The story and events.yaml name only 'another model' and 'too long' as fallbacks, while ai-clips SKILL.md step 7 tells the agent to use firstLastFrameToVideo to land a chained clip on a planned frame, and Extend reads no end frame.
  - A (recommended): Keep it: chain from the last frame and log it – The planned end frame is honoured; motion and sound restart at that cut. No code change; the rule text should name the exception.
  - B: Continue with Extend and drop the end frame – Motion and sound run on, but the clip no longer lands on the planned frame.
  - C: Refuse the item on a Max model – Nothing is silently changed, but step 7 of ai-clips stops working on Max.

Verdict: not accepted

By reading, all four scenario tests set up their Given, go through the queue's real generate path and assert their Then lines, but I could not run them (`npx vitest` and `npm test` were both denied), so their passing is unverified by me. One gap: a chained Max clip whose predecessor has no sound (e.g. a Wan 2.2 clip) is now sent to Extend and cannot run, although it chained from the last frame before.
