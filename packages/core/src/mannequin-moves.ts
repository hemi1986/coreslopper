/**
 * The workspace's mannequin library (ST-221, ADR 0074 decision 3): every **Mannequin Move** a blockout may give a
 * mannequin, with the in-place Quaternius Standard GLB that holds its clip, the clip's name in that GLB, its length
 * in seconds as three.js reads `AnimationClip.duration`, and whether it loops.
 *
 * `glb` is a path below `packages/remotion/public/`, so Remotion serves it with `staticFile(glb)`. A test loads each
 * GLB and keeps the clip and its length within one frame of this catalog (`tests/mannequin-moves.test.ts`). Both
 * free Standard packs share one 65-joint rig and have no turn clip: a turn is a change of facing in the blockout.
 */

export interface MannequinMove {
  /** The move's name in the workspace's words (`walk`, `sit-down`, …), as a blockout names it. */
  name: string;
  /** The in-place GLB holding the clip, relative to `packages/remotion/public` (`staticFile` path). */
  glb: string;
  /** The clip's name inside the GLB. */
  clip: string;
  /** Length in seconds as three.js `AnimationClip.duration` reads it. */
  seconds: number;
  /** Whether the clip loops; false for a move that plays once. */
  loops: boolean;
}

/** Every mannequin move the workspace ships, by its workspace name. */
export const MANNEQUIN_MOVES: readonly MannequinMove[] = [
  { name: 'walk', glb: 'mannequin/UAL1_Standard.glb', clip: 'Walk_Loop', seconds: 1.333, loops: true },
  { name: 'run', glb: 'mannequin/UAL1_Standard.glb', clip: 'Jog_Fwd_Loop', seconds: 0.933, loops: true },
  { name: 'sprint', glb: 'mannequin/UAL1_Standard.glb', clip: 'Sprint_Loop', seconds: 0.667, loops: true },
  { name: 'idle', glb: 'mannequin/UAL1_Standard.glb', clip: 'Idle_Loop', seconds: 2.5, loops: true },
  { name: 'talk', glb: 'mannequin/UAL1_Standard.glb', clip: 'Idle_Talking_Loop', seconds: 2.933, loops: true },
  { name: 'sit-down', glb: 'mannequin/UAL1_Standard.glb', clip: 'Sitting_Enter', seconds: 1.3, loops: false },
  { name: 'sit', glb: 'mannequin/UAL1_Standard.glb', clip: 'Sitting_Idle_Loop', seconds: 1.667, loops: true },
  { name: 'stand-up', glb: 'mannequin/UAL1_Standard.glb', clip: 'Sitting_Exit', seconds: 1.033, loops: false },
  { name: 'point', glb: 'mannequin/UAL1_Standard.glb', clip: 'Interact', seconds: 2, loops: false },
  { name: 'fall', glb: 'mannequin/UAL1_Standard.glb', clip: 'Death01', seconds: 2.4, loops: false },
  { name: 'punch', glb: 'mannequin/UAL1_Standard.glb', clip: 'Punch_Cross', seconds: 1, loops: false },
  { name: 'dance', glb: 'mannequin/UAL1_Standard.glb', clip: 'Dance_Loop', seconds: 1, loops: true },
  { name: 'carry', glb: 'mannequin/UAL2_Standard.glb', clip: 'Walk_Carry_Loop', seconds: 2, loops: true },
  { name: 'fold-arms', glb: 'mannequin/UAL2_Standard.glb', clip: 'Idle_FoldArms_Loop', seconds: 2.5, loops: true },
  { name: 'phone', glb: 'mannequin/UAL2_Standard.glb', clip: 'Idle_TalkingPhone_Loop', seconds: 2.933, loops: true },
  { name: 'knocked-back', glb: 'mannequin/UAL2_Standard.glb', clip: 'Hit_Knockback', seconds: 0.833, loops: false },
];

const BY_NAME = new Map(MANNEQUIN_MOVES.map((move) => [move.name, move]));

/** The mannequin move with this workspace name, or `undefined` when the library does not have it. */
export function mannequinMove(name: string): MannequinMove | undefined {
  return BY_NAME.get(name);
}
