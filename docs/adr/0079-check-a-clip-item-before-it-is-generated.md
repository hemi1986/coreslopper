---
status: proposed
date: 2026-12-25
---

# A clip item is checked before it is generated

Proposed – 2026-12-25. Extends [ADR 0038](0038-generation-queue-and-verdicts.md).

## Context

The art director judges a clip after it was generated. A clip takes the local GPU for minutes or costs money, and most
of what fails it was visible before: a figure in the control video or the prompt without its approved reference, which
the model then invents; a bare control video whose missing detail nobody put back through references and prompt; wrong
sizes in the keyframe; a light change that makes other things glow. Written rules alone did not stop such items.

## Decision

1. **The art director checks every clip item before it is generated** (the **Clip Check**): the prompt, the reference
   pictures, the keyframe and guide frames, five frames of the control video, the bibles and designs, the set's plates
   and a picture of the nearest shot with one on each side. It fails only for a fixed list (`CLIP_CHECK_DEFECTS`).
2. **`queue run` and `generate` both ask it**, for text-, image-, first/last-frame and reference-to-video and lip-sync.
   Images, audio and Ripples are not checked, nor an item on the mock provider, which costs nothing. The model bench,
   `patch` and `ripple` do not run it.
3. **A failed item is held back.** In the queue it waits as `needs-fix` with the issues, its attempt neither counted nor
   renumbered; `generate` runs the batch's other items, names the held ones and exits 1.
4. **A check that cannot run holds the item too**, as `error`, with the reason (no `claude`, a timeout, no verdict).
   It is never a pass, and nothing is recorded, so the next run asks again.
5. **The answer is kept by content** in `assets/review/clip-checks.jsonl` (a series canon: `review/`): the prompt, the
   bytes of every file, the control strength, the shot's description and references, and the designs. An unchanged item
   is judged once; another seed or model setting is the same content.
6. **Only the user skips it**, with a reason: `--skip-check "<reason>"` on `queue retry` or `generate`. It is recorded for
   exactly this content.
7. **It runs beside the generation**, at most two at once: no ready item waits for another item's check.

## Considered options

- **Rules in the skills only.** They exist and stay; they did not stop the items that led to this decision.
- **Mechanical checks** (a character of the shot missing from `references`). `queue add` already builds those from the
  storyboard; the failures came from hand-written items and from what the pictures show.
- **Generate anyway when the check cannot run.** The clip would only be judged afterwards by the same headless run.

## Consequences

- Each new or changed clip item costs one more headless run of the user's Claude plan, about a minute or a few.
- A single clip, and a chained clip, waits for its check; with several items the GPU works on another meanwhile.
- The checker can be wrong. A wrong fail costs a look and a recorded skip, a wrong pass is still judged as a clip.
