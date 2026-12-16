---
topic: h3-controlnet-blockout
question: "Can a depth and/or OpenPose control video rendered from a three.js blockout drive MiniMax H3 Fun ControlNet Union in ComfyUI – node inputs, control types, map formats, operations, strength values, model files, evidence for synthetic maps?"
created: 2026-12-16
retrieved: 2026-12-16
expires: 2027-12-16
stack: ["comfyui@0.44.0 (vast)", "comfy workflow_templates@0.11.101", "three@0.181.2"]
---

# Research: h3-controlnet-blockout

## Question
Can a depth and/or OpenPose control video rendered from a three.js blockout drive MiniMax H3 Fun ControlNet Union in
ComfyUI? Covers node inputs, control types, map formats, operations, strength values, model files and evidence for
synthetic maps.

## Findings

### F1 – Node inputs and outputs
- **Statement:** `MiniMaxH3FunControlNetApply` ("Apply MiniMax H3 Fun ControlNet") takes required `model` (MODEL), `model_patch` (MODEL_PATCH), `vae` (VAE), `strength` (FLOAT, default 1.0, 0–10, step 0.01), `start_percent` (FLOAT, default 0.0, 0–1, advanced), `end_percent` (FLOAT, default 1.0, 0–1, advanced); optional `control_video` (IMAGE), `mask` (MASK, 1 = regenerate), `source_video` (IMAGE, read only with `mask`). It returns a patched MODEL clone, or the model unchanged when `strength` is 0 or neither `control_video` nor `mask` is connected. Start and end percent are converted to sigmas; the control is active only between them.
- **Source:** ComfyUI `comfy_extras/nodes_minimax_h3.py` – https://raw.githubusercontent.com/comfyanonymous/ComfyUI/master/comfy_extras/nodes_minimax_h3.py; node docs – https://docs.comfy.org/built-in-nodes/MiniMaxH3FunControlNetApply.md
- **Retrieved:** 2026-12-16
- **Tier:** 2
- **Confidence:** medium (source on master, not the 0.44.0 tag)
- **Domain-model impact:** none

### F2 – Control frame processing; any image batch works
- **Statement:** At sampling time (`prepare_control_latent`) the node reads the target frames, height and width from the latent (pixel frames `(latent_frames-2)//5*17+5`), selects frames by index (a shorter control video repeats its last frame, a longer one is cut), resizes bilinearly with a center crop, applies no explicit normalisation and passes the frames to `vae.encode`; alpha is dropped. Nothing inspects the image content, so a depth or skeleton video from `LoadVideo` can be wired to `control_video` without SDPose.
- **Source:** same raw file (`prepare_control_latent`, `MiniMaxH3FunControlPatch`); tutorial confirms trim and hold-last – https://docs.comfy.org/tutorials/video/minimax/minimax-h3-fun-controlnet.md
- **Retrieved:** 2026-12-16
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none

### F3 – Control types; the type is implicit
- **Statement:** Union 1.0: Canny, Depth, HED, MLSD, Pose, plus video inpainting. Union 2.0: Canny, Depth (monocular depth map), HED, MLSD, Pose (DWPose skeleton), Scribble, Layout (bounding boxes), Gray (luminance). One checkpoint handles every condition; there is no type parameter, the control video determines the condition.
- **Source:** https://huggingface.co/alibaba-pai/MiniMax-H3-Fun-Controlnet-Union ; https://huggingface.co/alibaba-pai/MiniMax-H3-Fun-Controlnet-Union-2.0 ; https://docs.comfy.org/tutorials/video/minimax/minimax-h3-fun-controlnet.md
- **Retrieved:** 2026-12-16
- **Tier:** 2
- **Confidence:** high for the lists, medium for "implicit"
- **Domain-model impact:** none

### F4 – Combining maps is undocumented
- **Statement:** No source says whether two conditions can be combined in one clip. The node takes one `control_video`; a blended frame stream or chained apply nodes are the only structural options. The node clones and wraps existing block patches, so chaining is not excluded in code, but it is undocumented.
- **Source:** same as F1 to F3
- **Retrieved:** 2026-12-16
- **Tier:** 2
- **Confidence:** low
- **Domain-model impact:** none

### F5 – Map formats are mostly unspecified
- **Statement:** Sources state only "monocular depth map" and "DWPose skeleton" (2.0 card); no depth polarity, estimator, canny thresholds or pose drawing style. The tutorial's preprocessors: Pose by SDPose (`sdpose_wholebody_fp16`, person detector `rt_detr_v4-x-hgnet_fp16`), Canny by "Detect Edges (Canny)", Depth points to the Depth Anything 3 tutorial. The repo export draws with `SDPoseDrawKeypoints`.
- **Source:** https://docs.comfy.org/tutorials/video/minimax/minimax-h3-fun-controlnet.md ; `docs/research/vast-minimax-h3/h3-fun-controlnet-union.json`
- **Retrieved:** 2026-12-16
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none

### F6 – Operations
- **Statement:** The ComfyUI tutorial documents the Fun ControlNet on the ref2va template (control video on reference-to-video, plus mask inpainting). The patch works with both `fl2va` and `ref2va` transformers. Upstream cards tag text-to-video and image-text-to-video but describe only control and inpainting. No interaction with a start frame or reference images is documented.
- **Source:** https://docs.comfy.org/tutorials/video/minimax/minimax-h3-fun-controlnet.md ; https://huggingface.co/alibaba-pai/MiniMax-H3-Fun-Controlnet-Union-2.0
- **Retrieved:** 2026-12-16
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none

### F7 – Strength and timing
- **Statement:** Upstream: `control_context_scale = 1.0` is the strongest and was used for all reported results; below 1 weakens, 0 disables. Guidance must stay 1.0 (guidance-distilled). ComfyUI tutorial: raise `strength` above 1 only if the output drifts from the control; no `start_percent`/`end_percent` advice; Lightning gives slightly lower motion quality; target length 5–15 s on a 17n+5 grid at 24 fps.
- **Source:** the two alibaba-pai cards; the ComfyUI tutorial
- **Retrieved:** 2026-12-16
- **Tier:** 2
- **Confidence:** high for 1.0 and guidance, low for start/end
- **Domain-model impact:** none

### F8 – Model files, sizes, licence
- **Statement:** `Comfy-Org/MiniMax-H3/model_patches/`: `minimax_h3_fun_controlnet_union_pruned_int8_convrot` (v1, 2.3 GB), `…_union_pruned_bf16` (v1, 4.22 GB), `…_union_2.0_pruned_int8_convrot` (4.53 GB), `…_union_2.0_pruned_bf16` (8.38 GB). Tutorial and repo export name v1 int8; upstream calls 2.0 recommended, v1 legacy. Base `pruned_int8_convrot` is 21 GB, `pruned_w6a8` 16 GB (ComfyUI 0.38.0+). No VRAM figure for 16 GB cards. Whether the vast template downloads the patch, SDPose or RT-DETR is unchecked. Requires ComfyUI 0.35.0+. The patch is under the MiniMax H3 community licence; the 2.0 card names territorial restrictions.
- **Source:** https://huggingface.co/Comfy-Org/MiniMax-H3/tree/main/model_patches ; https://huggingface.co/Comfy-Org/MiniMax-H3/blob/main/README.md ; https://docs.comfy.org/tutorials/video/minimax/minimax-h3
- **Retrieved:** 2026-12-16
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none

### F9 – Repo evidence on pose steering
- **Statement:** In the Tela serve spike a pose-control clip with OpenPose limb colours steered the result (arm raised and lowered with the skeleton); the first result frame glitched; loading the patch took about 10 minutes. Tela's ControlNet, not ComfyUI's; an earlier ordinary control clip gave its layout with the prompt's content.
- **Source:** `docs/research/tela-serve-spike/README.md`
- **Retrieved:** 2026-12-16
- **Tier:** 3
- **Confidence:** low for H3 in ComfyUI
- **Domain-model impact:** none

### F10 – No evidence for synthetic grey-box depth
- **Statement:** No example of driving H3 or Wan Fun Control with a Blender or three.js grey-box depth render was found; only generic Wan Fun Control docs, a depth-from-video node, and a paper noting depth maps do not link frames and 3D tracking videos give better temporal consistency.
- **Source:** https://arxiv.org/html/2501.03847v2 ; https://docs.comfy.org/tutorials/video/wan/fun-control
- **Retrieved:** 2026-12-16
- **Tier:** 3
- **Confidence:** low
- **Domain-model impact:** none

## Conflicts, caveats and gaps
- v1 has 5 types, 2.0 has 8; the repo export and the tutorial use the v1 file.
- Upstream `control_context_scale` vs the node's `strength` (0–10; the tutorial suggests above 1).
- The 2.0 card says the v1 config "fails silently" with the 2.0 checkpoint; how that applies to the Comfy node is not said.
- Gaps: depth polarity and estimator; pose drawing style and hands/face; canny thresholds; combining depth and pose; start/end percent; failure modes; interaction with a start frame or references; 16 GB fit; vast provisioning of the patch.
- Fetches were summarised by a small model; confirm sizes on the HF Files tab and the node against the 0.44.0 tag.

## Open questions for the grilling
- Which depth polarity and estimator should the depth pass imitate?
- Is one control type per clip enough?
- Which union version (v1 int8 2.3 GB or 2.0 int8 4.53 GB)?
- Is the first-frame glitch a risk for H3 in ComfyUI?
- Reference-to-video graph or t2v/i2v graphs?
