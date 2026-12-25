---
name: world-shots
description: Use for the asset package `world` of the assets stage – writes a world direction per world shot (`source: world`), renders them with Meridian in one world render, and has each shot judged.
license: MIT
---

# World Shots

A **world shot** plays a clip Meridian, the optional local studio, renders from its set's set world. Its camera, the moves of the set's objects and the effects live in its **world direction** `assets/worlds/<shot>.yaml`; one **world render** files every world shot's clips in `assets/worlds/`. No provider is called and nothing is spent. Terms: `docs/glossary.md` (World Shot, World Direction, World Render).

## When to use

The stage runner gets the package `world` from `assets-plan`: every world shot of the storyboard. `npm run cli -- meridian status --json` says `"ready": true`; otherwise stop and put Meridian's `reason` in the stage summary.

Commands run from the repository root; `<project>` is `projects/<slug>`.

## The loop

1. **Shots and moments.** `npm run cli -- world shots <project> --json`: per shot its set, its frames, whether its world direction exists, the world render's state, and its anchors – every section start, line start, downbeat and beat inside the shot, with its frame in the shot and the anchor to write.
2. **Meridian's instructions.** `meridian status --json` names the installation folder (`dir`). Read `<dir>/.agents/skills/studio-camera`, `studio-director`, `studio-stage`, `studio-animation` and `studio-effects` (each a `SKILL.md`). For a set's objects and anchors, read its set world with Meridian's `plan` and `inspect`: `npm run cli -- meridian run -- plan --help` and `… inspect --help` name the arguments. Use the names they list; the installation is never edited. coreslopper writes Meridian's storyboard: use only the keys of one shot, never a board key (`initial`, `requires`, `rain_after`, a score) or Meridian's own `design`, `brief`, `proof` and `produce`.
3. **Write each world direction** `assets/worlds/<shot>.yaml` from the shot's description in `storyboard.yaml`: what moves, on which beat, and how the camera moves. The keys are Meridian's take: `target` (required), the camera (`mode`, `yaw`, `pitch`, `sweep`, `fov`, `travel`, `arc`, `radius`, …), what must stay in view (`must_see`, `include`, `safe_margin`), and `actions`, `effects` and `switches`. A time – an action's `start` and `end`, an effect's `start` and `stop`, a switch's `frame` – is a frame of the shot or an anchor from step 1, so a move lands on its beat when the timing changes. `frames`, `shot`, `world`, `label` and `layer` come from the storyboard. `npm run cli -- validate-file <project>/assets/worlds/<shot>.yaml` checks the keys and the times. Beyond the camera move:
   - `switches` turns a light circuit of the set world on a beat: `{circuit: neon, frame: <anchor>, level: 1}`, with `curve: linear` for a fade. The circuit must stand in the venue file's `environment.circuits`; one it lacks is the set's to add (**Stop**). A level stays for the set's later shots.
   - `effects` render only what the shot's description gives a cause, and weather or still haze (`.claude/skills/storyboard/SKILL.md`, **Detail, not effects**). An accent on a beat is a `switches` entry, an action or the camera.
   - an action's `curve` (`brake`, `launch`, `ease`, `linear`) shapes the move into its end pose.
   - `focus` pulls the sharpness to another target, `window` limits the camera move to a part of the shot, `lock_eye_at` pans from a fixed tripod. The `start` and `end` of a `window` are fractions of the shot from 0 to 1, never anchors: divide the frame from step 1 by the shot's frames.
   - `portrait` holds what differs in the 9:16 lens (`yaw`, `pitch`, `fov`, `radius`, `bias`, `fill`, `must_see`, …).
4. **Plan** with `npm run cli -- world render <project> --plan` until Meridian accepts every shot; `review/worlds/shots.html` shows the floor plan and each camera. A refusal names the shot and the reason (**Refusals**).
5. **Draft:** `npm run cli -- world render <project> --draft` renders every world shot at 640x360. Then judge each shot: `npm run cli -- review-image <project> --world <shot>` (exit 2 on fail).
6. **Fix** what a failed verdict names in the world direction, or – for the set itself – report it (**Stop**), and run steps 4 and 5 again.
7. **Final:** once every draft passes or its shot has stopped (**Stop**), `npm run cli -- world render <project>`. It renders only when an input changed.
8. **Judge again:** `review-image <project> --world <shot>` for every shot, also for a stopped shot: the package closes only when each has a verdict on this render. A verdict on a draft does not count for the final world render.

Done when `npm run cli -- assets-plan <project>` reports the package `world` done: the final world render is current, and each world shot's last verdict passes, or it has three failed verdicts.

## Refusals

A refusal keeps the earlier world render. What it means and what to change:

- **Unsolved camera** (Meridian blocks the shot, or its spatial check fails): no camera holds the target in both the 16:9 and the 9:16 lens. Give the camera room – another `mode`, `yaw` or `pitch`, a larger `radius` or `fov`, a lower `fill` – or fewer names in `must_see`. When only the 9:16 lens fails, change it alone under `portrait`.
- **Hidden target** (an object stands between the camera and the target): turn the camera past it with `yaw` and `pitch`, choose a target in view, or take the object out of `must_see` when the shot does not need it.
- **Flat frames** (frames without contrast, a final gate even without `--strict`): the camera sees a dark or empty part of the set. Aim at a lit target; light is the set world's, so a set too dark for the shot goes into the report.
- **Unknown name** (an anchor, object or landmark Meridian does not know): take the name from `plan` or `inspect` (step 2).
- **coreslopper's own checks** name the file and the key: a missing world direction, a key the storyboard owns, a time outside the shot. Change what the message names.
- **`set <id> differs from <episode>'s world render`**, or that episode's `stage.json` cannot be read (episodes only): the run cannot continue where the earlier episode ended. The choice is the user's – render that episode again, or start every part at rest with `--fresh` – so stop and put both in the stage summary. Once the user chose `--fresh`, pass `--fresh` on every later `world render` of this production: a run without it continues from the earlier episode again.

## Stop

An attempt for a shot ends in a failed verdict. After three failed verdicts for one shot, stop work on it and write a report in the stage summary: the shot, each verdict's issues, the refusals, and what you changed. A set world that cannot carry the shot – its light, a missing object – is the user's to change (`set-world`), and goes into the report the same way.

## Time and the GPU

A final world render takes about 2 s a frame and orientation at 1920x1080 on a recent mid-range GPU; a draft is far quicker. Estimate it from the frames `world shots` lists before you start it, and say it in the summary. `world render` never runs beside a local generation batch: Meridian and a local ComfyUI share one GPU, so wait until `npm run cli -- queue status <project>` shows no item running.
