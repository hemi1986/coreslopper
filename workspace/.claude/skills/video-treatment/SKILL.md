---
name: video-treatment
description: Use when turning a music-video brief into a visual concept, dramaturgy, and shot-mix plan, or when revising the treatment before the storyboard.
license: MIT
---

# Video Treatment

## When to use

- `brief.md` exists and the project needs `treatment.md`.
- The visual direction is generic and needs a stronger idea.
- The shot mix changes between motion, AI clips, footage, mixed shots, and world shots.

## Inputs

- `brief.md`
- `lyrics.txt` and `song.json` (duration, language)
- The user references in `references.yaml`: a storyboard or concept of the user's is the treatment's starting point.
- `brand/<kit>/` or project brand overrides
- `docs/glossary.md`

## Process

1. Read the brief and lyrics. Identify the emotional arc and the sections that carry it.
2. Use the `grilling` skill to pressure-test the core idea, the visual world, and the shot mix. Ask what the viewer should feel at the first chorus and at the last frame.
3. Write `treatment.md` with: Core idea, Visual world, Dramaturgy (section by section), Shot mix, References, and a **Post-credits scene** section when the user wants a scene after the song (`.claude/skills/new-video/post-credits.md`).
   Visual world and Dramaturgy follow `.claude/skills/storyboard/SKILL.md`, **Detail, not effects**: describe places by their materials, lights and depth, and carry the song's peaks by light, camera, composition and one clear action. An effect such as sparks or a splash appears only where the story causes it.
4. Make the shot mix explicit: which sections are motion, AI, footage, or mixed, and why; with a ready Meridian also `world`, a shot of a set's own place rendered from its set world. A shot may still change in the storyboard; the treatment sets the intent.
   Then read `npm run cli -- meridian status --json`: when it says ready, follow [set-worlds.md](set-worlds.md) for the part `## Set worlds`; otherwise leave set worlds out.
5. Check every visual reference for license and availability. Do not build the treatment on footage the project cannot use.
6. Update the state with `npm run cli -- stage-done <project> treatment --outputs treatment.md`.

## Completion criteria

- The core idea can be stated in one sentence.
- Every song section has a visual intention.
- The post-credits scene is decided: no section, or a section that matches `script.yaml`.
- The shot mix names the source types and the reason for each.
- With a ready Meridian: the part `## Set worlds` lists every set that gets a set world and its use, with the reason, or the treatment says no set fits.
- The treatment does not contradict the brief's budget, formats, or rights.
- References are either original, licensed, or clearly marked as inspiration only.

## Common failures

- A moodboard with no dramaturgy.
- A drop planned as an explosion, a splash or a burst of smoke instead of a visual idea.
- "AI will figure it out" instead of a visual idea.
- Promising expensive AI shots without checking the project budget.
- Using copyrighted film stills as if they were production assets.
- A set world for a place the catalog cannot build, or for shots that need a character in frame.
