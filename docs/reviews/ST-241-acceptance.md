# Acceptance – ST-241: Guide frames and a continued clip go from the storyboard to the render
Date: 2026-12-18 · Tests run: `npx vitest run tests/h3-max-feature-check.test.ts` → 3 passed, 0 failed · Preview: none

Traceability: `check-scenarios.ts ST-241` → 3/3 scenarios covered. `lint-story.ts ST-241` is green. The branch changes
only the test file, the story status and metrics. It touches no product code.

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| A shot with guide frames reaches the render | `ST-241: A shot with guide frames reaches the render` (tests/h3-max-feature-check.test.ts:359) | **Given:** a fresh temp workspace copied from the demo project, comfyui/minimax-h3-max set through `model_choice`, shot-004 of 5 s with guide frames at 2 s and 4 s, and a ComfyUI stand-in behind `fetch`. **When:** `validateProject`, then `buildShotItems` and `addToQueue` (the calls behind `queue add`, index.ts:1910-1919) for keyframes and clips, then `runQueue`, then `renderProject` at 16x9. **Then:** the mode `Multiframe` is asserted on the submitted workflow. The guide chain of both passes (main and sound), read from the workflow graph, equals the literals `[0, keyframe]`, `[48, guide-1]`, `[96, guide-2]`, with upload names derived from the filed images. The real board view code gives the card `2.0 s` and `4.0 s` with both guide image URLs. Frames 48 and 96 are literals, not recomputed. | pass |
| A chained shot continues its predecessor into the render | `ST-241: A chained shot continues its predecessor into the render` (:401) | **Given:** the same project, with shot-005 of 3 s chaining from shot-004. **When:** the same queue and render path. **Then:** the mode is `Extend (continue a clip)`, and `cs_extend_video` is the upload of the filed shot-004 clip. The filed shot-005 clip has 85 frames (107 minus 22), and its first frame is generated frame 22 by a luma check (tolerance 1.6 against a step of 2.3 per frame, so frame 21 or 23 would fail). The 16:9 render's shot-005 layer has the filed asset path, no `clipIn` and no `trimBefore`. | pass |
| A changed guide frame makes a new clip | `ST-241: A changed guide frame makes a new clip` (:427) | **Given:** both clips generated through the queue. **When:** the guide-frame-1 prompt is edited in `storyboard.yaml`, then keyframes and clips are queued again with `replace` and the queue is run. **Then:** the server is reached only on a cache miss, and it got exactly one image workflow (carrying the new prompt) and two video workflows, `Multiframe` then `Extend`. The filed guide-1 image and both filed clips differ byte-wise from before. The keyframe and guide 2 stay cached, which fits "guide frame 1 ... generated again". | pass |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Tests titled `ST-NNN: <scenario>`, none skipped | yes | 3 titles match exactly, none skipped, 3 passed | OK |
| Runs without keys or GPU | yes | `fetch` stand-in, Remotion stubbed with a tiny ffmpeg clip, only ffmpeg needed | OK |
| Journal entry per command, message catalogs, design size, list speed | no | test-only story, no new command or text | n/a |
| Personal data in logs | no | none produced, and `console.log` is silenced in the test | OK |
| Test isolation | yes | temp workspaces and serve dirs removed in `afterEach`, and the fetch and DOM globals are unstubbed | OK |
| Runtime | yes | about 5 s for the three tests, 60 s timeout each | OK |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation |
|---|---|---|
| The test uses `localMotionWorkspace` (a temp copy of the demo project plus the shipped `comfyui/workflows`) instead of running `npm run dev:workspace`. | The Task says "a sandbox workspace made by `npm run dev:workspace`". The entry points used (`validateProject`, `buildShotItems`, `addToQueue`, `runQueue`, `renderProject`, `contactSheet`) are the ones the CLI calls. | question, remark only. Accepted. The developer may reword the Task to "a temp workspace laid out as `dev:workspace` does". |
| The stand-in always returns 107 frames, whatever length the Extend request asked for. | Extend rule: generated at the shortest length that holds its own length plus 22 frames. | question, remark only. That length is ST-237's test. This story checks the cut and the filing. |
| The render is stubbed, and the 16:9 check reads the layer props and `MediaLayer`, not rendered pixels. | The story says the render "shows shot-005 from the first frame of its filed clip". | no action. The props decide the first frame, and a real Remotion render needs a browser. |
| A guide frame beyond the clip's last frame, a non-Max model, or a chained shot with guide frames. | Refused by the ST-236/ST-237 rules, and out of scope of the feature. | no action. Covered by the feature's own stories. |

Merge blockers: 0. Gaps: 0.

## Verdict
accepted

_Written by the developer from the acceptance tester's report: a hook refused the tester's write outside the primary
checkout; the user approved writing it._
