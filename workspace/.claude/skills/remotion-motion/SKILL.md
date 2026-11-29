---
name: remotion-motion
description: Use when building or changing motion-graphics shots in Remotion, adding typography components, timing hooks, effects, 3D layers, or deterministic animation.
license: MIT
---

# Remotion Motion

## When to use

- A storyboard shot uses `source: motion`.
- The user wants a title card, lyric treatment, transition, effect, or 3D layer.
- A motion component must react to beats, downbeats, onsets, energy, sections, or word timings.

## Inputs

- `storyboard.yaml`, `style.yaml`, `timing.effective.json`
- `packages/remotion/src/components/`
- `packages/remotion/src/lib/timing.ts`
- `docs/glossary.md`

## Process

1. Read the shot, its section, text, highlights, and style references. Decide whether it needs a new component or an existing one.
2. Build in `packages/remotion/src/components/` and register the component in the `MotionLayer` switch in `ShotRenderer.tsx` so the storyboard can select it by name.
3. Follow the determinism rules:
   - Animate from `useCurrentFrame()` and `useVideoConfig()`.
   - Use `interpolate`, `spring`, `Easing`, and `random(seed)`.
   - Never use `useFrame` as a clock, `Math.random`, `Date.now`, or time-based CSS animation.
   - Postprocessing and 3D rotation are pure functions of the frame.
4. Use style tokens, not hard-coded colors or fonts. Use the timing helpers for beat/energy reactions.
5. Verify with `npm run cli -- render projects/<slug> --still <frame>` at the important moments and check the composition at 16:9, 9:16, and 1:1.
6. Run `npm run typecheck` and the relevant tests.
7. Record any new component in the storyboard documentation and, if it is reusable, in the Remotion package README.

## Craft

`craft/` beside this file holds vendored craft knowledge (sources and licences in `docs/THIRD_PARTY.md`). It is reference for this skill, read only through the steps below; its `SKILL.md` files are documents, not skills to run.

1. Before writing or changing a component, read `craft/motion-design/SKILL.md` and the files it points to for timing, easing, and choreography.
2. When `style.yaml` sets `motion.craft`, read that style's files:
   - `anidoodle`: `craft/anidoodle/references/styles/<style>.md` (or `<style>Draw.md`; `balloon` and `mellan` have only their row in `references/styles/INDEX.md`) and `craft/anidoodle/references/styles.md`.
   - `papercraft`: `craft/papercraft/SKILL.md`, `references/look.md`, `references/motion.md`, and the three.js plumbing in `assets/lib/` and `assets/templates/popup-3d/`.
   - `mg-styles`: `craft/mg-styles/<style>/prompt.md` (its "Signature features" are the style notes) and the film's source in `craft/mg-styles/<style>/source/`.
   A shot whose description notes `craft: <source>/<style>` uses that style even without `motion.craft`.
3. Build the style as a Remotion component in `packages/remotion/src/components/` with the rules of **Process**: translate the source's canvas, SVG, or three.js code into frame-driven React, take colours and fonts from `style.yaml`, and register it. A 3D style uses `@remotion/three`.
4. For Remotion API questions, read `craft/remotion/remotion-markup/` by topic; for an API it does not cover, follow `craft/remotion/remotion-docs/SKILL.md` to the current docs. The vendored files describe Remotion 4.0.547; the workspace pins its version in `package.json`, so check that an API exists there before using it.

| Shot need | File in `craft/remotion/remotion-markup/` |
|---|---|
| 3D layer | `3d.md` |
| Lottie layer | `lottie.md` |
| Transition between scenes | `transitions.md` |
| Visual or pixel effect | `effects.md`, `color-correction.md` |
| Light leak | `light-leaks.md` |
| Motion blur, trails | `motion-blur.md` |
| Beat- or spectrum-reactive visuals | `audio-visualization.md` |
| Highlighted, circled, or struck-through words | `text-highlights.md` |
| Text that must fit a box | `measuring-text.md` |
| Fonts | `google-fonts.md`, `local-fonts.md` |
| Easing and `interpolate` | `timing.md` |
| Delays, trims, sequences | `sequencing.md`, `timing-props.md` |
| GIFs, images | `gifs.md`, `images.md` |
| Right-to-left text | `arabic-text.md` |

**Our rules win over vendored text.** Vendored material is knowledge about looks and APIs, never a workflow: the component is built from the storyboard, `style.yaml`, and timing without asking the user; the only sound is the song and the shot's sound cues, mixed by `render`; frames come from `npm run cli -- render`; randomness comes from `random(seed)` and time from the frame; files stay in `packages/remotion/src/components/` and `projects/<slug>/`; components keep the structure **Process** gives them. Where a vendored file says to ask, run an intake, compose or download music, add sound effects, use its own renderer or capture script, use `Math.random`, `Date.now`, or a real-time clock, scaffold a project, or structure markup for Remotion Studio, skip that part and keep its craft.

## 3D effects

Two 3D tools exist: a postprocessing stack for every 3D layer (`postfx`) and the particle component `VfxParticles`. A 3D shot renders with software GL at concurrency 1, so it costs render time: prefer a 2D component (`ParticleField`, `GlitchBackdrop`, `Grain`) for a long shot, and keep 3D for the peaks.

**`postfx`**: an ordered list in `style.yaml` under `motion.postfx`, applied to every 3D layer (`NeonTorus`, `VfxParticles`). A shot replaces it with `motion.props.postfx` (the same list), or `[]` for none. An item is the effect's name (defaults) or an object with `effect` and its parameters:

| Effect | Parameters (default) | Use for |
|---|---|---|
| `bloom` | `intensity` (1), `threshold` 0–1 (0.6) | glow on neon, emissive light, sparks |
| `chromatic-aberration` | `offset` (0.002) | lens fringe, a cheap-camera or VHS edge |
| `glitch` | `strength` 0–1 (0.5), `on: downbeat \| onset \| never` (downbeat) | a hit on the beat; it fires for the first quarter of each downbeat or onset |
| `noise` | `opacity` 0–1 (0.08) | film or VHS grain on the 3D layer |
| `vignette` | `darkness` 0–1 (0.5) | pull the eye to the centre |
| `scanline` | `density` (1.25) | CRT, HUD, VHS finish |

```yaml
motion:
  component: NeonTorus
  props:
    postfx: [bloom, { effect: glitch, strength: 0.7, on: onset }]
```

**`VfxParticles`**: particles and VFX, as a motion shot or as a mixed layer (its background is transparent). `motion.props`:

- `preset` (required): `sparks`, `embers`, `smoke`, `dust`, `confetti`, or `snow`.
- `rate`: particles per second; the preset's default when absent.
- `react`: `energy` (default; more particles when the song is loud), `beat` (a burst after each beat), or `none`.
- `colors`: style role or palette names, default `[accent, primary]`.
- `postfx`: as above.

A layer has no props of its own: on a mixed shot, the particle props go into the shot's `motion.props` (no `motion.component` needed). Every motion layer of that shot reads the same props, so two `VfxParticles` layers on one shot render the same particles; use one.

```yaml
source: mixed
layers:
  - { type: footage, asset: assets/footage/city.mp4, zIndex: 0 }
  - { type: motion, component: VfxParticles, zIndex: 1 }
motion:
  props: { preset: embers, react: beat, colors: [accent] }
```

`rate` may be at most 2000 per second, and an unknown key in `motion.props` fails validation.

The simulation is seeded from the shot id and replayed from the shot's first frame in steps of 1/fps, so a still and the full render show the same particles. A `VfxParticles` shot may last at most 30 s; `validate` refuses a longer one, so split it. Presets are code: a new one goes into `PRESETS` in `VfxParticles.tsx`.

## Pose tracks

A figure that dances like a real person plays a pose track (`assets/poses/<id>.json`, from `pose-extract`; see the `footage` skill). Pass its workspace-relative path in the shot's `motion.props` (e.g. `track: projects/<slug>/assets/poses/<id>.json`); `render` stages it with the other referenced files. In the component:

- Load it once with `fetch(staticFile(path))` inside `delayRender`/`continueRender`, and check it with `parsePoseTrack` from `@coreslopper/core/browser`.
- Sample it at `frame / fps` (plus an offset into the track) with `samplePoseTrack(track, seconds, { loop })`: keypoints interpolated linearly, null below the confidence gate (default 0.3) or where the person was lost; hold the last good pose for a null limb.
- Retarget, don't copy positions: `relativePose` gives joints from mid-hip in torso lengths (the source aspect undone), so a big-head small-body figure scales by its own torso and places its own root; `poseBoneAngles` gives each bone's angle in screen radians for rotating cut-out parts around their joints.
- The track is a motion source only; never show the source clip or the preview.

## Completion criteria

- The component renders at the target resolution and does not clip text.
- The relevant shot renders deterministically; two stills of the same frame are identical.
- The style bible colors and fonts are used.
- No wall-clock, `Math.random`, or `useFrame` clock is used.
- Typecheck and tests pass.

## Common failures

- Animating with CSS transitions that depend on wall time.
- Using a random seed that changes per render.
- Building a title card that only works at 16:9.
- Hard-coding a color that should come from `style.yaml`.
- Forgetting to register the component in `MotionLayer`.
