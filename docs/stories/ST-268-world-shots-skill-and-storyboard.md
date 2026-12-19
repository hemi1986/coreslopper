---
id: ST-268
title: The storyboard agent plans world shots and the world-shots skill renders them
type: task
ui: false
priority: should
size: null
risk: low
depends_on: [ST-254, ST-263, ST-267]
touches: ["workspace/.claude/skills/world-shots/**", "workspace/.claude/skills/storyboard/**", "workspace/.claude/skills/ai-clips/**", "workspace/AGENTS.md", "workspace/skills-lock.json", "packages/core/src/stages.ts", "docs/pipeline.md", "tests/**"]
labels: [feature:meridian]
feature: meridian
sources: [docs/research/meridian-studio.md]
status: ready-for-human-review
---

## Context
Feature `meridian`, CMD-WriteWorldDirection and the prompt rule of CMD-ValidateStoryboard. The user decided
(2026-12-19): the storyboard plans 3D only where the treatment or the series bible does. The division of labour: a
world shot for the place itself, a vehicle or machine, a camera move through a set and an event on a beat; an AI clip
on a rendered plate (`refs.plate`) where a character is in the set; typography and cut stay with the film. Meridian's
instructions stay in the installation (`studio-stage`, `studio-camera`, `studio-director`, `studio-effects`,
`studio-animation`; folder from `meridian status --json`). Meridian and a local ComfyUI share one GPU. Load
`writing-for-agents` before writing a skill or `workspace/AGENTS.md`. Technical decisions are recommendations, not reviewed by the user (delegated, 2026-12-19).

## Task
Teach the storyboard skill when a shot is a world shot, write the workspace skill `world-shots` for the assets stage, and name the new commands and files where agents look them up.

## Acceptance Criteria
- [ ] `storyboard`: a world shot only in a set the treatment or series bible lists for world shots; what fits a world shot and what is an AI clip on a rendered plate; a world shot's description says what moves, on which beat, and how the camera moves, because the world direction is written from it; the rules ST-258 checks
- [ ] `world-shots` gives the loop: `world shots --json` for frames and anchors; Meridian's instructions and `meridian run -- plan` / `inspect` for a set's objects; write `assets/worlds/<shot>.yaml` with the moves on anchors; `world render --plan` until Meridian accepts; `world render --draft` and `review-image --world` per shot; fix; `world render`; judge again
- [ ] It says what a refusal means and what to change – an unsolved camera, a hidden target, flat frames – and stops after three failed verdicts for a shot with a report
- [ ] It says what a final render costs in time (about 2 s a frame and orientation at 1920x1080 on a recent mid-range GPU) and that `world render` never runs beside a local generation batch
- [ ] `ai-clips` says that a rendered plate is a plate like any other for a keyframe
- [ ] `packages/core/src/stages.ts` lists `world-shots` for the assets stage and a test pins it; `workspace/AGENTS.md` and `docs/pipeline.md` name the source `world`, the commands `meridian install | status | run`, `world plates | shots | render`, `review-image --world`, and the files under `sets/<set>/world/` and `assets/worlds/`
- [ ] `npm test`, `npm run typecheck` and the gate are green

## Out of Scope
- A real run (closing story)

## Open Questions
- none
