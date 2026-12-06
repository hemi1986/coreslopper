---
id: ST-150
title: The CLI reads the kind profile instead of naming kinds
type: tech-task
ui: false
priority: should
size: null
risk: null
depends_on: [ST-149]
labels: [feature:project-type-profile]
feature: project-type-profile
status: in-progress
---

## Context
Third step of ADR 0067 (proposed). Same rule as ST-149 for `packages/cli/src`: a property is read, a query that
fits none stays and is listed. Command output stays byte-identical; the existing characterization and kind tests
(`episode`, `meme-kind`, `release-*`, `series-*`, `board-*`) are the proof.

## Task
Go through every kind query in `packages/cli/src` (about forty sites; start from
`grep -rnE "kind (===|!==)|'(music-video|episode|meme)'" packages/cli/src`). Expected mapping, to be checked per site:

- tone source: `validate.ts` (episode-track vs audio-analysis), `media.ts`, `script-canon.ts` (song sections and lines), `release.ts`, `release-facts.ts`, `release-qa.ts`, `release-texts.ts` (audio and streaming steps, `spotify.md`, song credit)
- canon: `takes.ts`, `series.ts`, `publish.ts`, `validate-file.ts`, `script-canon.ts`, `library-entry.ts`
- subtitle default: `render.ts`, `subtitles.ts`
- length limit: `episode-track.ts`
- release form: `release-qa.ts`, `release-texts.ts`, `release-board-data.ts`, `release-calendar.ts`, `release-autopilot.ts`

Likely open points: `new-project.ts`, `board-wizard.ts` and the `--kind` option in `index.ts` (creation flows),
episode-only checks in `qa.ts`, the post-credits branches in `render.ts`, `takes.ts` and `post-credits.ts`, the
meme-only README steps in `release-texts.ts`, and `oneVideo` (meme or short-episode).

After the last site, add one row to `docs/domain/gap-register.md` that points at the three stories' `## Open Points`
as the list of what a new kind still has to touch.

## Acceptance Criteria
- [ ] Every kind query in `packages/cli/src` either reads a profile property or is listed under `## Open Points` with `file:line` and the reason
- [ ] Existing tests pass with no expectation edited; no fixture or snapshot changes
- [ ] A scripted run of the demo projects of all three kinds (`validate`, `status`, `release` on the mock provider) prints the same as on `main` (diff recorded in the story)
- [ ] `docs/domain/gap-register.md` has one row pointing at the open points of ST-148 to ST-150
- [ ] `npm test` and `npm run typecheck` are green

## Out of Scope
- Creation flows (`new`, wizard) – open points
- A fourth kind

## Open Points
- none yet

## Open Questions
- none
