---
id: ST-105
title: A recorded scene without its track file is refused, not rendered silent
type: task
ui: false
priority: should
size: null
risk: null
depends_on: [ST-099]
labels: [feature:music-video-outro]
feature: music-video-outro
status: in-progress
---

## Task
Feature `music-video-outro`, follow-up of the ST-099 reviews (`ready` set on the user's behalf, who decided on
2026-11-30: refuse it).

- `buildVideoProps` (`packages/cli/src/render.ts`) tolerates a missing post-credits track file like a missing song
  unless audio is required. The stage runner passes no `--require-audio`, so a deleted `post-credits.wav` yields a
  master that runs until the scene ends with a silent scene, and the stage records it as done. A silent scene is
  never wanted.
- While the project records a post-credits scene and its track (`timing.post-credits.json`) is built, a missing
  track audio file is refused with a `ValidationError` that names the file and `post-credits-track`, whether audio
  is required or not. A missing song keeps today's behaviour.
- The doc comment of the function says the same.

## Acceptance Criteria
- [ ] A music video with a recorded, built scene whose `post-credits.wav` was deleted: `render` without
      `--require-audio` is refused with a message naming the file and `post-credits-track`, and writes no render
- [ ] The same project with its track file renders the scene's sound as before
- [ ] A music video without a scene and without its song file renders as before
- [ ] `npm test`, `npm run typecheck` and the verify gate are green
