# Blockout control spike (ST-220, feature blockout-control)

Measured on 2026-12-16/17 on the local Windows/WSL2 GPU (RTX 5070 Ti, 16 GB, ComfyUI 0.48.2, desktop shared
input/output) and on a vast.ai RTX PRO 6000 S rental (`vastai/comfy:v0.44.0-cuda-13.2-py312`, ComfyUI 0.44.0).
Evidence for HS-304 and the stories of feature `blockout-control` (ADR 0073), next to the researcher findings in
`docs/research/h3-controlnet-blockout.md` and `docs/research/blockout-mannequins.md`. Throwaway code lives in this
folder; no generated media is committed.

## 1. Quaternius mannequins and moves

The free packages were downloaded from itch.io on 2026-12-17:

| Package | Tier | Archive | Licence file | Contents |
|---|---|---|---|---|
| Universal Animation Library 2 | Standard (free) | `Universal Animation Library 2[Standard].zip`, 17 MB | `License.txt`: CC0 1.0 Universal (public domain) + README | `Unreal-Godot/UAL2_Standard.glb` and `UAL2_Standard_RM.glb` (8.1 MB, mesh + 42 moves + `A_TPose`), `Unity/*.fbx` (24 MB each), `Female Mannequin/Unreal-Godot/Mannequin_F.glb` (1.4 MB) plus its `.blend` and FBX (no moves), setup PNGs |
| Universal Animation Library | Standard (free) | `Universal Animation Library[Standard].zip`, 15.9 MB | `License.txt`: CC0 1.0 Universal + README | The same files for UAL1: `UAL1_Standard.glb` / `UAL1_Standard_RM.glb` (7.3 MB, mesh + 42 moves + `A_TPose`), FBX, no female folder |

- **Mannequin mesh ships:** yes, in both Standard archives. `UAL2_Standard.glb` carries a `Mannequin` mesh (two
  materials, `M_Main` body and `M_Joints` joints) and the 65-joint skeleton, plus its 42 moves. `Female
  Mannequin/Mannequin_F.glb` is a second mesh on the same rig with no animations; the file README says to retarget
  the library animations in the engine or Blender. `UAL1_Standard.glb` ships the same `Mannequin` mesh.
- **Bone names (65 joints, identical in UAL1 and UAL2, and in `Mannequin_F`):**
  `root, pelvis, spine_01, spine_02, spine_03, neck_01, Head, clavicle_l, upperarm_l, lowerarm_l, hand_l,
  index_01_l … index_04_leaf_l, middle_01_l … middle_04_leaf_l, pinky_01_l … pinky_04_leaf_l, ring_01_l …
  ring_04_leaf_l, thumb_01_l … thumb_04_leaf_l, clavicle_r, upperarm_r, lowerarm_r, hand_r, index_01_r …
  index_04_leaf_r, middle_01_r … middle_04_leaf_r, pinky_01_r … pinky_04_leaf_r, ring_01_r … ring_04_leaf_r,
  thumb_01_r … thumb_04_leaf_r, thigh_l, calf_l, foot_l, ball_l, ball_leaf_l, thigh_r, calf_r, foot_r, ball_r,
  ball_leaf_r`.
- **One skeleton for every move:** yes. All 43 clips (42 moves plus `A_TPose`) in UAL1 and in UAL2 target only
  those 65 skin joints; no clip targets any other node. The hierarchy is `Armature/root/pelvis/spine_01/…`; a
  mannequin stands about 1.83 m tall, feet on y = 0, facing +Z.
- **Root motion or in place:** both files are shipped. The `_RM` file has root motion baked into every move; the
  other has it disabled (root bone stays at the origin). Measured with three.js r181 `AnimationMixer`:
  `Walk_Loop` on `UAL1_Standard_RM.glb` moves `root` from z = 0 to z = 1.30 m in one 1.33 s cycle; on
  `UAL1_Standard.glb` it stays at (0, 0, 0). `Jog_Fwd_Loop` RM moves 5.0 m in 0.93 s; `Zombie_Walk_Fwd_Loop` RM
  moves 1.40 m in 1.33 s in UAL2. The in-place files keep the pelvis oscillating around the origin.
- **Moves for the blockout (ST-221):**

| Required move | UAL2 Standard | UAL1 Standard |
|---|---|---|
| walk | `Zombie_Walk_Fwd_Loop` (1.27 s, zombie arms forward), `Walk_Carry_Loop` (1.93 s, carrying pose) – no ordinary walk | `Walk_Loop` (1.27 s), `Walk_Formal_Loop` (1.27 s) |
| run | — | `Jog_Fwd_Loop` (0.87 s), `Sprint_Loop` (0.60 s) |
| idle | `Idle_No_Loop` (2.43 s), `Idle_FoldArms_Loop`, `Idle_Lantern_Loop`, `Idle_Rail_Loop`, `Idle_Shield_Loop`, `Idle_TalkingPhone_Loop` (2.87 s), `Zombie_Idle_Loop` (1.27 s) | `Idle_Loop` (2.43 s), `Idle_Talking_Loop` (2.87 s), `Idle_Torch_Loop` (1.20 s) |
| turn | — | — (no turn clip in either free Standard pack; turn by rotating the mannequin in the blockout) |
| sit down | — (`LayToIdle` 1.47 s is lying to standing, not sitting) | `Sitting_Enter` (1.23 s), `Sitting_Idle_Loop` (1.60 s), `Sitting_Exit` (0.97 s), `Sitting_Talking_Loop` (2.87 s) |
| point | — (nearest: `OverhandThrow` 1.27 s, `Yes` 2.43 s) | `Interact` (1.93 s) – nearest, no dedicated point |
| fall | `Hit_Knockback` (0.77 s) – nearest knockback; `LayToIdle` | `Death01` (2.33 s) – nearest fall; `Hit_Chest` (0.27 s), `Hit_Head` (0.37 s) |
| punch | `Melee_Hook` (0.40 s) + `Melee_Hook_Rec` (0.53 s) – nearest hook | `Punch_Cross` (0.93 s), `Punch_Jab` (0.80 s) |
| dance | — | `Dance_Loop` (0.93 s) |

Full UAL2 Standard move list (42, plus `A_TPose`): `Chest_Open`, `ClimbUp_1m`, `Consume`, `Farm_Harvest`,
`Farm_PlantSeed`, `Farm_Watering`, `Hit_Knockback`, `Idle_FoldArms_Loop`, `Idle_Lantern_Loop`, `Idle_No_Loop`,
`Idle_Rail_Call`, `Idle_Rail_Loop`, `Idle_Shield_Break`, `Idle_Shield_Loop`, `Idle_TalkingPhone_Loop`,
`LayToIdle`, `Melee_Hook`, `Melee_Hook_Rec`, `NinjaJump_Idle_Loop`, `NinjaJump_Land`, `NinjaJump_Start`,
`OverhandThrow`, `Shield_Dash`, `Shield_OneShot`, `Slide_Exit`, `Slide_Loop`, `Slide_Start`, `Sword_Block`,
`Sword_Dash`, `Sword_Heavy_Combo`, `Sword_Regular_A`, `Sword_Regular_A_Rec`, `Sword_Regular_B`,
`Sword_Regular_B_Rec`, `Sword_Regular_C`, `Sword_Regular_Combo`, `TreeChopping_Loop`, `Walk_Carry_Loop`, `Yes`,
`Zombie_Idle_Loop`, `Zombie_Scratch`, `Zombie_Walk_Fwd_Loop`.

Full UAL1 Standard move list (42, plus `A_TPose`): `Crouch_Fwd_Loop`, `Crouch_Idle_Loop`, `Dance_Loop`, `Death01`,
`Driving_Loop`, `Fixing_Kneeling`, `Hit_Chest`, `Hit_Head`, `Idle_Loop`, `Idle_Talking_Loop`, `Idle_Torch_Loop`,
`Interact`, `Jog_Fwd_Loop`, `Jump_Land`, `Jump_Loop`, `Jump_Start`, `PickUp_Table`, `Pistol_Aim_Down`,
`Pistol_Aim_Neutral`, `Pistol_Aim_Up`, `Pistol_Idle_Loop`, `Pistol_Reload`, `Pistol_Shoot`, `Punch_Cross`,
`Punch_Jab`, `Push_Loop`, `Roll`, `Sitting_Enter`, `Sitting_Exit`, `Sitting_Idle_Loop`, `Sitting_Talking_Loop`,
`Spell_Simple_Enter`, `Spell_Simple_Exit`, `Spell_Simple_Idle_Loop`, `Spell_Simple_Shoot`, `Sprint_Loop`,
`Swim_Fwd_Loop`, `Swim_Idle_Loop`, `Sword_Attack`, `Sword_Idle`, `Walk_Formal_Loop`, `Walk_Loop`.

**Consequence for ST-221:** UAL2 Standard alone lacks walk (neutral), run, sit down, point, punch, fall and dance.
The workspace should ship both free Standard packs (CC0, same rig) or at least take the seven moves from UAL1
Standard. The ordinary `Walk_Loop` and `Idle_Loop` used by the spike scene come from UAL1 Standard; UAL2 Standard's
own `Zombie_Walk_Fwd_Loop`/`Walk_Carry_Loop` and `Idle_*` variants are usable alternatives. ST-221 should list
every shipped move and its source file.
