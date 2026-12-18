# Acceptance – ST-242: A camera shot benched on Pika runs on Pika
Date: 2026-12-19 · Tests run: `npx vitest run tests/camera-shot-on-pika.test.ts tests/camera-shot-generation.test.ts` → 13 passed, 0 failed (4 ST-242 tests, 9 ST-215 tests) · Preview: none

Other checks:
- `check-scenarios.ts ST-242` reports 4/4 scenarios covered.
- `lint-story.ts ST-242` is green.
- The full suite and verify were not run here; the gate ran separately.

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| A benched camera shot with a Flex prompt runs on Pika | `tests/camera-shot-on-pika.test.ts` | **Given:** a reference-to-video item with `cameraShot: orbit-360`, a Flex prompt and the video model choice `comfyui/minimax-h3-pika`, set up through the real `BatchSchema`. **When:** `runBatch`, the real entry point, with a ComfyUI double that captures the submitted workflow. **Then:** provider and model (`comfyui` / `pika-h3-ref2va`) are asserted. The test asserts no `turbo`, `steps` or `ref_image_size` override. The submitted graph has sampler `lcm` and LoRA `pika_h3_flex_ref2va_v1_bf16.safetensors`. `cs_duration` gives 124 frames through `pikaFrames`. The clip file is filed at `assets/clips/shot-004.mp4` and exists. | Pass (remark 1, remark 2) |
| A camera shot without a Pika bench still switches to plain MiniMax H3 | same | **Given:** `dolly-zoom`, an H3 prompt, a Pika model choice. **When:** `runBatch`. **Then:** the resolved model is `h3-ref2va` (plain H3). The log is asserted to contain the exact literal "camera shot dolly-zoom: minimax-h3-pika → minimax-h3 (Pika is not benched for dolly-zoom)". | Pass |
| An H3 prompt keeps a benched camera shot on plain MiniMax H3 | same | **Given:** `whip-pan`, an H3 prompt, a Pika model choice. **When:** `runBatch`. **Then:** the model is `h3-ref2va`. The log literal "…whip-pan: minimax-h3-pika → minimax-h3 (an h3 prompt runs on plain MiniMax H3)" is asserted. | Pass |
| A Flex prompt for a camera shot without a Pika bench is refused | same | **Given:** `dolly-zoom` with a Flex prompt on Pika. **When:** `runBatch`. **Then:** it rejects with the exact message from the scenario, and `comfy.calls` is `[]`, so nothing was called. | Pass |

ST-215's superseded scenario "A Pika model switches to plain MiniMax H3":
- `docs/stories/superseded-scenarios.json` records it (`"ST-215": {"A Pika model switches to plain MiniMax H3": "ST-242"}`).
- The old test in `tests/camera-shot-generation.test.ts` is renamed without the `ST-215:` prefix, so the traceability check does not expect it.
- It now covers a plain prompt on `orbit-360`, and its log text is updated to the new reason.
- A second assertion in the same file, at the queue-run test, is updated to the same literal.
- The 9 ST-215 tests pass.

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Domain rule documented | yes | `docs/domain/events.yaml` gains a rule on CMD-RunGenerationBatch. It states that the lift is keyed on the prompt form and that this is delegated and not reviewed by the user. `docs/providers.md` is updated. | OK |
| Every command writes its journal entry | yes | The change adds no command. The existing batch events are unchanged. The refusal is a `ValidationError` before any call (`EVT-GenerationBatchRefused` path). | OK |
| Texts from the message catalogs | n/a | The CLI error and log strings sit next to the sibling ST-215 and ST-232 strings in `generate.ts`, and the scenarios fix their literals. There is no UI. | OK |
| No personal data in logs | yes | The logs carry the shot slug and model names only. | OK |
| Usable at design size and fast lists | n/a | No UI and no list. | n/a |
| Security and robustness | yes | The camera shot slug is looked up in a closed catalog, and an unknown slug is refused before it reaches any message. A Flex prompt can only come with `referenceToVideo` or `lipSync`, enforced by the schema. An unbenched Flex prompt is refused before any call. Case or whitespace variants of the slug fail the lookup and are refused. | OK |
| Supersession bookkeeping | yes | `superseded-scenarios.json` entry and renamed ST-215 test (see above). | OK |
| Source cited | yes | `sources: [docs/research/h3-camera-shots-on-pika.md]`. | OK |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation |
|---|---|---|
| The Max graph with a Flex prompt and a camera shot. It switches to plain H3, then the existing check "plain H3 takes no flex" refuses it. | Context: "The Max graph keeps switching (ST-232)". The refusal message is the old generic one. | Remark 3: the refusal happens before any call and no rule is broken. |
| An `fl2va` prompt with a camera shot on Pika. It cannot occur: the schema allows `fl2va` only for imageToVideo and first/last frame, which camera shots refuse. | Schema refine. | No action. |
| A benched shot on Pika with a plain `prompt`. It switches to plain H3, and the log says "a plain prompt runs on plain MiniMax H3". | Context: "An `h3` or plain prompt is written for plain MiniMax H3". | OK, consistent. |
| `crash-zoom-in` on Pika. Pika zooms within about 15 frames, so the post-render ramp applies unchanged to the Pika clip. If the window is already short, the existing "already-short" note leaves the clip as rendered. | Not stated in the story; ST-216 covers the ramp. | Question, minor: check the ramp on a real Pika crash zoom (needs a GPU run). |
| A longer `durationSeconds` than the shot's length on Pika. | Context: "at least the camera shot's length". The code sets `durationSeconds` to at least the library length, and the existing `maxDuration` check applies. | OK. |
| The queue never produces a Flex prompt. A camera clip goes through the queue as an `h3` prompt, so a benched shot still runs on plain H3 until the ai-clips chore. | Out of Scope names the ai-clips chore. | Remark 4: the gain only appears for direct batch items until that chore. |
| `workspace/.claude/skills/ai-clips/h3.md:179` still says "a Pika model switches to plain H3". | The ai-clips change is Out of Scope. | Remark 5: fix in the ai-clips chore. |

## Remarks (not fixed)
1. Scenario 1 asserts the Pika graph's `lcm` sampler and LoRA from the submitted workflow. The "steps" part is shown only as "no `steps` override"; the graph's own steps are not asserted.
2. Scenario 1 asserts the resolved model as `pika-h3-ref2va`. `ResolvedItem` carries no catalog ID, so the literal "comfyui/minimax-h3-pika" is not asserted. The log note carries the catalog ID, and the workflow name is unique to the Pika model.
3. See the Max graph row above.
4. See the queue row above.
5. See the docs row above.

## Verdict
**accepted with remarks.** All 4 scenarios have real tests with literals, and the tests pass. No rule is violated, and there are no merge blockers: 0.

_Written by the developer from the acceptance tester's report: a hook refuses the tester's writes outside the primary checkout; the user approved writing it._
