---
id: ST-088
title: 3D layers get postprocessing effects and a particle component
type: task
ui: false
priority: should
size: null
risk: null
depends_on: []
labels: [feature:motion-toolkit]
feature: motion-toolkit
status: in-progress
sources: [https://github.com/pmndrs/react-postprocessing, https://github.com/Alchemist0823/three.quarks]
---

## Task
Feature `motion-toolkit`, decided by the user on 2026-11-29. The 3D layers (`@remotion/three`, today `NeonTorus`)
get a postprocessing stack from `@react-three/postprocessing` (MIT), and storyboards get a particle and VFX
component built on `three.quarks` (MIT). Both are pure functions of the frame, as the determinism rules of
`packages/remotion/README.md` require.

**Postprocessing.**
- `style.yaml` gets an optional `motion.postfx`: an ordered list of effects with their parameters. The effects are
  `bloom` (`intensity`, `threshold`), `chromatic-aberration` (`offset`), `glitch` (`strength`, `on: downbeat |
  onset | never`), `noise` (`opacity`), `vignette` (`darkness`) and `scanline` (`density`). The list applies to
  every 3D layer of the production.
- A shot overrides it with `motion.props.postfx`: the same list, or `[]` for none.
- A shared `<PostFx>` wraps the scene of every 3D component. Effects with time uniforms (glitch, noise) get their
  time and seed from `useCurrentFrame()` and the shot id, never from the r3f clock. A glitch fires on the beats
  that `useDownbeat` or `useOnset` report.
- The example brand kit's `style.yaml` (synthwave) uses `bloom` and `vignette`.

**Particles.**
- A new motion component `VfxParticles` (3D; also usable as a mixed layer) with `motion.props`: `preset`
  (`sparks`, `embers`, `smoke`, `dust`, `confetti`, `snow`), `rate` (particles per second, a preset default when
  absent), `react` (`energy | beat | none`, default `energy`), `colors` (style role names, default `accent` and
  `primary`) and `postfx` as above.
- Determinism: the system is seeded from the shot id. For frame *n*, it is simulated from the shot's first frame in
  fixed steps of 1/fps, so a still and a full render show the same particles. A shot longer than 30 s is refused at
  validation, because the simulation for a late frame would take too long.
- Register it in `MotionLayer` and `MOTION_COMPONENTS`. `MotionLayer` passes `motion.props` through to the new
  components; today only `ChatWindow` gets the shot.

**How the agents use it.** `remotion-motion` lists both under a **3D effects** section: when to use which effect,
the props above, and the rule that 3D shots render with software GL at concurrency 1 (so they cost render time;
prefer 2D components for long shots). `style-bible` sets `motion.postfx` when the look calls for glow or a VHS/HUD
finish. `storyboard` may pick `VfxParticles` for a section's energy peaks.

## Acceptance Criteria
- [x] Two renders of the same `NeonTorus` frame with `postfx: [bloom, glitch]` are pixel-identical, and the glitch
      appears on a downbeat frame and not on a frame between beats.
- [x] `motion.props.postfx: []` on a shot renders it without effects, although `style.yaml` lists some.
- [x] `VfxParticles` with `preset: sparks`: `--still 120` matches frame 120 of the full render pixel for pixel. A
      `VfxParticles` shot of 31 s fails validation with the limit in the message.
- [x] An unknown effect, preset or `react` value fails validation and names the valid values.
- [x] `remotion-motion`, `style-bible` and `storyboard` document the use (load `writing-for-agents` first).
      `packages/remotion/README.md` lists the components, `docs/THIRD_PARTY.md` the two libraries.
- [x] `npm test` and `npm run typecheck` are green; `npm run schema` is regenerated.

## Out of Scope
- Postprocessing for 2D components (they already have `Grain` and their own effects)
- Custom particle emitters defined in YAML; new presets are a code change

## Open Questions
- none
