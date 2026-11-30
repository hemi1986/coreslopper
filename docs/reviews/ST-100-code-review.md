# Code review – ST-100: The release keeps the song apart from the post-credits scene
Base: marathon/2026-11-30-2 · Commits: 3 · Date: 2026-11-30

Scope: `packages/core/src/timing.ts` (`songTiming`), `packages/core/src/release.ts` (`chaptersFromSections` with the
scene, `releaseTimings`, `releaseChapters`), `packages/cli/src/release.ts`, `release-facts.ts`, `release-texts.ts`,
`tests/release-post-credits.test.ts`. Tests green (59 in the release files), `check-language.ts` OK.

Bug-focused pass, no defect found:
- Song-only vs. video timing: the SRT (music video), LRC, `lyrics.lrc` length, the canvas window, `--canvas-from` and
  the "no timing" TODO read `timings.song`; the video placement, the release form, the chapter check of explicit
  chapters, the Reel (`durationSeconds`) and the calendar read the video's timing. The WAV is placed from the song's
  audio and never from the timing.
- Scene chapter: `start = song duration`, added after the song's tail merge, so a short song tail still joins the
  chapter before it and the scene chapter is at least 10 s by construction; the count of three includes it.
- Short scene: the last song section's end becomes `max(end, song duration) + scene seconds` on a copy (the timing is
  not mutated), so the merge rule sees the length the chapter really has on YouTube.
- `--canvas-from` inside the scene: `resolveAnchor` against the song's timing throws a `ValidationError` (a time past
  the song, or a scene section id as "unknown"); `canvasWindow` clamps to the song's duration minus the span, so an
  automatic window never reaches the scene.
- Song-only releases: without `postCreditsTiming` (also with an id clash) `releaseTimings` returns `song: video` and
  `chaptersFromSections` runs its old path; the release folder's and the board's chapters come from the same call.

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| 1 | question | Domain rule | packages/cli/src/release.ts:641-645 | Explicit chapters in `review/upload.yaml` (`main.chapters`) skip the new rule: `chapterProblems` checks them against the video's length only, so a music video with a 12-s scene and explicit chapters gets no scene chapter and no warning. That explicit chapters win is the schema's design ("without them they come from the timing's sections"). | CMD-BuildReleasePackage rule "the scene of 10 seconds or more is the last YouTube chapter"; ADR 0063 Consequences | Decide: leave explicit chapters as the agent's choice; or warn when a scene of 10 s or more has no chapter starting at the song's end; or make it a chapter problem (an error). |
| 2 | question | Domain rule / scope | packages/cli/src/release.ts:516-519 | The music video's subtitle file `video/<slug>.<lang>.srt` is the main video's caption track (192 s), but it now holds the song's lines only, so the scene's spoken lines (ADR 0063: "possibly speech") get no captions on YouTube. Consistent with "the lyrics are song only" if the SRT counts as lyrics; not if it counts as the video's subtitles. | ADR 0063; glossary "Post-Credits Scene" (never in "the lyrics") | Decide whether the video's SRT is lyrics (keep as is) or the video's subtitles (append the scene's lines after the lyrics, offset by the song's end). |
| 3 | minor | Test quality | tests/release-post-credits.test.ts:126-131 | "The Reel counts the scene" already passed on the base: the effective timing has included the scene since ST-099 and the plan reads its duration. The test also has no contrast case, so it would pass vacuously if the post id `instagram-post` were renamed or the plan dropped the Reel for another reason. | tdd skill: a test must be able to disagree with the code | Add the contrast in the same test: the same 175-s song without a scene (or a 5-s scene) has the post `instagram-post`. |
| 4 | minor | Test quality | tests/release-post-credits.test.ts:99 | `wav.spec.duration` is 180 because the fixture's `wavProbe(..., 180)` says so – the assertion echoes the test's own input. The scenario's Then is carried by `wav.source === 'audio/song.wav'` and the QA row, which is fine; the duration line adds no evidence. | tdd skill: tautological assertion | Keep the source assertion as the real check; drop the duration line or let the fake probe answer per path (song WAV 180, any other audio 192) so a WAV from the wrong source would fail. |
| 5 | minor | Design | packages/core/src/release.ts:225 | `chaptersFromSections(timing, postCredits)` now carries a precondition the type does not show: with `postCredits` the timing must be the song's part (`songTiming`); passed the effective timing it would emit the scene's own sections as chapters and the scene chapter again. `releaseChapters` is the deep interface; the exported two-argument form leaks the knowledge. | codebase-design: leaking module, interface includes preconditions | Make `releaseChapters(timings, title)` the one interface for the scene and keep `chaptersFromSections` song-only (or take `ReleaseTimings` directly). |
| 6 | minor | Code smell | packages/cli/src/release.ts:821 | The story gives the video's timing a named home (`releaseTimings(project).video`), but `deriveReleaseMedia` in the same file still reads `project.effectiveTiming ?? project.timing` for the teaser, as do `release-qa.ts:109,291`, `release-calendar.ts:157`, `status.ts:36`, `qa.ts:478` and `publish.ts:505`. The next rule that splits song and video timing has to find each. | Duplicated Code / Shotgun Surgery | At least in `release.ts`, pass `timings.video` into `deriveReleaseMedia` instead of reading the project again; the other call sites can follow when they are next touched. |
| 7 | minor | UX of an error | packages/cli/src/release.ts:845-850 | `--canvas-from 185` on a 192-s video fails with "… resolved to 185.000s, outside 0..180.000s", and a scene section id fails as an unknown section. Correct and clean (a `ValidationError`, no crash), but it does not say why 185 s of a 192-s video is "outside". | ADR 0063 (canvas song only) | Name the reason in the message, e.g. "the canvas is cut from the song, which ends at 180.000 s; the post-credits scene follows". |

Verdict: ready to merge
Most important finding: #1 – explicit chapters in `upload.yaml` bypass the scene-chapter rule without a warning; a decision, not a defect of this diff.
