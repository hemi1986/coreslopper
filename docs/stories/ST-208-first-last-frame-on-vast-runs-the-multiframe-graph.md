---
id: ST-208
title: First/last frame on vast runs the multiframe reference graph
type: chore
ui: false
priority: should
size: null
risk: null
depends_on: [ST-207]
labels: [feature:vast-gpu]
feature: vast-gpu
sources: [docs/research/vast-gpu-rental.md]
status: done
---

## Context
On 2026-12-16 the user exported four more graphs of vast's MiniMax H3 template and decided what becomes of them:
the multiframe reference graph replaces `comfyui/vast/h3-flf2v.json`, whose FL2VA graph cross-faded into the end
frame (ST-070, ST-095); the Fun ControlNet graph is tagged and parked; the two MiniMax H3 Image graphs are left out
for now. The multiframe graph runs the reference-to-video model and anchors frames with `MiniMaxH3AddGuide`, which
takes a negative `frame_idx` counted from the end (`comfy_extras/nodes_minimax_h3.py`).

## Task
Build `h3-flf2v` from the multiframe graph – the start frame as `<Picture 1>` and a guide at frame 0, the end frame as
`<Picture 2>` and a guide at `-1` – teach the adapter and the H3 prompt that graph, and switch the catalog's vast
first/last-frame entries to the reference form.

## Acceptance Criteria
- [x] `comfyui/vast/h3-flf2v.json` is the multiframe export with two guides: start frame `ref_image_0` at `frame_idx`
      0, end frame `ref_image_1` at `-1`, chained into the guider; the template's tags as on the other vast graphs
- [x] A reference-to-video graph with `cs:start_image` needs `cs:start_image` and `cs:end_image` instead of `cs:ref_0`,
      and the adapter rejects it when a frame is not its reference slot or not anchored at its frame
- [x] The reference form of the H3 prompt takes `pictures` (the frames a clip is anchored to, rendered as
      `<Picture N> is …` after the subjects) and `picture` retention entries with a subject marker; `generate` refuses
      a picture without a reference or a retention entry about an undefined picture
- [x] `minimax-h3` and `minimax-h3-fhd` run first/last frame with `h3: ref`; `h3.md`, `vast.md`,
      `docs/providers.md` and `comfyui/README.md` say so
- [x] The raw exports and the tagged ControlNet graph are kept in `docs/research/vast-minimax-h3/` with their status;
      `npm test`, `npm run typecheck` and the gate are green, `npm run schema` leaves no diff

## Out of Scope
- A bench of the new graph on a rental (the user runs it; the catalog notes say it is not benched)
- An operation for a control video, and MiniMax H3 Image on `vast` or locally
- Keyframes between the first and the last frame

## Open Questions
- none
