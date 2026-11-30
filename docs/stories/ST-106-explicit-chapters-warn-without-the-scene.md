---
id: ST-106
title: Explicit chapters without the post-credits scene get a warning
type: task
ui: false
priority: could
size: null
risk: null
depends_on: [ST-100]
labels: [feature:music-video-outro]
feature: music-video-outro
status: in-progress
---

## Task
Feature `music-video-outro`, follow-up of the ST-100 reviews (`ready` set on the user's behalf, who decided on
2026-11-30: a warning, not an error – explicit chapters stay the agent's and user's choice).

- Chapters derived from sections end with the post-credits scene's chapter when the scene lasts 10 s or more
  (ST-100). Explicit chapters in `review/upload.yaml` (`main.chapters`) are taken as written
  (`packages/cli/src/release.ts`), so a 12-second scene can end up without its chapter, silently.
- When the project has a post-credits scene of 10 s or more and the explicit chapters have none that starts at the
  song's end, release adds a warning that names the missing chapter and its start time. The chapters stay as
  written; the existing chapter checks are unchanged.
- The release skill (`workspace/.claude/skills/video-qa/release.md`) says that explicit chapters of a music video
  with a scene end with the scene's chapter.

## Acceptance Criteria
- [ ] A 180-s song with a 12-s scene and explicit chapters that end with the song: release warns that the scene's
      chapter at 3:00 is missing and writes the chapters as given
- [ ] The same chapters plus one at 3:00: no warning
- [ ] A 6-s scene with explicit chapters that end with the song: no warning
- [ ] `npm test`, `npm run typecheck` and the verify gate are green
