---
status: accepted
date: 2026-12-06
---

# Shorts open on hook lines, a blind judge lets them through, and the user's numbers feed the next storyboard

## Status

Accepted — 2026-12-06 (the user accepted it; feature `short-hooks`, grilled with the user). Amends [ADR 0019](0019-release-package.md) (Shorts on section boundaries, 30–50 s, a 0.15 s fade-in) and [ADR 0044](0044-render-records-and-composed-images.md) (a window on a section boundary; a Short records its render). ADR 0018 states no rule for Shorts and stays as it is.

## Context

A measured Short of a released music video had 748 views; 61.1 % of its viewers swiped it away, and its hook came at second 16 of 32 (the user, 2026-12-06). It opened on the setup, as the section-boundary rule of HS-149 and the 30–50 s target asked. The pipeline checked a Short's file, never its first seconds, and nothing measured after a post reached the next production. Evidence: `docs/research/shorts-retention-analytics.md`; decisions: HS-272 to HS-279 in `docs/domain/events.yaml`.

## Decision

1. **Shorts open on hook lines chosen at storyboard time.** The storyboard marks at least three Short openers on three different lines; each starts exactly on a hook line with a hard cut and shows the line from its first frame. `short` starts on a line or word anchor and ends on a downbeat; a cut that does not warns. Every Short fades in for 0.02 s. The target is 10–20 s, a default in `config/defaults.yaml` (`shorts.target_seconds`); 60 s stays the fixed limit, and a Short over the target names its reason in the upload data. This replaces the section-boundary rule of HS-149 and the 30–50 s target.
2. **A separate blind opening judge decides STAY or SWIPE.** `short-opening` hands the frames at 0, 0.5, 1 and 2 s and their near-black share to the opening judge, which knows nothing of the project; doubt is SWIPE. The verdict lives in the Short record and holds for that cut only. A Short judged SWIPE is never released: the agent cuts again at most twice, then drops the Short and writes `shorts_note`, and the release goes on with fewer Shorts as a warning.
3. **Thresholds are advice, not gates, until measurements exist.** The subject at about 60 % of the frame height, the near-black share and the bottom 15 % are reported and judged; none fails a Short by itself. No official safe zone exists for the Shorts player (F14); the bottom 15 % is our own margin.
4. **A Short stays a cut of the 9:16 render.** An unreadable opener is fixed in the storyboard. A Short variant is a further Short on the same hook line that differs only by its start point – a line earlier or a word later – posted in a later slot.
5. **A loop cut is a choice per Short.** `short --loop` lasts a whole number of bars from its start and has no fade-out; without it a Short ends on a downbeat and fades out.
6. **The user enters the numbers; the learnings are generated.** On the release board the user enters a posted Short's numbers for YouTube, TikTok and Instagram at 48 h and 7 d; two measure events per Short remind them. They are kept in `review/short-measurements.json`, and every save writes `learnings/shorts.md`, which the storyboard stage and the Short pick read. An API pull of YouTube's 7-day numbers (`short-numbers pull`, scope `yt-analytics.readonly`) is a later, optional command that fills only empty fields.
7. **No backfill.** A release that has started – a done mark or a live URL – keeps its Shorts, and the Short opening and hook checks are N/A for it. A storyboard whose stage is done only warns about missing openers.

## Considered Options

- **The art director judges the opening as another axis.** One agent fewer, but the art director reads brief and treatment and cannot see the frames as a stranger in a feed does (HS-273).
- **A SWIPE stops the pipeline.** It keeps a weak Short out, but holds back the main video and every other post for one excerpt; fewer Shorts with a note cost less (HS-274).
- **Hard thresholds for subject height and near-black share.** Cheap to check, but no measurement backs any number yet, and no official safe zone exists (F14) (HS-275).
- **Re-render the opener at a tighter crop.** A readable first frame every time, but a second render path per Short and a Short that no longer matches the video; the storyboard is where an opener is fixed (HS-277).
- **Loop cuts by default.** No primary source says loops are rewarded or play seamlessly (F9, F10) (HS-276).
- **Pull every number by API.** YouTube's viewed-versus-swiped figure is in no API (F2), and the Analytics API is day-granular and 48–72 h late (F6), so the 48 h point and the decisive figure need the user anyway (HS-278).

## Consequences

- `short` writes a Short record (`<name>.short.json`) with the hash of the 9:16 render it was cut from; this half answers G-139, while `release` still does not cut again. The hook-line rule replaces G-142.
- Until the release has started, `qa` fails a Short without a STAY verdict or without a hook.
- `publish-auth youtube` asks for `yt-analytics.readonly` once the pull exists; older tokens keep posting (HS-279).
