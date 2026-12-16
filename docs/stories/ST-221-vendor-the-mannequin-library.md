---
id: ST-221
title: The workspace ships the mannequin library and its moves
type: task
ui: false
priority: should
size: null
risk: low
depends_on: [ST-220]
labels: [feature:blockout-control]
feature: blockout-control
sources: [docs/research/blockout-mannequins.md]
status: ready-for-human-review
---

## Task
Vendor the mannequin and its moves from Quaternius' Universal Animation Library 2, free Standard tier, CC0 (ADR 0073
decision 3), and give the code one catalog of the **Mannequin Moves**, so that the blockout check, the renderer and
the agents read the same list.

## Context
F7, F8 in `docs/research/blockout-mannequins.md`; the move list and the bone names come from the spike (ST-220).
Paid tiers and Mixamo files are never shipped (F4).

## Acceptance Criteria
- [ ] The mannequin GLB with the moves the spike chose lies under `packages/remotion/public/mannequin/` (or the path
      the runtime build serves to Remotion), with the pack's licence text beside it; `docs/THIRD_PARTY.md` names the
      pack, the tier, the licence and the download date, and `scripts/runtime-files.mjs` classifies the new paths.
- [ ] `packages/core/src/mannequin-moves.ts` holds the catalog: per move its name in the workspace's words (`walk`,
      `run`, `idle`, `turn-left`, `sit-down`, `point`, …), the clip name in the GLB, its length in seconds,
      whether it loops and whether it moves the root.
- [ ] A test loads the GLB and fails when a catalog move has no clip of that name or its length differs by more than
      one frame.
- [ ] The files add at most 20 MB to the npm package (`npm run pack:check`).
- [ ] `npm test`, `npm run typecheck` and the gate are green.

## Out of Scope
- Moves from a paid tier, Mixamo or a text-to-motion model (F14)

## Open Questions
- none
