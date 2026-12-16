---
topic: blockout-mannequins
question: "Which rigged mannequin and animation assets can ship in an MIT npm package, how do they map to OpenPose, how do three.js r181 and Remotion handle deterministic mixer evaluation and depth, does a scene DSL exist, and which open text-to-motion options exist?"
created: 2026-12-16
retrieved: 2026-12-16
expires: 2027-12-16
stack: ["remotion@4.0.541", "@remotion/three@4.0.541", "three@0.181.2", "@react-three/fiber@9.4", "@react-three/drei@10.7"]
---

# Research: blockout-mannequins

## Question
Which rigged mannequin and animation assets can ship in an MIT npm package, how do they map to OpenPose, how do
three.js r181 and Remotion handle deterministic mixer evaluation and depth, does a scene DSL exist, and which open
text-to-motion options exist?

## Findings

### F1 – Quaternius Universal Animation Library (UAL1) is CC0, with 120+ animations on one universal humanoid rig
- **Statement:** The pack page says CC0 and "free to use in personal, educational and commercial projects". Formats offered are FBX, GLB and Blend. It lists "120+ animations" and a "universal humanoid rig". The page does not state whether a mannequin mesh is included. It also gives no bone naming, no clip names and no file sizes. (Tier split corrected by F7.)
- **Source:** Quaternius, Universal Animation Library – https://quaternius.com/packs/universalanimationlibrary.html (licence line, formats); https://quaternius.itch.io/universal-animation-library (listing, per search result only)
- **Retrieved:** 2026-12-16
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none

### F2 – Universal Animation Library 2 (Jan 2026) is CC0 and uses GLB
- **Statement:** Search-result snippets from the itch.io page say UAL2 is CC0 and its files are .GLB, with a free Standard version and a Source version with the full set plus .blend files. An unofficial third-party tool claims "260 clips", which conflicts with the 120+ and 130+ figures and is treated as unreliable. (Free-tier count corrected by F8.)
- **Source:** https://quaternius.com/packs/universalanimationlibrary2.html and https://quaternius.itch.io/universal-animation-library-2 (search snippets only); https://digitalproduction.com/2026/02/10/130-animations-one-rig-zero-drama/ (not opened)
- **Retrieved:** 2026-12-16
- **Tier:** 2 and 3 (snippets only)
- **Confidence:** low
- **Domain-model impact:** none

### F3 – CC0 allows redistribution inside a package; the per-pack statement is the only licence evidence
- **Statement:** CC0 1.0 waives copyright, so shipping the files in an MIT package is permitted. No LICENSE file inside the downloads was seen, only the web-page statement.
- **Source:** https://quaternius.com/packs/universalanimationlibrary.html (licence link); the CC0 1.0 legal code was not fetched
- **Retrieved:** 2026-12-16
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none

### F4 – Mixamo content is royalty-free to use, but raw redistribution is reported as not allowed
- **Statement:** Forum copies of the Mixamo FAQ say characters and animations are royalty-free for personal, commercial and non-profit projects, but redistributing the original Mixamo content, or asset packages that redistribute raw character or animation files, is not allowed. A package carrying Mixamo-derived FBX or GLB files would be a raw redistribution. The official Adobe page returned HTTP 403.
- **Source:** Adobe Community, "Mixamo FAQ: licensing, royalties, ownership, EULA and ToS" – https://community.adobe.com/t5/mixamo-discussions/mixamo-faq-licensing-royalties-ownership-eula-and-tos/td-p/13234775 (secondhand, search snippets); https://helpx.adobe.com/creative-cloud/faq/mixamo-faq.html (403)
- **Retrieved:** 2026-12-16
- **Tier:** 3
- **Confidence:** low
- **Domain-model impact:** none

### F5 – three.js example models (Xbot, Ybot, Soldier, RobotExpressive): no licence information found
- **Statement:** The GitHub file view of `examples/models/gltf/Xbot.glb` at tag r181 shows 2.79 MB and no licence text. Whether Xbot and Ybot derive from Mixamo was not verified. three.js is MIT, but that does not cover the example binaries.
- **Source:** https://github.com/mrdoob/three.js/blob/r181/examples/models/gltf/Xbot.glb
- **Retrieved:** 2026-12-16
- **Tier:** 2
- **Confidence:** low
- **Domain-model impact:** none

### F6 – AnimationMixer.setTime sets the global time and is scaled by timeScale
- **Statement:** The docs say `setTime(time)` "sets the global mixer to a specific time and updates the animation accordingly" and that "the input parameter will be scaled by `timeScale`". `update(deltaTime)` advances the global time and applies the animation.
- **Source:** three.js docs, AnimationMixer – https://threejs.org/docs/pages/AnimationMixer.html (setTime, update)
- **Retrieved:** 2026-12-16
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none

### F7 – UAL1: the free tier has 45 animations; GLB is named only for the paid Pro tier
- **Statement:** Standard: 15 MB, free (name your price), 45 animations, formats not stated. Pro: 41 MB, $9.99 or more, FBX and GLB, 120+ animations. Source: 46 MB, $14.99 or more, .BLEND, 120+ animations. Licence CC0. Version 2.0 switched to a new bone naming scheme matching the author's modular outfits and base characters; no bone names given. Mannequin mesh not stated. Categories: locomotion, combat, gun, emotes, sitting, death.
- **Source:** https://quaternius.itch.io/universal-animation-library (tier table)
- **Retrieved:** 2026-12-16
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none

### F8 – UAL2: the free tier has 42 animations in GLB; Source carries 110+ and the .blend
- **Statement:** Standard: 17 MB, free, custom exports for Godot, Unity and Unreal (Unreal files GLB). Source: 50 MB, $14.99 or more, .blend, 110+ animations; the page also says "130+" in total. Clip name examples: SWORD_REGULAR_A, WALK_IDLE, ZOMBIE_WALK_FWD. Groups: behaviour, locomotion, combat, zombie, fishing, idles and emotes, melee, farming. CC0. Universal humanoid rig "ready for retargeting", said to work with Mixamo rigs. Mannequin mesh not stated.
- **Source:** https://quaternius.itch.io/universal-animation-library-2 (tiers, animations)
- **Retrieved:** 2026-12-16
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none

### F9 – Kenney "Animated Characters 1" is CC0
- **Statement:** The page says CC0 and "10 assets"; no formats, clip count, rig or size.
- **Source:** https://kenney.nl/assets/animated-characters-1
- **Retrieved:** 2026-12-16
- **Tier:** 2
- **Confidence:** medium for the licence, low otherwise
- **Domain-model impact:** none

### F10 – Quaternius "Ultimate Animated Character Pack": no data
- **Statement:** https://quaternius.com/packs/ultimateanimatedcharacter.html returned 404.
- **Source:** the URL above
- **Retrieved:** 2026-12-16
- **Tier:** 3
- **Confidence:** low
- **Domain-model impact:** none

### F11 – r181 source: setTime zeroes the mixer and every action's time, then calls update(time)
- **Statement:** At r181, `setTime(time)` sets `this.time = 0`, sets `_actions[i].time = 0` for every action, and returns `this.update(time)`. `update(deltaTime)` scales by `timeScale`, adds to `this.time`, passes `Math.sign(deltaTime)` to each active action's `_update`, then applies the bindings. setTime(t) is a jump from 0 to t in one step; whether time-based crossfade and fade envelopes land exactly in one step was not verified.
- **Source:** three.js r181 – https://raw.githubusercontent.com/mrdoob/three.js/r181/src/animation/AnimationMixer.js (setTime, update)
- **Retrieved:** 2026-12-16
- **Tier:** 2
- **Confidence:** high for setTime and update
- **Domain-model impact:** none

### F12 – Remotion: ThreeCanvas needs the `angle` GL renderer; animation comes from useCurrentFrame, not useFrame
- **Statement:** `<ThreeCanvas>` lets Remotion hooks be used inside the R3F canvas; animations are written into the markup, not into `useFrame()`. Three.js does not work with the default OpenGL renderer; `Config.setChromiumOpenGlRenderer('angle')`, for SSR `chromiumOptions: { gl: "angle" }`. `<Sequence>` inside ThreeCanvas needs `layout="none"`. `<ThreeWebGPUCanvas>` exists. No `preserveDrawingBuffer` guidance on the page.
- **Source:** Remotion, @remotion/three – https://www.remotion.dev/docs/three
- **Retrieved:** 2026-12-16
- **Tier:** 2 (latest docs, not pinned to 4.0.541)
- **Confidence:** medium
- **Domain-model impact:** none

### F13 – OpenPose BODY_25 order is documented; COCO_18 only as an image
- **Statement:** BODY_25: 0 Nose, 1 Neck, 2 RShoulder, 3 RElbow, 4 RWrist, 5 LShoulder, 6 LElbow, 7 LWrist, 8 MidHip, 9 RHip, 10 RKnee, 11 RAnkle, 12 LHip, 13 LKnee, 14 LAnkle, 15 REye, 16 LEye, 17 REar, 18 LEar, 19 LBigToe, 20 LSmallToe, 21 LHeel, 22 RBigToe, 23 RSmallToe, 24 RHeel. COCO_18 is only an image (`keypoints_pose_18.png`). Limb colours not retrieved. Nose, eyes and ears have no bone in a typical rig; no primary source for deriving them.
- **Source:** OpenPose doc/02_output.md – https://github.com/CMU-Perceptual-Computing-Lab/openpose/blob/master/doc/02_output.md
- **Retrieved:** 2026-12-16
- **Tier:** 2
- **Confidence:** high for the BODY_25 list, low otherwise
- **Domain-model impact:** none

### F14 – Text-to-motion: MDM is MIT code with dependency caveats; HY-Motion licence unclear
- **Statement:** MDM: MIT code; datasets and dependencies (CLIP, SMPL, SMPL-X, PyTorch3D, HumanML3D, KIT-ML) have their own licences; outputs `results.npy` with xyz joints, optionally SMPL parameters and OBJ meshes; no BVH. HY-Motion 1.0 (Tencent): README links a `License.txt` without naming it; a trade report calls it a custom Community License with a 100M-MAU exclusion, a mirror lists MIT (conflict). Output "skeleton-based 3D character animations"; SMPL-H 22 joints per a secondary source. MotionGPT not checked.
- **Source:** https://github.com/GuyTevet/motion-diffusion-model ; https://github.com/Tencent-Hunyuan/HY-Motion-1.0 ; https://www.cgworld.jp/flashnews/01-202601-HY-Motion.html (snippet)
- **Retrieved:** 2026-12-16
- **Tier:** 2 (MDM, HY-Motion README), 3 (licence claims)
- **Confidence:** medium for MDM, low for HY-Motion
- **Domain-model impact:** none

## Conflicts, caveats and gaps
- The page-fetch tool summarises pages with a small model; tier prices and clip counts rest on its reading. The downloads were not opened: clip names for walk, run, turn, point, sit, fall, punch and dance, bone names, whether a mannequin mesh ships and a licence file inside the archive are unknown.
- UAL1 tiers (F7) correct F1; UAL2 free count of 42 (F8) corrects the "about 70%" of F2.
- Mixamo evidence is secondhand; official Adobe text is needed before any Mixamo-derived file ships.
- Not covered: root motion versus in-place clips in UAL, `AnimationAction._update` and crossfade internals, `Bone.getWorldPosition`, MeshDepthMaterial and `overrideMaterial` depth packing, `preserveDrawingBuffer` in ThreeCanvas, COCO-17 order and OpenPose limb colours, MotionGPT, an established scene DSL (Q4, skipped).
- HY-Motion licence: Community Licence report and MIT mirror conflict; the official `License.txt` was not read.

## Open questions for the grilling
- May shipped clips come from a paid tier (UAL1 Pro $9.99 for GLB, Source $14.99) that is CC0 once bought, or only from the free tiers (UAL1 Standard 45 clips, UAL2 Standard 42 clips)?
- Who opens the free downloads to check the mannequin mesh, bone names and clip list?
- Should deterministic mixer evaluation and the depth pass be settled by a local prototype rather than docs?
