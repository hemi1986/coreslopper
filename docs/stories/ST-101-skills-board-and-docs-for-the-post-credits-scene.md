---
id: ST-101
title: Skills, board and docs for the post-credits scene
type: task
ui: true
priority: should
size: null
risk: null
depends_on: [ST-097, ST-098, ST-099, ST-100]
labels: [feature:music-video-outro]
feature: music-video-outro
status: in-progress
---

## Task
Feature `music-video-outro`, ADR 0063. Everything around the four domain stories that a person or an
agent meets.

- **Skills**: `video-treatment`/`new-video` ask for an optional post-credits scene (a section "Post-credits scene"
  in the treatment) and write `script.yaml` with the user, using the sound library like `new-meme`; the agent
  changes or removes it in the chat when the user asks. `style-character` gives every speaker of the scene a
  reference voice. `storyboard` anchors the scene's shots to its sections and lines, lip-sync allowed. `video-qa`
  picks Shorts and the canvas inside the song only.
- **Short**: `short` refuses a window that reaches into the scene.
- **Board**: the project card in Production shows "Post-Credits-Szene · 12 s" / "Post-Credits Scene · 12 s"; the
  contact sheet groups the scene's shots under a heading "Post-Credits-Szene" and takes shot notes as usual. No
  wizard field, no new screen.
- **Docs**: glossary entries that say "the song is the only sound" or "the duration of the song" (Render, Coverage,
  Script, Voice Track, Take Registry, Episode Track) name the scene; `workspace/AGENTS.md` and `docs/pipeline.md`
  list the two stages of a music video with a scene.

## Acceptance Criteria
- [ ] A treatment with a post-credits scene ends with a `script.yaml` the hook accepts
- [ ] `short` refuses a window that ends after the song, naming the song's end
- [ ] The project card shows the scene's length; a music video without one shows nothing
- [ ] The contact sheet shows the scene's shots under "Post-Credits-Szene"
- [ ] The glossary, `workspace/AGENTS.md` and `docs/pipeline.md` describe the scene
- [ ] typecheck and vitest green

## Out of Scope
- A wizard field for the scene
- Text credits

## Open Questions
- none
