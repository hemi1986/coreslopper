---
status: rejected
date: 2026-12-16
---

# Tela as a second Local Provider beside ComfyUI

**Rejected — 2026-12-16 (user decision).** The `tela` provider was built (ST-178 to ST-206) and then removed
completely by ST-207. The reason: a second local server costs more upkeep than it returns. Tela is beta and ships
several releases a week (F8), so every raise of its minimum version is a change of its own; the server start, the
GPU Handover and the Model Set installs are code that only this provider needs; and the Clip Edit, the Clip
Extension and the Clip Dub existed only there. The bench on the 16 GB card gave no speed reason to keep it: about
620 s per 25-step clip with the INT8 and the INT4 checkpoints alike (ST-205). ComfyUI stays the one Local Provider.
What does not depend on Tela stays: the provider table (ST-178), the **H3 Prompt** for plain MiniMax H3 models on
`vast` (ST-186), the prompt guides for MiniMax H3 and Ideogram (ST-203) and the `h3-prompt` bench cases on `vast`.
The text below is the record of the proposal as it was.

Proposed — 2026-12-14 (feature `tela-provider`). The scope decisions under *Decided by the user* are the user's,
taken on 2026-12-14; every point under *Delegated* is a recommendation, not reviewed by the user – delegated.
Builds on [ADR 0014](0014-comfyui-local-video.md) (ComfyUI as the local provider),
[ADR 0053](0053-local-lipsync-by-default.md) (lip-sync runs on the video provider, locally by default),
[ADR 0059](0059-rented-gpu-on-vast.md) (a provider beside `comfyui`, its adapter an anti-corruption layer) and
[ADR 0062](0062-operation-model-catalog.md) (one catalog by operation). Evidence:
`docs/research/tela-local-provider.md` (F1–F24), `docs/research/h3-ideogram-prompting.md` (F1–F27) and
`docs/research/tela-serve-spike/README.md` (measurements on Tela 0.5.20, a 16 GB GPU, 48 GB RAM; "the spike" below).

## Context

The user wants MiniMax H3 and Ideogram 4.6 on their own GPU without ComfyUI workflows, plus the operations that
only Tela offers: the **Clip Edit**, the **Clip Extension**, the **Clip Dub**, the **Control Video** and the
**Reference Module** (F3, F13, F15, F20–F22). Tela is beta and ships several releases a week (F8). It offers a CLI
and an HTTP server (F1, F2) and downloads no model file itself (F10). It shares the one GPU with ComfyUI: in the
spike the Tela server alone used 12.8 of 16 GB. The model is `AGG-TelaServer`, `AGG-ModelSet`, `EXT-Tela`,
`EXT-HuggingFace` and `FLOW-TelaProvider` in `docs/domain/events.yaml`, with the stories ST-178 to ST-206.

## Decision

### Decided by the user (2026-12-14)

1. **`tela` is a selectable Provider with its full functional scope:** stills, image edits, every clip operation,
   lip-sync, the restore pass, the three clip operations above, control videos and reference modules.
2. **ComfyUI stays the local default.** `LOCAL_PROVIDER` stays `comfyui`. An operation the chosen provider has no
   model for falls back to `comfyui`, never to `tela`, and `tela` runs only where a model choice or a provider
   override names it. Group defaults change only after a model bench picks them (ST-205).
3. **coreslopper starts and stops the Tela server and installs its Model Sets** (`tela start`, `tela stop`,
   `tela install`).
4. **The two Local Providers hand the GPU over** (**GPU Handover**) instead of sharing it.
5. **The prompt guides are routed by the resolved model.** They are written in coreslopper's own words with links
   to the sources, and hold on `tela`, `comfyui` and `vast` (HS-294, ST-203).

### Delegated

a. **HTTP to `tela serve`.** The **Provider Adapter** talks to `TELA_URL` (default `http://127.0.0.1:8765`) with the
   optional `TELA_API_KEY` (F1). Every input travels inside the request, never as a path, because the server
   refuses paths (spike).
b. **The CLI only for what the server does not offer**, on the same machine: baking a Reference Module
   (`tela refmod`, F22), the upscale of an existing clip while the server runs with a LoRA (spike: refused), and
   the Clip Extension and Clip Dub where the server refuses them (F20). A remote
   `TELA_URL` therefore runs everything else. There, reference-to-video sends the images as references (ST-188),
   and an extension or a dub that the server refuses fails (HS-289).
c. **One managed server per workspace.** It is recorded in `.cache/tela/server.json` with its process, its URL and
   its start settings: checkpoint, text encoder, LoRA and GPU memory budget. It listens on the loopback address
   only. `TELA_VRAM_BUDGET` is `auto` by default, which coreslopper turns into three quarters of the GPU's total
   memory in whole GB (HS-301). When an item needs other start settings, the adapter stops the managed server and
   starts it with them. It never restarts or stops a server the user started (HS-303; ST-182, ST-183, ST-185).
d. **GPU Handover instead of a shared scheduler.** Before a generation on one Local Provider, the other one is asked
   to free its GPU memory. ComfyUI unloads its models and frees its memory; Tela frees through `/free` (spike: 4 s,
   then 15.0 of 16.3 GB free; the first clip after it took three and a half minutes against half a minute warm, so
   a handover is asked for only when the other provider really generates next). Nothing is stopped. A failed tela item is tried once more after a free and never
   triggers a ComfyUI restart (`POL-FreeTelaOnFailure`; ST-184, ST-197).
e. **Model Sets as data.** `config/tela-models.yaml` lists each set's files, each with its source repository, path,
   folder, size, licence and gated flag (HS-302). `tela install` downloads them with `hf download` and the user's
   own login into the Tela model folder (`TELA_MODELS`, default `~/.tela/models`), never into the workspace (F10).
   coreslopper ships neither Tela nor any model file. Tela's presets are not used (HS-290).
f. **The catalog stays the one place for what runs where** (ADR 0062): the provider `tela`; three new Catalog
   Operations `video_edit`, `video_extension`, `video_dub`; four new Generation Operations `editVideo`,
   `extendVideo`, `dubVideo`, `bakeReference`; the optional catalog fields `h3`, `control`, `requires` (ST-179).
g. **A minimum Tela version**, the first release after 0.5.20, checked before use. Version 0.5.20 lacks
   Ideogram 4.6, `--extend` and `--dub` (HS-288, F24).
h. **One job at a time, grouped by checkpoint.** The adapter sends one job and waits for it. A batch runs its tela
   items grouped by checkpoint and start settings, because a change of checkpoint took six to eight minutes each way
   in the spike. After
   giving up on a job, the adapter deletes it and waits until the server shows no job in progress (HS-299).

## Considered options

- **Run the `tela` CLI for every generation.** Rejected: every call loads the models cold. In the spike the server
  took about 13 minutes until ready, against 32 to 48 s for a warm 3-second clip.
- **Link libtela.** Rejected: it would be a native binding against a C++ API that Tela renamed within a patch
  release (F8).
- **A shared GPU scheduler in front of both servers.** Rejected: it would have to sit in front of the queues of
  both servers, while both already free their memory on request (F1). A handover before each local generation is
  the simplest rule that keeps them apart.
- **Tela's presets and its default checkpoint.** Rejected: the default preset names a checkpoint whose source is
  not known (HS-290, F11).

## Consequences

- There are two local servers to keep working. Tela's release pace (F8) means every raise of the minimum version is
  a change of its own. Stills on Ideogram 4.6, the extension and the dub are verified once the release after 0.5.20
  is installed (HS-288).
- The provider lists copied across core, CLI and board become one table first (ST-178, HS-295); `tela` is then one
  entry in it.
- Licences are the user's decision: Tela is BUSL-1.1, the Ideogram 4.6 files are non-commercial and gated, and
  MiniMax H3 has a community licence (F6, HS-297). `tela install` and `docs/providers.md` name them before a download.
- The restore pass on `tela` is opt-in and runs RelayVSR by default (HS-298). SeedVR2 is an optional model there.
- Character sheets, background removal and every audio operation have no tela model and stay on `comfyui`.
- A Clip Edit, a Clip Extension and a Clip Dub exist only on `tela`. A project without `tela` cannot use them, and
  its failed clips need a fix as before (ST-179, ST-200).
- Everything that loads costs minutes on the spike machine: the start, another checkpoint, the first clip after a
  free. A project that mixes the two Local Providers or several tela models pays that at every change; the guides
  say to batch by model (ST-203), and the bench marks such results as cold (ST-205).
- The GPU memory budget rule and the loading times rest on one machine; the bench run of ST-205 checks them on the
  weight sets.
