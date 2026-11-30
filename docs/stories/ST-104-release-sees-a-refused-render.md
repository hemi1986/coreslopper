---
id: ST-104
title: A render the inputs no longer allow is not a current master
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
Feature `music-video-outro`, follow-up of the ST-099 and ST-100 reviews (`ready` set on the user's behalf, who
approved the recommendations on 2026-11-30).

- Release's `inputsHash` (`packages/cli/src/release.ts`, `defaultDeps`) swallows every error of `buildVideoProps` and
  returns `undefined`; the format with a recorded render hash then counts as current. Since ST-099 the render refuses
  a music video whose recorded post-credits scene has no current track (`ValidationError` naming
  `post-credits-track`), so release places the old master with the old scene and writes no TODO. A `ValidationError`
  from the render's inputs makes the format not current: with `render: false` it is a TODO that quotes the refusal,
  otherwise release renders and the render's own refusal stops it, as for any invalid project. Other errors keep
  today's behaviour.
- Release's stale reason (`storyboard, timing, assets, or song changed`) names the post-credits scene too.
- `--canvas-from` inside the scene is refused correctly, but the message (`outside 0..180.000s`) does not say why:
  name that the canvas is cut from the song only, which ends at the song's end, and the scene follows.
- `docs/domain/events.yaml` still says for AGG-Render that the song is the only sound apart from the shots' sound
  cues; since ADR 0063 the post-credits track follows the song. Reword the invariant and its evidence;
  `.claude/rules/render.md` is already current (ST-101).

## Acceptance Criteria
- [ ] A music video with a recorded master whose post-credits scene changed after the track was built: release with
      `render: false` writes a TODO that quotes the render's refusal and does not place the old master as current
- [ ] A music video whose inputs are unchanged keeps its master current (no TODO, no render)
- [ ] `--canvas-from` at a time inside the scene is refused with a message that names the song-only canvas
- [ ] The AGG-Render invariant in `docs/domain/events.yaml` names the post-credits track after the song
- [ ] `npm test`, `npm run typecheck` and the verify gate are green
