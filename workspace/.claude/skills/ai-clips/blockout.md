# Blockouts

A storyboard shot with `blockout: true` (ADR 0073) is planned in 3D as grey mannequins, simple props and a camera path
before its clip is generated. You write one declarative file, `assets/blockouts/<shot>.json` (CMD-WriteBlockout);
`blockout <project> <shot>` renders it locally into a grey preview and a depth video, the art director judges the
preview, and the clip is generated on MiniMax H3 with the Fun ControlNet patch, following the blockout's **Control
Video**. Never write three.js code or hand-build a scene: one tested composition renders every blockout.

## The blockout file

All coordinates and sizes are in metres; the floor is y = 0. Positions of props are solid centres; rotations and
mannequin `facing` are in degrees (XYZ Euler for props, around Y for facing: 0 looks along +Z, 90 along +X). Camera
key `focalLength` is in millimetres on three.js' default 35 mm film gauge. Times are seconds inside the shot's length
rounded up to the next MiniMax H3 length: `17n + 5` frames at 24 fps (a 3 s shot renders 73 frames, a 5 s shot 124).
Write that rounded length in `seconds`, the frame count divided by 24 with four decimals (`3.0417`, `5.1667`): the
check refuses a `seconds` that does not round to the frame count and names the value to write.

```json
{
  "seconds": 5.1667,
  "mannequins": [
    {
      "character": "mara",
      "body": "female",
      "moves": [{ "move": "walk", "at": 0 }, { "move": "idle", "at": 2 }],
      "path": [{ "at": 0, "x": -2, "z": 0 }, { "at": 1.333, "x": -0.8, "z": 0 }],
      "facing": 90
    },
    {
      "character": "teo",
      "moves": [{ "move": "walk", "at": 0 }, { "move": "point", "at": 2 }],
      "path": [{ "at": 0, "x": 2, "z": 0 }, { "at": 1.333, "x": 0.8, "z": 0 }],
      "facing": 270
    }
  ],
  "props": [
    { "kind": "box", "position": [0, 0.375, 0], "size": [1, 0.75, 0.6] }
  ],
  "camera": [
    { "at": 0, "position": [0, 1.5, 5], "target": [0, 1, 0], "focalLength": 35 },
    { "at": 5, "position": [0, 1.25, 3.4], "target": [0, 1, 0], "focalLength": 50 }
  ],
  "control": { "type": "depth", "strength": 1 }
}
```

- **Mannequins.** Every character on screen in the shot (`refs.characters`) has a named mannequin with its
  `character` id – exactly one per character – and every named mannequin is a character on screen; at most 3 named
  and 6 mannequins in all. A
  figure that is no named character is an extra: `"extra": true` and no `character`. `body` is `male` (default) or
  `female`. `moves` defaults to `idle` at 0 s, `path` to the origin at 0 s, `facing` to 0.
- **Paths and facing.** Every mannequin move is in place; the `path` keys (`{ at, x, z }` on the floor) move it along
  the scene. Give path points with the seconds they reach them, paced so a walk or run carries the figure at a
  believable speed. The library has no turn clip: a turn is a change of `facing` (for example 180 for the opposite
  direction), never a move.
- **Mannequin moves.** Use only the catalog below; a move starts at its `at` second and last its catalog length, and
  the moves of one mannequin may not overlap.

  | Move | Seconds | Loops | Move | Seconds | Loops |
  |---|---|---|---|---|---|
  | `walk` | 1.333 | yes | `carry` | 2 | yes |
  | `run` | 0.933 | yes | `fold-arms` | 2.5 | yes |
  | `sprint` | 0.667 | yes | `phone` | 2.933 | yes |
  | `idle` | 2.5 | yes | `knocked-back` | 0.833 | no |
  | `talk` | 2.933 | yes | `sit-down` | 1.3 | no |
  | `sit` | 1.667 | yes | `stand-up` | 1.033 | no |
  | `point` | 2 | no | `fall` | 2.4 | no |
  | `punch` | 1 | no | `dance` | 1 | yes |

- **Props.** Simple solids only: `box`, `cylinder`, `sphere`, `plane`, `stairs`; at most 20. Each has `position`
  (centre, `[x, y, z]`), `size` (`[width, height, depth]`) and optional `rotation` (`[x, y, z]` degrees, default
  `[0, 0, 0]`). Put the centre of a solid resting on the floor at half its height.
- **Camera keys.** At least one, in time order, every `at` inside the length: `position`, `target` (the point it looks
  at) and `focalLength` in mm. Interpolate between keys to carry a dolly or pan; a static shot needs one key.
- **Control type and strength.** One type per blockout, never both: `depth` (the default; near is bright) or `pose`
  for body motion on a free background. Pose sends the grey preview through the pose graph's SDPose, which finds the
  mannequins' poses, and takes about 2 minutes more per clip. `strength` is 0 to 1.5, default and normal value `1`;
  when to leave 1 is in **The look comes from the references and the prompt**, below. A move, path point or camera key
  outside the length, an unknown move, overlapping moves, or more mannequins/props than allowed is refused.

## The look comes from the references and the prompt

A control video gives shape, place and motion. Materials, density and light come only from the references and the
prompt; a clip that gets them from neither looks like another, simpler film beside its neighbours. This holds for every
item with a `control`, a hand-written one with a depth video from another source included.

- **Geometry with the set's medium-sized detail:** columns, ledges, kerbs, door frames, lamp posts, crates – what a viewer
  would miss if it were gone. A large smooth surface or an empty square in the control becomes one in the clip.
- **A plate in the film's full look** is among the references. `queue add` gives a blockout clip the character and prop
  references only: repeat them in the same order in `--overrides` under `references` and add the set's plate last.
- **The prompt names materials and things at the density of the neighbouring shots.** Read their prompts and look at
  their pictures first.
- **Strength is a choice, with its reason in the batch notes.** Start at 1. Raise it (up to 1.5) for a clip that drifts from the
  blockout; lower it when the clip copies the bare geometry, so references and prompt can fill it in.
- **The references show the control's own geometry.** A plate with another layout pulls the clip toward another place: take
  a frame of a first controlled clip, edit the design and materials into it, and use that picture as the reference.
- **Every figure in the control has its reference,** extras too (`SKILL.md`, **Before an item is queued**): a model
  dresses a figure it has no reference for as it likes, for example as a white shop-window dummy.

## The steps for a blockout shot

1. Read the shot in `storyboard.yaml` (`npm run cli -- storyboard projects/<slug> --shots <id>`) and the reason in
   `storyboard.md`. Write `assets/blockouts/<shot>.json` with the Write tool; the artifacts hook checks it on edit
   with the same rules as `blockout`, without rendering.
2. Render it: `npm run cli -- blockout projects/<slug> <shot>`. It writes `<shot>.preview.mp4`, `<shot>.depth.mp4`
   and `<shot>.render.json` beside the blockout. A refusal changes nothing and keeps an earlier render.
3. Ask the art director for its verdict on the preview before queueing the clip:
   `npm run cli -- review-image projects/<slug> --blockout <shot>`. It judges the preview's first, middle and last
   frame against the shot (subject `blockout:<shot>`) and fails for a missing or out-of-frame character, a move the
   shot does not ask for, or a camera that does not show the action. Fix what it names in the blockout (or the shot's
   description), render again, and repeat until it passes.
4. Queue the clip: `npm run cli -- queue add projects/<slug> --kind clip --shots <shot>`. The clip is built without
   a keyframe, from the shot's character state (else sheet) and prop references, or `textToVideo` when it has none (only for a
   blockout without figures),
   with the control video of the blockout's type, its strength and its length. `queue add` refuses a blockout that is
   not rendered or not current (its file or the shot's characters changed since the render): run `blockout` again
   first. Run `npm run cli -- models projects/<slug> --shot <shot>` and check that the clip runs on MiniMax H3: the
   MiniMax H3 Max (the default, local or on `vast`) runs a pose and a depth blockout itself, on the settings of the
   shot's pick (ADR 0077); another video model refuses the item.
5. **Write the H3 prompt** as `h3.md` tells: the reference form when the clip has character or prop references, the
   base form when it is text-to-video. Put it in `--overrides` on `clip:<shot>` as `"h3": { … }` like a camera-shot
   prompt; the prompt describes the real scene – who is where, what they do, the props and the camera move, matching
   the blockout's timing – and **never names the control**: any mention of the mannequins, grey figures, depth map,
   skeleton, pose overlay or control video (in any spacing, hyphen or underscore variant, in any section) makes
   `generate` refuse the item before a single call. The control steers the layout; the prompt must still ask for the
   action and camera itself.
6. **Review the clip.** The queue's verdict for a clip of a blockout shot judges it against its blockout preview at
   the same first, middle and last frames (no start-keyframe comparison). When it fails because a mannequin's place,
   a move or the camera move was not followed, the fix is one of: a new prompt (rewrite `prompts.video` or the `h3`
   override), a changed blockout (edit `assets/blockouts/<shot>.json`, then `blockout` and its preview verdict again),
   or a higher `control.strength` up to 1.5 (edit the blockout, render again). Apply it with
   `npm run cli -- queue add projects/<slug> --kind clip --shots <shot> --replace`, which resets the already queued
   item with the changed blockout, prompt or strength. Never queue a clip whose blockout is stale.
