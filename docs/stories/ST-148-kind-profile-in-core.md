---
id: ST-148
title: Kind profile in core, read by the existing kind helpers
type: tech-task
ui: false
priority: should
size: null
risk: null
depends_on: []
labels: [feature:project-type-profile]
feature: project-type-profile
status: in-progress
---

## Context
Vision goal: "a new project kind is a profile entry and its stages, not a branch of `if kind ===`"
(`docs/product/vision.md`). ADR 0067 (proposed) decides the shape; `CONTEXT.md` defines **Kind Profile**. This story
is the groundwork; ST-149 and ST-150 move the remaining readers. No new kind, no new behaviour: `state.json` and
`project.yaml` keep their shape (a missing `kind` is `music-video`), and every command prints what it printed.

## Task
Add `packages/core/src/kind-profile.ts` with one `KindProfile` per `ProjectKind` and `kindProfile(kind)` (an
undefined kind gives the `music-video` profile, as `state.kind ?? 'music-video'` does today). Six properties:

- `stages`: the kind's base stage list (today `MUSIC_VIDEO_STAGES`, `EPISODE_STAGES`, `MEME_STAGES`).
- `toneSource`: `song` or `script` (music video: song; episode and meme: script).
- `canon`: `own`, `series` or `none` (music video and meme: own; episode: series).
- `subtitleDefault`: `off`, `en` or `spoken` (music video off, episode `en`, meme `spoken`).
- `maxSeconds`: the length limit or none (meme `MEME_MAX_SECONDS`; music video and episode none).
- `releaseForm`: the base release shape (`music-video`, `episode`, `meme`).

These existing helpers become thin readers of the profile and keep their signature: `stagesFor`,
`isScriptedKind`, `projectAudioPath`, `subtitleLanguage`, and the kind's length limit used by `boundedScript`.
`ProjectKindSchema` stays the enum; a test fails when a kind has no profile.

Left alone and listed as open points (no seventh property): the post-credits scene (stages, 30 s limit,
`assertMusicVideo`), `projectTemplate`, the next-production command in `production.ts`, the `--kind` choices.

## Acceptance Criteria
- [x] `kindProfile` returns all six properties for each of the three kinds, with a test per kind that its values equal what the old helpers returned (stage ids, audio path, subtitle default, limit)
- [x] A test fails when a member of `ProjectKindSchema.options` has no profile
- [x] `stagesFor`, `isScriptedKind`, `projectAudioPath`, `subtitleLanguage` and `boundedScript` read the profile; none of them names a kind any more, except the post-credits branch of `stagesFor`/`boundedScript`, which stays and is listed
- [x] A state without `kind` still resolves to the music-video profile (test); no change to `schema/` (`npm run schema` produces no diff)
- [x] `## Open Points` below lists every remaining kind query in the helpers touched, with `file:line` and why it fits no property
- [x] `npm test` and `npm run typecheck` are green with no existing test edited, except a test that pinned a helper's file location

## Out of Scope
- Other readers of `config.kind` (ST-149, ST-150)
- A fourth kind

## Open Points
- `packages/core/src/state.ts:247` (`stagesFor`): the post-credits stages are an optional feature of the music video, not one of the six properties.
- `packages/core/src/state.ts:253` (`hasPostCreditsScene`): `(state.kind ?? 'music-video') === 'music-video'`, the same optional feature.
- `packages/core/src/episode.ts:87` (`boundedScript`): the post-credits scene (30 s limit, no subtitles) is the music video's optional feature.
- `packages/core/src/episode.ts:85` (`boundedScript`): the `what: 'a meme'` label in the message names the kind; a message word, not a property.
- `packages/core/src/project.ts:137-138` (`projectTemplate`): the template folder is left alone by the story.

## Open Questions
- none
