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
- [x] Every kind query in `packages/cli/src` either reads a profile property or is listed under `## Open Points` with `file:line` and the reason
- [x] Existing tests pass with no expectation edited; no fixture or snapshot changes
- [x] A scripted run of the demo projects of all three kinds (`validate`, `status`, `release` on the mock provider) prints the same as on `main` (diff recorded in the story)
- [x] `docs/domain/gap-register.md` has one row pointing at the open points of ST-148 to ST-150
- [x] `npm test` and `npm run typecheck` are green

## Out of Scope
- Creation flows (`new`, wizard) – open points
- A fourth kind

## Scripted run
`validate`, `status` and `release` (mock provider) on `projects/demo` (music video) and `projects/demo-episode` (episode), before and after the change, on the same project state: the output is identical (`diff` empty, 57 lines). The repository has no meme demo; the meme kind is covered by `tests/meme-kind.test.ts` and the release and series tests, which pass unedited.

## Open Points
Read a property (`kindProfile(kind)`): tone source in `validate.ts` (`isScriptedKind` picks `episode-track` or `audio-analysis`), `script-canon.ts` (`songSections`/`songLines` for `song`), `release.ts`, `release-facts.ts`, `release-qa.ts`, `release-texts.ts` (`music`, audio and streaming steps, `spotify.md`, README steps); canon in `script-canon.ts` (`own`: library sounds and bibles), `validate.ts` (series canon path), `validate-file.ts` (series must exist), `takes.ts`, `series.ts`, `library-entry.ts`; subtitle default in `subtitles.ts` (`en`), `render.ts` (`spoken` burns in), `release.ts` (`en`: the episode's SRT); length limit in `episode-track.ts`; release form (`meme`, `episode`) in `release.ts`, `release-qa.ts`, `release-texts.ts` (also the song credit), `release-board-data.ts`, `release-calendar.ts`, `release-autopilot.ts`, `publish.ts`. The rest matches none of the six properties and stays a named check:

- `packages/cli/src/index.ts:602`, `:635`, `:650`, `:653`, `:656` – the `--kind` choices and the creation flags that only one kind takes
- `packages/cli/src/new-project.ts:106`, `:111`, `:116`, `:201`, `:203`, `:232` – creation flow: the default kind, the series loader of an episode, the meme template and pitch, the title per kind
- `packages/cli/src/board-wizard.ts:379`, `:404`, `:407`, `:467`, `:544` – the wizard's per-kind flows and the setup-done rule of each kind
- `packages/cli/src/post-credits.ts:117`, `render.ts:181` and `:218`, `takes.ts:33`, `validate-file.ts:211` – the post-credits scene, an optional feature of the music video (ADR 0063)
- `packages/cli/src/script-canon.ts:94` – only a meme's script has `cue` sound lines
- `packages/cli/src/validate.ts:91` (`validateEpisode`), `:98` and `:102` – the episode-only checks and the meme-only script check; `validate-file.ts:216` – an episode's bibles must be in the series canon (a meme's script is checked by `scriptCanon`)
- `packages/cli/src/validate.ts:34` – state.json and project.yaml must name the same kind (a comparison, not a branch)
- `packages/cli/src/qa.ts:185` and `:464` – episode-only QA checks (`episodeChecks`, the vertical rule on the release shape)
- `packages/cli/src/media.ts:100` – wording of the error per kind
- `packages/cli/src/episode-track.ts:353-356` – the check reads the profile's length limit, but its error text still says "meme" (output stays identical)
- Scripted run of acceptance criterion 3 covers the music-video and episode demos only; the repository has no meme demo, the code review's per-site table is the evidence for meme (accepted by the orchestrator)
- `packages/cli/src/release-texts.ts:745` and `:752`, `release-board-data.ts:386`, `library-entry.ts:53` and `:658` – compare the release shape (incl. `short-episode`) or the library target, not a kind
- `packages/cli/src/board/production.js:102`, `:150`, `:151`, `board/wizard.js:169`, `:467`-`:470`, `board/projects.js:42`, `:117`-`:118`, `board/*.js` – browser code that cannot import `packages/core`; it names the board's list kinds (`video`, `episode`, `meme`, `series`)

## Open Questions
- none
