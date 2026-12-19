# Code review – ST-258: A storyboard shot can be a world shot
Base: marathon/2026-12-19-2 · Commits: 2 · Date: 2026-12-19

Checked: `validateWorldShot` against the AGG-Storyboard invariant and the CMD-ValidateStoryboard rule (one set with a
set world; no character, state, prop, lip-sync, prompts, asset, layers, camera shot, blockout, guide frames,
chaining, clip in-point; at least 2 frames; every broken rule with the shot id). Its place in `resolveStoryboard`
(after `validateSets`/`validateContinuity`/`validateSource`, before `validateCameraShot`/`validateBlockout`/
`validateGuideFrames`/`validateClipIn`) makes the world-shot messages win over the generic ones, which the scenario
texts need. `ValidationError` details reach the CLI and the hook (`utils.ts:9`). `world` on a set is
`z.string().min(1)`, so an empty `world` cannot pass as a set world. `LayerSchema.type` is unchanged, so a mixed shot
has no `world` layer (HS-308). The regenerated `schema/` matches `npm run schema` byte for byte (generated into a
scratch folder and diffed). Remotion falls back to its media placeholder for the new source (ST-264 builds the
playback), `isAiShot`, `getsStill` and the board's shot detail treat it as no AI shot. The story's 10 tests pass; the
four scenario tests assert the exact refusal lists.

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| 1 | minor · fix now | Test quality | tests/storyboard-world-shot.test.ts:177-179 | The queue test passes without the new `source === 'world'` branch in `buildShotItems`: the fixture world shot has no prompts, so the old code already skips it with `no prompts.keyframe` / `no prompts.video`, and the assertion checks only `{ shot: 'shot-003' }`. The new code in `queue.ts:480-484` is not exercised – it only matters for an unvalidated world shot that carries prompts (the queue reads the raw storyboard, G-72). | tdd: a test that does not check what it claims | Give the fixture shot `prompts: { keyframe: 'k', video: 'v' }` (build the project from the raw object, not through validation) and assert the reason, e.g. `toMatchObject({ shot: 'shot-003', reason: expect.stringContaining('world shot') })`. |
| 2 | minor | Domain rules / message | packages/core/src/timing.ts:707-711 | `refs.sets: ['hangar', 'hangar']` is refused with "names 2 (hangar)": the count uses the raw length and the list the de-duplicated names, so the message contradicts itself. Refusing is defensible (the shot names the set twice), only the wording is off. | Mysterious message; invariant "names exactly one set" | Either count the distinct sets (and accept a doubled id as one set), or list the ids without de-duplication. |
| 3 | minor | Design / scope | packages/cli/src/contact-sheet.ts:42 | A world shot gets the same colour as footage (`palette.accent`, same fallback `#f9f002`), so the two sources look alike on the contact sheet. ST-269 owns how the contact sheet shows world shots. | Duplicated Code (one branch repeating another); scope of ST-269 | Leave for ST-269, or merge the condition into the footage line so the sameness is explicit. |
| 4 | minor | Domain rules (later story) | packages/core/src/timing.ts:1197-1208 | An AI clip may chain from a world shot: the chaining check accepts any earlier shot. Its queue item then waits on `clip:shot-NNN`, which no queue run produces (Meridian files the clip, ST-260). The same holds today for chaining from a motion shot, so it is not new; the story's rule list does not cover it. | AGG-Storyboard invariant "A chained shot chains from an existing shot"; ADR 0075 decision 3 | Decide in ST-260 whether a chain from a world shot is refused or reads the world render's clip. |

Verdict: ready to merge
Most important: #1 – the queue test does not exercise the new world-shot skip in `buildShotItems`; one prompt in the fixture and one assertion on the reason close it.
