# Remotion Renderer

The central renderer for coreslopper. It receives a serializable `VideoProps` object from the CLI and renders one `MusicVideo` composition per format.

## Composition

- `src/Root.tsx` registers `MusicVideo` and `Thumbnail`.
- `src/Thumbnail.tsx` composes a video thumbnail (1280x720, or 1080x1920 for a Short) from a still and the hook lines (`npm run cli -- thumbnail`); the layout math is in `src/lib/thumbnail.ts`.
- `src/MusicVideo.tsx` maps every resolved shot to a `<Sequence>` and renders the audio, vignette, and grain.
- `src/components/ShotRenderer.tsx` chooses motion backdrops, media layers, mixed layers, and text overlays.
- `src/components/TextOverlay.tsx` animates lyric words and highlights.
- `src/components/Backdrops.tsx` contains the grid, particles, title card, lyric card, and glitch backdrop.
- `src/components/NeonTorus.tsx` is the `@remotion/three` 3D layer.
- `src/components/VfxParticles.tsx` is a 3D particle layer on `three.quarks` (presets `sparks`, `embers`, `smoke`, `dust`, `confetti`, `snow`). It is seeded from the shot id and simulated from the shot's first frame in steps of 1/fps (`Math.random` is replaced by a seeded generator while it steps, `src/lib/particles.ts`); a shot may last at most 30 s.
- `src/components/PostFx.tsx` is the postprocessing stack of every 3D layer (`@react-three/postprocessing`): `style.yaml` `motion.postfx`, or a shot's `motion.props.postfx`. Glitch and noise are own effects whose strength and seed are uniforms set from the frame, the shot id and the beat (`src/lib/postfx.ts`); the library's glitch and noise read the render clock.
- `src/components/LottieLayer.tsx` plays a Lottie file (`motion.props.src`, `assets/lottie/<name>.json`) through `@remotion/lottie`. The JSON loads under `delayRender`; the Lottie frame is `lottieFrameAt` of the shot's frame (`src/lib/lottie.ts`), held with `<Freeze>`, so a still equals the same frame of a full render. Props: `loop` (default `true`), `playbackRate` (default 1), `fit` (`contain`, default, or `cover`), `position` (`center`, `top`, `bottom` or `[x, y]` in 0..1), `scale` (default 1), `sync` (`free`, default, or `beat`: one cycle lasts one bar, four beats at the song's BPM), `tint` (a style role that recolours every solid fill and stroke). The file needs its provenance sidecar `assets/lottie/<name>.source.yaml`, and `validate` checks the file against the Lottie allow-list (below). The bundle resolves `lottie-web` to its light SVG player, which has no expression engine (`webpack-override.ts`).

- `src/components/KineticLyrics.tsx` animates the shot's `text` with GSAP: `SplitText` splits it once into words (or characters with `split: chars`), a paused timeline starts each word on its sung start (the word timing of the matching line, `timedLyricWords` in `src/lib/timing.ts`), and every frame calls `seek(frame / fps)` (`src/lib/kinetic.ts`). GSAP's ticker never plays it. Presets: `rise`, `typewriter`, `scramble`, `wave`, `punch`; `scramble` draws its glyphs with `random` of the shot id, the unit and the frame. `typography` names a style key (default `body`, the lyric style). The text overlay is left out of a KineticLyrics shot.
- `src/components/Grain.tsx` adds deterministic film grain.
- `src/hooks/useTiming.ts` exposes `useBeat`, `useDownbeat`, `useEnergy`, `useOnset`, `useSection`, and `useWordTiming`.
- `src/lib/timing.ts` contains pure beat, energy, onset, and lyric-line helpers.

## The Lottie allow-list

Lottie files come from LottieFiles, where anyone can upload, so `validate` accepts only what the light player needs to play shape, solid, null, precomp and embedded-image layers, and refuses everything else (`packages/core/src/lottie-file.ts`). A refusal names the shot, the file, and the path of the field in the file.

- **Values** (`scanLottieTree`, an explicit stack, no recursion): at most 64 levels deep, 2 000 000 values and 32 MB. Every number is finite and within ±10⁷. A string `x` anywhere is an After Effects expression and is refused. Text is allowed only under the keys that carry names, ids and types (`nm`, `mn`, `ln`, `cl`, `ty`, `mode`, `n`, `v`, `id`, `refId`, `sc`, `u`, `p`); the top-level `meta` block, which the player never reads, may hold short text.
- **Header**: `fr` in (0, 120], `ip` and `op` within ±100 000 with `op > ip`, `w` and `h` in (0, 8192], `layers` a required list. Allowed keys besides: `v`, `nm`, `mn`, `ddd`, `assets`, `markers` (empty only), `meta`. Refused with their reason: `fonts`, `chars` (an empty `fonts: { list: [] }` and `chars: []` pass), `segments`, `slots`; any other key is refused as unknown.
- **Layers**: `ty` is 0 (precomp), 1 (solid), 2 (image), 3 (null) or 4 (shape); text (5), audio (6), camera (13) and footage (15) are refused. Every layer has `ks` (the transform), `ip`, `op` and `st`. A precomp layer's `refId` names a precomp asset, an image layer's an image asset; no precomp contains itself. `ln` and `cl` are short text without `<>"'`, a solid's `sc` is a `#rrggbb` colour. Masks, track mattes and layer effects are allowed; `hasMask` needs a non-empty `masksProperties`.
- **Shapes**: `gr`, `rc`, `el`, `sr`, `sh`, `fl`, `st`, `gf`, `gs`, `no`, `tr`, `tm`, `rd`, `rp`, `mm`, `pb`, `zz`, `op`, each with its own keys (strict). A repeater makes at most 100 copies, nested repeaters at most 1000 together; a star has at most 100 points, a zig-zag at most 100 ridges.
- **Assets**: a precomp (`id` and a `layers` list), or an embedded image: `e: 1`, `p` a `data:image/png`, `jpeg`, `gif` or `webp` base64 URI, `u` empty or absent. Footage and image sequences (`t`) are refused.
- **Keyframes** (strict): `t` within ±100 000, easing handles `i`/`o` as `{ x, y }` numbers or lists of numbers, `h`, `n`. A value keyframe has `s`/`e` as a number or a list of numbers and spatial tangents `to`/`ti`. A path keyframe (`sh` shapes, masks) has `s`/`e` as a list of paths `{ i, o, v, c }`, whose `i`, `o` and `v` are lists of points of the same length. Nothing passes through unmodelled: every object is a strict schema, and an unknown key fails.

## Determinism rules

- Animate from `useCurrentFrame()` and `useVideoConfig()`.
- Use `interpolate`, `spring`, `Easing`, and `random(seed)`.
- Read a component's `motion.props` through `motionPropsFor(shot, component)` from core: a mixed shot's layers share them.
- Never use `useFrame` as a clock, `Math.random`, `Date.now`, or time-based CSS animation.
- A GSAP animation is a paused timeline built once, set with `seek(frame / fps)` every frame; its tweens use `fromTo` and `lazy: false`. Never let GSAP's ticker play a tween.
- Make postprocessing and 3D rotation pure functions of the frame.
- Use the song as the only audio source, apart from a shot's sound cues; mute generated clips and footage.

## Adding a component

1. Create the component in `src/components/`.
2. Register its name in the `MotionLayer` switch in `ShotRenderer.tsx`.
3. Add the name to `MOTION_COMPONENTS` in `packages/core/src/timing.ts` so storyboard validation accepts it.
4. Set `motion.component` in `storyboard.yaml`.
5. Render a still at a representative frame and check 16:9, 9:16, and 1:1.
6. Run `npm run typecheck` and `npm test`.

## Shot sound cues

Any shot can carry one-shot sounds in `motion.props.chimes`: a list of `{src, at, gainDb, from?, duration?}`.

- `src`: a project audio file, for example `audio/lines/l06_ping.wav`. The CLI turns it into a public path.
- `at`: seconds from the shot start.
- `gainDb`: the cue's gain (default 0).
- `from`: seconds into the file to start at (default 0).
- `duration`: the longest the cue plays, in seconds.

Use them for a chime on every incoming message, or a slice of a typing take under a typed chat answer. `ShotChimes` (`src/components/ShotChimes.tsx`) plays each cue as a `<Sequence>` with an `<Audio>`, frame-exact, in the Studio and in unmuted renders. A cue is cut at its shot's end, or after `duration`.

`npm run cli -- render` renders muted segments. When it muxes the song (or episode track), it mixes the same cues over it (`soundCues` and `soundCueMix` in `packages/cli/src/render.ts`). The mix ends in a 4x-oversampled true-peak limiter 1 dB under `render.true_peak_dbtp` of `config/defaults.yaml`, so a cue on a loud passage never pushes the render over the target. A cue whose file is missing is left out. A music video's post-credits track (ADR 0063) is placed in the same pass from the song's end frame (`soundtrack`), the true-peak limiter covers the whole, and the composition plays it there too (`postCredits` in the props).

## Rendering

From the repository root:

```bash
npm run cli -- render projects/<slug> --format 16x9
npm run cli -- render projects/<slug> --format 9x16
npm run cli -- render projects/<slug> --format 1x1
npm run cli -- render projects/<slug> --still 130 --still-scale 0.5
```

The CLI resolves the project, bundles this package with the repository as `publicDir`, and calls `renderMedia` or `renderStill`. Projects with 3D components (`NeonTorus`, `VfxParticles`; `THREE_D_COMPONENTS` in core) use software GL and concurrency 1 automatically; a still uses the same GL as the full render.

## Fonts

The example brand uses local OFL fonts in `brand/example/fonts/`. `src/fonts.ts` loads them through `@remotion/fonts`; Remotion waits for the font files before rendering.
