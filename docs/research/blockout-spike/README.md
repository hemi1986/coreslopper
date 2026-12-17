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
  Mannequin/Unreal-Godot/Mannequin_F.glb` is a second mesh on the same rig with no animations; the file README says to retarget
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
  `Walk_Loop` on `UAL1_Standard_RM.glb` moves `root` from z = 0 to z = 1.30 m in one 1.333 s cycle; on
  `UAL1_Standard.glb` it stays at (0, 0, 0). `Jog_Fwd_Loop` RM moves 5.0 m in 0.933 s; `Zombie_Walk_Fwd_Loop` RM
  moves 1.40 m in 1.333 s in UAL2. The in-place files keep the pelvis oscillating around the origin.
- **Moves for the blockout (ST-221):**

| Required move | UAL2 Standard | UAL1 Standard |
|---|---|---|
| walk | `Zombie_Walk_Fwd_Loop` (1.333 s, zombie arms forward), `Walk_Carry_Loop` (2.000 s, carrying pose) – no ordinary walk | `Walk_Loop` (1.333 s), `Walk_Formal_Loop` (1.333 s) |
| run | — | `Jog_Fwd_Loop` (0.933 s), `Sprint_Loop` (0.667 s) |
| idle | `Idle_No_Loop` (2.500 s), `Idle_FoldArms_Loop` (2.500 s), `Idle_Lantern_Loop` (2.500 s), `Idle_Rail_Loop` (2.500 s), `Idle_Shield_Loop` (2.500 s), `Idle_TalkingPhone_Loop` (2.933 s), `Zombie_Idle_Loop` (1.333 s) | `Idle_Loop` (2.500 s), `Idle_Talking_Loop` (2.933 s), `Idle_Torch_Loop` (1.267 s) |
| turn | — | — (no turn clip in either free Standard pack; turn by rotating the mannequin in the blockout) |
| sit down | — (`LayToIdle` 1.533 s is lying to standing, not sitting) | `Sitting_Enter` (1.300 s), `Sitting_Idle_Loop` (1.667 s), `Sitting_Exit` (1.033 s), `Sitting_Talking_Loop` (2.933 s) |
| point | — (nearest: `OverhandThrow` 1.333 s, `Yes` 2.500 s) | `Interact` (2.000 s) – nearest, no dedicated point |
| fall | `Hit_Knockback` (0.833 s) – nearest knockback; `LayToIdle` (1.533 s) | `Death01` (2.400 s) – nearest fall; `Hit_Chest` (0.333 s), `Hit_Head` (0.433 s) |
| punch | `Melee_Hook` (0.467 s) + `Melee_Hook_Rec` (0.600 s) – nearest hook | `Punch_Cross` (1.000 s), `Punch_Jab` (0.867 s) |
| dance | — | `Dance_Loop` (1.000 s) |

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

## 2. Hand-built blockout scene and the three videos

`scene/` is a throwaway `@remotion/three` composition (`864x480`, 16:9, 24 fps, 124 frames = 5.17 s), built from
`blockout.mjs`:

- two UAL1 Standard mannequins start at x = ±3.4 facing each other, walk 2.35 m toward each other (`Walk_Loop`)
  and stop at x = ±1.05 at 2.75 s, then hold `Idle_Loop`; a 1.0 × 0.72 × 0.55 m box sits between them as a
  table;
- the camera dollies in from z = 8.0 to z = 4.6 (fov 40°, looking at y = 0.95);
- `grey.mp4`: grey materials on a light grey background, lit by ambient and directional lights;
- `depth.mp4`: a linear-depth material (`MeshBasicMaterial` patched so brightness = `1 -
  clamp((viewZ - 0.2) / (30 - 0.2), 0, 1)`), near bright, far black (864×480);
- `pose.mp4`: OpenPose COCO-18 body skeleton (18 keypoints in the order `SDPoseDrawKeypoints` uses:
  nose, neck, R/L shoulder, elbow, wrist, R/L hip, knee, ankle, R/L eye, ear) drawn with DWPose's 18 limb
  colours (`stick_width` 4 → 7 px lines, 4 px dots). The 13 body joints are the bones' world positions
  (`upperarm_*`, `lowerarm_*`, `hand_*`, `thigh_*`, `calf_*`, `foot_*`, `neck_01`); nose, eyes and ears have no
  bone and are offset from the `Head` bone's axes (`scene/extract-pose.mjs`).

The three videos are 864×480, 24 fps, 124 frames, h264. They were rendered with `BLOCKOUT_GL=swangle`; `angle` in
headless Chromium on this machine failed to create a WebGL context, the same fallback the repository's own
`renderGl` takes for 3D shots.

## 3. Workflow graphs

Built by `build-workflows.mjs` from `docs/research/vast-minimax-h3/h3-fun-controlnet-union.json`; the four graphs are
in `workflows/` (with the 2.0 int8 patch, seed 20261217, 124 frames at 0.4 MP, strength 1, the same reference
image and prompt):

- `grey.json`: the parked export unchanged on its control path (`LoadVideo → Video Slice Trim → GetVideoComponents →
  ResizeImageMaskNode → SDPoseKeypointExtractor (RT-DETR bboxes) → SDPoseDrawKeypoints → MiniMaxH3FunControlNetApply`),
  so SDPose finds the mannequins' poses in the grey preview. Added only a `LoadImage` reference into
  `ref_images.ref_image_0` and the fixed prompt, duration, seed, reference video and output prefix.
- `depth.json`, `pose.json`: the SDPose and RT-DETR subgraph is removed and the `GetVideoComponents` images feed
  `MiniMaxH3FunControlNetApply.control_video` directly (the export's `LoadVideo` output is VIDEO, so
  `GetVideoComponents` stays).
- `both.json`: the same depth apply, then a second `MiniMaxH3FunControlNetApply` whose `model` input is the first
  apply's output and whose `control_video` is the pose video, before `BasicGuider`.

Reference image: `blockout-ref.png` (the `h3_frame_ref_1.png` of the local ComfyUI input folder). Prompt:
"Two people walk toward each other across a plain grey studio, stopping on either side of a small table. The person
in <Picture 1> is one of them. The camera slowly dollies in from a wide shot to a medium shot. Full body visible,
soft even studio lighting, grey backdrop. No music."

## 4. Results

All eight clips are 864×480, 24 fps, 124 frames (5.17 s), generated at strength 1 with seed 20261217, the same
reference image and the prompt above, using the 2.0 int8 patch. Every clip was judged by eye on frames 0, 62 and
123, next to the blockout's grey, depth and pose videos. Results:

| Clip | Wall time | Peak VRAM (total − free) | Figures and motion | Camera | First frame | Control show-through |
|---|---|---|---|---|---|---|
| local `depth` | 655.5 s (cold model load) | 13.49 / 15.92 GiB | matches blockout: walk in, stop at the table | dolly-in follows | follows | none |
| local `pose` | 229.6 s | 13.77 / 15.92 GiB | matches; limbs and stop follow the skeleton | dolly-in follows | follows | none |
| local `both` | 237.0 s | 14.21 / 15.92 GiB | matches positions/time; output very dark | dolly-in follows | follows | none |
| local `grey` (SDPose) | 324.1 s | 14.18 / 15.92 GiB | matches blockout; SDPose found both mannequins | dolly-in follows | follows | none |
| vast `depth` | 104.8 s (cold model load) | 42.50 / 94.97 GiB | matches blockout: walk in, stop at the table | dolly-in follows | follows | none |
| vast `pose` | 65.7 s | 44.32 / 94.97 GiB | matches; limbs and stop follow the skeleton | dolly-in follows | follows | none |
| vast `both` | 77.3 s | 44.49 / 94.97 GiB | matches positions/time; output very dark silhouettes | dolly-in follows | follows | none |
| vast `grey` (SDPose) | 185.1 s | 46.20 / 94.97 GiB | matches blockout; SDPose found both mannequins | dolly-in follows | follows | none |

**Local GPU (RTX 5070 Ti, 16 GB, ComfyUI 0.48.2).** The 2.0 int8 patch (4.53 GB) fits beside the
`minimax_h3_ref2va_pruned_int8_convrot` model with dynamic VRAM loading: peak `system_stats` usage was 14.21 GiB of
15.92 GiB (nvidia-smi reached about 15.2 GiB of 16.3 GiB including the Windows desktop's ~3.4 GiB), leaving no OOM.
The first clip paid the cold model load (655.5 s: about 5 min load + 3.5 min sampling + ~1 min decode); warm clips
took 230–237 s; the SDPose grey clip took 324 s including its keypoint extraction. The v1 int8 fallback was not
needed.

**Vast (RTX PRO 6000 S, 95 GB, ComfyUI 0.44.0).** The same 2.0 int8 patch ran there too: 66–105 s per clip with
models loaded, peak 46.20 GiB of 94.97 GiB. The vast template does **not** ship the Fun ControlNet patch, SDPose or
RT-DETR: it downloaded only the H3 model files and LoRAs at boot. This spike added
`model_patches/minimax_h3_fun_controlnet_union_2.0_pruned_int8_convrot.safetensors`,
`checkpoints/sdpose_wholebody_fp16.safetensors` and `diffusion_models/rt_detr_v4-x-hgnet_fp16.safetensors` after
boot and restarted ComfyUI from the portal; ST-225 must provision all three (one extra download and restart per
rental). The 3-minute boot provisioning is unchanged; the extra downloads took about 3 minutes on this host.

**What each control did, by frame:**

- **Depth (near bright).** Both machines put the left figure at the left and the right figure at the right on frame
  0, walk them in at the blockout's pace, stop them on either side of the table around 2.75 s, and dolly the camera
  in to a medium two-shot by frame 123. The box became a table; the near-bright polarity is right (the foreground
  floor is bright, the far wall is black) and no depth grey or map silhouette shows through. The reference gave the
  blue-jumpsuit woman with white helmet and the man in black.
- **Drawn pose (OpenPose COCO-18, DWPose limb colours).** Positions, limbs, walk and stop follow the skeleton almost
  as closely as depth; the camera move and first frame follow; no coloured skeleton shows through. The heads sit a
  little lower than in the depth clip. Local and vast match closely at the same seed.
- **Both, two chained apply nodes.** It combines: the figures still walk in, stop at the table and the camera still
  dollies in, with no control pixels showing through. At strength 1 on both nodes the double conditioning overpowers
  the reference: the clip turns very dark, mostly black silhouettes, losing face and clothing detail (the
  blue-jumpsuit woman becomes dark). It works structurally, but the single-type clips look much better at this
  seed/strength.
- **Grey preview through the export unchanged (SDPose + RT-DETR).** SDPose with RT-DETR person boxes did find
  both grey mannequins across all 124 frames; the clip follows the blockout as well as the drawn pose, keeps the
  reference's colours and the camera move, and shows neither grey mannequin texture nor skeleton over it. The
  keypoint extraction adds about 2 minutes on vast and, on local, the same order. The last criterion holds: because
  the grey-preview SDPose path followed as well as the drawn pose, ST-223 drops its own drawn pose pass and uses
  the grey preview through the export's untouched SDPose subgraph for pose control.

**Caveat.** The fixed prompt names the broad action, the table and the dolly-in, so the prompt alone asks for a
similar shot. What the control visibly adds is the exact frame-0 placement, the table silhouette and the exact
timing/framing across frames 0, 62 and 123; a no-control baseline was not run.

## 5. Verdict, HS-304 and revisions

**HS-304 resolved (spike 2026-12-17, `docs/research/blockout-spike/README.md`).** From a synthetic grey three.js
blockout, MiniMax H3 with the Fun ControlNet Union 2.0 int8 patch follows depth, pose and both at strength 1, on a
16 GB local GPU and on vast; depth's near-bright polarity is right; both conditions combine through two chained
`MiniMaxH3FunControlNetApply` nodes; the 2.0 int8 patch fits beside the int8 model on 16 GB (peak 14.21 GiB of
15.92 GiB, no v1 fallback); the clip's first frame follows the blockout in every mode; and the grey preview through
the parked export's SDPose subgraph follows as well as a three.js-drawn pose. The combined clip at strength 1 is
much darker, so depth or pose alone is the default unless both are needed until strength is tuned.

**For ST-221:** ship the free UAL2 Standard and UAL1 Standard packs (both CC0, same 65-joint rig, both mannequin
meshes, in-place and `_RM` root-motion GLBs). Move list from the table in §1: neutral `Walk_Loop` / `Idle_Loop`
and the missing run, sit, point, fall, punch and dance moves come from UAL1 Standard; UAL2 Standard contributes
`Zombie_Walk_Fwd_Loop`/`Walk_Carry_Loop`, its idle variants, `Hit_Knockback`, `LayToIdle` and `Melee_Hook`; no
free Standard pack has a turn move, so turn by rotating the mannequin in the blockout.

**For ST-223:** the blockout offers depth (near bright, linear), pose (OpenPose COCO-18, 18 keypoints, DWPose's 18
limb colours, from the bones; head points derived from the `Head` bone) and both (depth apply then pose apply,
chained, strength 1 each, or a blended stream); because the grey preview through the export's SDPose finds grey
mannequins and follows as well as the drawn pose, ST-223 drops its own drawn pose pass and uses the grey preview
through SDPose for pose control.

**For ST-225:** use the 2.0 int8 patch (`minimax_h3_fun_controlnet_union_2.0_pruned_int8_convrot.safetensors`,
4.53 GB); it fits on 16 GB local and on vast. For both, chain two `MiniMaxH3FunControlNetApply` nodes (second
`model` = first output). Vast provisioning needs the patch, `sdpose_wholebody_fp16.safetensors` and
`rt_detr_v4-x-hgnet_fp16.safetensors` added to the template's boot downloads.

**Exact revisions handed to the main session (the worker may not edit other story files or the feature file):**
- ST-221: name both free CC0 packs (UAL2 Standard and UAL1 Standard, same 65-joint rig), the dual-pack move list and
  exact clip durations from §1, the female mannequin path, in-place vs `_RM` GLBs, and the 20 MB package subset.
- ST-223: control types depth, pose and both; near-bright linear depth; OpenPose COCO-18/DWPose pose with head
  offsets from the `Head` bone; drop the renderer-drawn pose pass and use the grey preview through SDPose; require
  the SDPose/RT-DETR post-processing and its extra ~1.5–2 minutes.
- ST-225: Fun ControlNet Union 2.0 int8 patch (4.53 GB), chained two apply nodes for both, and vast provisioning of
  the patch, SDPose and RT-DETR at boot or on demand (the template ships none of them), with refusal when missing.
- ST-224, ST-229, ST-230: update their control-type list, pose-pass assumption and move-list mentions accordingly.
- Feature file `docs/features/blockout-control.md`: replace the three ST-220/221/223/225 temporary interactions with
  the settled values once the dependent stories are revised (and the user amends the ADR/model decisions if chosen).

HS-304 is set to resolved in `docs/domain/events.yaml` with this result. ST-220's acceptance item 5 stays unticked
until the dependent stories and feature interaction above are revised by the main session.
