---
id: ST-223
title: The blockout composition renders a preview and a depth video
type: tech-task
ui: false
priority: should
size: null
risk: medium
depends_on: [ST-220, ST-221]
labels: [feature:blockout-control]
feature: blockout-control
sources: [docs/research/blockout-mannequins.md, docs/research/h3-controlnet-blockout.md]
status: in-progress
---

## Task
The Remotion composition every blockout is rendered with (ADR 0073 decisions 1 and 2): it reads a blockout, places
the mannequins, props and camera per frame and draws one of two passes. ST-224 calls it; no command or check lives
here. Pose control needs no pass of its own: the pose graph reads the grey preview through SDPose (ADR 0074
decision 1).

## Context
F11 (mixer time), F12 (`ThreeCanvas`, `gl: angle`, no `useFrame`) in `docs/research/blockout-mannequins.md`. The
spike (`docs/research/blockout-spike/`, ST-220) found linear near-bright depth followed and SDPose finding the grey
mannequins in every frame; its throwaway scene `scene/Blockout.tsx` shows the depth material and the `swangle`
fallback. The mannequins play the in-place moves of ST-221's catalog and move along their path.

## Acceptance Criteria
- [x] `packages/core/src/schema.ts` holds the blockout schema: `mannequins` (`character` or `extra: true`,
      `moves` with `move` and `at` seconds, `path` of `{ at, x, z }`, `facing` in degrees), `props` (`kind` box,
      cylinder, sphere, plane or stairs, position, size, rotation), `camera` keys (`at`, `position`, `target`,
      `focalLength` mm), `control` (`type` depth or pose, `strength`), `seconds`. `mannequins` may name the female
      mesh (`body: female`, default the `Mannequin` mesh). `npm run schema` regenerates
      `schema/`.
- [x] A `Blockout` composition with props `{ blockout, pass }`, `pass` one of `preview`, `depth`: every
      frame is computed from `useCurrentFrame()` only (mixer time set per frame, positions and camera interpolated
      between keys), so one frame rendered alone equals the same frame of a whole render.
- [x] `preview`: grey mannequins and props with simple light on a neutral floor, every mannequin whole and lit so
      that SDPose can find it. `depth`: greyscale, near bright, linear in view distance, normalised to the nearest
      and farthest visible surface of the whole blockout, not per frame – within 2 % of that span; a mannequin counts
      with the front and the back of its move's bounds, so no part of a figure is clipped.
- [x] Tests (opt-in WebGL like `tests/thumbnail-render.test.ts`, plus pure tests of the frame maths): a fixture
      mannequin's wrist projects to its expected pixel within 2 px; two renders of one frame have the same hash; in
      the depth pass a mannequin in front of a box is brighter than the box behind it.
- [x] `npm test`, `npm run typecheck` and the gate are green.

## Out of Scope
- The command, its checks and its files (ST-224)

## Open Questions
- none
