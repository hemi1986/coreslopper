---
id: ST-211
title: The workspace ships the shot library of H3 camera shots
type: task
ui: false
priority: should
size: null
risk: null
depends_on: []
labels: [feature:h3-camera-shots]
feature: h3-camera-shots
sources: [https://github.com/loopforge0/minimaxh3-shots-skills, https://loopforge.cc/projects/h3-camera-shots/]
status: ready-for-human-review
---

## Task
Vendor loopforge's MIT-licensed `minimaxh3-shots-skills` as the **Shot Library** (ADR 0072) and give the code one
catalog of its camera shots, so that validation, the queue and `generate` read the same list the agents read.

## Acceptance Criteria
- [ ] `workspace/.claude/skills/h3-camera-shots/` (SKILL.md, `shots/`, `references/`) and
      `workspace/.claude/skills/h3-shot-iteration/` are copied byte for byte from one pinned commit of the upstream
      repository, with its `LICENSE` beside each `SKILL.md`; `workspace/skills-lock.json` pins both (source, path,
      hash), like `grill-me`. Vendored skills keep their frontmatter (`compatibility`).
- [ ] The upstream files the skills point to but the workspace does not ship (`prompts/`, `scripts/`, `docs/`) are
      not copied; `scripts/runtime-files.mjs` classifies the new paths as shipped from `workspace/`.
- [ ] `packages/core/src/camera-shots.ts` holds the catalog: per camera shot its slug, name, clip length in frames
      (124 or 192), number of subjects and whether it is a crash zoom that is ramped after the render. `bullet-time`
      is not in it (the library says it cannot be done).
- [ ] A test reads the `Machine-readable` block of every vendored shot file and fails when the catalog and the files
      differ (slug, length, subjects), so an update of the vendored skill cannot leave the catalog behind.
- [ ] `docs/third-party.md` (or the existing licence list) names the library, its licence and the pinned commit.
- [ ] `npm test`, `npm run typecheck` and the gate are green.

## Out of Scope
- Using the catalog (ST-212 to ST-216) and the agents' instructions (ST-218)
- MiniMax's own `h3-prompt-writing` skill: its licence keeps it out of the workspace (`h3.md`)

## Open Questions
- none
