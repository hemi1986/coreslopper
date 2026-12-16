# Acceptance – ST-215: A camera-shot item renders on plain MiniMax H3 without the turbo LoRA
Base: marathon/2026-12-16-2 · Round: 2 · Reviewed commit: 570d1f23a1b0 · Date: 2026-12-16

_Rendered by `kataster run` from the run's state; the findings in it are the reviewer's JSON._

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|

No open finding.

## Questions

- (domain) Scenario 'Another video model refuses a camera-shot item' gives a reference-to-video item whose model resolves to fal/kling-4, but config/models.yaml lists fal/kling-4 only for image_to_video; the test builds an imageToVideo item (which the new operation check now rejects). Should the scenario be corrected to match the catalog, or the test use a model that supports reference_to_video? – evidence: docs/stories/ST-215-a-camera-shot-renders-without-turbo.md:51-53; config/models.yaml:133-149 (fal/kling-4 has only image_to_video); tests/camera-shot-generation.test.ts:154-182 uses operation imageToVideo to make fal/kling-4 resolve.
  - A (recommended): Correct the scenario's Given to an item with camera shot 'whip-pan' whose model resolves to fal/kling-4 (image-to-video); keep the exact refusal message. – No code or test change; the story text matches the catalog and the tested refusal, and the exact message stays as written.
  - B: Change the scenario and test to a reference-to-video item on another provider's model that offers reference_to_video (e.g. higgsfield/happy-wan) and update the expected message to name that model. – Requires editing the scenario and test; covers the reference-to-video refusal path but changes the literal then-message and drops the fal/kling-4 example.
- (domain) A camera-shot text-to-video item (no character or prop references) is accepted by the new operation check, but on a default comfyui project text_to_video resolves to ltx-2.5 because the default video model minimax-h3-pika has no text_to_video, so it is refused as not plain MiniMax H3. Should such an item stay refused, or switch to the provider's plain MiniMax H3? – evidence: packages/cli/src/generate.ts:553-558 allows textToVideo; config/models.yaml:1058-1099 (comfyui default video model minimax-h3-pika lacks text_to_video), 1017-1026 and 1114-1117 (comfyui text_to_video default is ltx-2.5); packages/cli/src/queue.ts:431 (no-reference camera shot becomes textToVideo).
  - A (recommended): Keep the refusal: a camera-shot text-to-video item must name plain MiniMax H3 (comfyui/minimax-h3 or a vast model) in model_choice for the shot or project. – No code change; the 'any other model refuses' rule holds, but a default comfyui project with the Pika video model cannot run a no-reference camera shot until a model choice names plain H3.
  - B: Extend the Pika switch so a camera-shot item whose project or shot chose the Pika video model also switches to the provider's plain MiniMax H3 when the operation fell back to another model such as ltx-2.5. – Needs a resolution/switch change and tests; camera shots without references then run on plain MiniMax H3 out of the box.

Verdict: accepted

AT-1 is fixed: camera-shot validation now rejects image-to-video, first-and-last-frame and lip-sync items before any call or duration mutation, with refusal tests covering each, and the full suite passes (2792 passed, 28 skipped).
