# Meridian spike (feature `meridian`)

Run on 2026-12-19 under WSL2 (Ubuntu 24.04, Mesa 25.2.8, uv 0.13.7, Python 3.12.3) on a machine with an NVIDIA
RTX 5070 Ti (16 GB) and an AMD integrated GPU. Meridian Studio 0.3.0, tag `v0.3.0`, commit `e1913cc`, cloned from
`https://github.com/hemi1986/meridian`. Every command ran from the clone as `python studio.py <command> --json` in a
uv environment built from its `requirements.txt`. The media stayed outside the repository.

## Result

**Meridian installs and renders under Linux and WSL without a change, from a storyboard-shaped input to one clip per
shot in landscape and portrait, and to a still of a set. Under WSL it needs two environment variables to reach the
NVIDIA GPU.**

## Install

`uv venv --python 3.12` and `uv pip install -r requirements.txt` succeed on Linux; the file pins the versions of the
tested Windows run. `doctor --cpu --json` and `doctor --json` both answer `ok: true`. ffmpeg comes with
`imageio-ffmpeg`.

## Which device renders under WSL

`doctor --json` names the device in `gpu` and the OpenGL version in `opengl`.

| Environment | `gpu` | `opengl` |
|---|---|---|
| none | `llvmpipe (LLVM 20.1.2, 256 bits)` – the CPU | 4.5 |
| `GALLIUM_DRIVER=d3d12` | `D3D12 (AMD Radeon(TM) Graphics)` – the integrated GPU | 4.6 |
| `GALLIUM_DRIVER=d3d12`, `MESA_D3D12_DEFAULT_ADAPTER_NAME=NVIDIA` | `D3D12 (NVIDIA GeForce RTX 5070 Ti)` | 4.6 |

Meridian reports `ok: true` on all three, so `ok` alone does not say that a render will be fast. On the integrated
GPU the light bake of the ORBITAL world at 512 paths took 447 s; on the RTX the whole run below took 16 s.

## Runs on the RTX

| Run | Command | Frames | Wall time |
|---|---|---|---|
| Smallest scene, draft | `run fixtures/gauge.yaml --profile draft --out <dir>` | 24 at 640x360 | 10 s |
| Sets from a storyboard, no GPU | `stage fixtures/pump-story.yaml --out <dir>` | – (2 sets, 4 shots, 228 frames planned) | under 5 s |
| The staged production, draft | `produce <dir>/production.yaml --profile draft --strict --out <dir2>` | 228 in 16:9 and 228 in 9:16, at 640x360 | 22 s |
| A still of a staged set | `frame <dir>/sets/intake-hall --profile master --frame 0 --out plate.png` | 1 at 1920x1080 | a few seconds |
| ORBITAL, final quality | `render projects/orbital --profile master --samples 48 --rays 512 --frames 280:288` | 8 at 1920x1080 | 16 s, about 2 s a frame |

At about 2 s a frame, a world shot of 4 seconds at 30 fps takes about 4 minutes per orientation in final quality.

## What a run writes

- `stage --out <dir>`: `stage.json`, `production.yaml` (with `portrait: true` and `coreslopper: false`), `Plan.html`,
  and per set `sets/<name>/studio/scene.yaml`, `coverage.json`, `takes.yaml`, `snapshot.json`.
- `produce --out <dir2>`: `production.json`, `Studio.html`, and per orientation (`16x9/`, `9x16/`) the silent film,
  `clips/shot-001.mp4` … one per shot in the order of the cut, `manifest.json`, `qa.json`, `review.jpg`.
- `production.json` `edit.shots[]` names for every clip its `id` (`shot-001` …), the stage file's shot name in
  `original`, its `world`, `frames` and `offset`; the clip numbers follow the cut, not the stage file's shot names.
- Each orientation's `manifest.json` lists `clips` with file, frame range and SHA-256, and `references`.
- `frame` on a set folder written by `stage` writes a PNG at the profile's size.

## Meridian 0.6.0

Checked on 2026-12-22 with tag `v0.6.0`, commit `16a5856`, on Mesa's CPU renderer (`llvmpipe`); not yet on the GPU.

- `requirements.txt`, the answers of `doctor`, `stage`, `produce`, `frame` and `references`, and the files they write are
  as coreslopper reads them. `stage` also writes `checklist.yaml`, which coreslopper ignores. `Plan.html` still loads
  nothing from outside.
- `world plates`, `world render --plan` and `world render --draft` ran against the real program: a set with rain, haze
  and a light circuit, two shots (18 frames) in both orientations. A switch on a downbeat went out on exactly that
  frame, and `stage.json` held the level in `lights_out`.
- `pump-story.yaml` of 0.3.0 stages unchanged. Its 0.3.0 `stage.json` does not match a 0.6.0 build: `physical set differs
  from --match`, the refusal coreslopper already turns into "render that episode again, or run with --fresh".
- A take has new keys: `portrait`, `pitch_arc`, `focus`, `window`, `lock_eye_at`, `reflector`, `switches`. The world
  direction takes them all, a plate view `portrait` and `focus`.
