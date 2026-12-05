# Remotion Renderer

The central renderer for coreslopper. It receives a serializable `VideoProps` object from the CLI and renders one `MusicVideo` composition per format.

## Composition

- `src/Root.tsx` registers `MusicVideo` and `Thumbnail`.
- `src/Thumbnail.tsx` composes a video thumbnail (1280x720, or 1080x1920 for a Short) from a still and the hook lines (`npm run cli -- thumbnail`); the layout math is in `src/lib/thumbnail.ts`.
- `src/MusicVideo.tsx` maps every resolved shot to a `<Sequence>` and renders the audio, vignette, and grain.
- `src/components/ShotRenderer.tsx` chooses motion backdrops, media layers, mixed layers, and text overlays.
- `src/motion/` is the Remotion side of the motion registry: `builtins.tsx` pairs the names of the built-in manifest with their components. A workspace's local motion kit (`local/motion/`, ADR 0065) is loaded by `render-registry.ts` through the aliases of `webpack-override.ts`; a kit whose manifest and component module do not name the same components stops the bundle. A render draws the motion layers and the shot overlays from this registry. A local component gets `props` (its `staticProps`, overridden by the shot's `motion.local`; a local overlay: by its entry's `props`) and `localData` (the project data files, by key); the files its `assets` name are public paths for `staticFile`. The manifest flags place it: `overlay` lets `motion.props.overlay` name it; `wrapsMedia` gives a motion layer of a mixed shot the media layers below it (draw order: `zIndex`, then list order) as `children`, `one` stacked as one child, `each` one child per medium, and they are not drawn a second time (a higher wrapper gets only what no lower one took); `drawsText` on a component or overlay of the shot leaves the text overlay out; `threeD` switches the render to software GL.
- `src/components/TextOverlay.tsx` animates lyric words and highlights.
- `src/components/Backdrops.tsx` contains the grid, particles, title card, lyric card, and glitch backdrop.
- `src/components/NeonTorus.tsx` is the `@remotion/three` 3D layer.
- `src/components/VfxParticles.tsx` is a 3D particle layer on `three.quarks` (presets `sparks`, `embers`, `smoke`, `dust`, `confetti`, `snow`). It is seeded from the shot id and simulated from the shot's first frame in steps of 1/fps (`Math.random` is replaced by a seeded generator while it steps, `src/lib/particles.ts`); a shot may last at most 30 s.
- `src/components/PostFx.tsx` is the postprocessing stack of every 3D layer (`@react-three/postprocessing`): `style.yaml` `motion.postfx`, or a shot's `motion.props.postfx`. Glitch and noise are own effects whose strength and seed are uniforms set from the frame, the shot id and the beat (`src/lib/postfx.ts`); the library's glitch and noise read the render clock. A local 3D component places `<PostFx {...usePostFx(shot, style, timing)} />` in its own canvas, as `NeonTorus` does.
- `src/components/LottieLayer.tsx` plays a Lottie file (`motion.props.src`, `assets/lottie/<name>.json`) through `@remotion/lottie`. The JSON loads under `delayRender`; the Lottie frame is `lottieFrameAt` of the shot's frame (`src/lib/lottie.ts`), held with `<Freeze>`, so a still equals the same frame of a full render. Props: `loop` (default `true`), `playbackRate` (default 1), `fit` (`contain`, default, or `cover`), `position` (`center`, `top`, `bottom` or `[x, y]` in 0..1), `scale` (default 1), `sync` (`free`, default, or `beat`: one cycle lasts one bar, four beats at the song's BPM), `tint` (a style role that recolours every solid fill and stroke). The file needs its provenance sidecar `assets/lottie/<name>.source.yaml`, and `validate` checks the file against the Lottie allow-list (below). The bundle resolves `lottie-web` to its light SVG player, which has no expression engine (`webpack-override.ts`).

- `src/components/Terminal.tsx` plays a range of a terminal recording (`terminal/<name>.yaml`, passed by the CLI as the `terminalRecordings` prop; the browser loads no file). `src/lib/terminal.ts` holds the pure part: the rows on screen at a time (retimed by `terminalPlayback`, wrapped by columns), the geometry per layout (`full`, `camera`, `inset`) and the camera. A frame no wider than it is tall gets 40 columns, the prompt `$` and a full window for a camera shot.
- `src/components/KineticLyrics.tsx` animates the shot's `text` with GSAP: `SplitText` splits it once into words (or characters with `split: chars`), a paused timeline starts each word on its sung start (the word timing of the matching line, `timedLyricWords` in `src/lib/timing.ts`), and every frame calls `seek(frame / fps)` (`src/lib/kinetic.ts`). GSAP's ticker never plays it. Presets: `rise`, `typewriter`, `scramble`, `wave`, `punch`; `scramble` draws its glyphs with `random` of the shot id, the unit and the frame. `typography` names a style key (default `body`, the lyric style). The text overlay is left out of a KineticLyrics shot.
- `src/prodkit/` is the prod kit: words that live inside the picture when the generated images carry none (see "The prod kit" below).
- `src/components/Grain.tsx` adds deterministic film grain.
- `src/hooks/useTiming.ts` exposes `useBeat`, `useDownbeat`, `useEnergy`, `useOnset`, `useSection`, and `useWordTiming`.
- `src/lib/timing.ts` contains pure beat, energy, onset, and lyric-line helpers.

## The prod kit

`src/prodkit/` puts text into the picture of a video whose generated images carry no text: a neon sign on empty tubes, a word on a drawn banner, lines typed onto a blank sheet, a stamp, an end card, and the running lyrics. Two looks, chosen per shot with `motion.props.world`: `real` (default; neon tubes and violet stencil lettering on stencil paper) and `skin` (flash lettering in ink on drawn banners, the accent red the only colour, every drawing redrawn on twos with a seeded jitter and a turbulence displacement that cycles four drawings, the line boil). Pure helpers are in `src/lib/prodkit.ts` and `src/lib/inkLyrics.ts`; core's `validateProdkit` (`packages/core/src/prodkit.ts`) checks every key below in `resolveStoryboard`.

**Shot overlays.** `motion.props.overlay` is a list of `{ component, props }` that `ShotRenderer` draws above the shot's picture, whatever its source, in list order and below the text overlay:

```yaml
- id: shot-012
  source: ai-clip
  motion:
    props:
      world: skin
      onTwos: true
      overlay:
        - component: BannerText
          props:
            sequence: [{ text: MOM, until: 0.9 }, { text: NaN, from: 0.9, color: accent }]
            boxes: [{ t: 0, x: 0.42, y: 0.38, w: 0.16, h: 0.07 }, { t: 2.5, x: 0.45, y: 0.36, w: 0.16, h: 0.07 }]
            formats: { '9x16': { box: { x: 0.4, y: 0.37, w: 0.2, h: 0.08 } } }
```

- Placement: `box: {x, y, w, h}`, or a hand-measured track `boxes: [{t, x, y, w, h}]` (`t` seconds into the shot, linear in between), as fractions of the 16:9 source frame. In 9:16, 1:1 and 4:5 a box follows the media's cover crop around the shot's focus point. Set one of `box` and `boxes`.
- `formats: {'9x16': {...}, '1x1': {...}}` replaces props (`box`/`boxes`, `size`, ...) in that format only, where the crop would cut an element off; the master keeps the plain props. A format's `box` replaces `boxes` and the other way round.
- Moments (`from`, `until`, `at`, `secondLineAt`, `fill.from`/`fill.to`): seconds into the shot, `start`, `end`, or a timing anchor (`{ type: word, line: l7, index: 4, edge: end }`); `validate` refuses one that does not resolve.
- Colours (`color`) name a style role or palette key.

| Component | Props |
|---|---|
| `NeonSign` | `lines` (one or two), `flickerOn` (the tubes strike on), `secondLineAt` (the second line lights later), `noRefundsOut: {at, flicker}` (the part of the first line after its dash flickers and goes dark) |
| `BannerText` | `text` (from `from`), or `sequence: [{text, from, until, color}]` (the old word is struck through, the new one inks in), or a progress bar `fill: {from, to, draw}` whose label's `NN %` counts up (`draw: false` when the clip draws the bar itself); `inkIn: {seconds}`, `font: mono`, `color` |
| `ConflictMarkers` | `markers` (default the three merge-conflict markers), `from` |
| `DashedNumber` | `text` drawn as a dashed outline, `from` |
| `SpeechBubble` | `text`, `from`, `tip: {x, y}` (where the tail points, 16:9 source fractions) |
| `TicketType` | `lines` (lyric line ids, typed word by word on their sung times), `previous` (ids shown already typed), `header`, `size` (font, share of the box height), `pin: top\|bottom`, `color` (light lettering where the sheet lies in shadow) |
| `InkStamp` | `text`, `color`, `at`, `slam` (default true) |
| `EndCard` | `lines`, `disclosure`, `from`, `compact` (default true) |

Overlays of a `skin` shot boil on twos; overlays of a `real` shot run at the full frame rate.

**On twos.** `motion.props.onTwos: true` holds every source frame of the shot's media, and its slow zoom, for `frameHold` frames (default 2, at most 12): `MediaLayer` wraps the clip in `<Freeze>` at the held frame. Use it for hand-drawn worlds.

**InkLyrics.** When the project has `ink-lyrics.yaml`, `render` passes it as `inkLyrics` and `MusicVideo` draws one lyric line at a time in the lower third over the whole video: letters needled in on the word times, a small ink blot after the last word, a violet stencil strip in `real` and flash lettering on a drawn banner in `skin` (the look of the shot the line starts in). Parenthesized backing words are never shown. `validate` and the hook check the file:

```yaml
version: 1
keyWords: [deploy, rollback, not a number]   # in the accent red; a key word also matches as a prefix
replace: { Komfi: Comfy }                    # spelling fixes of the shown text
hide: [l41]                                  # lines never shown
raise: { shot-014: 0.18 }                    # lift the line in a shot (fraction of the frame height)
shift: { shot-051: 0.12 }                    # move it sideways in a shot, 16:9 only (fraction of the width)
lead: 0.06                                   # seconds before the first word (default)
hold: 0.5                                    # seconds after the last word (default)
```

Gags come from each shot's `motion.props.lyrics: { lines, gags: [{ line, gag, at, word, words, to, frames }] }`: `beetle-eats-word` (a drawn beetle eats `word` from `at`), `nan-glitch` (`words` glitch to `to` for `frames` frames from `at`, then `to` stays), `double-then-snap` (two offset copies snap into one at `at`), `swallow-on-banner` (a drawn swallow sits on the banner and flies off on the dashed word), `dashed-word` (`word` drawn as a dashed outline), `lines-stack-up` (the shot's earlier `lines` drop on top like blocks at `at`), `eraser-half-erase` (half the line is rubbed out at `at` and snaps back), `ticket-type` (the line is left out; a `TicketType` types it), `stays-and-becomes-banner` (the line stays until the next shot with this gag starts, where a `BannerText` takes it over).

The kit reads optional palette keys of the style bible and falls back to roles: `studio_black`, `studio_surface`, `neon_magenta`, `neon_cyan`, `neon_warm_red`, `stencil_violet`, `stencil_paper`, `ink_black`, `pencil_grey`, `skin_light`, `vaseline_gloss`, `beetle_red` (the red, else `accent`), `paper_white`; and the typography keys `lyric` and `sign` (else `display`), `mono`, `body`.

## The Lottie allow-list

Lottie files come from LottieFiles, where anyone can upload, so `validate` accepts only what the light player needs to play shape, solid, null, precomp and embedded-image layers, and refuses everything else (`packages/core/src/lottie-file.ts`). A refusal names the shot, the file, and the path of the field in the file.

- **Values** (`scanLottieTree`, an explicit stack, no recursion): at most 64 levels deep, 2 000 000 values and 32 MB. Every number is finite and within ±10⁷. A string `x` anywhere is an After Effects expression and is refused. Text is allowed only under the keys that carry names, ids and types (`nm`, `mn`, `ln`, `cl`, `ty`, `mode`, `n`, `v`, `id`, `refId`, `sc`, `u`, `p`); the top-level `meta` block, which the player never reads, may hold short text.
- **Header**: `fr` in (0, 120], `ip` and `op` within ±100 000 with `op > ip`, `w` and `h` in (0, 8192], `layers` a required list. Allowed keys besides: `v`, `nm`, `mn`, `ddd`, `assets`, `markers` (empty only), `meta`. Refused with their reason: `fonts`, `chars` (an empty `fonts: { list: [] }` and `chars: []` pass), `segments`, `slots`; any other key is refused as unknown.
- **Layers**: `ty` is 0 (precomp), 1 (solid), 2 (image), 3 (null) or 4 (shape); text (5), audio (6), camera (13) and footage (15) are refused. Every layer has `ks` (the transform), `ip`, `op` and `st`. A precomp layer's `refId` names a precomp asset, an image layer's an image asset; no precomp contains itself. `ln` and `cl` are short text without `<>"'`, a solid's `sc` is a `#rrggbb` colour. Masks, track mattes and layer effects are allowed; `hasMask` needs a non-empty `masksProperties`.
- **Shapes**: `gr`, `rc`, `el`, `sr`, `sh`, `fl`, `st`, `gf`, `gs`, `no`, `tr`, `tm`, `rd`, `rp`, `mm`, `pb`, `zz`, `op`, each with its own keys (strict). A repeater makes at most 100 copies, nested repeaters at most 1000 together; a star has at most 100 points, a zig-zag at most 100 ridges.
- **Assets**: a precomp (`id` and a `layers` list), or an embedded image: `e: 1`, `p` a `data:image/png`, `jpeg`, `gif` or `webp` base64 URI, `u` empty or absent. Footage and image sequences (`t`) are refused.
- **Keyframes** (strict): `t` within ±100 000, easing handles `i`/`o` as `{ x, y }` numbers or lists of numbers, `h`, `n`. A value keyframe has `s`/`e` as a number or a list of numbers and spatial tangents `to`/`ti`. A path keyframe (`sh` shapes, masks) has `s`/`e` as a list of paths `{ i, o, v, c }`, whose `i`, `o` and `v` are lists of points of the same length. Nothing passes through unmodelled: every object is a strict schema, and an unknown key fails.

## Local motion kits

A workspace adds its own components in `local/motion/` instead of the files above: a manifest, a component module, and their props in a shot's `motion.local`. [docs/motion-kits.md](../../docs/motion-kits.md) is the reference: every manifest option, data files and asset props, what refuses a kit, and how to move one.

## Determinism rules

- Animate from `useCurrentFrame()` and `useVideoConfig()`.
- Use `interpolate`, `spring`, `Easing`, and `random(seed)`.
- Read a component's `motion.props` through `motionPropsFor(shot, component)` from core: a mixed shot's layers share them.
- Never use `useFrame` as a clock, `Math.random`, `Date.now`, or time-based CSS animation.
- A GSAP animation is a paused timeline built once, set with `seek(frame / fps)` every frame; its tweens use `fromTo` and `lazy: false`. Never let GSAP's ticker play a tween.
- Make postprocessing and 3D rotation pure functions of the frame.
- Use the song as the only audio source, apart from a shot's sound cues; mute generated clips and footage.

## Adding a component

These steps add a built-in component, which every workspace gets; a workspace's own goes into its [local motion kit](../../docs/motion-kits.md).

1. Create the component in `src/components/`.
2. Add one entry to the built-in manifest, `BUILTIN_MOTION` in `packages/core/src/motion-registry.ts`: the name, its flags (`threeD`, `drawsText`) and, when it reads `motion.props`, `props`, the schema that names the keys it owns. Storyboard validation accepts the name from this entry. A check of the values is its own code in core.
3. Add the component under the same name in `src/motion/builtins.tsx`. It gets `MotionComponentProps` (`src/motion/registry.ts`); a component that takes other props gets a thin adapter there. `npm run typecheck` and `npm test` fail when the two sides name different components.
4. Set `motion.component` in `storyboard.yaml`.
5. Render a still at a representative frame and check 16:9, 9:16, and 1:1.
6. Run `npm run typecheck` and `npm test`.

An overlay component of the prod kit takes the same two entries, with `overlay: true` and its strict props built with `overlayProps`; `validateProdkit` checks `motion.props.overlay` against that schema.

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

The CLI resolves the project, bundles this package with the repository as `publicDir`, and calls `renderMedia` or `renderStill`. Projects with 3D components (`NeonTorus`, `VfxParticles`, or a local component marked `threeD`) use software GL and concurrency 1 automatically; a still uses the same GL as the full render.

## Fonts

The example brand uses local OFL fonts in `brand/example/fonts/`. `src/fonts.ts` loads them through `@remotion/fonts`; Remotion waits for the font files before rendering.
