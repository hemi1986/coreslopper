# Acceptance – ST-100: The release keeps the song apart from the post-credits scene
Date: 2026-11-30 · Tests run: `npx vitest run -t "ST-100"` → 4 passed; `npx vitest run tests/release` → 253 passed; `npm run typecheck` green · Preview: none

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| The song's WAV is song only | tests/release-post-credits.test.ts | Given: 180 s song, 12 s scene built via timing, hash and state. When: `buildRelease`. Then: WAV 180, every video 192 (literals), plus QA checks. The durations come from a probe fake, which is the usual fixture. | pass |
| A scene of 10 seconds or more is the last chapter | same | German upload; asserts the full chapter list ending in `3:00 Post-Credits-Szene` | pass |
| A shorter scene runs in the last song chapter | same | 6 s scene; asserts the list has no 3:00 chapter | pass |
| The Reel counts the scene | same | 175 s + 10 s; the `instagram-post` post is absent | pass |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Traceability | yes | check-scenarios 4/4 | OK |
| Journal entry / catalogs | yes | The chapter label is in the DE/EN label catalog of release-texts.ts. An extra test covers the English label. | OK |
| Board and folder agree | yes | release-facts uses the same `releaseChapters`; test covers it | OK |
| Song-only files (lyrics, SRT, canvas) | yes | extra tests; `--canvas-from` inside the scene is refused | OK |
| Typecheck and release suite | yes | green | OK |
| UX, list speed, personal data | no | CLI change, no UI | n/a |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation: fix now / question |
|---|---|---|
| Explicit chapters in upload.yaml (`data.main.chapters`) and a scene: they are checked against the video duration, with no scene chapter added | No rule says the scene is added to explicit chapters | question |
| Three Shorts over 3 minutes measure the render (rule in the context pack): there is no test of the boundary beyond the Reel | The context pack names the rule; the diff uses `timing.video` throughout | question |
| A scene of exactly 10 s is covered only by the unit test and the Reel test; the boundary just below, 9.99 s, is not | Rule: "at least 10 seconds" | question |

No merge blockers found: the change reads no untrusted input beyond existing project files.

## Verdict
accepted
