---
status: accepted
date: 2026-12-19
---

# Meridian is an installed tool that builds set worlds and renders world shots

Accepted – 2026-12-19 (user, feature `meridian`). The user decided who builds a set world, that the treatment decides
where one is used, what the board shows, and that Meridian is an optional part of the public product (2026-12-19).
The technical decisions below are recommendations, not reviewed by the user (delegated, 2026-12-19).

Meridian is a local 3D studio for agents (`github.com/hemi1986/meridian`, MIT): a Python command line that builds a
set from a data file and renders stills and per-shot clips through OpenGL 4.3 (F1, F13 in
`docs/research/meridian-studio.md`). A set that exists in 3D gives a series the same place in every episode, a camera
that moves through it, and events that land on a frame – what a video model cannot hold
(`docs/product/vision.md`; `FLOW-Meridian` in `docs/domain/events.yaml`). Meridian 0.3.0 runs beside coreslopper
under WSL on the GPU and renders one clip per shot in 16:9 and 9:16 (`docs/research/meridian-spike/README.md`,
HS-306).

## Decisions

1. **An installed tool, not a provider and not vendored code.** `meridian install` clones the pinned tag into
   `.tools/meridian/` and builds its Python 3.12 environment with uv; `MERIDIAN_DIR` names an own checkout instead.
   A provider is a paid or remote service with a queue, costs and a manifest; Meridian is a local renderer without
   cost, like ffmpeg. Vendoring its source (about a Python package with shaders and generators) into the payload was
   rejected: it is developed in its own repository with another agent, and a copy would fall behind weekly. Meridian
   stays optional: without it no set gets a set world and every other path works as before.
2. **Through the general commands, never through Meridian's CoreSlopper adapter.** coreslopper calls `doctor`,
   `catalog`, `describe`, `schema`, `stage`, `produce`, `frame` and `references` only (`references` for the credits
   of a set world's textures, meshes and plates – user, 2026-12-19). The adapter (`slots`, `board`, `publish`,
   `handoff`) validates a storyboard against the schemas of coreslopper 0.24.0 and refuses what it does not know
   (F17), so every schema change here would break it, and two tools would write into one project. One module holds
   every call and reads Meridian's answers (exit code, `ok`, `complete`; F1).
3. **coreslopper owns the storyboard, the timing and the files.** A world render writes Meridian's stage input from
   the validated storyboard – shot ids, frames at the master's frame rate – and from the world directions, in a
   build folder under `.cache/meridian/`, and files the clips itself. Meridian never reads `timing.json`: an anchor in
   a world direction is resolved to a frame here, with the same code as every other anchor.
4. **A world belongs to a set, a world shot is a shot source.** The set world is the folder `sets/<set>/world/` the
   set names in `world`; it travels with the set through the canon and the set library. A shot of source `world`
   names one such set and plays the rendered clip. A new source – not `footage` with a generated asset – because the
   clip has two orientations, is rendered again when its inputs change, takes no slow zoom and needs its own checks.
5. **One world render per production.** Shots of one set share Meridian's clock for that set, so what an action
   moved stays moved in a later shot (F8); rendering shot by shot would lose that. The record's input hash makes the
   run current or stale as a whole.
6. **Both orientations as Meridian solves them.** Meridian always solves a 16:9 and a 9:16 camera per shot (F5);
   a format taller than wide plays the 9:16 clip, every other format the 16:9 clip. A portrait derivative is then a
   framed picture, not a crop.
7. **Continuity across episodes through Meridian's own stage record.** An episode's run passes the `stage.json` of
   the nearest earlier episode that shares a set (`--match --carry`, F9); coreslopper keeps that file beside the
   clips and stores no world state of its own.
8. **The pipeline builds the worlds, the art director judges, the user sees.** The agent writes a set world in the
   style stage and the world directions in the assets stage, by two skills that read Meridian's own instructions
   from the installation. The board shows the stills, the clips and Meridian's plan viewer, without an approval step.
9. **The plan viewer is the one served file that may run a script.** It is one self-contained HTML file with an
   inline script (F7). The board serves exactly `review/worlds/*.html` on its own route under
   `sandbox allow-scripts` without `allow-same-origin`, `default-src 'none'` and inline script and style only – no
   origin, no network. Amends ADR 0030's rule for that route only (HS-309).

## Considered options

- **Meridian's own handoff into `assets/footage/`** (what its 0.2 integration did): no schema change here, but the
  pin to one coreslopper version, no 9:16 clip in the film, no stale check, and no anchors.
- **A Docker image with Meridian:** hides the Python install, but GPU access through Docker under WSL is one more
  thing to set up, and the board image would grow by an OpenGL stack.
- **Three.js worlds in Remotion (as blockouts):** no install, but none of Meridian's set building, light baking and
  camera solving – the work the user built Meridian for.

## Consequences

- A signature in `stage.json` is tied to Meridian's generator code (F9): after a new pin an episode cannot continue
  from an episode rendered with the old one and is refused until it runs `--fresh` or the earlier episode is rendered
  again. A pin change is therefore a release note.
- Meridian 0.3.0 exports no depth or motion video, no alpha, and renders only 16:9 and 9:16 (F18, HS-308). A world
  shot shows no character; a world shot as control video of an AI clip and a performer inside a set world are later
  features that wait for Meridian's exports.
- Under WSL the renderer needs `GALLIUM_DRIVER=d3d12` and the adapter's name, or it renders on the CPU or the
  integrated GPU; coreslopper sets both, Meridian has no option for it (spike README).
- macOS has no OpenGL 4.3; `meridian install` refuses there with that reason.
- Final quality takes about 2 s a frame at 1920x1080 on an RTX 5070 Ti (spike README); a production with a minute
  of world shots in both orientations renders for about two hours.
