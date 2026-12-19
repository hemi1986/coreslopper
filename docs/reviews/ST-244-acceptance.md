# Acceptance – ST-244: A Ripple item edits a clip from one edited frame in the Max workflow
Date: 2026-12-19 · Tests run: `npx vitest run tests/ripple-generation.test.ts` → 4 passed, 0 failed · Preview: none

Other checks:
- `lint-story.ts ST-244` is green.
- `check-scenarios.ts ST-244` is RED: 3/4 scenarios covered, plus an ERROR for a test title that matches no scenario (see gap 1).
- The full suite and verify were not run here; the gate runs separately.
- I probed by hand, with a throwaway test outside the repo, a mock project, a path outside the project, and a negative second. Results are in the edge-case table.

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| A Ripple item runs the Max workflow's Ripple mode | `tests/ripple-generation.test.ts` | **Given:** a real 5 s clip made with ffmpeg and an edited frame at `assets/ripples/shot-004-edited.png`, in a copy of the demo project with the video choice `minimax-h3-max`. **When:** `runBatch` (the real entry point) with a `rippleVideo` item parsed through the real `BatchSchema`, against a ComfyUI double on `fetch`. **Then:** model `comfyui/h3-max` is asserted. `cs_mode` is "Ripple (edit a clip)". `cs_upscale` matches /^Steppe 2x \(/. `WN_RippleClip` gets the uploaded clip, `megapixels` 0.52 and `window_start` 0. The marker is exactly `[{id:1, frame:48, edited:'', edited_at:null}]`. The `WN_RippleApply` `edited_anchor_1` leads to a `LoadImage` with the uploaded edited frame. The filed clip exists. | **Gap 1:** the test title `\'` is not read by `check-scenarios.ts`, so the scenario counts as having no test. The test content itself is sound (remark 1). |
| A clip longer than 243 frames is refused | same | **Given:** a 12 s clip, second 2, model h3-max. **When:** `runBatch`. **Then:** it rejects with the exact literal "ripple: the clip is 12.0 s; Ripple edits at most 243 frames (10.1 s)", and `comfy.calls` is `[]`, so no call was made. | Pass |
| An edited frame outside the clip is refused | same | **Given:** a 5 s clip, second 6. **When:** `runBatch`. **Then:** it rejects with "ripple: the edited frame at 6.0 s lies outside the 5.0 s clip" and no call was made. | Pass |
| A Ripple item runs on the Max workflow whatever the clip model | same | **Given:** a 5 s clip, second 2, video choice `comfyui/minimax-h3`. **When:** `runBatch`. **Then:** resolved is `comfyui` / `h3-max` and the mode is "Ripple (edit a clip)". The fallback comes from the catalog (`video_ripple` is only on `minimax-h3-max`). | Pass |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Scenario <-> test traceability | yes | `check-scenarios.ts ST-244` reports 3/4 covered and 1 error (gap 1). | **Not OK** |
| Domain rule documented | yes | `docs/domain/events.yaml` updates the Ripple rule on CMD-RunGenerationBatch: the Max workflow is the fallback, and the refusals are before any call. It is marked delegated and not reviewed. `docs/providers.md` describes Ripple. `config/models.yaml` gains `video_ripple`. | OK |
| Every command writes its journal entry | yes | No new command. The existing events are unchanged. The refusals are a `ValidationError` before any call (the `EVT-GenerationBatchRefused` path), checked in resolve before the runner. | OK |
| Texts from the message catalogs | n/a | The error strings sit next to the sibling generate strings, and the scenarios fix their literals. No UI. | OK |
| No personal data in logs | yes | The log note carries a project-relative clip path and a frame number. | OK |
| Cache key | yes | `runner.ts` adds the clip's content hash and `rippleAtSeconds` to the key. This is stated in `providers.md` but has no test (remark 2). | OK |
| Generated schemas | yes | `schema/*.schema.json` is regenerated for `video_ripple`. | OK |
| Usable at design size and fast lists | n/a | No UI and no list. | n/a |
| Security and robustness | yes | A missing, unreadable or non-video `video` is refused with a `ValidationError` (probed: a non-video file gives "ripple: cannot read the clip"). A negative `rippleAtSeconds` is rejected by zod (probed). A missing `video` or reference count other than one, and flex/h3/fl2va prompts, camera shot, control, guide frames, chain clip or audio on a Ripple item, are refused by the schema. | OK |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation |
|---|---|---|
| Gap 1: the scenario 1 test title with `\'` is not recognised by `check-scenarios.ts` | Spec gate / traceability: "every domain scenario has a test titled `ST-NNN: <scenario title>`" | **fix now**: write the title in double quotes. |
| A project on the mock provider (the default) | Context: "the mock's copy of it". Probed: it runs, resolves to mock/h3-max with params `upscale: Steppe 2x`, `megapixels: 0.52`, and logs the Ripple note. | OK, no action |
| A video choice on a provider without `video_ripple` (for example vast) | Context: it falls back to the Max workflow via the catalog, to the local provider for any operation the chosen provider lacks (`models.ts` `defaultModelAt` / LOCAL_PROVIDER). Not tested; read in the code. | Remark 3: no test for it, and the story's sentence "a provider without it refuses with the catalog's message" has no scenario. Not a rule break. |
| `video` or a reference given as an absolute path or `../..` | The existing reference resolution (`generate.ts:1001`) also accepts absolute paths and `join(root, '../..')`. Batches are written by the queue and the project itself. | Remark 4: consistent with the existing convention. |
| A second just under the clip's end, for example 4.99 s of a 5.0 s clip | The frame rounding refuses it with "the edited frame at 5.0 s lies outside the 5.0 s clip": it rounds to frame 120 of 120, which does not exist at 24 fps. | Question 1: defensible; the one-decimal second in the message can read oddly. |
| Output length of a clip whose frame count is not on the 17n+5 grid (5 s = 120 frames; the grid has 107 and 124) | Context: "The clip keeps its length and the source's sound." The spike verified the wiring but the test does not assert the filed clip's length or sound. | Question 2: a real run decides; the mock cannot. |

## Remarks (noted, not fixed)
1. Scenario 1 asserts "Steppe 2x" by prefix and does not assert `duration` or that sound and length are kept. It does assert the literals the scenario names.
2. The cache-key rule in `providers.md` has no test of its own.
3. The refusal for a provider without `video_ripple` has no scenario; the catalog's fallback makes it unreachable from the video choice.
4. Absolute and `..` paths for `video` follow the existing reference convention.

## Verdict: not accepted
One gap: the title of the test for scenario 1 uses `\'`, which `check-scenarios.ts` cannot read, so the scenario counts as untested and the title as an error. Fix the title to double quotes and run `check-scenarios.ts ST-244` again. After that the story is accepted with remarks 1 to 4. Merge blockers: 0.

## Triage (by the implementer, delegated, not reviewed by the user)
The acceptance tester could not write in the worktree (hook); this file is its report, written by the implementer with the user's standing go.
- Gap 1 fixed: the title is double-quoted; `check-scenarios.ts` reports "Scenario traceability OK."
- Remark 3: the story's sentence now says a forced `--provider` refuses, the video choice falls back (code review #10).
- Question 2 (off-grid length): a real run returned 107 of 120 frames; an off-grid clip is now filled to the grid and the result cut back to its frames (see the code review's triage). A silent clip runs and stays silent.
