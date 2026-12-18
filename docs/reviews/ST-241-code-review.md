# Code review – ST-241: Guide frames and a continued clip go from the storyboard to the render
Base: origin/main (2c6bed40) · Commits: 1 · Date: 2026-12-18

Scope of the diff: one new test file `tests/h3-max-feature-check.test.ts` (three tests, titles exactly as the story's
scenarios), the story's status, the backlog line and the metrics. No product code changed. The three tests pass
(`npx vitest run tests/h3-max-feature-check.test.ts`, 3 of 3). `check-language.ts` raises no warning for the new file.
The sandbox is built the way the ST-230 feature check builds it (`localMotionWorkspace` plus the shipped
`comfyui/workflows`), and the provider is answered by a stand-in behind `fetch`, as the story asks.

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| 1 | minor · fix now | Test quality | tests/h3-max-feature-check.test.ts:229-233 | The scenario's "Then … at the frames 48 and 96" is asserted through `guideChain`, which turns the graph's `cs:guide_at_<n>` second into a frame with its own `Math.round(value * 24)`. That copies the vendored Math Expression node (`round(a * 24)`) and never reads it. So the assertion really checks "seconds 2 and 4 were written". If the workflow's expression or frame rate changed, the frames ComfyUI uses would change and the test would still be green. | tdd: tautological assertion (the expected value is computed the way the graph computes it); CMD-RunGenerationBatch rule "each guide frame the guide at its second times 24, rounded" | In `guideChain`, also assert that the math node's `expression` is `'round(a * 24)'`, or evaluate that expression instead of hard-coding it. One line. |
| 2 | minor | Test quality | tests/h3-max-feature-check.test.ts:279-297 | `render16x9` draws `MediaLayer` with props the test picks itself (asset, clipIn, style, size, description). It rebuilds what `ShotRenderer` passes (`packages/remotion/src/components/ShotRenderer.tsx:162-172`) and leaves out `focus` and `hold`. If `ShotRenderer` ever passes a trim or a hold for a chained shot, "the render shows shot-005 from the first frame of its filed clip" would not catch it. The ST-230 feature check does the same, so this follows precedent. | tdd: verifying past the seam; Duplicated Code (the test's copy of ShotRenderer's wiring) | Later: render `ShotRenderer` for the shot (or the composition) through the same `remotion` mock and read the `OffthreadVideo` props. |
| 3 | minor | Test quality | tests/h3-max-feature-check.test.ts:378-379 | The two passes are found by the vendored graph's node ids (`94:92:66`/`94:92:53`, `94:311:66`/`94:311:53`). The adapter finds its nodes by `cs:` tags. A re-export of the Max workflow with new ids breaks the test while the behaviour stays the same. | tdd: implementation-coupled (internal ids of a third-party file) | Find the passes from the tagged `cs_mode` switch's consumers, or from the `MiniMaxH3AddGuide` nodes that the `cs_guide_0` loader feeds. |
| 4 | minor | Code smells | tests/h3-max-feature-check.test.ts:300-334 | The test brings its own `FakeElement`, although `tests/helpers/fake-dom.ts` provides the shared fake DOM for the board's page modules (the seam catalog's board page view). The ST-230 check has a third copy. | Duplicated Code | Use `tests/helpers/fake-dom.ts` and drop the local class. |
| 5 | minor | Test quality | tests/h3-max-feature-check.test.ts:130 | The module-level temp folder `cs-st241-media-` (where the stand-in writes its clips and PNGs) is never removed. Every run leaves one behind in the OS temp directory. | hygiene | Remove it in an `afterAll`. |

ready to merge
Most important: #1 – the frames 48 and 96 come from the test's own copy of the graph's `round(a * 24)`, so the
scenario's frame check only proves the seconds that were written.

## Triage (developer)
- #1, #4, #5: fixed in 404d2e92 (the chain asserts the math node's `round(a * 24)`, the test uses
  `tests/helpers/fake-dom.ts`, `afterAll` removes the media folder).
- #2: kept – follows the ST-230 feature check; the layer props decide the first frame.
- #3: kept – the ids change only with a re-export of the vendored Max graph, which its own tests catch.
- This file was written by the developer from the reviewer's report: a hook refused the reviewer's write outside the
  primary checkout; the user approved writing it.
