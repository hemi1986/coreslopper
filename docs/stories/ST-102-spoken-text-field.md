---
id: ST-102
title: A script line's spoken text is text, in the project's language
type: tech-task
ui: false
priority: should
size: null
risk: null
depends_on: [ST-098]
labels: [feature:spoken-text]
feature: spoken-text
status: in-progress
---

## Task
Feature `spoken-text`, ADR 0064 (accepted by the user on 2026-11-30, who also asked for this story to be built
right away; `ready` was set on their behalf). The script format of ADR 0016 named its texts by language: `text_de`
is what is spoken, `text_en` the English subtitle. Projects have their own language now (`release.language`), so the
spoken text becomes `text`.

- **Schema**: `dialogue`, `voiceover`, `announcement` and `chat` lines carry `text` instead of `text_de`; `schema/`
  is regenerated (`npm run schema`). Every reader and writer in `packages/` uses `text`.
- **TTS rule** (ADR 0015): no digits, symbols or abbreviations in `text`, whatever the language.
- **`text_en`**: still the English subtitle translation. A subtitled line needs it only when the project's language is
  not English; in an English project the English subtitles are `text`. A project without `release.language` keeps
  today's rule (needed). A post-credits scene never needs it (ST-097).
- **Subtitle setting**: `subtitles: spoken | en | off`; `spoken` replaces `de` and shows `text`.
- **Migration**: one migration rewrites every project's `script.yaml` (`text_de` → `text`, comments and order kept)
  and `subtitles: de` → `spoken`. `update` runs it like the earlier layout migrations; the loader and the hook refuse
  a leftover `text_de` or `subtitles: de` and name the command that migrates it.
- **Recorded post-credits scene** (decided by the user on 2026-11-30, after marathon 2026-11-30-2 escalated code
  review #12): the record check that carries `post-credits-scene:hash` and the track's `meta.scene` over runs for
  every `script.yaml` with a `state.json`, not only for a file the migration renamed – so a file renamed by hand
  after a refusal is carried over on the next run. The refusal names that next run. The review's minors #13–#16 are
  fixed in the same pass.
- **Takes stay current**: `takeSource` already hashes the words under the key `text`; a migrated script needs no new
  take.
- **Payload**: the skills that write or read scripts (`new-episode`, `new-meme`, `voice-track`, and every other
  mention under `workspace/`), the demo projects, `docs/` and `CONTEXT.md` use `text`.

## Acceptance Criteria
- [x] No `text_de` is left in `packages/`, `schema/`, `workspace/`, `projects/demo*` or `docs/` outside ADRs, reviews
      and done stories (`git grep -n text_de` shows only those)
- [x] A script with `text_de` is refused by the hook and by `validate`, with a message naming the migration command
- [x] The migration turns a workspace's `text_de` scripts and `subtitles: de` settings into `text` and `spoken`; run
      twice, it changes nothing the second time
- [x] After the migration, `voice-track --dry-run` on a project whose takes were current estimates no take to generate
- [x] An English project accepts a dialogue line without `text_en`, and its English subtitles show `text`
- [x] A German project still refuses a dialogue line without `text_en`
- [x] `subtitles: spoken` burns `text` into the render's subtitles, as `de` did before
- [x] `npm test`, `npm run typecheck` and the verify gate are green
