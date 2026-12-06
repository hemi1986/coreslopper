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
- [ ] Every kind query in `packages/core/src` either reads a profile property or is listed under `## Open Points` with `file:line` and the reason
- [ ] The characterization tests for release, series and publish pass unedited; no snapshot or fixture changes
- [ ] `schema/` unchanged (`npm run schema` produces no diff); `state.json` and `project.yaml` fixtures of the three kinds still load
- [ ] `npm test` and `npm run typecheck` are green

## Out of Scope
- `packages/cli` (ST-150)
- Splitting `short-episode` into a profile property

## Open Points
- none yet

## Open Questions
- none
