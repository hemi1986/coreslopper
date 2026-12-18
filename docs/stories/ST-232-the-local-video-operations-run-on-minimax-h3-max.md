---
id: ST-232
title: The local video operations run on the MiniMax H3 Ultimate Max workflow
type: task
ui: false
priority: must
size: null
risk: medium
depends_on: [ST-209, ST-225, ST-227]
touches: ["comfyui/**", "config/models.yaml", "packages/core/src/schema.ts", "packages/core/src/models.ts", "packages/providers/src/comfyui*.ts", "packages/cli/src/generate.ts", "docs/providers.md", "tests/**"]
labels: [feature:h3-max]
feature: h3-max
status: in-progress
---

## Task
Integrate the_frizzy1's *MiniMax H3 Ultimate Max · 12 GB* v1.3.1 workflow (MIT; one graph for every MiniMax H3
mode) as the local default for the video operations, phase 1 of the feature `h3-max` (user, 2026-12-18: Max is
the default, the older local models stay selectable; three variants; phase 1 without grilling as a task, phase 2 –
Extend, Multiframe and Ripple – through `/feature`).

Source: https://github.com/Thefrizzy1/The_frizzy1-Workflows/tree/main/workflows/minimax/h3-ultimate-max-12gb

## Acceptance Criteria
- [ ] `comfyui/workflows/h3-max.json` is the user's API export of v1.3.1 with the input boxes the export dropped
      (First frame, Last frame, Reference 1 and 2, Video) put back as tagged loaders, wired as in the UI export, and
      the settings tagged: mode, prompt, length, seed, aspect, megapixels, speed, upscale, better sound, control
      strength, output.
- [ ] The adapter runs the graph per operation in its mode and keeps only the loaders that mode uses:
      text_to_video → T2V, image_to_video → I2V, first_last_frame → First + last frame, reference_to_video → R2V
      (1–4 references, up to 9), a pose control video → ControlNet (pose); speed, upscale, megapixels and better
      sound come from the catalog params, checked against the graph's own choices.
- [ ] `config/models.yaml`: `minimax-h3-max` (MiniMax turbo, 2.0 MP, Steppe 2x, better sound on) is the local
      default for text_to_video, image_to_video, first_last_frame and reference_to_video; `minimax-h3-max-fast`
      (pi-H3 4 steps, 2.0 MP, Steppe 2x) and `minimax-h3-max-draft` (pi-H3 4 steps, 0.9 MP, RelayVSR 2x, better
      sound off) do the same operations. The older local models stay selectable.
- [ ] A blockout clip with pose control on a Max model runs Max's ControlNet mode at 20 steps without a speed LoRA
      (ADR 0073); depth control runs the depth graph of ST-225 as before; a camera shot switches to plain
      `minimax-h3` (ADR 0072).
- [ ] `comfyui/README.md` and `docs/providers.md` name the workflow, its tags, its node packs and files.
- [ ] A real local run of each mode the adapter drives returns a clip of the shot's length.
- [ ] `npm test`, `npm run typecheck` and the gate are green.

## Out of Scope
- Extend, Multiframe, Ripple, Last frame only, frame interpolation and sparse attention (phase 2, `/feature`)
- The MiniMax H3 Max graph on `vast`
- Lip-sync and depth control: Max has neither

## Open Questions
- none
