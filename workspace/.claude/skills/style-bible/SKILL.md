---
name: style-bible
description: Use when defining or revising a project's palette, typography, look references, motion rules, and its sets with plates and prop references (a meme's included), or when the art director reports inconsistent stills or set geometry.
license: MIT
---

# Style Bible

## When to use

- The project needs `style.yaml` before the storyboard or asset production.
- A visual reference changes and the palette or type must follow.
- The art-director critic finds inconsistent stills.
- The treatment has recurring places or objects that AI shots show more than once.

## Inputs

- `brief.md`, `treatment.md`
- The user references in `references.yaml` of kind `look` and `location`
- `brand/<kit>/` or project brand overrides
- `docs/glossary.md`

## Process

1. Read the brief and treatment. Extract the visual rules that must stay stable: palette, type, light, texture, composition, motion.
2. Start from the brand kit when one exists. Project-specific overrides belong in the project, not in the workflow repo: a project-local `brand/brand.yaml` (with its fonts under `brand/`) replaces `brand/<project.brand>/`. Give a font file `weight` (`700` or `"200 700"`) and `style` when a family has several files.
3. Write `style.yaml` with:
   - `palette`: named hex colors.
   - `roles` (optional): map the renderer roles `background`, `surface`, `primary`, `secondary`, `accent`, `text`, `muted` to palette keys or hex colors when the palette uses its own names. Unmapped roles fall back to name hints, then neutral defaults.
   - `typography`: display, body, and mono families with weights.
   - `look`: keywords, negative prompts, licensed references. Keywords name materials, light, lens and texture, never decorative effects (`.claude/skills/storyboard/SKILL.md`, **Detail, not effects**): they colour every prompt.
   - `motion`: easing and grain, and `craft` when the treatment's look matches a vendored craft style (see "Craft style" below).
   - `motion`: easing and grain, and `postfx` when the look calls for glow (`bloom`) or a VHS/HUD finish (`scanline`, `noise`, `chromatic-aberration`); it applies to the 3D layers only. The effects and their parameters are in the `remotion-motion` skill (3D effects).
4. Use only fonts and references whose licenses allow the project. OFL fonts are safe; commercial fonts need a license.
   When the user gave no look reference for a set or mood, find up to three on Openverse (see "Look references from Openverse" below).
5. Check contrast and legibility at the target sizes. A color that looks good as a swatch may fail on a 9:16 screen.
6. If AI shots return to the same place or show the same object more than once, write the project's `sets.yaml` (music videos; an episode uses the series canon) — see "Sets, plates, and props" below.
7. Update the state with `npm run cli -- stage-done <project> style-character --outputs style.yaml` (plus `sets.yaml` when written) when the character bible is also ready.

## Sets, plates, and props

A **plate** is an empty frame of a set from one fixed camera angle; a **prop reference** is the one look of a recurring object (see `docs/glossary.md` and ADR 0025). Keyframes in a plate's framing are edits of the plate, so geometry and light stay the same across shots.

1. List the sets from the treatment: per set `id`, `name`, `description`, and `prompt`. A set that names a library set in `library` already holds that set's references and every plate: keep them and add only the plates and props this production needs on top.
2. Per set, list the camera angles the treatment needs more than once, as `plates`: `id`, `angle` (position, height, lens, framing), and an optional `prompt`. Typical: a wide establishing angle, a medium angle on the main action spot, a close angle where objects are handled. Three to five per set is usual.
3. List the recurring objects as `props`: `id`, `name`, a `description` concrete enough to draw it the same way twice (shape, colour, material, size, what is attached and where), and an optional `prompt`. When a prop's or character's design changes later, clear the old one from every plate and reference first (`.claude/skills/character-bible/SKILL.md`, **When a design changes**).
4. When the image model is Ideogram 4.6 (`npm run cli -- models`), write plate and prop prompts by `.claude/skills/ai-clips/ideogram.md`. Generate each plate empty, with no character, in the set's light and the style's look, at the master format's size – except a plate with a `view`, which step 5 renders; generate each prop alone on a neutral ground. File plates under `sets/<set>/plates/<id>.png` and props under `props/<id>/` through each item's `out` path (in an episode `../<series>/sets/…`), and record the paths in `ref` and `refs`.
5. A set the treatment's part `## Set worlds` lists, with a ready Meridian, gets its set world and its plates from `.claude/skills/set-world/SKILL.md`; the plates of its plate views are rendered, not generated, and are reviewed the same way.
6. Every plate and prop is reviewed before any shot uses it: queue it as a hand-written item with `out` and `review` (`.claude/skills/ai-clips/SKILL.md`, steps 3–6), with `"review": {"ref": "plate:<set>/<plate>"}` (or `"prop:<id>"`). The queue regenerates what fails with its `fix_prompt` and files only approved images. Compare the plates of one set side by side with `npm run cli -- sheet <project> --images <a.png>,<b.png>`.

## Craft style

`motion.craft: { source, style }` names the vendored craft style the production's motion components are built in (`.claude/skills/remotion-motion/craft/`; sources in `docs/THIRD_PARTY.md`). `validate` lists the valid ids when one is wrong.

- Catalog: `craft/anidoodle/references/styles/INDEX.md` (source `anidoodle`, the id in backticks), the film folders of `craft/mg-styles/` (source `mg-styles`, e.g. `05-cel-boil`; each `prompt.md` holds the style's signature features), and `papercraft` (source and style `papercraft`).
- Set it when the treatment's look matches one of them, and write why in one line in a YAML comment above it. Leave it out when nothing matches; the look stays what `look` describes.
- The mg-styles prompts are also a catalog of looks and prompt material: borrow their wording for `look.keywords` and keyframe prompts when the style fits.

## Look references from Openverse

For a set or mood without a user reference of kind `look` or `location`:

1. Search: `npm run cli -- openverse search "<set or mood in a few words>" --type image --limit 10`. Every result is under a licence that allows commercial use and changes.
2. Pick up to three that show the light, colour, and texture the set needs, and fetch each: `npm run cli -- openverse fetch <project> <id> --type image --as <set>-look-<n>`. The file lands in `assets/openverse/` with its sidecar `<name>.source.yaml`, which records the licence and credit.
3. Add each path (`assets/openverse/<name>.<ext>`) to `look.references`.

- Never a person's face, and never a logo or brand.
- Open the landing page (`landing_url`) and check that its title matches what you searched for; skip an obviously mislabelled file.

A look reference is never credited in the release; its sidecar keeps the record.

## A meme

A meme (`kind: meme`) has no brief, no treatment, and no canon: its `style-character` stage writes its own bibles after the script, autonomously. Decide every open choice from the files below and record it in the bibles; the stage never asks the user.

- **Reads** `pitch.md`, `script.yaml` (each scene's `set` and `description`), and the user references in `references.yaml` of kind `look` and `location`, in place of the brief and treatment.
- **Decides** `motion.craft` the same way, without asking.
- **Writes** `style.yaml` for the one 9:16 format and always `sets.yaml`: one set per `set` id the script names, with exactly that id. One or two sets is typical. Give each set the plates its scenes frame more than once, and a prop for every object the punchline hinges on.
- The character bible comes next (`.claude/skills/character-bible/SKILL.md`, **A meme**); mark the stage done with `--outputs style.yaml,characters.yaml,sets.yaml` once both are ready.

## A music video's post-credits scene

A music video whose `script.yaml` exists has a post-credits scene after the song (ADR 0063): its scenes name sets by id, and the hook checks them against `sets.yaml` once this stage has started. Write one set per `set` id of `script.yaml`, with exactly that id, in the video's style; read each scene's `description` and the treatment's **Post-credits scene** section for what it needs. Mark the stage done with `,sets.yaml` in the outputs.

## Completion criteria

- `style.yaml` validates against `schema/style.schema.json`.
- Every palette/typography key that the storyboard references exists.
- The look keywords and negatives describe the same direction.
- Fonts and references have a recorded license.
- The style works at 16:9, 9:16, and 1:1.
- Every plate and prop in `sets.yaml` has a reference image the art director passed; a listed set world is built and rendered by `set-world`, or reported as generated.
- A meme, or a music video with a post-credits scene: every `set` id of `script.yaml` is a set in `sets.yaml`.

## Common failures

- A palette with no semantic names (`color1`, `color2`).
- A display font that is unreadable in a 9:16 crop.
- A reference image with no license.
- Changing the palette per shot without a story reason.
- A plate with a character or a loose prop in it: the plate must be empty, so it can host any shot.
- Plates of one set in different light or time of day.
