---
id: ST-223
title: The blockout composition renders a preview, a depth video and a pose video
type: tech-task
ui: false
priority: should
size: null
risk: medium
depends_on: [ST-220, ST-221]
labels: [feature:blockout-control]
feature: blockout-control
sources: [docs/research/blockout-mannequins.md, docs/research/h3-controlnet-blockout.md]
status: ready-for-human-review
---

## Task
The Remotion composition every blockout is rendered with (ADR 0073 decisions 1 and 2): it reads a blockout, places
the mannequins, props and camera per frame and draws one of three passes. ST-224 calls it; no command or check lives
here.

## Context
F11 (mixer time), F12 (`ThreeCanvas`, `gl: angle`, no `useFrame`) in `docs/research/blockout-mannequins.md`; the
formats of depth and pose as the spike (ST-220) found them followed.

## Acceptance Criteria
- [ ] `packages/core/src/schema.ts` holds the blockout schema: `mannequins` (`character` or `extra: true`,
      `moves` with `move` and `at` seconds, `path` of `{ at, x, z }`, `facing` in degrees), `props` (`kind` box,
      cylinder, sphere, plane or stairs, position, size, rotation), `camera` keys (`at`, `position`, `target`,
      `focalLength` mm), `control` (`type` depth or pose, `strength`), `seconds`. `npm run schema` regenerates
      `schema/`.
- [ ] A `Blockout` composition with props `{ blockout, pass }`, `pass` one of `preview`, `depth`, `pose`: every
      frame is computed from `useCurrentFrame()` only (mixer time set per frame, positions and camera interpolated
      between keys), so one frame rendered alone equals the same frame of a whole render.
- [ ] `preview`: grey mannequins and props with simple light on a neutral floor. `depth`: greyscale, near bright,
      normalised to the nearest and farthest visible surface of the whole blockout, not per frame. `pose`: black
      frame, each mannequin's skeleton in the OpenPose body format with its limb colours; joints from the bones,
      nose, eyes and ears from fixed offsets of the head bone; a joint behind the camera or outside the frame is not
      drawn.
- [ ] Tests (opt-in WebGL like `tests/thumbnail-render.test.ts`, plus pure tests of the frame maths): the pose pass of
      a fixture blockout draws a mannequin's wrist at its projected position within 2 px; two renders of one frame
      have the same hash; a frame without a mannequin in view is black in the pose pass.
- [ ] `npm test`, `npm run typecheck` and the gate are green.

## Out of Scope
- The command, its checks and its files (ST-224)

## Open Questions
- none
