# Set worlds with Meridian

[Meridian](https://github.com/hemi1986/meridian) is an optional local 3D studio. With it, a set of a music video, a meme, or a series can be built in 3D: a **set world**. Meridian renders from it on your own GPU. No provider is called and nothing is spent.

It is optional. Without it, everything else works as before, and `doctor` shows one optional Meridian row ([ADR 0075](adr/0075-meridian-as-an-installed-tool-for-set-worlds.md)).

## What a set world is for

A set world gives two things:

- **Rendered plates.** A plate with a plate view is rendered from the set world instead of generated, so geometry and light are the same in every plate. Keyframes with characters are edited from these plates as usual.
- **World shots.** A storyboard shot of source `world` shows the place itself, rendered by Meridian: a camera move through the set, a door that opens on the downbeat, a neon sign that goes out, sparks on the drop.

It fits a place, a vehicle, or a machine that returns. Meridian also makes weather for it: rain with wet ground and puddles, haze, wind, and lightning. It does not fit characters, faces, fire, or cloth. Its other effects are particles (steam, smoke, dust, sparks) and procedural water (a leak that runs to a drain, a stream); it simulates no fluid. A world shot shows no character, so a set whose scenes need people in frame gets plates only, or no set world.

## Limits

Meridian 0.6.0 takes figures only as prepared plates or rigged models, and renders only 16:9 and 9:16. It can export depth, masks, and motion vectors (`proxy --guides`), but coreslopper does not use them yet. So:

- A character in a set world is an AI clip whose keyframe is an edit of a rendered plate, never part of a world shot.
- A world shot is not the control video of an AI clip, and no filmed performer is cut into a set world. There are no 3D figures.
- A format taller than wide plays the 9:16 clip, every other format the 16:9 clip. Square and 4:5 formats crop it around the shot's focus. A project with portrait formats only still renders both and files the 9:16 clip.
- A world shot is not a layer of a mixed shot.
- Rain starts again with every episode: coreslopper does not carry Meridian's weather clock over.
- Meridian's own ways to a film (`design`, `brief`, `proof`, a score) are not part of the pipeline. They run by hand through `meridian run`.
- The board shows Meridian's plan. It renders nothing, edits no set world, and approves nothing.

## Install

You need Linux, WSL2, or Windows (not macOS), a GPU with OpenGL 4.3 and compute shaders, `git`, and `uv` (`init --install-tools` installs `uv`). coreslopper has tested it under WSL2.

```bash
npm run cli -- meridian install     # once per workspace
npm run cli -- meridian status      # version, device, OpenGL, ready or why not
```

`meridian install` downloads the version this workflow pins into `.tools/meridian/`, builds its Python 3.12 environment, and runs its check. Only an installation that passes replaces an earlier one. The download needs the network; rendering does not.

### The GPU under WSL

Under WSL, Meridian renders on the CPU unless it is told otherwise, and on an integrated GPU when that is the first adapter. Both work and are far slower. coreslopper sets the two variables Meridian needs for every call: `GALLIUM_DRIVER=d3d12`, and the adapter from `MERIDIAN_GPU_ADAPTER` in `.env`, which is a part of your GPU's name.

```bash
MERIDIAN_GPU_ADAPTER=NVIDIA
```

`meridian install` writes `NVIDIA` when `.env` names no adapter and `nvidia-smi` answers. Check the `Device:` line of `meridian status`: `llvmpipe` is the CPU.

### Your own checkout

To use a Meridian you manage yourself, name its folder in `.env`:

```bash
MERIDIAN_DIR=/home/me/meridian
```

The folder holds `studio.py` and a Python 3.12 environment in `.venv/` with its `requirements.txt` installed. coreslopper uses it as it is: `meridian install` installs nothing, and its version is not compared with the pinned one.

## How a production uses it

You do not run these steps yourself in a normal production:

1. The part `## Set worlds` of the treatment or the series bible lists each set that gets a set world, for `world shots`, `plates only`, or `both`, with the reason. The agent proposes it only when Meridian is ready, and you accept it with the treatment or the bible.
2. The `set-world` skill writes the set world from Meridian's catalog and renders its plates. A set world you put into `sets/<set>/world/` yourself is used as it is.
3. The storyboard plans world shots only in a set listed for them.
4. The `world-shots` skill writes one world direction per world shot, renders a draft, has the art director judge it, and renders the final.
5. The film plays the clips as rendered. `qa` fails its `World render` row on a missing, draft, or outdated world render. It does not notice that a film render is older than the world render, so render the film again after a new world render.

The contact sheet shows the world shots and the state of the world render, and Meridian's floor plan and camera views open from the board ([docs/board.md](board.md#production)). The plan of the plates is that of the last `world plates` run that planned or rendered something (with `--set`, only that set); an episode's is on the series' page.

## Commands

```bash
npm run cli -- world plates projects/my-video --set server-room --plan   # solve every plate view
npm run cli -- world plates projects/my-video                            # render the plates
npm run cli -- world plates --series my-series                           # the plates of a series canon
npm run cli -- world shots projects/my-video --json                      # frames and anchors per world shot
npm run cli -- world render projects/my-video --plan                     # solve every camera, render nothing
npm run cli -- world render projects/my-video --draft                    # 640x360
npm run cli -- review-image projects/my-video --world shot-007           # art-director verdict
npm run cli -- world render projects/my-video                            # final quality
npm run cli -- meridian run -- catalog --json                            # Meridian's own command line
```

- `world plates` skips plates that are current. `world render` renders all world shots at once and renders nothing while the world render of the asked quality is current.
- `--draft` is refused while a final world render is current.
- A refused run names the set, plate, or shot and keeps the earlier files.
- An episode takes its sets from the series canon, so its plates are rendered with `--series`.
- `meridian run` passes its arguments to Meridian. The commands of Meridian's own CoreSlopper adapter are refused.

## Files

| Files | What they hold | In git |
|---|---|---|
| `sets/<set>/world/` | The set world: venue file, prefab libraries, references | Text files yes; `assets/` and `.meridian/` no |
| `sets.yaml` | `world` on the set, `view` on each rendered plate | Yes |
| `sets/<set>/plates/<plate>.png`, `sets/<set>/world-plates.json` | Rendered plates and what they were rendered from | No |
| `assets/worlds/<shot>.yaml` | World direction: camera, moving parts, effects, light switches, timed by frame or anchor | Yes |
| `assets/worlds/<shot>.16x9.mp4`, `<shot>.9x16.mp4`, `render.json`, `stage.json` | Clips, their record, and Meridian's stage record | No |
| `review/worlds/plates.html`, `shots.html` | Meridian's plan viewers | No |

The models and images a set world references are not committed, so back them up yourself. With `CORESLOPPER_MEDIA_DIR`, a project's `assets/` lives outside the repository, and its world directions are not committed either.

## Draft and final quality

A draft is Meridian's draft profile at 640x360. A final render uses the master format's short side and `meridian` in `config/defaults.yaml` (48 samples, 512 rays, CRF 14).

Measured on 2026-12-19 under WSL2 with an RTX 5070 Ti:

| Run | Time |
|---|---|
| Planning 4 shots in 2 sets (no GPU) | under 5 s |
| Draft of those 228 frames in 16:9 and in 9:16 | 22 s |
| One 1920x1080 still | a few seconds |
| Final quality at 1920x1080 | about 2 s a frame and orientation |

So a 4-second world shot at 30 fps takes about 4 minutes per orientation in final quality. An integrated GPU or the CPU is many times slower. Meridian and a local ComfyUI share one GPU: do not render while a local generation batch runs.

## Continuity across episodes

An episode's world render starts where an earlier one left the set: a door that was opened stays open, and a light that was switched off stays off.

- The state comes from the nearest earlier episode of the series whose stage record (`assets/worlds/stage.json`) names one of this episode's sets. Only that one record is read; a set it does not name starts at rest. Particles are not carried over.
- The stage record is not committed. On a fresh clone, render the earlier episode first, or the later one starts at rest.
- The run is refused when a set no longer matches the earlier render (for example because its set world changed), or the earlier stage record cannot be read. Render the earlier episode again, or pass `--fresh` to start every part at rest.
- `--fresh` is not remembered. A later `world render` without it continues from the earlier episode and renders again, so pass it every time.
- Music videos and memes always start at rest.

### A new Meridian version

An update of the workflow can pin a new version; the current one is 0.6.0. `doctor` then warns, and `meridian install` replaces the installation. Until then the old version stays in use, but it refuses the keys it does not know (0.3.0: `switches`, `portrait`, `focus`, `window`, `lock_eye_at`, `pitch_arc`, `reflector`).

- Rendered plates and finished films stay as they are.
- The next `world render` of a production renders its world shots again.
- A new version can build a set differently. A later episode is then refused: run `world render` on the earlier episode again, then on the later one, or run the later one with `--fresh`.

## Reusing a set

The set library carries set worlds ([docs/board.md](board.md#sets)). In the library, the whole `world/` folder stays out of git.

- `set import` takes a set's world into a library entry that has none. An entry keeps its first set world. Links inside a set world are refused.
- `set use <target> <id>` copies the set world with the set; `--plan` lists the files first. A set that already names a set world keeps its own, even if its files are gone; new plates are still added. A library set whose world files are missing is refused.
- When `set use` gives an existing set its set world, only plates whose image is still the library's get a plate view.
- A set with a set world needs an id of a lowercase letter, then at most 47 lowercase letters, digits, `-` or `_`, and no device name such as `con`.
- `set use` copies plate images but no credit record. Run `world plates` there before you release.

## Licenses and credits

Meridian is MIT-licensed. You install it; coreslopper does not ship or vendor it ([docs/THIRD_PARTY.md](THIRD_PARTY.md)).

You are responsible for the rights to the images and models you put into a set world. The agent uses only your own references and records each with the credit and rights you give (`meridian run -- ref-add … --credit "…" --rights own|licensed|project`).

The release texts name the `credit` of the references behind your world shots and rendered plates, from `assets/worlds/render.json` and `sets/<set>/world-plates.json`. When a record is missing or cannot be read, `release` lists a TODO: run `world render` (world shots) or `world plates` (plates; `--series` for an episode) and release again. After you remove a set's world shots, its credits stay until the next `world render`.
