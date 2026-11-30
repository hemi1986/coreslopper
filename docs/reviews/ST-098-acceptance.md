# Acceptance – ST-098: The post-credits track follows the song, as loud as the song
Date: 2026-11-30 · Tests run: `npx vitest run tests/post-credits-track.test.ts` → 5 passed, 0 failed; `tests/episode-track.test.ts` + 1 more file (refactored mix path) → 18 passed; `npm run typecheck` green · Preview: none

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| The scene's track follows the song | tests/post-credits-track.test.ts | Given: real 180 s song.wav plus timing.json, scene with current takes. When: `postCreditsTrack`. Then: section `after` starts at 180, effective duration and last section end are 180 + track length (5 s), song timing.json byte-identical. All asserted. | OK |
| The track is as loud as the song | same | Song measured at -9 LUFS (ffmpeg), track within 1 LU, true peak below `render.true_peak_dbtp` from defaults. All asserted. | OK |
| A track over 30 seconds stops the pipeline | same | 20 s pause plus a 14 s take = 34 s; ValidationError message matches "34.000 s ... at most 30 s"; no wav, no stems folder, no timing file. | OK |
| A speaking character gets a stem for lip-sync | same | Stem of "mila" exists, length equals the track's, placed at 2–5 s, audible; no stem for the sfx line. | OK |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Traceability | yes | check-scenarios: 4/4 covered | OK |
| Journal entry per command | yes | Stage CLI command writes the artifacts and timing like episode-track; no extra domain journal gap found | OK |
| Texts from message catalogs | no | CLI error text only, like episode-track | n/a |
| No personal data in logs | yes | Logs hold only paths, durations and LUFS | OK |
| Existing behaviour kept | yes | episode-track tests green after the mix refactor | OK |
| Usable size / lists | no | no UI | n/a |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation: fix now / question |
|---|---|---|
| Scene made only of pauses (silent track): the track's LUFS is not finite | Invariant "levelled to the song's loudness" cannot hold; no rule names it. The song-silent case is handled by an error | question |
| Scene without a song timing / not a music video | Handled: ValidationError (assertMusicVideo, missing timing) | none |
| A speaker who left the scene | Handled: the stems folder is cleared before each build | none |
| A user override moving a scene line | Handled: the override is applied before the mix | none |
| Track exactly 30 s | Boundary allowed (> 30 refused) | none |

Merge blockers: 0.

## Verdict
accepted
