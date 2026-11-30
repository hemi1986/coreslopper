---
status: accepted
date: 2026-11-30
---

# A script line's spoken text is `text`, in the project's language

## Status

Accepted — 2026-11-30 (the user accepted it). Amends the script format of [ADR 0016](0016-episode-projects.md) and
the subtitle setting it introduced; the rest of ADR 0016 stays in force.

## Context

ADR 0016 planned episodes as German speech with English subtitles, so a script line names its texts by language:
`text_de` is what is spoken, `text_en` the English subtitle. Projects have since got a language of their own
(`release.language`), memes use the same script, and a music video's post-credits scene ([ADR 0063](0063-post-credits-scene.md))
is spoken in the song's language. A field called `text_de` that holds English or Spanish speech is wrong, and every
reader of the script has to know that "de" means "spoken".

## Decision

- A spoken or written script line (`dialogue`, `voiceover`, `announcement`, `chat`) carries its words in **`text`**:
  exactly as spoken or shown, in the project's language (`release.language`). `text_de` is gone from the schema.
- The TTS rule of [ADR 0015](0015-comfyui-images-lipsync-audio.md) – no digits, symbols or abbreviations – applies to
  `text` whatever the language.
- **`text_en`** stays the English subtitle translation. A subtitled line needs it only when the project's language is
  not English; in an English project the English subtitles are `text`. A script without subtitles (the post-credits
  scene) never needs it.
- The subtitle setting names what it shows, not a language: `subtitles: spoken | en | off`. `spoken` replaces `de`
  ("as spoken") and shows `text` in the project's language.
- **Migration.** Existing workspaces have `text_de` in their `script.yaml` files and `subtitles: de` in their project
  settings. A migration rewrites both in every project (`text_de` → `text`, `de` → `spoken`), run by `update` like
  the earlier layout migrations; the loader refuses a leftover `text_de` or `subtitles: de` and names the command that
  migrates it. The rename keeps every take: take text hashes are computed from the words, not from the field name, so
  no take is generated again (`takeSource` already hashes the words under the key `text`).

## Consequences

- The JSON schema in `schema/` is regenerated; the skills that write scripts (`new-episode`, `new-meme`, the
  post-credits scene of `new-video`) and `voice-track` write and read `text`.
- A project whose language is neither German nor English gets subtitles as spoken, or English through `text_en`, with
  no code change per language.
