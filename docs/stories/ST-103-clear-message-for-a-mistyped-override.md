---
id: ST-103
title: A mistyped timing override is named, not reported as a gap
type: task
ui: false
priority: could
size: null
risk: null
depends_on: [ST-098]
labels: [feature:music-video-outro]
feature: music-video-outro
status: in-progress
---

## Task
Feature `music-video-outro`, follow-up of ST-098's code review round 3 (minors 1–3; `ready` set on the user's
behalf, who delegated such follow-ups on 2026-11-30).

- Since ST-098 a music video drops an override whose id the timing does not hold before the merge. When the dropped
  one was half of a section pair, the user gets an unrelated gap error ("sections verse-1 and chorus have a gap or
  overlap of 10.000s") instead of `Unknown section "chrous"`, as on `main` before ST-098. Name the unknown id first.
- The message about an unknown override mentions the post-credits scene only when the project has one.
- Rename `withoutSceneOverrides`: it sorts every override, not only the scene's.
- A silent post-credits track logs `true peak NaN dBTP`; log that the track is silent instead.

## Acceptance Criteria
- [ ] `verse-1 0–80` plus a mistyped `chrous 80–180` in a music video without a scene: `validate` reports the unknown
      section `chrous` by name, and no gap error
- [ ] The same in a music video with a post-credits scene names `chrous` and says it is neither the song's nor the
      scene's
- [ ] Building a post-credits scene of pauses only logs no `NaN`
