---
id: ST-149
title: Core reads the kind profile instead of naming kinds
type: tech-task
ui: false
priority: should
size: null
risk: null
depends_on: [ST-148]
labels: [feature:project-type-profile]
feature: project-type-profile
status: in-progress
---

## Context
Second step of ADR 0067 (proposed). ST-148 added `kindProfile`. This story moves the remaining kind queries in
`packages/core`. Rule: a query that matches one of the six properties reads it; a query that matches none stays and
is recorded under `## Open Points` with `file:line` – no property is invented. No behaviour changes.

## Task
Go through every `kind` query in `packages/core/src` (start from
`grep -rnE "kind (===|!==)|'(music-video|episode|meme)'" packages/core/src`). Expected mapping, to be checked per site:

- tone source: `timing.ts` (stem path of a lip-sync shot), `release-plan.ts` / `calendar.ts` (`music` = a song exists)
- canon: `project.ts` (series folder for the canon)
- release form: `release.ts` (base shape; `short-episode` stays derived from length and format and is an open point), `release-plan.ts`, `calendar.ts`
- stages: `state.ts` (`assertMusicVideo` and post-credits stay)
- subtitle default and length limit: already done in ST-148

Likely open points: `production.ts` (next command per kind), `project.ts` `projectTemplate`, `release.ts` episode-only
branches, `schema.ts` refinements that require `series`/`episode` or meme fields, `ReleaseShapeSchema`.

## Acceptance Criteria
- [x] Every kind query in `packages/core/src` either reads a profile property or is listed under `## Open Points` with `file:line` and the reason
- [x] The characterization tests for release, series and publish pass unedited; no snapshot or fixture changes
- [x] `schema/` unchanged (`npm run schema` produces no diff); `state.json` and `project.yaml` fixtures of the three kinds still load
- [x] `npm test` and `npm run typecheck` are green

## Out of Scope
- `packages/cli` (ST-150)
- Splitting `short-episode` into a profile property

## Open Points
Read a property: `timing.ts` `lipSyncSource` (tone source), `release.ts` `releaseShape` (release form), `calendar.ts` and `release-plan.ts` `music` (tone source `song`), `project.ts` `projectPaths` (canon `series`). Already done in ST-148: `episode.ts` `boundedScript` meme branch, `state.ts` stage lists. The rest matches none of the six properties and stays a named check:

- `packages/core/src/production.ts:74-75` `setupSkill` – next-production command per kind
- `packages/core/src/project.ts:137-138` `projectTemplate` – template folder per kind
- `packages/core/src/project.ts:335` `loadProject` – meme loads no series; the same early return holds for no other kind, but the property `canon` says `own` for a music video too, so it cannot decide it
- `packages/core/src/release.ts:62` `provisionalShapeTodo` and `:77` `postsVerticalVersion` – episode-only derivation from track length and format (`short-episode` stays derived)
- `packages/core/src/release.ts:94-95` `shortsSourceOf` – compares the release shape (incl. `short-episode`), not a kind
- `packages/core/src/release.ts:534` `platformTextProblems` – maps a release shape back to a kind
- `packages/core/src/calendar.ts:217` – meme or short-episode posts one vertical video; meme-specific plan layout
- `packages/core/src/release-plan.ts:66` – compares the release shape (`meme`, `short-episode`)
- `packages/core/src/release-plan.ts:223` – song credit for every kind but an episode: a meme with an artist would differ from `toneSource === 'song'`, so reading it would change behaviour
- `packages/core/src/release-plan.ts:320` – `meme` post layout in `buildReleasePlan`
- `packages/core/src/state.ts:243` – `assertMusicVideo` (post-credits scene, stays by the story)
- `packages/core/src/episode.ts:87` – post-credits scene limits of a music video (ADR 0063)
- `packages/core/src/schema.ts:230` and `:236` – `superRefine` requires meme format limits, and `series`/`episode` for an episode
- `packages/core/src/schema.ts:46`, `:193`, `:256`, `:1787`, `:1796` – the kind enum, its default, the meme literal and the release shape enums

## Open Questions
- none
