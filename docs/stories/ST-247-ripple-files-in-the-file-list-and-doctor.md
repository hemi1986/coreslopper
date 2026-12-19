---
id: ST-247
title: The file list and doctor name what Ripple needs
type: chore
ui: false
priority: should
size: null
risk: low
depends_on: [ST-244]
labels: [feature:ripple]
feature: ripple
status: in-progress
touches: [comfyui/README.md, config/models.yaml, packages/cli/src/**, tests/**]
---

## Context
Feature `ripple`. Besides the Max workflow's files, Ripple needs the ComfyUI-WepeNerd node pack,
`loras/pika_h3_flex_fl2va_v1_bf16.safetensors` and `loras/minimax_H3_Ripple-v1.safetensors` (ST-240). The Max file list
in `comfyui/README.md` names none of them, so a workspace without them fails only on the first Ripple run, inside
CMD-RunGenerationBatch (ST-244).

## Task
Add the three to the Max workflow's file list (`comfyui/README.md`) and its ComfyUI lock in `config/models.yaml`, so
`doctor` checks them like the other Max files, and say in `comfyui/README.md` that the Ripple mode now runs. The Max graph has no `comfyui_locks` entry (it reads the files its mode and speed pick), so `doctor` asks the server's `/object_info` for the node and the two LoRAs, as it does for the control files (delegated, not reviewed by the user).

## Acceptance Criteria
- [ ] `comfyui/README.md` names ComfyUI-WepeNerd and both LoRAs for Ripple, and no longer says Ripple does not run yet
- [ ] `doctor` reports a missing Ripple LoRA or node pack on a server that lacks it; a test pins it
- [ ] `npm test`, `npm run typecheck` and the gate are green

## Out of Scope
- Installing the files

## Open Questions
- none
