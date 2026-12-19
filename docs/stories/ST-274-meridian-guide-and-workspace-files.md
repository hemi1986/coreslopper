---
id: ST-274
title: The Meridian guide, the workspace files and the licence note
type: chore
ui: false
priority: should
size: null
risk: low
depends_on: [ST-255, ST-268, ST-270]
touches: ["docs/meridian.md", "docs/pipeline.md", "README.md", "scripts/runtime-files.mjs", "workspace/.gitignore", ".env.example", "docs/THIRD_PARTY.md", "tests/**"]
labels: [feature:meridian]
feature: meridian
sources: [docs/research/meridian-studio.md]
status: ready-for-human-review
---

## Context
Feature `meridian`. The user decided (2026-12-19): Meridian is part of the public product as an optional tool, like
ComfyUI. A user who never installs it must see nothing of it but one optional `doctor` row. The workspace ignores
`sets/*` and `assets/*` as media; a set world's text files and the world directions are text artifacts and stay
tracked (invariant of AGG-SetWorld).

## Task
Write the user's guide to Meridian and bring the workspace's files in line.

## Acceptance Criteria
- [ ] `docs/meridian.md`: what a set world is for and what it is not for; `meridian install`, the GPU under WSL (`MERIDIAN_GPU_ADAPTER`), an own checkout (`MERIDIAN_DIR`); the commands and files; draft and final quality with the measured times; continuity across episodes and what a new Meridian version means for it; the limits of HS-308; licences – Meridian is MIT and installed, not shipped, and the user answers for media they reference; it is classified as shipped in `scripts/runtime-files.mjs` and linked from the docs index
- [ ] `.env.example` names `MERIDIAN_DIR` and `MERIDIAN_GPU_ADAPTER` with one line each
- [ ] `workspace/.gitignore` keeps the text files of `sets/<set>/world/` and `assets/worlds/*.yaml` tracked, and leaves out the world's `assets/` and `.meridian/` folders, the clips, `render.json`, `stage.json`, `world-plates.json`, the plates and `review/worlds/`; a test with `git check-ignore` pins both sides
- [ ] `docs/THIRD_PARTY.md` names Meridian (MIT) as an optional tool the user installs
- [ ] `npm test`, `npm run pack:check` and the gate are green

## Out of Scope
- A German guide

## Open Questions
- none
