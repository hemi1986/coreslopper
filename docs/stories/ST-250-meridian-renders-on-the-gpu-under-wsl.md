---
id: ST-250
title: Under WSL Meridian renders on the GPU the workspace names
type: domain
context: BC-Workspace
aggregate: AGG-MeridianInstall
command: CMD-InstallMeridian
ui: false
priority: should
size: null
risk: medium
events: [EVT-MeridianInstalled, EVT-MeridianInstallRefused]
depends_on: [ST-249]
touches: ["packages/cli/src/meridian.ts", "packages/core/src/meridian.ts", "tests/**"]
labels: [feature:meridian]
feature: meridian
sources: [docs/research/meridian-studio.md]
status: ready-for-human-review
---

## Story
As a user under WSL, I want Meridian to render on my graphics card without my setting driver variables, so that a world render takes minutes and not hours.

## Context
Feature `meridian`, invariants of AGG-MeridianInstall. Meridian has no option for the device (F3 in `docs/research/meridian-studio.md`). Measured
under WSL2 (`docs/research/meridian-spike/README.md`): without any variable it renders on the CPU (llvmpipe); with
`GALLIUM_DRIVER=d3d12` on the first adapter, which was the integrated GPU (447 s for a bake the NVIDIA GPU did in
16 s); with `MESA_D3D12_DEFAULT_ADAPTER_NAME=NVIDIA` as well on the NVIDIA GPU. The module of ST-249 therefore sets
for every Meridian call under WSL (`WSL_DISTRO_NAME` is set): `GALLIUM_DRIVER=d3d12` unless the environment sets
`GALLIUM_DRIVER`, and `MESA_D3D12_DEFAULT_ADAPTER_NAME` to `MERIDIAN_GPU_ADAPTER` of `.env` when that is set and the
environment does not set the variable. `meridian install` writes `MERIDIAN_GPU_ADAPTER=NVIDIA` to `.env` under WSL
when the key is missing and `nvidia-smi` answers. A device whose name holds `llvmpipe` or `softpipe` is the CPU:
installed and ready, with the line "Meridian renders on the CPU (<device>): a world render will take hours. Under WSL
set MERIDIAN_GPU_ADAPTER in .env to a part of your GPU's name." Technical decisions are recommendations, not reviewed by the user (delegated, 2026-12-19).

## Acceptance Criteria

Scenario: Under WSL the install selects the NVIDIA GPU
  Given a workspace under WSL whose ".env" has no MERIDIAN_GPU_ADAPTER, on a computer where nvidia-smi answers
  When the user runs "meridian install"
  Then ".env" holds "MERIDIAN_GPU_ADAPTER=NVIDIA"
  And Meridian's doctor ran with GALLIUM_DRIVER "d3d12" and MESA_D3D12_DEFAULT_ADAPTER_NAME "NVIDIA"

Scenario: A driver the environment sets is kept
  Given a workspace under WSL and the environment variable GALLIUM_DRIVER "zink"
  When the user runs "meridian install"
  Then Meridian's doctor ran with GALLIUM_DRIVER "zink"

Scenario: Outside WSL no driver variable is set
  Given a workspace on Linux outside WSL
  When the user runs "meridian install"
  Then Meridian's doctor ran without GALLIUM_DRIVER and without MESA_D3D12_DEFAULT_ADAPTER_NAME

Scenario: The CPU as the device is named
  Given Meridian's doctor reports the device "llvmpipe (LLVM 20.1.2, 256 bits)"
  When the user runs "meridian install"
  Then Meridian is installed
  And the command says that Meridian renders on the CPU and how to name the GPU

## Out of Scope
- Choosing between several GPUs of one vendor
- A device option in Meridian itself (wish list in `docs/features/meridian.md`)

## Open Questions
- none
