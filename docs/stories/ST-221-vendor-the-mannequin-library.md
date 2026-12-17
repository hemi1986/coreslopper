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
status: in-progress
---

## Task
Vendor the mannequins and their moves from Quaternius' Universal Animation Library 1 and 2, free Standard tier, CC0
(ADR 0074 decision 3, amending ADR 0073 decision 3), and give the code one catalog of the **Mannequin Moves**, so that the blockout check, the renderer and
the agents read the same list.

## Context
F7, F8 in `docs/research/blockout-mannequins.md`; the move list, the clip lengths and the bone names come from the
spike (`docs/research/blockout-spike/README.md` §1, ST-220). Both packs share one 65-joint rig and the `Mannequin`
mesh; UAL2 Standard alone has no neutral walk, run, sit down, point, fall, punch or dance. No free pack has a turn:
a turn is a change of facing in the blockout, not a move.
Paid tiers and Mixamo files are never shipped (F4).

## Acceptance Criteria
- [ ] The in-place GLBs `UAL1_Standard.glb` and `UAL2_Standard.glb` and the female mesh
      `Female Mannequin/Unreal-Godot/Mannequin_F.glb` lie under `packages/remotion/public/mannequin/` (or the path the
      runtime build serves to Remotion), with each pack's licence text beside it; the root-motion `_RM` GLBs are not
      shipped. `docs/THIRD_PARTY.md` names both packs, the tier, the licence and the download date, and
      `scripts/runtime-files.mjs` classifies the new paths.
- [ ] `packages/core/src/mannequin-moves.ts` holds the catalog: per move its name in the workspace's words (`walk`,
      `run`, `idle`, `sit-down`, `point`, …), the GLB file and the clip name in it, its length in seconds as
      three.js reads it (`AnimationClip.duration`), and whether it loops. At least: `walk` `Walk_Loop`, `run`
      `Jog_Fwd_Loop`, `sprint` `Sprint_Loop`, `idle` `Idle_Loop`, `talk` `Idle_Talking_Loop`, `sit-down`
      `Sitting_Enter`, `sit` `Sitting_Idle_Loop`, `stand-up` `Sitting_Exit`, `point` `Interact`, `fall` `Death01`,
      `punch` `Punch_Cross`, `dance` `Dance_Loop` (UAL1), and `carry` `Walk_Carry_Loop`, `fold-arms`
      `Idle_FoldArms_Loop`, `phone` `Idle_TalkingPhone_Loop`, `knocked-back` `Hit_Knockback` (UAL2).
- [ ] A test loads the GLB and fails when a catalog move has no clip of that name or its length differs by more than
      one frame.
- [ ] The files add at most 20 MB to the npm package (`npm run pack:check`).
- [ ] `npm test`, `npm run typecheck` and the gate are green.

## Out of Scope
- Moves from a paid tier, Mixamo or a text-to-motion model (F14)

## Open Questions
- none
