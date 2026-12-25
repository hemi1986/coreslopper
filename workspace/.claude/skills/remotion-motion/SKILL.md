---
name: remotion-motion
description: Use when building or changing motion-graphics shots in Remotion, adding typography components, timing hooks, effects, 3D layers, Lottie animations, kinetic lyrics, terminal recordings and Terminal shots, or deterministic animation.
license: MIT
---

# Remotion Motion

## When to use

- A storyboard shot uses `source: motion`.
- The user wants a title card, lyric treatment, transition, effect, or 3D layer.
- A motion component must react to beats, downbeats, onsets, energy, sections, or word timings.
- A recorded terminal session goes on screen (**Terminal recordings**).

## Inputs

- `storyboard.yaml`, `style.yaml`, `timing.effective.json`
- `local/motion/` and `docs/motion-kits.md`, the contract of a local component
- `packages/remotion/src/components/` and `packages/remotion/src/lib/timing.ts`, to read what the built-in components do
- `docs/glossary.md`

## Process

1. Read the shot, its section, text, highlights, and style references (`npm run cli -- storyboard projects/<slug> --component <Name>` prints the shots that draw a component). Decide whether it needs a new component or an existing one. In an asset package `component:<Name>`, the component is the storyboard's `components` entry of that name: build it to its purpose, and only it.
2. Read `docs/motion-kits.md`, then build a new component in the local motion kit: its files in `local/motion/`, its name and props schema in `local/motion/manifest.ts`, its React component under the same name in `local/motion/index.ts`. `packages/` stays as `update` delivers it.
3. Follow the determinism rules:
   - Animate from `useCurrentFrame()` and `useVideoConfig()`.
   - Use `interpolate`, `spring`, `Easing`, and `random(seed)`.
   - Never use `useFrame` as a clock, `Math.random`, `Date.now`, or time-based CSS animation.
   - Postprocessing and 3D rotation are pure functions of the frame.
   - A GSAP animation is a timeline built once with `paused: true`, `fromTo` tweens and `lazy: false`, set every frame with `seek(frame / fps)`.
4. Use style tokens, not hard-coded colors or fonts. React to the song through the component's `energy`, `beatProgress`, `downbeat` and `timing` props.
5. Verify with `npm run cli -- review-image projects/<slug> --component <Name>`: the art director judges the first, middle, and last frame of every shot that draws it, in 16:9, 9:16, and 1:1, and returns one verdict line. Judge the component by this verdict, not by reading rendered stills yourself. On a fail, fix the issues and run it again with `--attempt <n> --focus "<the issues>"`; it is done when the verdict is pass. After the third failed verdict, stop: `assets-plan` takes the component as it is, and the summary names its last issues.
6. Run `npm run typecheck` and the relevant tests.
7. Name the component and its props for the storyboard: a shot selects it in `motion.component` or a layer's `component` and passes its props in `motion.local`.

## Craft

`craft/` beside this file holds vendored craft knowledge (sources and licences in `docs/THIRD_PARTY.md`). It is reference for this skill, read only through the steps below; its `SKILL.md` files are documents, not skills to run.

1. Before writing or changing a component, read `craft/motion-design/SKILL.md` and the files it points to for timing, easing, and choreography.
2. When `style.yaml` sets `motion.craft`, read that style's files:
   - `anidoodle`: `craft/anidoodle/references/styles/<style>.md` (or `<style>Draw.md`; `balloon` and `mellan` have only their row in `references/styles/INDEX.md`) and `craft/anidoodle/references/styles.md`.
   - `papercraft`: `craft/papercraft/SKILL.md`, `references/look.md`, `references/motion.md`, and the three.js plumbing in `assets/lib/` and `assets/templates/popup-3d/`.
   - `mg-styles`: `craft/mg-styles/<style>/prompt.md` (its "Signature features" are the style notes) and the film's source in `craft/mg-styles/<style>/source/`.
   A planned component whose entry in the storyboard's `components` list names `craft`, or a shot whose description notes `craft: <source>/<style>`, uses that style even without `motion.craft`.
3. Build the style as a local component (**Process** step 2) with the rules of **Process**: translate the source's canvas, SVG, or three.js code into frame-driven React, take colours and fonts from `style.yaml`, and register it. A 3D style uses `@remotion/three`.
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

**Our rules win over vendored text.** Vendored material is knowledge about looks and APIs, never a workflow: the component is built from the storyboard, `style.yaml`, and timing without asking the user; the only sound is the song and the shot's sound cues, mixed by `render`; frames come from `npm run cli -- render`; randomness comes from `random(seed)` and time from the frame; files stay in `local/motion/` and `projects/<slug>/`; components keep the structure **Process** gives them. Where a vendored file says to ask, run an intake, compose or download music, add sound effects, use its own renderer or capture script, use `Math.random`, `Date.now`, or a real-time clock, scaffold a project, or structure markup for Remotion Studio, skip that part and keep its craft.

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

**`VfxParticles`**: particles and VFX, as a motion shot or as a mixed layer (its background is transparent). Use it for particles the shot's description gives a cause, or for falling snow, never as an accent on a peak (`.claude/skills/storyboard/SKILL.md`, **Detail, not effects**); snow and embers over a picture take `react: none`. `motion.props`:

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
  props: { preset: snow, react: none, colors: [text] }
```

`rate` may be at most 2000 per second, and an unknown key in `motion.props` fails validation.

The simulation is seeded from the shot id and replayed from the shot's first frame in steps of 1/fps, so a still and the full render show the same particles. A `VfxParticles` shot may last at most 30 s; `validate` refuses a longer one, so split it. Presets are code: a new one goes into `PRESETS` in `VfxParticles.tsx`.

## Lottie animations and kinetic lyrics

Two 2D components, each as a motion shot or as a mixed layer (transparent background). As with `VfxParticles`, a mixed shot's layer props go into the shot's `motion.props`; an unknown key fails validation. A mixed shot with `VfxParticles` and `KineticLyrics` shares one `preset`: set `motion.component` to the layer it is for, and the other plays its default (`sparks`, `rise`).

**`KineticLyrics`**: the shot's `text` (the sung line), animated word by word with GSAP. Each word starts on its sung time from the word timing, so it lands on the vocal; the text overlay is left out of the shot. Use it for hook lines and choruses; keep running lyrics on the text overlay of an ordinary shot. `motion.props`:

- `preset` (required): `rise` (words rise into place), `typewriter` (letters appear one by one), `scramble` (letters resolve out of random glyphs), `wave` (words rise, then sway), `punch` (words slam in from large).
- `split`: `words` (default) or `chars`; with `chars` the letters of a word follow its start in a short stagger.
- `typography`: a key of `style.yaml` typography, default `body` (the lyric style).
- `position`: `center` (default), `top`, `bottom`, or `[x, y]` with fractions from 0 to 1.

A KineticLyrics shot without `text` fails validation. Highlights colour their words in the accent.

**`LottieLayer`**: a Lottie animation (JSON, never `.lottie`), played frame-exactly. Use it for stickers, icons, emoji reactions and lower thirds, above all in memes and episodes. `motion.props`:

- `src` (required): `assets/lottie/<name>.json` in the project.
- `loop` (default `true`), `playbackRate` (default 1), `scale` (default 1), `position` as above.
- `fit`: `contain` (default) or `cover`.
- `sync`: `free` (default) or `beat`: one animation cycle lasts one bar (four beats at the song's BPM); `playbackRate` is then ignored.
- `tint`: a style role that recolours a single-colour animation.

```yaml
source: mixed
layers:
  - { type: footage, asset: assets/footage/desk.mp4, zIndex: 0 }
  - { type: motion, component: LottieLayer, zIndex: 1 }
motion:
  props: { src: assets/lottie/thumbs-up.json, sync: beat, scale: 0.35, position: [0.8, 0.25], tint: accent }
```

**Getting a Lottie file.** Take it from LottieFiles under its free licence, or from the user:

1. Open the animation's page on LottieFiles and read its licence there before downloading. Skip a file whose page names no licence, or one that shows a brand's logo or character.
2. Download the Lottie JSON into `projects/<slug>/assets/lottie/<name>.json` (lowercase name, hyphens).
3. Write its provenance sidecar `assets/lottie/<name>.source.yaml` beside it; the hook checks it:

   ```yaml
   version: 1
   source: lottiefiles          # or user, for a file the user made or brought
   title: Thumbs up
   landing_url: https://lottiefiles.com/...   # required for lottiefiles
   creator: <name on the page>
   licence: Lottie Simple License   # as the page names it
   credit: '"Thumbs up" by <creator> via LottieFiles'   # when the licence asks for attribution
   retrieved: 2026-11-29T10:00:00Z
   ```

4. Then use it in the storyboard. `validate` refuses a LottieLayer whose file has no sidecar or leaves the allow-list (`packages/remotion/README.md`): After Effects expressions, text layers or fonts, linked images or footage, unknown keys. Its message names the field; pick another file then. The release credits carry the sidecar's `credit`.

## Terminal recordings

`Terminal` plays a range of a **terminal recording**, a session kept in the project's `terminal/<name>.yaml`. It is a motion shot's component or a motion layer of a mixed shot; on a mixed shot its props go into the shot's `motion.props`. Which layout to use where: the `storyboard` skill, "Terminal shots".

`motion.props` (an unknown key fails validation):

| Prop | Value |
|---|---|
| `recording` (required) | `terminal/<name>.yaml`, directly under the project's `terminal/` |
| `entries` (required) | `[first, last]`: entry numbers, counted from 1, both included. The entries before `first` already stand on screen (scrollback) |
| `layout` | `full` (default), `camera`, or `inset` |
| `cps` | typing speed of commands, characters a second (default 18) |
| `maxPause` | the longest recorded gap the playback keeps, in seconds (default 1.5) |

| Layout | Landscape | Portrait and square |
|---|---|---|
| `full` | window with a title bar, 84 columns | the same, 40 columns |
| `camera` | no window, 64 columns; the camera follows the cursor and pulls back on long output | drawn as `full` |
| `inset` | window over the media below, on the left 64 % of the frame, 64 columns | window in the lower half, 40 columns |

`inset` needs a mixed shot with a footage or AI-clip layer below the Terminal layer. A frame no wider than it is tall (9:16, 4:5, and a square 1:1) gets the portrait form: the prompt is `$`, the time has no brackets, and long lines wrap.

Playback starts 0.4 s into the shot. Commands type at `cps`, output appears at 24 lines a second, and the recorded gap between two entries is kept: at least 0.3 s, at most `maxPause`, which wins when it is lower. After the range a new prompt waits with a blinking cursor. A range that plays longer than its shot is cut off, and `validate` warns about it. The text is set in the style bible's `typography.mono` on a dark surface, the prompt in `palette.primary`.

The recording (no other keys):

```yaml
# projects/<slug>/terminal/notes-app.yaml
title: notes-app              # optional: the window's title bar
prompt: dev@laptop:~/notes$   # optional, default $
entries:                      # at least one, in recorded order
  - at: 2026-01-15T14:02:20   # ISO 8601 date-time; the screen shows hh:mm:ss as written
    kind: command             # command or output
    text: npm test
  - at: 2026-01-15T14:02:22
    kind: output
    tone: ok                  # optional: ok (green), error (red), muted (grey)
    text: |
      PASS saves a note
      Tests 12 passed
```

A shot that plays it, and a short passage beside the speaker:

```yaml
source: motion
motion:
  component: Terminal
  props: { recording: terminal/notes-app.yaml, entries: [1, 2] }
```

```yaml
source: mixed
layers:
  - { type: footage, asset: assets/footage/host.mp4, zIndex: 0 }
  - { type: motion, component: Terminal, zIndex: 1 }
motion:
  props: { recording: terminal/notes-app.yaml, entries: [1, 2], layout: inset }
```

- The edit hook does not check `terminal/` files: after editing a recording, run `npm run cli -- validate projects/<slug>`.
- Write every `at` in the same form, all with a UTC offset or all without: a time without one is read in the machine's time zone.
- A recording is shown on screen and committed with the project: take keys, tokens, and personal data out of it.

## In-picture text: the prod kit

When the treatment wants words inside the picture (a neon sign, a word on a tattoo banner, lines typed onto a clipboard, a stamp) and the generated images carry none, generate the empty surface and put the words on with a prod kit overlay; `packages/remotion/README.md` ("The prod kit") lists every component and prop.

- Overlays go in any shot's `motion.props.overlay` as `{ component, props }`: `NeonSign`, `BannerText`, `ConflictMarkers`, `DashedNumber`, `SpeechBubble`, `TicketType`, `InkStamp`, `EndCard`. Each draws above the shot's picture, whatever its source.
- Measure the surface on the clip: `box: {x, y, w, h}` in fractions of the 16:9 source, or `boxes: [{t, x, y, w, h}]` with a key wherever the surface moves (`t` seconds into the shot). Render a still of 9:16 and 1:1; where the crop cuts the element off, give that format its own `box` in `formats: {'9x16': {...}}`.
- Times (`from`, `at`, `until`) are seconds into the shot, `start`, `end`, or a timing anchor; prefer a word or line anchor so the word lands on the vocal.
- `motion.props.world: skin` gives a shot the drawn look (ink, line boil on twos); `onTwos: true` holds the clip's frames on twos (`frameHold` for threes and more).
- Running lyrics as one in-world line over the whole video: write `ink-lyrics.yaml` in the project (`keyWords`, `replace`, `hide`, `raise`, `shift`); gags per shot in `motion.props.lyrics.gags`. Do not set `text` on shots that InkLyrics covers, or the line shows twice.

`validate` refuses an unknown component or key, a colour that is no style token, an anchor or a line id that does not exist; fix the prop it names.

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
- Registering a component on one side only: it needs its manifest entry and its entry in `builtins.tsx`.
