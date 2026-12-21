---
status: accepted
date: 2026-12-16
---

# Blockouts steer clips through a control video rendered from the scene

Accepted – 2026-12-16 (user, feature `blockout-control`).

Some shots cannot be prompted reliably: several characters who move against each other, exact blocking, a camera
path the shot library (ADR 0072) does not have, or action H3 reads freely. The tela provider had a control video
(ST-196, ST-206); it went with tela (ST-207, ADR 0071 rejected). MiniMax H3's Fun ControlNet Union runs in ComfyUI
itself and takes any image sequence as its control (F1–F3 in `docs/research/h3-controlnet-blockout.md`). The agent
plans such a shot as a **Blockout** – grey mannequins, simple props and a camera path – and the clip follows the
blockout's **Control Video**.

## Decisions

1. **A declarative blockout, not code.** The agent writes `assets/blockouts/<shot>.json` – mannequins with mannequin
   moves, paths and facing, props from five solids, camera keys with focal length, the control type and strength.
   One tested Remotion composition (`@remotion/three`) renders every blockout. Free three.js code per shot was
   rejected: every shot would be new untested code, its errors would show only in the render, and the vision keeps
   mechanical work in tested scripts (`docs/product/vision.md`).
2. **The control video comes from the scene, not from a detector.** The renderer writes the depth video from the
   scene's depth (near is bright) and the pose video from the mannequins' joints in the OpenPose body format. The
   template graph's SDPose and RT-DETR step is left out: it is meant for real footage and may not even find a grey
   mannequin.
3. **Vendored CC0 mannequins.** The mannequin and its moves come from Quaternius' Universal Animation Library 2,
   free Standard tier, CC0 (F8 in `docs/research/blockout-mannequins.md`), shipped in the workspace payload and pinned.
   Mixamo is out (its files may not be redistributed, F4); paid tiers are not shipped, so every user gets the same
   files.
4. **Reference-to-video without a keyframe, as for camera shots.** A start frame would have to match the blockout's
   first frame exactly, or keyframe and control would pull against each other. The clip is reference-to-video from
   the shot's character and prop references (text-to-video without any); the keyframe stays for the contact sheet.
5. **Fun ControlNet Union 2.0, no turbo.** The int8 2.0 patch (4.53 GB) is provisioned by us on the local server and
   on vast; upstream calls v1 legacy (F8). Clips run 20 steps without the turbo LoRA, like camera shots: the tutorial
   reports lower motion quality with Lightning (F7). A Pika model switches to plain H3 of its provider. (Superseded by ADR 0077: MiniMax H3 Max runs the control video on the pick's settings.)
6. **One per shot.** A shot plans either a blockout or a camera shot, never both; lip-sync shots plan none.
7. **The art director judges, the user may.** The preview is judged before the clip is queued and the clip against
   the preview; the board shows both, with no approval step.

## Consequences

- Which control types H3 follows from a synthetic render, whether depth and pose combine, whether the patch fits a
  16 GB GPU and whether the first frame is followed is unknown (HS-304); a spike measures it before the control
  stories are built, and its result may narrow decision 2 to one type.
- The renderer needs WebGL in headless Chromium (`gl: angle`, F12 in `docs/research/blockout-mannequins.md`).
- The patch carries the MiniMax H3 community licence with its territorial terms (F8), like the H3 models.
