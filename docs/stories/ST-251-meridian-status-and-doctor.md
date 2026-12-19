---
id: ST-251
title: meridian status and doctor report Meridian
type: task
ui: false
priority: should
size: null
risk: low
depends_on: [ST-250]
touches: ["packages/cli/src/meridian.ts", "packages/cli/src/doctor.ts", "packages/cli/src/index.ts", "tests/**"]
labels: [feature:meridian]
feature: meridian
sources: [docs/research/meridian-studio.md]
status: ready-for-human-review
---

## Context
Feature `meridian`, RM-MeridianStatus and RM-DoctorReport. The setup skills read the status before they propose a
set world, the stage runner before it renders, the user when something is slow. Meridian is optional: its rows never
fail `doctor`. Technical decisions are recommendations, not reviewed by the user (delegated, 2026-12-19).

## Task
Add `meridian status [--json]` and the Meridian rows of `doctor`, both from one function that asks the installation of ST-249 with the environment of ST-250.

## Acceptance Criteria
- [ ] `meridian status` names: not installed (with `meridian install`), or the version, the pinned version, the source (`.tools/meridian` or `MERIDIAN_DIR`), the device, the OpenGL version, "renders on the CPU" when it does, and ready or the reason it is not; it exits 0 in every state
- [ ] `--json` gives the fields of RM-MeridianStatus and `dir`, the installation's folder
- [ ] Meridian's doctor is given 60 s; no answer in that time is "Meridian did not answer", not ready
- [ ] `doctor` shows in the group `tool`, never required: Meridian not installed ("optional: 3D set worlds – meridian install"), a version other than the pinned one ("run meridian install"), the CPU as the device; an own checkout of `MERIDIAN_DIR` is named and its version is not compared
- [ ] Tests pin each state with the stand-in for Meridian
- [ ] `npm test`, `npm run typecheck` and the gate are green

## Out of Scope
- A chip on the board for Meridian

## Open Questions
- none
