---
name: set-world
description: Use when the part `## Set worlds` of a treatment or series bible lists a set and Meridian is ready – builds the set world in 3D and renders the set's plates from it, in style-character or while the canon is written.
license: MIT
---

# Set World

A **set world** is a set built in 3D by Meridian, the optional local studio: its venue file and prefab libraries in `sets/<set>/world/`. Its plates are rendered from it, so geometry and light match in every plate. No provider is called and nothing is spent. Terms: `docs/glossary.md` (Set World, Plate View).

## When to use

- The part `## Set worlds` of `treatment.md` (music video) or `bible.md` (series canon, `projects/<series>/`) lists the set, and `npm run cli -- meridian status --json` says `"ready": true`. Build only the sets that part lists, each for its use (`world shots`, `plates only`, `both`).
- A set whose `sets/<set>/world/` already holds a venue file when you start was put there by the user. Leave its files untouched; name it in `world`, give the plates their `view` (step 3), and go on at step 4.
- An episode never changes a set world: it adds plates with a `view` to the canon's set and renders them with `world plates --series <series>`.

Commands run from the repository root. `<target>` below is `projects/<slug>` for a music video, and `--series <series>` for a canon.

## Steps

1. **Read Meridian's instructions.** `meridian status --json` names the installation folder (`dir`). Read `<dir>/.agents/skills/studio-stage`, `studio-world`, `studio-assets`, `studio-references`, `studio-lighting` and `studio-materials` (each a `SKILL.md`) and `<dir>/docs/Szenenbau.md`. Then list what the catalog builds: `npm run cli -- meridian run -- catalog --json`, `… describe <asset> --json` for each asset you use, `… schema venue --json` for the venue file. Use catalog ids only; the installation is never edited. coreslopper writes Meridian's storyboard itself: from those instructions take what belongs in the venue file and its prefab libraries, and leave out Meridian's own ways to a film (`design`, `brief`, `blockout`, `proof`, a score, `produce`) and every key of its board (`initial`, `requires`, `rain_after`, board-level `actions`).
2. **Write the set world** from the set's description in `sets.yaml`, the treatment or bible, and the user references (`references.yaml`, kinds `look` and `location`): the venue file `sets/<set>/world/<name>.yaml` and prefab libraries under `sets/<set>/world/studio/prefabs/`. Data only, in the light and look of `style.yaml`. What Meridian builds since 0.6.0, all of it in the venue file:
   - **Weather and wet ground:** `environment.rain`, `haze`, `weather` (wind, mist, lightning) and `runoff` – instead of rain painted into a prompt.
   - **Light that switches:** a lamp a world shot turns on or off is a circuit in `environment.circuits` with its `initial` level (at most 4 per set). The switching itself is the world direction's (`world-shots`); a plate shows the `initial` level.
   - **Finer parts:** `detail: {}` swaps plain parts for detailed ones. Set it before the first plate is rendered: it changes the set's geometry, so every plate and an earlier episode's world render would no longer match.
3. **Name it in `sets.yaml`:** `world: sets/<set>/world/<name>.yaml` on the set, and a `view` on every plate Meridian renders: `target` plus camera keys (`yaw`, `pitch`, `fov`, `focus`, …; `portrait` holds what differs in the 9:16 lens) – no `mode`, `actions`, `effects` or `switches`. A plate without a `view` stays a generated plate.
4. **Plan:** `npm run cli -- world plates <target> --set <set> --plan`. Run it until it says the plates are planned; `review/worlds/plates.html` shows Meridian's plan.
5. **Render:** `npm run cli -- world plates <target> --set <set>`. It files `sets/<set>/plates/<plate>.png`, writes each `ref` into `sets.yaml`, and skips plates that are current.
6. **Judge:** each rendered plate goes to the art director like any plate (`style-bible`, "Sets, plates, and props", step 6): `npm run cli -- review-image <project dir> --image <png> --ref plate:<set>/<plate>`. A failed plate is fixed in the venue file or its `view`; then steps 4 and 5 again.

Done when every listed set has plates the art director passed, or is handed back as generated (below).

## Meridian refuses

The message names the set, the plate and the reason. Change the venue file or the `view` it names, then plan again. An attempt is one pass through steps 2–6 that ends in a refusal or a failed plate. After 3 failed attempts for one set, stop work on it: take `world` and the plates' `view` out of `sets.yaml`, so the set gets generated plates as any set (`style-bible`), keep the venue file for the user, and put the set, the refusals and what you tried in the stage summary.

## Media and missing objects

- User media enter a set world only through `npm run cli -- meridian run -- ref-add <set world folder> <file> --role <role> --credit "<credit>" --rights <own|licensed|project> [--bind]`, with the rights and the credit the user gave. Every file comes from the user's own references; the web supplies none.
- An object the catalog cannot build is a wish for Meridian: name it in the stage summary (`Wish for Meridian: <object>, set <set>`), and the set gets generated plates as above.
