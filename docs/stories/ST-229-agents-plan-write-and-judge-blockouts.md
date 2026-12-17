---
id: ST-229
title: The storyboard, ai-clips and art-director agents plan, write and judge blockouts
type: task
ui: false
priority: should
size: null
risk: medium
depends_on: [ST-224, ST-226, ST-227, ST-218]
touches: ["workspace/**", "docs/providers.md", "docs/glossary.md", "comfyui/README.md"]
labels: [feature:blockout-control]
feature: blockout-control
sources: [docs/research/h3-controlnet-blockout.md]
status: in-progress
---

## Task
Teach the media agents to use blockouts (ADR 0073, FLOW-Blockout). Load `writing-for-agents` before editing any skill
or agent.

## Acceptance Criteria
- [x] `storyboard` skill: in the grilling of the shot list the agent plans a blockout where a prompt cannot place the
      shot reliably – several characters moving against each other, exact blocking, a camera path the shot library
      lacks or that follows the figures, action H3 would read freely – as a highlight, never as every shot's default;
      never together with a camera shot or on a lip-sync shot; `storyboard.md` lists each blockout with its reason.
- [x] `ai-clips`: a reference `blockout.md` – how to write `assets/blockouts/<shot>.json` (CMD-WriteBlockout):
      scene units (metres, floor at y = 0, camera focal length in mm), the mannequin moves of the catalog, paths and
      facing, props, camera keys, depth as default and pose for body motion on a free background (pose reads the grey preview through SDPose,
      about 2 minutes more per clip; never both), strength 1; turns as a change of facing; one
      worked example; then `blockout <project> <shot>`, the art director's verdict on the preview, `queue add`. The
      `h3` prompt of a blockout clip describes the real scene and never names the control.
- [x] `art-director` agent: judges a blockout's preview (subject `blockout:<shot>`, first, middle and last frame)
      against the shot; judges a clip with a control video against its preview at the same frames; a mannequin's
      place, move or camera move the clip does not follow is a blocking defect; the fix names a new prompt, a changed
      blockout, or a higher strength up to 1.5, which the ai-clips agent applies with `queue add --replace`.
- [x] The artifacts hook checks `assets/blockouts/*.json` on edit (ST-224's checks, no render).
- [x] `workspace/AGENTS.md`, `docs/glossary.md` (done in discovery), `comfyui/README.md` (the control graphs and
      tags) and `docs/providers.md` name the feature where they list H3 behaviour.
- [ ] `npm test`, `npm run typecheck` and the gate are green.

## Out of Scope
- Mannequin moves beyond the catalog

## Open Questions
- none
