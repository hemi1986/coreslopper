---
name: character-bible
description: Use when a video has recurring characters, or a meme or a music video's post-credits scene has speakers, and needs consistent reference images, character sheets, character states, reference voices, and per-character prompt rules before AI shot generation.
license: MIT
---

# Character Bible

## When to use

- A storyboard has `ai-clip` or `mixed` shots with recurring people or creatures.
- The art director reports that a character changes face, costume, or silhouette.
- A new character enters the treatment.
- The story changes how a character looks from some shot on (something opened, attached, worn, broken).

## Inputs

- `brief.md`, `treatment.md`, `style.yaml`
- The user references in `references.yaml` of kind `character` (`subject` names the character)
- `config/models.yaml` (the catalog: the project's character-sheet and image-edit models; `npm run cli -- models <project>` names them)
- `packages/providers` (generation adapter)
- `docs/glossary.md`

## Process

1. Read the treatment and style bible. Decide which characters need a sheet. A one-off background figure needs no sheet, but one approved reference image in `refs`: no shot shows a figure without one (`.claude/skills/ai-clips/SKILL.md`, **Before an item is queued**). For each recurring character, look in the workspace character library first (`npm run cli -- character list`): a character the treatment names that is already there comes in with `npm run cli -- character use <project> <id> [--states <ids>]` instead of a new sheet (see **Library characters**).
2. Write a precise description for each character: age range, height in metres and its relation to the figures it shares a frame with ("1.90 m, half a head taller than the man"), silhouette, face, hair, wardrobe, materials, palette anchors, and what must never change.
3. Generate a character sheet with `generateImage` or `editImage`. Use at least one reference image when revising a sheet; never rely on text alone for a recurring character. When the reference images of a character run on Ideogram 4.6 (`npm run cli -- models`), write their prompts by `.claude/skills/ai-clips/ideogram.md`.
4. File the sheet and 2–4 usable reference images under the project's gitignored `characters/<id>/` by giving each batch item its `out` path there; never copy generated files by hand. Record them in `characters.yaml` with `sheet`, `refs`, and the prompt.
5. Every sheet is reviewed before anything derives from it: queue it as a hand-written item with `out` and `review` (`.claude/skills/ai-clips/SKILL.md`, steps 3–6), with `"review": {"ref": "sheet:<id>"}`. The queue reviews it (identity, costume, palette, readability at small sizes), regenerates a failed image with the verdict's `fix_prompt`, and files only an approved one.
6. Add the **character states** the treatment or script needs (see below).
7. Update the state with `npm run cli -- stage-done <project> style-character --outputs style.yaml,characters.yaml` when the style bible is also ready, adding `,sets.yaml` when the project has a set bible. It takes the project's characters and sets into the library by itself and prints what it added.

## Library characters

A character with `library: <id>` in `characters.yaml` is a copy from `library/characters/<id>/` (ADR 0034). Its sheet, references, and voice passed review in an earlier production: build on them as they are. Keep its `description` and `prompt`, and add what this video needs as new states or outfit references derived from its sheet, reviewed like any other. A state the library has but the project lacks comes in with `character use <project> <id> --states <state>`.
## A meme

A meme (`kind: meme`) has no treatment and no canon: its `style-character` stage writes the character bible after the script, autonomously, right after the style and set bible (`.claude/skills/style-bible/SKILL.md`, **A meme**). Decide every open choice from the files below; the stage never asks the user.

- **Reads** `pitch.md`, `script.yaml` (every `speaker` and what its lines say about it), `characters.yaml` with the library characters chosen at setup (`library: <id>`, taken by `character use`), and the user references of kind `character` and `voice`.
- **Library characters** stay as they came in (see **Library characters**): a scene's look comes as a new state from their sheet.
- **Every other speaker** gets an entry with exactly its script id: `name`, `description`, `prompt`, and `face` (`voice-only` for a narrator or an announcement nobody sees). An on-screen character gets its sheet and references through the generation queue, judged by the art director (Process, steps 2–5).
- **A reference voice** for every speaker without one, a library character included: a user reference of kind `voice` whose `subject` names the character, or else an `audio.voice_design` take ("(voice description)Text", German text) queued as an audio item with `"out": "characters/<id>/voice.wav"`. Record `voice.ref` and the exact `voice.transcript`.
- `stage-done … style-character` takes the invented characters and sets into the library as new entries; a library character only adds what is new to its entry.

Done when `npm run cli -- validate-file projects/<slug>/script.yaml` passes: every speaker and set of the script is in the bibles.

## A music video's post-credits scene

A music video whose `script.yaml` exists has a post-credits scene after the song (ADR 0063); the hook checks its speakers against `characters.yaml` once this stage has started.

- **Every speaker** of `script.yaml` gets an entry with exactly its script id, unless the treatment's characters already hold it: `name`, `description`, `prompt`, and `face` (`voice-only` for a voice nobody sees). An on-screen one gets its sheet as in Process, steps 2–5.
- **A reference voice** for every speaker without one, a library character included: a user reference of kind `voice` whose `subject` names the character, or else an `audio.voice_design` take from the character's description ("(voice description)Text", the text in the song's language) queued as an audio item with `"out": "characters/<id>/voice.wav"`. Record `voice.ref` and the exact `voice.transcript`. Never cut a voice from the song's vocal stem: the singer's voice is the song's.

Done when `npm run cli -- validate-file projects/<slug>/script.yaml` passes after the stage started.

## Finding a voice

With the user in the main session – a series canon (`new-series`), or the user asks for a character's voice – the user picks a designed voice by listening. Design two or three `audio.voice_design` takes ("(voice description)Text", one description each, the same text) with `"out": "characters/<id>/voice-takes/v<n>.wav"`, and ask on the board (`.claude/skills/board-questions/SKILL.md`):

- **Question:** the character's designed voices as one question, an audio player each with its voice description as the caption (`examples/voice-choice.json`).
- **Key:** `voice-<character id>`, with `-r2` when you design new takes after the user rejected the first.
- **Dismissed:** ask in the conversation instead.

Copy the chosen take to `characters/<id>/voice.wav` and record `voice.ref` and the exact `voice.transcript`. The `style-character` stage runs without the user: it designs one take and records it (**A meme**, **A music video's post-credits scene**).

## Character states

A **character state** is a named look the story puts a character in from some shot on: a hatch open, a cable plugged in, headphones on (`docs/glossary.md`, ADR 0025). Every later keyframe derives from the state's reference, so one wrong state reference spreads into every shot after it. Make each one right before anything uses it.

1. Per change in the story, add a state under the character's `states`: `id`, a `description` that says exactly what differs from the sheet and where things lead ("chest hatch open on its left hinge; red cable runs from inside the hatch out of frame to image-right, to the Walkman; no loose clips"), an optional `prompt`, and `from` when it builds on another state.
2. Generate the reference as an `editImage` of the sheet (or of the `from` state's reference) at the master format's size, with the character's full figure: a queue item with `"out": "characters/<id>/states/<state>.png"` (in an episode `../<series>/characters/<id>/states/<state>.png`), `"review": {"ref": "state:<id>/<state>"}`, and `"after"` naming the `from` state's item when that is queued too. Record the path in `ref`.
3. The queue reviews the state as soon as it exists (`.claude/skills/ai-clips/SKILL.md`, steps 5–6): the art director counts limbs, follows every attachment end to end, and compares with the sheet. A failed state is regenerated from the passing sheet or state with its `fix_prompt`, never from a failed image. For a small local defect (one claw, one cable end), use `patch` on the attempt instead of a new roll.
4. Never derive a state from a shot keyframe; derive it from the sheet or another reviewed state.


## When a design changes

A changed character or prop leaves its old look in every picture made before. The next keyframe edited from such a picture inherits the old size and proportions, so clear them first:

1. List every picture that can show it: the plates and extra references of all sets, its states, props, keyframes, end keyframes and guide frames, filed clips, and what derived from the old reference (`references` in `assets/manifest.jsonl`). Look at each one; a plate that should be empty may show it too.
2. Remake each picture that shows the old design from the new reference, or retire it: take it out of `sets.yaml`, `characters.yaml` or the shot's `refs`, and queue its shot again.
3. Only then use any of them as a base or a reference.

Done when no plate, state, keyframe or reference the project names shows the old design. The same steps hold for a series canon.

## Completion criteria

- Every character that shares a frame with another has its height and the relation in its description.

- Every recurring character has a sheet and at least one reference image.
- A meme, or a music video with a post-credits scene: every speaker of `script.yaml` is in `characters.yaml`, and every spoken one has a reference voice.
- `characters.yaml` validates against `schema/characters.schema.json`.
- Every character shot in the storyboard references a character that exists.
- The art-director critic passes the sheet.
- Every state a shot names has a reference the art director passed against its description.
- The generated files are in the project, not the workflow repo, and the manifest records the cost.

## Common failures

- A text-only character description with no reference image.
- A sheet that looks good at 4K but has no readable silhouette at 200 px.
- A costume change between shots with no story reason.
- A state described only in the storyboard text, with no state reference: each keyframe re-imagines it differently.
- Committing a generated sheet that contains a recognizable real person or a copyrighted character.
