---
topic: meridian-studio
question: "What does Meridian Studio 0.3.0 offer an external caller that installs it, builds reusable 3D sets from data files, renders per-shot clips in landscape and portrait and still frames, and carries state from one film to the next – and what are its limits?"
created: 2026-12-19
retrieved: 2026-12-19
expires: 2027-12-19
stack: ["meridian@0.3.0 (tag v0.3.0, e1913cc)", "python@3.12", "moderngl@5.13.0", "OpenGL >= 4.3", "node@22 on Linux/WSL2"]
---

# Research: meridian-studio

## Question
What does Meridian Studio 0.3.0 offer an external caller to (a) install, (b) build reusable 3D sets from data, (c)
render per-shot clips (16:9 and 9:16) and stills, (d) carry state between films, and what are its limits?

Method: the researcher read a local checkout of tag v0.3.0; nothing was executed. All sources are Tier 1 (the tool's
own code and docs). Source prefix: **B = https://github.com/hemi1986/meridian/blob/v0.3.0/** (for example
B+`meridian/cli.py`). What was measured by running the tool is in `docs/research/meridian-spike/README.md`.

## Findings

### F1 – CLI conventions, output and exit codes
- **Statement:** Entry point is `python studio.py <command>` (B+`studio.py`, calls `meridian.cli.main`). `studio.cmd` is Windows-only and requires `.venv\Scripts\python.exe`. Exactly one JSON object goes to stdout: `{"ok": true, **response}`. A response may carry `ok: false`, and the exit code is then 3. Progress goes to stderr (`io.log`). `--json` is stripped from argv and is accepted anywhere. Without it the same JSON is pretty-printed (indent 2); with it, compact. Errors are JSON on stdout too: `{ok:false, error:<ExceptionType>, message, issues?}`, with pydantic `issues`, exit 2. Ctrl-C prints `{ok:false,error:"interrupted",...}` and exits 130. `--help` and `--version` use argparse's own exit 0 and plain text. `MERIDIAN_DEBUG=<non-empty>` re-raises the exception with a traceback.
- **Codes:** 0 = executed (for `render`/`run`/`produce`/`stage --plan-only` also check `complete` and `rendered`); 2 = invalid call, input, media or runtime error; 3 = a check returned a negative result (`ok:false` with `report`/`check`/`blocked`/`stage`); 130 = interrupt. The table is in B+`docs/Vertraege.md` (CLI) and B+`docs/Szenenbau.md` (last paragraph).
- **Paths:** Relative CLI paths resolve against the caller's cwd (`Path.resolve()`). Paths inside data files are relative to the containing file or project folder and must stay inside it (`io.local`: no absolute path, no drive, no `..`, symlinks resolved).
- **`complete`:** Present in `render`/`resume`/`run` and `produce`. `produce --plan-only` returns `ok:true, complete:false` (B+`docs/Produktion.md` line 16). `stage` returns `rendered:false`.
- **Source:** B+`meridian/cli.py` (`main`, `execute`), B+`meridian/io.py` (`dumps`, `local`, `log`), B+`docs/Vertraege.md` (CLI table).
- **Retrieved:** 2026-12-19
- **Tier:** 1
- **Confidence:** high
- **Domain-model impact:** none

### F2 – Complete subcommand list (cli.py)
- **Statement:**
  - `doctor` (--cpu): check dependencies, GPU, ffmpeg.
  - `catalog`: list generators.
  - `describe <asset>`: parameter schema of one generator.
  - `schema [kind]`: JSON schema of an input contract.
  - `stage`: storyboard -> reusable sets plus `production.yaml`.
  - `produce`: multi-set cut, clips, player.
  - `frame`: one PNG or EXR.
  - `preview`: render selected frames plus a contact sheet.
  - `sheet`: contact sheet from existing frames.
  - `render`: render missing frames and encode if complete.
  - `resume`: same as `render`.
  - `review`: photometric QA.
  - `status`: count missing frames.
  - `run`: check, compile, bake, render, QA and deliver for one world.
  - `check`: spatial check of cameras.
  - `compile`: geometry cache and expanded scene.
  - `plan`: shot list, object graph.
  - `inspect`: poses at a frame.
  - `validate`: schema check.
  - `bake`: indirect light.
  - `freeze`: portable snapshot.
  - `references`: verify local inputs.
  - `ref-add`: copy a local reference or GLB into a project.
  - `study`: probe media.
  - `coverage`: choose paired lens sequences.
  - `scout`: search camera moves.
  - `screen`: review player.
  - `mix`: add a PCM track to a silent MP4 without re-encoding the picture.
  - `pack-plate` / `inspect-plate`: RGBA(+depth) plates.
  - `slots` / `board` / `suggest` / `publish` / `handoff`: CoreSlopper adapter commands.
  - `init <dir> [--template orbital]`: copy a built-in sample project.
  - `skills [--dest]`: export agent skills.
- **Source:** B+`meridian/cli.py` (`PROJECTS`, `parser`).
- **Retrieved:** 2026-12-19
- **Tier:** 1
- **Confidence:** high
- **Domain-model impact:** none

### F3 – `doctor` / `doctor --cpu`, OpenGL context
- **Statement:** `doctor --cpu` opens no OpenGL. It returns `{version, python, ffmpeg (imageio_ffmpeg.get_ffmpeg_version()), packages{numpy,Pillow,scipy,moderngl,numba,pydantic,PyYAML,jsonschema}, gpu_checked:false}`. Plain `doctor` adds `gpu` (GL_RENDERER), `opengl` (GL_VERSION) and `ssbo_max` (GL_MAX_SHADER_STORAGE_BLOCK_SIZE).
- **Context:** `light.context()` calls `moderngl.create_standalone_context(require=430)`. On any exception, and only if `sys.platform == "linux"`, it retries with `backend="egl"`. If both fail, an exception becomes exit 2 JSON. GL >= 4.3 is the only version enforced, by moderngl `require=430`. There is no Python version check in the code.
- **Device selection:** No device option or environment variable exists in the Meridian code. The only `getenv` in the package is `MERIDIAN_DEBUG`. `studio.py` sets defaults for `OPENBLAS_NUM_THREADS=1`, `OMP_NUM_THREADS=1` and `PYTHONUTF8=1`.
- **Source:** B+`meridian/cli.py` (`doctor`), B+`meridian/light.py` lines 25-33, B+`studio.py`.
- **Retrieved:** 2026-12-19
- **Tier:** 1
- **Confidence:** high (code). The default moderngl backend on Linux (X11 vs EGL) is a moderngl/glcontext detail not checked here, so that part is low.
- **Domain-model impact:** none

### F4 – `stage` options and CLI semantics
- **Statement:** `stage <storyboard> (--out DIR | --plan-only) [--match STAGE.json] [--carry] [--cache DIR]`. `--out` and `--plan-only` are mutually exclusive and one is required. A violation raises an argparse error, exit 2.
  - **`--out`:** Must not exist (`ValueError "use a new output directory separate from the cache"`). It also must not contain `--cache`. The parent is created. The result is built in a `.stage-*` temp dir next to `--out`, then renamed, so there is no partial output on failure.
  - **`--plan-only`:** Writes nothing. Returns `{ok:true, rendered:false, plan:<stage.json content>}`.
  - **`--cache`:** Shared CPU geometry cache. Without it a temp cache is deleted afterwards.
  - **Blocked result:** If a set cannot be solved or a spatial check fails (16x9 and 9x16, `warnings` count as failure), the response is `{ok:false, world, blocked|check, report, message}` with exit 3. Input and constraint errors (unknown anchor, `must_see` landmark, `--match` mismatch, `requires`) raise, so exit 2.
  - **Success:** `{ok, rendered:false, folder, report:<out>/stage.json, production:<out>/production.yaml, viewer:<out>/Plan.html, frames, shots, sets, matched}`.
- **Source:** B+`meridian/cli.py` lines 69-78, B+`meridian/staging.py` (`stage`, `build_world`), B+`tests/test_staging.py` (exit codes 2/3).
- **Retrieved:** 2026-12-19
- **Tier:** 1
- **Confidence:** high
- **Domain-model impact:** none

### F5 – Stage input schema (`Storyboard`, `Take`)
- **Statement:** Top level: (`extra=forbid` everywhere; duplicate YAML keys, YAML aliases and non-string keys are rejected; YAML files are limited to 16 MiB):
  - `version`: 1.
  - `id`: `^[a-z][a-z0-9-]{0,47}$`.
  - `title`: 1-120 characters.
  - `fps`: strict int 1-120, default 24.
  - `sets`: map `Name -> relative path string`, 1-128 entries.
  - `requires`: `{set: {object: {pos:[x,y,z], rot:[x,y,z]}}}`, optional.
  - `shots`: 1-999 takes.
  - Every declared set must be used by a shot and every shot's `world` must be declared. Shot ids must be unique. Reserved device names (con, nul, aux, prn, com0-9, lpt0-9) are refused for `id`, set names and shot ids.
- **`Name`:** `^[a-z][a-z0-9_-]{0,47}$`. **`Anchor`:** `Name` or `Name:Name`.
- **Per shot (Take):**
  - `shot` (Name), `world` (Name, required), `label` (1-80, optional).
  - `frames`: strict int 2-100000, required.
  - `note`: 3-600 characters, required.
  - `target`: Anchor, required.
  - `mode`: hold|orbit|approach|depart|cross|crane, default orbit.
  - `include`: <=32 Names.
  - `must_see`: <=16 Anchors.
  - `left_of`: [Anchor, Anchor].
  - `front_deg`: 0<x<=90.
  - `safe_margin`: default 0.025, 0<=x<0.5.
  - `min_transmission`: default 0.55, 0-1.
  - `fill`: default 0.65, 0.1-0.98.
  - `yaw`: default 24, unbounded.
  - `pitch`: default 16, +-86.
  - `sweep`: default 27, +-270.
  - `roll`: +-180.
  - `fov`: default 39, 8-91.
  - `travel`: default 0.42, 0-4.
  - `arc`: default 80, 0-180.
  - `radius`: >0.001, <=280, optional (estimated if absent).
  - `bias`: [x,y,z], optional.
  - `iris_mm`: 0-170.
  - `refs`: list of `^r[0-9a-f]{6,32}$`.
  - `actions`: <=128 of `{object, start (default 0), end, pos, rot}`, with 0<=start<end<frames.
  - `effects`: <=128 Emitters, with `stop` <= shot frames.
  - `layer`: must be absent or null.
- **Not present:** There is no per-shot `portrait`, `camera` or `requires` field. `requires` is top-level. Both a 16:9 and a 9:16 lens are always solved for every shot. A key not in the list fails validation with exit 2.
- **Emitter:** `id`, `kind` steam|smoke|dust|sparks, `start`/`stop` (shot-relative, stop exclusive), `pos`, `rot`, `attach`, `seed`, `rate`, `life`, `radius`, `density`, `extent`, `velocity`, `wind`, `tint`, `warmup`.
- **Source:** B+`meridian/staging.py` (`Take`, `Storyboard`, `Action`), B+`meridian/coverage.py` (`Intent`), B+`meridian/director.py` lines 13-27 (`Move`), B+`meridian/spec.py` (`Name`, `Anchor`, `Emitter`). Run `schema stage` for the authoritative JSON schema.
- **Retrieved:** 2026-12-19
- **Tier:** 1
- **Confidence:** high
- **Domain-model impact:** none

### F6 – Venue (set) file schema and set-file location rule
- **Statement:** Venue keys: (`Venue`):
  - `version`: 1.
  - `seed`: 0..4294967295.
  - `environment` (required): `sun` (required vector), `sun_rgb`, `ambient`, `fill`, `sky`, `exposure` +-8, `bloom`, `grain`, `planet`, `panels` (<=8), `panes` (<=16).
  - `floor`: `{size:[w,d] each 0.01<x<=500, height, gap (0-20, default 0.08), keep_clear:[[xmin,zmin,xmax,zmax]...] (<=128), survey:{source, corners:[4 pixel pairs]}}`.
  - `hall`: `{wall, stripe, frame (6-hex), windows}`. It builds `room.works@1` from the floor, so it needs `floor` with width 6-36, depth 6-60, height 3.4-12.
  - `camera_inside`: default true, which confines cameras to the floor box.
  - `objects` (<=512): scene Objects `{id, asset "name@N", params, attach, pos, rot, seed, motion, refs}`.
  - `assembly`: `{version:1, libraries, prefabs, placements:[single|grid|ring|scatter]}`.
  - `libraries` (<=32 Names), `place` (<=512).
  - `swatches` (<=128): `{source, object, field, box}`, patch <= 1,048,576 pixels.
  - `references`: map of RefId -> role.
- **`place` items:** `{id, asset+params | prefab, count 1-512, zone (any|back-left|back|back-right|left|center|right|front-left|front|front-right), at:[x,z] | pixel:[x,y], yaw -360..360, refs}`.
- **Constraints:** `place` and `hall` need `floor`. An empty set is an error. Max 512 objects after expansion. `place` refuses plate, actor and dock families (`library.plate@1`, `library.actor@1`, `port.active@1`). `at` and `pixel` pin exactly one item (`count` 1, no zone).
- **Location rule:** `sets.<name>` is resolved with `io.local(<storyboard dir>, value)`. It must be relative, without `..`, and inside the storyboard's directory after symlink resolution. Prefab libraries are loaded from `<set file dir>/studio/prefabs/<lib>.yaml`. References come from `<set file dir>/references.yaml`, `studio/studies.json` and `assets/references/<file>` (flat, no subfolders).
- **Source:** B+`meridian/venue.py` (`Venue`, `Place`, `expand`, `bindings`), B+`meridian/layout.py` (`Floor`, `Zone`, `Survey`), B+`meridian/catalog.py` (`HallFinish`, `EngineHall`), B+`meridian/assembly.py` (`load_prefabs`), B+`meridian/spec.py` (`Environment`, `Object`), B+`meridian/staging.py` (`build_world`).
- **Retrieved:** 2026-12-19
- **Tier:** 1
- **Confidence:** high
- **Domain-model impact:** none

### F7 – Files written by `stage --out`
- **Statement:** `<out>/` contains:
  - **`stage.json`** `{version:1, id, title, fps, frames, matched[], shots[], sets{}}`.
    - Per shot: `cut_id` ("shot-NNN", 1-based in storyboard order), `world`, `shot`, `label` (defaults to the shot name), `target`, `note`, `must_see`, `include`, `safe_margin`, `min_transmission`, `front_deg`, `film:[start,end)`, `local:[start,end)`, `effects[]`, `actions[]` (each with `film` and `local` ranges), `lenses{"16x9","9x16": {move, visible_min, screen_mean, landmarks?}}`.
    - Per set: `signature` (sha256 hex), `seed`, `placements`, `state_in`, `state_out`, `floor`, `pixel_to_floor`, `swatches`, `objects`, `triangles`, `references`, `source`, `checks{16x9,9x16}`.
  - **`sets/<name>/`** (written by `freeze` plus extras):
    - `studio/scene.yaml`: the resolved scene with explicit absolute local timing and both `camera` and `portrait` keys per shot.
    - `references.yaml` and `assets/references/*`: only if the set uses references.
    - `snapshot.json`: sha256 of all files.
    - `coverage.json`: candidate and decision report.
    - `takes.yaml`: chosen paths (`timing: absolute`).
  - **`production.yaml`:** `version 1, id, title, portrait:true, coreslopper:false, sets:{name:{project:"sets/<name>"}}, edit:[{world, shot, label}]`. It has no `audio`, `credit` or `note`.
  - **`Plan.html`:** one HTML file with CSS, JS and data inlined (the `<` `>` `&` characters of the JSON are escaped). It makes no network fetch and has no external `src`/`href`, but it needs JavaScript (a `<script>` renders the plan). It is a schematic floor plan and frame view, not a render.
- **Cache:** The stage output has no `.meridian` cache unless `--cache` points elsewhere.
- **Source:** B+`meridian/staging.py` (`stage`, `Storyboard.timeline`, `build_world`, `preflight`), B+`meridian/workspace.py` (`freeze`), B+`meridian/floorplan.py` (`page`), B+`meridian/viewer/stage.html`.
- **Retrieved:** 2026-12-19
- **Tier:** 1
- **Confidence:** high
- **Domain-model impact:** none

### F8 – Per-world clocks and film vs local time
- **Statement:** Each set (world) has its own clock: shots of the same world are concatenated in storyboard order, so `local` is the frame range inside that world's frozen scene. `film` is the position in the final cut. When the cut leaves a world and returns, its time resumes where it stopped (RESTDRUCK example: hall film frames 0-119, control 120-167, hall resumes at film 168 = local 120). Moving objects (`actions`) are written as `PathMotion` keys on the set's local clock. Particles, running video, skeleton clips and free motion functions restart with the new world time on a later film.
- **Source:** B+`meridian/staging.py` (`timeline`, `animate`), B+`docs/Szenenbau.md` ("Kontinuität und Kamerawahl").
- **Retrieved:** 2026-12-19
- **Tier:** 1
- **Confidence:** high
- **Domain-model impact:** none

### F9 – `--match`, `--carry`, `requires` (continuity between films)
- **Statement:** `--match <stage.json>`:
  - The file must be a `stage.json` with `version==1` and a `sets` map. Otherwise exit 2.
  - Only sets whose names appear in both files are compared. Their 64-hex `signature` must equal the newly computed one, else exit 2 `"<name>: physical set differs from --match. Check placement, assets, light and seed"`.
  - If no set name overlaps, exit 2 `"no matching set names in --match"`. Extra new sets are allowed.
- **The signature is** `digest("set-1", seed, per-object {mesh key, mount, pos, rot, set motion}, floor, environment, texture refs)`. Shot list, cuts, cameras and storyboard `actions` are excluded. Mesh keys include a checksum of `geo.py`, `generators/hardware.py` and the generator's module, so a signature is tied to the same Meridian generator code (docs: "derselbe Generatorstand").
- **`--carry`:** Requires `--match`, else exit 2 `"--carry requires --match stage.json"`. For each matched set, `state_out` must exist in the old `stage.json`, else exit 2. `state_out` maps object -> `{pos, rot}`, the last pose of every object driven by storyboard `actions`. It becomes frame-0 of that object's path in the new film (`state_in`). Layout is measured at rest pose, so a carried open lid does not move the base. A carried object must not have set-level `motion` and must not be an automatic group base.
- **`requires`:** Top-level `{set: {object: Pose}}` is compared for exact equality with the carried opening state. Without `--match --carry`, or on any difference, exit 2 `"... missing or different opening pose. Check --match and --carry"`.
- **Not carried:** Anything outside `state_out`: particles, running video, skeleton clips, free motion functions, set-level motion, object poses not driven by `actions`. State lives only in the caller-kept `stage.json`.
- **Source:** B+`meridian/staging.py` (`stage`, `animate`, `preflight`), B+`meridian/venue.py` (`extents`), B+`docs/Szenenbau.md` lines 139-141, B+`tests/test_staging.py` (lines 182-204, 278-367).
- **Retrieved:** 2026-12-19
- **Tier:** 1
- **Confidence:** high
- **Domain-model impact:** none

### F10 – `produce`: options and production.yaml
- **Statement:** Command: `produce <production.yaml|json> [--plan-only] [--out DIR] [--cache DIR] [--strict] [--profile draft|preview|master|uhd (default preview)] [--height N] [--samples N] [--rays N] [--atlas 1024|2048|4096|8192] [--shutter DEG (144)] [--hdr] [--gi baked|hybrid|path (default hybrid)] [--no-reflections] [--crf N (default 15, allowed 0-30)]`.
  - There is no `--portrait`, `--frames`, `--shots` or `--force`. Portrait comes from the file (`portrait: true`). `--out` is required unless `--plan-only`.
- **Production schema:** `version:1, id (^[a-z][a-z0-9-]{0,47}$), title (1-120), sets{Name:{project, coverage?}} (1-128), edit[{world, shot, label?(1-80), note?(3-600)}] (<=999), audio? (PCM WAV path), credit? (<=1600), portrait:false, coreslopper:true`.
  - All paths are relative to the production file's folder and must stay inside it.
  - All worlds must have the same fps. `edit` may reorder or repeat whole source shots.
- **`portrait: true`:** Adds a second canvas `9x16`. Every used shot needs a portrait lens (stage always creates one). `hdr` is forced off for the portrait canvas.
- **`coreslopper: false`:** Skips the CoreSlopper `handoff`: no `CoreSlopper/` folder and no `handoff.json` link, and the integration kit files are left out of the cache key.
- **`--hdr`:** Also produces `16x9/<id>-hdr.mp4` (HEVC Main 10, PQ), 16:9 only.
- **`--strict`:** Spatial-check warnings and photometry warnings become blocking.
- **Source:** B+`meridian/cli.py` lines 139-146, 200-236, B+`meridian/production.py` (`Production`, `Cut`, `produce`, `_films`), B+`docs/Produktion.md`.
- **Retrieved:** 2026-12-19
- **Tier:** 1
- **Confidence:** high
- **Domain-model impact:** none

### F11 – `produce` outputs, numbering, codec, reuse
- **Statement:** Layout: (`<out>/`):
  - `16x9/<production id>.mp4` (silent master), `16x9/clips/shot-NNN.mp4`, `16x9/manifest.json`, `16x9/qa.json`, `16x9/review.jpg`.
  - The same set of files under `9x16/` when `portrait: true`.
  - `Studio.html` (review player), `production.json`.
  - `credits.json` (conditional, see F16), `cameras/<set>.json` (only for sets with `coverage`).
  - With `audio`: `<id>-16x9.mp4` (and `-9x16`, `-hdr`) next to `Studio.html`.
- **Clip numbering:** `shot-NNN` counts the **edit position** across all worlds (`shot-001` ... `shot-999`, 1-based). With stage's production.yaml it equals `stage.json shots[].cut_id`. The storyboard's own shot name is in `production.json` `edit.shots[].original`.
- **`production.json`:** `version, key, source, edit{id, title, fps, shots[{id:"shot-NNN", world, original, offset (start frame in the source world), frames, label, note, layer}], length}, profiles{16x9[,9x16]: Profile fields}, crf, worlds{set: identity}, audio (sha256|null), coreslopper, films[], files{relative path: sha256}}`.
- **`manifest.json` (per canvas):** `id, key, source, geometry, settings, size [w,h], fps, frames, clips{shot-NNN: {file:"clips/shot-NNN.mp4", sha256, range:[a,b]}}, master, sha256, references[], hdr?`.
- **Clip encoding:**
  - libx264, `-preset medium`, `-crf` N (default 15), `-threads 1`, `-g fps*2`, `+faststart`, `-an`.
  - 8-bit yuv420p, limited range.
  - `color_primaries=bt709`, `colorspace=bt709`, `color_trc=iec61966-2-1` (sRGB transfer, not bt709).
  - Exactly `frames` frames at the scene fps (the storyboard `fps`). Verified after encoding (frame count, size, fps within 0.01, codec h264, no audio).
- **Reuse:**
  - Cached PNG frames are content-addressed and sha256-verified, so interrupted runs resume by repeating the same command.
  - If `--out` exists it is treated as a resume target. The same `key` plus unmodified files gives `{complete:true, reused:true, key, films, player, manifest}` without rendering.
  - A different key, or a changed file, gives exit 2 (`"a different production exists here, choose a new output"` / `"preserving modified production file ..."`). Any change of settings, geometry, crf, audio or Meridian exporter code changes `key`, so a new `--out` is needed.
  - The result is built in `.produce-*` next to `--out` and renamed only on success.
- **Cache locations:** Default store per set is `<set folder>/.meridian` (frames, meshes, bvh, light). The edit-level cache is `<production.yaml dir>/.meridian`. `--cache` overrides both. No cache path may lie inside `--out`.
- **Gate failures:** Flat frames (luma std < 0.009) or missing frames are errors, so `{ok:false, stage:"review", format, report}` with exit 3 even without `--strict` (the frames stay cached). Warnings (more than 17% near-white pixels, mean luminance jump > 0.093, identical adjacent frames) block only with `--strict`. A spatial check failure gives `{ok:false, stage:"check"}` with exit 3.
- **Source:** B+`meridian/production.py` (`_films`, `produce`, `_resume`, `Edit`), B+`meridian/delivery.py` (`RenderJob.encode`, `export`, `verify_video`), B+`meridian/quality.py` (`photometry`).
- **Retrieved:** 2026-12-19
- **Tier:** 1
- **Confidence:** high
- **Domain-model impact:** none

### F12 – `frame`, `preview`, `sheet`, size, profiles
- **Statement:** `frame <set folder|scene file> --frame N [--out X.png|X.exr] [--portrait] [--cache DIR] [--profile ...] [--height] [--samples] [--rays] [--atlas] [--shutter] [--gi] [--no-reflections]]`.: `--frame` is required and is the **world-local** absolute frame (`stage.json shots[].local[0] + k`), not the film frame. A folder is read as `<folder>/studio/scene.yaml`, so `<stage out>/sets/<name>` works (a scene file path also works). A frame outside the world raises exit 2.
  - **Output:** Without `--out` the file is `<cache>/stills/NNNNNN.png` (NNNNNN = frame number, 6 digits). Only `.png` or `.exr` is accepted. PNG is the developed SDR image. EXR is an uncompressed single-part scanline OpenEXR with three linear HALF channels (named B, G, R in the file), the exposed linear sum before the film curve, values may exceed 1. It has no alpha, depth, normal or id channels. `--hdr` is not offered for `frame`. The response is `{file, size:[w,h], frame, linear}`. Frames are not written to the frame cache.
  - **`--portrait`:** Uses the portrait lens of the shot (error if missing).
- **`preview`:** Renders the selected `--frames`/`--shots` (default: first, middle, last frame of each shot plus docking beats) and writes a contact sheet (`--out`, png/jpg/jpeg/webp, `--columns`, `--cell` default 426, up to 200 frames, 1-16 columns, cell 96-2048). `sheet` does the same from existing frames only.
- **Profiles** (`PRESETS` = height, samples, rays, atlas):

| profile | 16:9 size | 9:16 size | samples | rays | atlas |
|---|---|---|---|---|---|
| draft | 640x360 | 360x640 | 2 | 64 | 2048 |
| preview (default) | 1280x720 | 720x1280 | 4 | 128 | 4096 |
| master | 1920x1080 | 1080x1920 | 16 | 256 | 8192 |
| uhd | 3840x2160 | 2160x3840 | 16 | 512 | 8192 |

  - **`--height`:** The short edge in pixels. It must be even, 144-4320. The landscape width is `2*round(height*8/9)`, so 16:9 is exact when height is a multiple of 9 and otherwise approximate (for example 1000 gives 1778x1000). Portrait swaps width and height.
  - **Other limits:** `--samples` 1-256. `--rays` is a multiple of 64 within 64-4096. `--shutter` is 0-360 (default 144). Only 16:9 and 9:16 exist (no 1:1 or other aspect options anywhere in cli, render or director).
- **Source:** B+`meridian/cli.py` lines 21-26, 256-270, 304-325, B+`meridian/render.py` (`Profile`, `Profile.size`), B+`meridian/delivery.py` (`linear_exr`, `sheet`), B+`docs/Renderer.md` ("Profile", "Farbe und Ausgabe").
- **Retrieved:** 2026-12-19
- **Tier:** 1
- **Confidence:** high
- **Domain-model impact:** none

### F13 – Install and platform requirements
- **Statement:** There is no PyPI package and no console-script entry point. `pyproject.toml` only configures ruff. Install = get the source (git checkout or the zip built by `tools/package.py`), create a Python 3.12 environment, and `python -m pip install -r requirements.txt`, then `python studio.py doctor --json`. `setup.cmd` is a Windows-only helper (uv, `.venv`, then `doctor`). No `setup.sh` exists.
- **Pinned packages** (requirements.txt, header "vollständiger Stand des getesteten Windows-Laufs"): annotated-types 0.8.0, attrs 26.1.0, glcontext 3.2.0, imageio-ffmpeg 0.8.2, jsonschema 4.26.0, jsonschema-specifications 2025.9.1, llvmlite 0.50.0, mapbox-earcut 2.1.0, moderngl 5.13.0, numba 0.68.1, numpy 2.2.6, pillow 13.0.0, pydantic 2.14.3, pydantic-core 2.50.4, pyyaml 6.0.3, referencing 0.37.0, rpds-py 2026.9.1, scipy 1.18.1, typing-extensions 4.16.0, typing-inspection 0.4.5.
- **ffmpeg:** Comes from the `imageio-ffmpeg` wheel (`get_ffmpeg_exe`). No system ffmpeg is used. Encoding is libx264 (HEVC for `--hdr`).
- **Platforms:** README says "Getestet unter Windows mit einer RTX 5070 Ti, Python 3.12 und FFmpeg" and requires "OpenGL 4.3 mit Compute-Shadern und ausreichend Speicher". The docs mention Linux/other platforms only as "`python studio.py` in der Python-3.12-Umgebung". The code has a Linux EGL fallback (F3). The docs say nothing about macOS (which has no OpenGL 4.3, from general knowledge) or WSL, and make no Linux tested-hardware claim. CPU-only planning (`doctor --cpu`, `stage`, `produce --plan-only`) needs no GPU. Rendering (`frame`, `produce` without `--plan-only`) needs a real OpenGL 4.3 context. Network is only needed at install time. `numba` JIT-compiles on first use (`__pycache__` caches).
- **Source:** B+`requirements.txt`, B+`setup.cmd`, B+`studio.cmd`, B+`pyproject.toml`, B+`README.md` ("Erster Durchlauf"), B+`docs/Szenenbau.md` line 9, B+`tools/package.py`.
- **Retrieved:** 2026-12-19
- **Tier:** 1
- **Confidence:** high for the statements above. The practical outcome on WSL2 is not verifiable from the sources.
- **Domain-model impact:** none

### F14 – Geometry generators, project data, catalog, schema, describe
- **Statement:** Generators: They live only in the installed package (`meridian/generators/*.py`, registered in `catalog.ASSETS`). A project folder can carry **data only**. Docs: "Aus einem Projektordner werden Daten gelesen. Generatorcode wird nur aus den installierten Studiomodulen importiert." The `spec.py` docstring says "No project-time Python, URLs or templates run." A new generator means editing Meridian's own source (skill `studio-generator`).
- **A project/set folder CAN carry:** `studio/prefabs/<lib>.yaml` (`Prefabs`, <=128 prefabs, no nesting), inline `assembly` and `prefabs`, `references.yaml` plus `assets/references/` (images, GLB), `studio/studies.json` (role bindings), `studio/scene.yaml`, `studio/direct.yaml`, `studio/coverage.yaml`.
- **GLB path:** `ref-add <set folder> file.glb --role mesh --origin ... --use ... --credit ... --rights own|licensed|project --bind`, then asset `library.glb@1` with `params {source:<id>, origin: authored|center|base, scale}`. Render roles (texture, mesh, plate) need `rights != study` and a pinned sha256. GLB is a strict self-contained binary subset: OPAQUE or MASK only, no Draco or external resources, <=256 MiB, <=2M vertices, <=2M triangles, <=128 imported materials per scene. Also `library.actor@1` (GLB with skeleton or morphs) and `library.plate@1` (`.mplate` RGBA(+depth) footage).
- **`schema <kind>`** kinds: scene, story, stage, venue, effect, assembly, prefabs, direction, reference, move, coverage, production, plate (default scene).
- **`describe <asset>`:** `{summary, parameters (JSON schema), defaults, family, anchors}`. `catalog` returns `{assets:{id: doc}}`.
- **Catalog ids (29, all `@1`):** room.works, works.pump, works.wheel, works.pointer, works.selector, works.lever, works.pilot, works.case, station.console, station.observation, library.plate, library.actor, library.glb, audio.recorder, audio.reel, audio.needle, room.booth, station.habitat, station.terminal, station.power, port.active, ship.cargo, ship.ferry, kit.girder, kit.antenna, kit.array, kit.panel, kit.cable, kit.solid.
  - `kit.solid@1`: shapes box|cylinder|ellipsoid|casing|torus, surfaces paint|steel|foil|glass|light|alloy|tile|grille|coat|fibre, `color` 6-hex.
  - `kit.panel@1`: rect|disc plate with ASCII labels.
  - `kit.cable@1`: path of 2-128 points.
- **Source:** B+`meridian/catalog.py` (`ASSETS`, `Recipe.describe`), B+`meridian/cli.py` (`schema`), B+`docs/Entwicklung.md` line 28, B+`docs/Vertraege.md` ("GLB"), B+`meridian/glb.py`, B+`meridian/spec.py` (module docstring, `Reference`), B+`meridian/workspace.py` (`ingest`), B+`meridian/assembly.py`.
- **Retrieved:** 2026-12-19
- **Tier:** 1
- **Confidence:** high
- **Domain-model impact:** none

### F15 – Licences and attribution
- **Statement:** Code and documentation are MIT (B+`LICENSE`, "Copyright (c) 2026 hemi1986 and Meridian Studio contributors"). The bundled CoreSlopper schemas have a separate MIT notice (B+`schemas/coreslopper/LICENSE`). README states that "für externe Medien gelten deren jeweilige Nutzungsbedingungen".
- **Attribution duties:**
  - The earth textures of the sample project ORBITAL (`projects/orbital/assets/references/earth.jpg` and `scope-clouds.jpg`). Blue Marble (Reto Stöckli, NASA GSFC) and the Solar System Scope cloud map under CC BY 4.0. Docs and README ask to "bewahre diese Angaben bei Weiterverwendung auf".
  - Studies (NASA photographs, a YouTube video) are link-only and not film layers.
  - Bandmaschine's carton GLB is generated by `tools/make_carton.py` (own work).
  - Sets built only from catalog generators (stage examples) use no external texture or model.
- **Per-asset attribution:** Every reference carries `credit`, `rights` (study|licensed|own|project) and `origin`. Quellen.md says the Khronos sample models used for tests are not shipped.
- **Source:** B+`LICENSE`, B+`README.md` ("Lizenz und Quellen"), B+`docs/Quellen.md`.
- **Retrieved:** 2026-12-19
- **Tier:** 1
- **Confidence:** high (the docs do not give licence terms for the unshipped test models)
- **Domain-model impact:** none

### F16 – Where credits are written
- **Statement:**
  - `produce` writes `<out>/credits.json` `{version:1, credit, assets:[{id,title,role,rights,credit,sha256}]}` whenever the cut uses at least one render-role reference (texture, mesh or plate) **or** `production.credit` is set. This happens independently of `coreslopper`. For a stage-written production.yaml (no `credit`) it appears only when a set uses such a reference.
  - `<format>/manifest.json` always lists all project `references` (including credits). With `audio`, `mix` may write title and credit as an MP4 comment.
  - Only with the CoreSlopper handoff are per-clip `.source.md` notes and attribution in the handoff project written.
  - `stage.json` records `sets.<name>.references` as `{id: {role, sha256, use}}` without `credit`.
- **Source:** B+`meridian/production.py` lines 275-281, B+`meridian/delivery.py` (`export`), B+`meridian/handoff.py` (attribution), B+`meridian/coreslopper.py` (`source_note`).
- **Retrieved:** 2026-12-19
- **Tier:** 1
- **Confidence:** high
- **Domain-model impact:** none

### F17 – CoreSlopper adapter (not used by the plan)
- **Statement:** The adapter pins CoreSlopper 0.24.0, commit 44634917f79dfed2470bbd58bc21d6020d0670d0 (`coreslopper.REVISION`). The handoff `project.yaml` sets `workflow.version "0.24.0"`. Bundled JSON schemas: `storyboard`, `project`, `timing`, `references`, validated locally with jsonschema Draft 2020-12.
- **Shot `source` values:** The schema enum is `motion|ai-clip|footage|mixed`. `slots`/`suggest` create a slot for `source: footage`, for `source: motion` with `motion.component == "MeridianPlate"`, and for `mixed` layers of `type: footage`. Other shots (including `ai-clip` and other motion components) are skipped silently by `suggest`. `Board.plan` raises exit 2 `"... expected source footage or an explicit mixed layer"` for them. A `source` outside the enum fails schema validation (`"CoreSlopper storyboard $...: ..."`), exit 2. Targets must match `assets/footage/<name>.mp4` (flat). `clipIn` must be 0. `project.yaml fps` must match.
- **Windows:** `docs/coreslopper-windows.patch` targets CoreSlopper 0.24.0.
- **Source:** B+`meridian/coreslopper.py` (`REVISION`, `Board`, `is_plate`), B+`meridian/director.py` (`suggest`), B+`meridian/handoff.py`, B+`schemas/coreslopper/README.md`, B+`schemas/coreslopper/storyboard.schema.json` (`source` enum).
- **Retrieved:** 2026-12-19
- **Tier:** 1
- **Confidence:** high
- **Domain-model impact:** none for the plan (stage/produce/frame never touch the adapter when `coreslopper: false`). `run --stage-to` and `publish` do.

### F18 – Explicit limits of 0.3.0
- **Statement:**
  - No generation of figures from video or images. "Meridian erzeugt keine Figur aus einem Drehvideo." Figures only via externally prepared `.mplate` or GLB. "Das Studio führt keine generativen Workflows aus." There is no built-in language-model or image-model provider.
  - `Entwicklung.md` "Grenzen": each set is one continuous world. A new motif needs the agent to choose, model or import objects. Static copies are baked into world geometry (no GPU instancing). Missing: glass refraction, multi-layer paint, subsurface scattering for figures, and "Filmkanäle für die Nachbearbeitung" (film channels for post-processing).
  - Code check: no CLI option or renderer output for depth, normals, object ids, motion vectors or flow. The shader `depth.frag` is an internal pass. `frame` outputs only PNG (SDR) or EXR with three linear RGB half channels. `plate.py` handles **imported** depth only. Optical flow is not exported. The only video outputs are H.264 SDR clips and masters and the optional HEVC PQ master.
  - Only 16:9 and 9:16.
  - Plan.html is "schematisch": edges only, imported models as boxes, no lighting.
  - `stage` `place` refuses actors, plates and docking ports (they go in `objects`). The placement search tries up to 50,000 proposals and may fail without proof of impossibility. Collisions inside an assembly are not checked.
  - Bit-identical output across different machines, drivers or encoders is not guaranteed (Renderer.md).
  - Blocked results (exit 3) and flat or held frames are real failure modes for static or dark shots.
  - Particle kinds: steam, smoke, dust, sparks.
- **Source:** B+`docs/Entwicklung.md` ("Grenzen und nächste Bauabschnitte"), B+`README.md` ("Figuren ab Version 0.2"), B+`docs/Szenenbau.md`, B+`docs/Renderer.md`, B+`meridian/delivery.py` (`linear_exr`), B+`meridian/cli.py` (`visual`).
- **Retrieved:** 2026-12-19
- **Tier:** 1
- **Confidence:** high (the absence claims are checked against cli.py, delivery.py, render.py and a grep of `aov|depth|normal|motion|flow|cryptomatte`)
- **Domain-model impact:** none

### F19 – `skills` command
- **Statement:** `skills` without `--dest` lists the `studio-*` skill folders under the install's `.agents/skills`. `skills --dest <dir>` copies each folder (SKILL.md and `agents/openai.yaml`) into `<dir>` and replaces the placeholder `<!--STUDIO_ROOT-->` with "Studio root for this installation is `<install root>`.". An existing file with different content makes it refuse (exit 2 `"preserving existing skill ..."`). Identical files are skipped. It returns `{directory, names[]}`.
- **Skills (17):** studio-actor, studio-animation, studio-assets, studio-camera, studio-character-reference, studio-coreslopper, studio-director, studio-effects, studio-generator, studio-lighting, studio-materials, studio-plate, studio-references, studio-render, studio-review, studio-stage, studio-world.
- **Source:** B+`meridian/workspace.py` (`skills`), B+`.agents/skills/` (listing), B+`README.md` ("17 lokalen Skills").
- **Retrieved:** 2026-12-19
- **Tier:** 1
- **Confidence:** high
- **Domain-model impact:** none

## Conflicts, caveats and gaps
- **Doc vs code, `--json`:** `docs/Vertraege.md` says `--json` gives "kompakte" JSON. The code pretty-prints without it and compacts with it, always on stdout (consistent).
- **Doc vs code, `complete`:** `docs/Produktion.md` says an executed order reports `complete:true`. `stage` has no `complete`, only `rendered:false`. `produce` has `complete` and `reused`.
- **Doc vs code, requirements:** The docs call the pinned `requirements.txt` the state of the tested Windows run. They give no Linux, WSL2 or macOS test statement. Whether all pins (numpy 2.2.6, pillow 13.0.0, numba 0.68.1, scipy 1.18.1, imageio-ffmpeg 0.8.2, ...) have Linux/WSL wheels was **not verified** (no PyPI lookup).
- **EGL and WSL:** The default moderngl backend and WSL2 GPU/EGL availability (Mesa llvmpipe is typically below OpenGL 4.3 compute needs) are not documented by Meridian. Only the `doctor` output on the target machine settles it.
- **Stage frame index:** `frame --frame` takes the world-local frame, not the film frame, and the clip numbering `shot-NNN` is the edit position. Mapping to storyboard shot names needs `stage.json` or `production.json`.
- **Stage does not compile clips:** `stage` produces a plan plus scene snapshots only (`rendered:false`). All pixels come from `produce` or `frame`. The stage output (`sets/<name>/.meridian`) is also where the render caches land by default.
- **Signature stability:** `--match` signatures include generator source checksums, so the same data can mismatch across Meridian versions or edits. A 0.3.0 stage.json is only comparable with the same code state.
- **Hard gates:** `produce` without `--strict` still fails (exit 3) on flat frames (std < 0.009). A `ok:false` response arrives with exit 3 and `stage`/`report` fields, not an error object. Success must test exit code, `ok` and `complete`.
- **CoreSlopper pin:** The adapter pins CoreSlopper 0.24.0. Not relevant for stage/produce/frame with `coreslopper:false`.
- **Tag object:** The tag's object id differs from the commit id. The researcher did not verify tag-to-commit peeling.
- **Not assessed:** performance and VRAM needs, render times on specific hardware, and shader or driver compatibility are not stated in the docs beyond "ausreichend Speicher" and the RTX 5070 Ti test.

## Open questions for the grilling
- Does the target WSL2 environment expose OpenGL >= 4.3 with compute shaders (either the default or the EGL backend), and has `doctor` been run there?
- Is the caller's shot/clip naming meant to be derived from `production.json edit.shots[].original` and `stage.json cut_id`, or does coreslopper need Meridian's names to be controllable beyond `Name` (`^[a-z][a-z0-9_-]{0,47}$`, max 999 shots)?
- Which of `sets`, `requires` and `state_out` does coreslopper keep as the persistent "film-to-film" state (the previous `stage.json`), and where does it live between runs?
- How should coreslopper treat exit 3 results (blocked stage, flat-frame gate) versus exit 2, and who decides on `--strict`?
- Are non-16:9 / non-9:16 outputs (for example 1:1) or alpha, depth, normals or motion references required by any coreslopper story, given none are offered?
- Is Meridian to be installed from a git checkout or release zip pinned to the commit, since no package or entry point exists?
- Should the generated `production.yaml` defaults (`portrait:true`, `coreslopper:false`, no `audio`) be used unchanged?
- Is the caller willing to depend on `--match` signatures, which are tied to Meridian's generator source revision?
