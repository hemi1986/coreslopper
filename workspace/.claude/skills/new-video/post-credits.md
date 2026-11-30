# Post-credits scene

A music video may end with a **post-credits scene** after the song (ADR 0063): at most 30 seconds, with its own sound built from `script.yaml` like a meme's script (speech, sound effects, library sounds, pauses, ambience), and no music. It starts where the song ends and every video render plays it after the song; the song's WAV, the Shorts, the canvas, and the lyrics stay song only. It has no subtitles.

The scene is optional and the user's choice. Recommend one only when the brief or the treatment already carries a joke, a twist, or a return that lands after the music; otherwise recommend none.

## Ask and grill

1. Ask once, at the end of the treatment: should the video end with a post-credits scene after the song? With "no", write nothing and go on.
2. Read the sound library before the first question about sounds: `npm run cli -- sound list --json` (`use_when`, `tags`, `length`, `cue`, `licence` per sound).
3. Use the `grilling` skill until the scene is decided: what is seen, the set it plays in, who speaks which line in which kind (`dialogue`, `voiceover`, `announcement`, `sfx`, `pause`), and where each sound lands. Pick every sound with the user as `new-meme` step 3 does, its "Sounds from Openverse" included: library sounds first, then Openverse, a generated sound last.
4. Add a section **Post-credits scene** to `treatment.md`: what happens, the set, the speakers, the sounds, and the estimated length.

Done when the grilling frontier is empty, every sound is picked, and `treatment.md` has the section.

## Write `script.yaml`

Write `projects/<slug>/script.yaml`:

```yaml
version: 1
title: <scene title>
scenes:
  - id: pc_<set>               # lowercase, digits, _ and -; never a section id of lyrics.txt
    set: <set id>
    description: <what is seen>
    atmo: <ambience prompt>     # optional
    lines:
      - { id: pc01, kind: dialogue, speaker: <character id>, text_de: <the spoken words>, direction: <how>, pause_after: 0.3 }
      - { id: pc02, kind: sfx, sound: <library sound id> }
      - { id: pc03, kind: sfx, prompt: <effect>, duration: 0.8 }
      - { id: pc04, kind: pause, duration: 1.0 }
```

- `text_de` holds the spoken words in the song's language (`language` in `song.json`), whatever that language is. Spell out every number, year, time, abbreviation, and symbol in words of that language. Leave `text_en` out: the scene has no subtitles.
- Scene ids differ from the song's section ids (`verse_1`, `chorus`, `outro`, …) and line ids from the song's (`l1`, `l2`, …); the `pc` prefix keeps them apart.
- A sound line names exactly one of `sound: <id>` (a library sound, no `duration`) or a `prompt` with a `duration`. Lines play one after another.
- Speakers and sets are ids. `style-character` writes them into the bibles, with a reference voice for every speaker.
- The whole scene stays within 30 seconds. Estimate speech at about 14 characters per second, plus sound, pause, and `pause_after` durations.

Run `npm run cli -- validate-file projects/<slug>/script.yaml` and fix every reported issue; the hook runs the same check on every edit and records the accepted scene, which gives the project the stages `voice-track` and `post-credits-track`. Show the user the moments in order and the estimated length, and ask them to confirm or correct it.

Done when `validate-file` passes and the user confirmed the scene. Then mark the treatment with `--outputs treatment.md,script.yaml`.

## Change or remove it later

When the user asks in the chat to change or drop the scene:

- **Change:** edit `script.yaml` (and the treatment's section) with the user and run `validate-file` as above. A changed scene returns every stage from `storyboard` on to pending; the generation cache keeps unchanged shots cheap. Then name `/video-next <slug>`.
- **Remove:** `npm run cli -- post-credits remove projects/<slug>`. It deletes `script.yaml` and takes the scene's two stages out of the project; every stage from `storyboard` on returns to pending.
- Once the release has started (a calendar event ticked off or with a live URL), the hook and `post-credits remove` refuse every change: the scene stays as it is. Tell the user so.
