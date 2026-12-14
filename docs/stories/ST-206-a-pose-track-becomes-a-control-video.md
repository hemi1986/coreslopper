---
id: ST-206
title: A pose track is rendered as a control video
type: task
context: BC-Render
ui: false
priority: could
size: null
risk: null
depends_on: [ST-196]
labels: [feature:tela-provider]
feature: tela-provider
sources: [docs/research/tela-local-provider.md, docs/research/h3-ideogram-prompting.md]
status: ready-for-human-review
---

## Task
Give the control video of ST-196 a source the workflow already has: the **Pose Track** that `pose-extract` writes.
Its preview video is for review and never for a render; this task adds a second, separate output that is made for
the model.

## Acceptance Criteria
- [ ] `npm run cli -- pose-control <project> <id> [--width n --height n]` reads `assets/poses/<id>.json` and writes
      `assets/poses/<id>.control.mp4`: the skeleton of the 17 body keypoints on a black frame, in the limb colours
      of the OpenPose body format, at the pose track's frame rate and window, in the source's aspect (default) or
      the given size, both sides multiples of 32. No pixel of the reference clip is in it.
- [ ] A keypoint below the pose track's confidence threshold is not drawn, and neither is a limb that ends in one.
      A frame without a person is black.
- [ ] The command refuses a pose track whose quality report says it is not usable, with the report's reason.
- [ ] A control item (ST-196) with `type: pose` takes the file as its `video`.
- [ ] Verification on a real Tela server: one image-to-video clip of the bench's dance fixture with the rendered
      control clip follows the pose (checked by eye on three frames; the result is noted in
      `docs/research/tela-serve-spike/README.md`). If the model does not follow this skeleton format, the finding
      is recorded there and the colours are changed to the format it follows before the task is done.
- [ ] The glossary entry **Pose Track** names the control clip next to the preview: "its control clip
      (`pose-control`) is the motion source of a **Control Video**".
- [ ] `workspace/.claude/skills/footage/SKILL.md` or the skill that documents `pose-extract` names the command in
      one sentence.
- [ ] Tests: the control clip of a fixture pose track has the window's frame count and size; a low-confidence
      keypoint leaves no pixel; a frame without a person is black.
