---
id: ST-090
title: Lottie animations and GSAP kinetic lyrics as motion components
type: task
ui: false
priority: should
size: null
risk: null
depends_on: [ST-089]
labels: [feature:motion-toolkit]
feature: motion-toolkit
status: in-progress
sources: [https://www.remotion.dev/docs/lottie, https://github.com/airbnb/lottie-web, https://gsap.com/standard-license]
---

## Task
Feature `motion-toolkit`, decided by the user on 2026-11-29. Two new 2D motion components: `LottieLayer` plays a
Lottie animation frame-exactly through `@remotion/lottie` (lottie-web, MIT). `KineticLyrics` animates the sung
words with GSAP (free under GreenSock's standard "no charge" licence, recorded in `docs/THIRD_PARTY.md`), using
SplitText.

**LottieLayer** (motion shot or mixed layer), `motion.props`:
- `src`: a project file under `assets/lottie/<name>.json`.
- `loop` (default `true`), `playbackRate` (default 1), `fit` (`contain | cover`), `position` (`center | top |
  bottom | <x,y in 0..1>`), `scale` (default 1).
- `sync`: `free | beat`. `beat` stretches one animation cycle to one bar at the song's tempo.
- `tint`: a style role that recolours single-colour animations.
- The animation is loaded with `delayRender` and is a function of the frame (Remotion's `Lottie` component).
- Every Lottie file needs a provenance sidecar `<name>.source.yaml` in the format of ST-089 (source, URL, creator,
  licence, `credit` when the licence asks for it). Validation refuses a `LottieLayer` whose file has no sidecar,
  and the release credits pick up its `credit` as they do for Openverse images.

**KineticLyrics** (motion shot or mixed layer), `motion.props`:
- `preset`: `rise | typewriter | scramble | wave | punch`.
- `split`: `words | chars` (default `words`).
- `typography`: a style key, default the lyric style.
- `position` as above.
- The text is the shot's lyric line. Each word starts its animation at its sung time from the word timing
  (`useWordTiming`), so the text lands on the vocal.
- Determinism: the GSAP timeline is built once and paused, and each frame sets it with `seek(frame / fps)`.
  GSAP's ticker never drives it; there is no `gsap.to` without a paused timeline. Scramble characters come from
  `random(seed)` of the shot id.
- A shot without lyric text is refused at validation with the shot id.

Register both in `MotionLayer` and `MOTION_COMPONENTS`; `MotionLayer` passes `motion.props` through (shared with
ST-088, whichever lands first builds it).

**How the agents use it.**
- `remotion-motion` lists both with their props. Use `KineticLyrics` for hook lines and choruses and the existing
  `TextOverlay` for running lyrics. Use `LottieLayer` for stickers, icons, emoji reactions and lower thirds,
  especially in memes and episodes.
- Lottie files come from LottieFiles under its free licence, or from the user. The agent downloads one, writes the
  sidecar, then uses it, and checks the licence page first.
- `storyboard` and `new-meme` mention both as options for a motion shot. The craft rules of ST-087 apply to the
  choice of easing and timing.

## Acceptance Criteria
- [ ] A `LottieLayer` shot renders the same frame identically in a still and a full render. With `sync: beat`, one
      cycle lasts one bar at the song's tempo.
- [ ] A `LottieLayer` whose `src` has no sidecar fails validation and names the file. A sidecar's `credit`
      appears in the release credits when the shot is in the storyboard.
- [ ] `KineticLyrics` with `preset: rise`: each word's first visible frame is its sung start frame (± 1 frame). A
      KineticLyrics shot without lyric text fails validation with its id.
- [ ] Two renders of a `scramble` frame are pixel-identical.
- [ ] `remotion-motion`, `storyboard` and `new-meme` document the use (load `writing-for-agents` first).
      `packages/remotion/README.md` and `docs/THIRD_PARTY.md` (lottie-web, `@remotion/lottie`, GSAP with its licence
      terms) are updated. `npm test`, `npm run typecheck` and `npm run schema` are green.

## Out of Scope
- MorphSVG and the other GSAP plugins (later, when a component needs them)
- dotLottie (`.lottie`) files; JSON Lottie only
- A Lottie search; the agent picks files on LottieFiles by hand

## Open Questions
- none
