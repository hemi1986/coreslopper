# Acceptance – ST-123: The render plays a terminal recording in each format's own layout
Date: 2026-12-05 · Tests run: `CORESLOPPER_RENDER_TESTS=1 npx vitest run tests/terminal-render.test.ts` → 4 passed, 0 failed; `npx vitest run tests/terminal-playback.test.ts` → 17 passed, 0 failed (both first try) · Preview: none

Base `marathon/2026-12-05-3`, branch `st-123-the-render-plays-a-terminal-recording`. `check-scenarios.ts ST-123`: 4/4 covered. `npm test`, typecheck and verify were not run again (reported green by the caller).

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| A full Terminal shot types commands and shows their output with the recorded time | `tests/terminal-render.test.ts` | Yes. Entries [3, 7], `npm test` at 14:02:20, real still through `renderProject`. The row texts are literals asserted on the playback model; the still is checked against them by row length and by colour of time, prompt, command and tones. Scrollback entries 1 and 2 are rows 0 and 1. | passed |
| Portrait shortens the prompt and wraps long lines | `tests/terminal-render.test.ts` | Yes. 9:16 derivative of the demo project, a 60-character output line. `14:02:20 $ npm test` and the 40 + 20 split are literals; the still is measured at one type size. | passed |
| A camera shot is drawn as a full window in portrait | `tests/terminal-render.test.ts` | Yes. 16:9: no window dot, larger type, cursor line six tenths down. 9:16: byte-equal to the still of a `full` shot. | passed |
| An inset leaves the media below it visible | `tests/terminal-render.test.ts` | Yes. Mixed shot with a footage layer (a blue picture stands in for the speaker) and an inset Terminal layer. Pixel samples show footage right and window left in 16:9, footage above and window below in 9:16. | passed |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Recording reaches the component as props, the browser loads no file | yes | `render.ts` `buildVideoProps` sets `terminalRecordings`; `stagePublicDir` leaves it out; playback test "hands the recording to the component as props" | yes |
| Edited recording makes the render stale | yes | same test: `renderInputsHash` changes | yes |
| Retiming, scrollback, bare cursor, new prompt | yes | `tests/terminal-playback.test.ts` | yes |
| Layout columns and inset geometry | yes | geometry tests (84 / 40 / 64) and the stills | yes |
| Ligatures off (rule of CMD-RenderFormat) | yes | `fontVariantLigatures: 'none'` in `Terminal.tsx`; no test | yes (see remark 2) |
| Render record / journal | yes | no new command; the existing render record is used | yes |
| Untrusted text escaped, nothing personal logged | yes | recording text is rendered as React text; no new logging | yes |
| Package import direction | yes | `remotion` imports runtime values from `@coreslopper/core/browser` only | yes |
| Docs | partly | renderer README updated; workspace docs and storyboard craft are ST-124 | yes |

## Remarks (minor)
| # | Remark | Where |
|---|---|---|
| 1 | A contact sheet still stays "current" after the terminal recording is edited: `stillCurrent` compares the storyboard and the shot's assets only, so the card keeps showing the old session. Add the shot's recording file to that check. The story only requires staleness of the render record, so this violates no rule. (Read from the code, not reproduced.) | `packages/cli/src/contact-sheet-stills.ts` `stillCurrent` |
| 2 | No test fails if `fontVariantLigatures: 'none'` is removed, although "code shows without ligatures" is a rule of CMD-RenderFormat. The window's title text (the recording's `title`) is not asserted either. | `packages/remotion/src/components/Terminal.tsx` |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation: fix now / question |
|---|---|---|
| Burned-in subtitles lie over the terminal. Their bottom edge is at 80 % of a 9:16 frame and 92 % of a 16:9 frame (`subtitleSafeArea`), inside the full window and the lower end of the portrait inset, where the newest lines can be. A shot's `text` overlay can cover it too. (Read from the geometry, not rendered.) | No rule | question |
| Emoji and CJK characters take two columns in the picture but count as one when wrapping (`wrapRow`), so a line holding several can be cut off at the window's right edge. | Partly: "long lines wrap instead of the type shrinking" (Context) names no wide characters | question |
| A style bible whose mono font is not 0.6 em wide per character, or is not loaded, changes how many columns fit. | No rule | question |

## Verdict
**accepted with remarks** – 0 blockers, 0 majors, 2 minors, 3 questions, 0 merge blockers.
