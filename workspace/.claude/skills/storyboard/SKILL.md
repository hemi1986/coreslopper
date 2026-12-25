---
name: storyboard
description: Use when turning a treatment and timing into a validated shot list, checking full-song coverage, writing storyboard.md, or generating a contact sheet.
license: MIT
---

# Storyboard

## When to use

- `timing.json` (or effective timing) and a treatment exist.
- The user wants to add, remove, reorder, or re-time shots.
- Validation reports a gap, overlap, missing reference, or source-rule violation.

## Inputs

- `treatment.md`, `timing.json`, `timing.overrides.json`; its part `## Set worlds` (an episode: the series bible's) lists the sets that take world shots
- `style.yaml`, `characters.yaml`, `sets.yaml` (plates, props) when present
- The terminal recordings in `terminal/` when present
- The user references in `references.yaml` of kind `storyboard` and `footage`: shots the user drew or filmed keep their framing and timing unless the treatment changed them.
- `docs/glossary.md`
- The storyboard schema in `packages/core/src/schema.ts`

## Process

1. Read the treatment, effective timing, style bible, and character bible.
2. Use the `grilling` skill to sharpen the shot list before writing it: what each shot must accomplish, which lyric or beat it lands on, why its source is motion, AI clip, footage, mixed, or world (see **World shots**), and – for AI clips – where a camera shot carries the moment (the theme, the song's or script's peaks, the genre) and where a blockout is needed because a prompt cannot place the shot reliably (several characters moving against each other, exact blocking, a camera path the shot library lacks or that follows the figures, action H3 would read freely). Pick a camera shot from the Shot Library's `shots/INDEX.md` by what a viewer sees. A camera shot is a highlight, not every shot's default; mind what the library's shots need (opening framing, subjects, a place with foreground or a horizon); only an AI clip without lip-sync takes one (see **Camera shots**). A blockout is likewise a highlight, never every shot's default, and only an AI clip without lip-sync and without a camera shot takes one (see **Blockouts**). On a MiniMax H3 Max model, also ask where a clip has to pass through a picture at a moment the timing names (guide frames) and where a take runs longer than one clip (chained shots; see **Guide frames and chained shots**).
3. Write `storyboard.yaml`:
   - Shots ordered by start time, IDs `shot-001`, `shot-002`, …
   - Symbolic anchors (`section`, `line`, `word`, `beat`, `downbeat`, or `time` only as an escape hatch).
   - Source-specific fields: `motion.component`, `prompts.keyframe`/`prompts.video`, `asset`, or `layers` for mixed shots.
   - `prompts.video` of a clip that starts on its keyframe is written as an image-to-video prompt, about 80–120 words: a style sentence, the first-frame anchor (each subject's appearance, clothing and position, the composition, the scene's anchors, then "…, preserving her appearance, clothing, the composition and the background from <Picture 1>."), the action's onset, its development and its result (`.claude/skills/ai-clips/h3.md`, **Image-to-video (I2VA)**). An action-only prompt lets faces drift.
   - Descriptions and prompts are rich in detail and free of decorative effects (**Detail, not effects**, below).
   - Particles with a cause in the story (confetti at a parade, embers over a fire) or falling snow may take `motion.component: VfxParticles`, alone or as a mixed layer over a clip (a layer's props go into the shot's `motion.props`); at most 30 s per shot. An energy peak alone is no cause. Its props and the `postfx` override are in the `remotion-motion` skill (3D effects).
   - A recorded terminal session takes `motion.component: Terminal` (**Terminal shots**, below).
   - A hook line or chorus may take `motion.component: KineticLyrics` (its words land on the vocal; the shot's `text` is the line). A sticker, icon, emoji reaction or lower third is a `LottieLayer`, alone or as a mixed layer; its file needs a provenance sidecar first. Props, presets and getting a file: `remotion-motion` (Lottie animations and kinetic lyrics).
   - The motion registry is the list of known components: the built-in manifest (`packages/core/src/motion-registry.ts`) and, when the file exists, the local motion kit's `local/motion/manifest.ts`; read it before naming a component. A local component takes its props from `motion.local`, which every local component of the shot reads; `motion.props` keeps the built-in props and the shot's own keys (`overlay`, `world`, …).
   - A local overlay is an entry `{component, props}` of the `motion.props.overlay` list and reads that entry's `props`, not `motion.local`.
   - A local entry's flags change what the shot draws: `wrapsMedia` makes a motion layer of a mixed shot take the media layers below it (`zIndex`) as its children, and `drawsText` shows the shot's `text` itself, so the text overlay is left out. Every option: `docs/motion-kits.md`.
   - Lip-sync shots: `source: ai-clip` plus `lipSync: { character: <id> }`. Anchor start/end tightly to the sung line (word timestamps), keep each ≤ 30 s, and write `prompts.keyframe` for a frontal face shot.
   - Hard shots: mark an AI clip `hard: true` with a short `hard_reason` when it has fast motion, three or more people in frame, faces that come out small (a medium-wide or wide shot with people, a whole family in one frame), a crowd or an ensemble, or guide frames or chaining; mark a lip-sync shot hard when the face is small, the framing wide or medium-wide, several people are in it or the camera moves. Its clips then run on the project's hard model (`model_choice.video_hard`, `lipsync_hard`). When in doubt, mark it hard: the user ranks quality above speed.
   - Camera shots: an AI clip whose moment a camera move carries names `cameraShot: <slug>` of the Shot Library; a shorter shot gets `clipIn` once its clip is watched (**Camera shots**, below).
   - Blockouts: an AI clip whose action, exact blocking or camera path a prompt cannot place reliably gets `blockout: true` and no `cameraShot`; `ai-clips` writes `assets/blockouts/<shot>.json` (`blockout.md`).
   - Guide frames: an AI clip on a MiniMax H3 Max model that has to pass through a picture at a moment the timing names gets `guideFrames`, at most three, each `{ at: <anchor>, prompt: <keyframe prompt> }` (**Guide frames and chained shots**, below).
   - End keyframes: an AI clip whose movement has a fixed target (sit down, turn to the lens, draw a weapon, push into a close-up) gets `prompts.endKeyframe`, the frame it lands on, written as an edit of the keyframe: what differs from it, with framing, set and light kept ("Keep the set and the light of image 1; Mara now sits on the bench, facing the lens."). Its clip runs first-and-last-frame. Not beside lip-sync, a camera shot, a blockout, guide frames or chaining. Name one change only, and keep everything else of image 1 the same: whatever differs between the two frames, the clip morphs on the way (a tablecloth, a curtain, a building).
   - Chained shots: a take longer than one clip is split into shots, and a shot that continues the movement of the clip before it starts on that clip's last frame; the later shot names `chaining: { enabled: true, from: <the shot before> }` (**Guide frames and chained shots**, below).
   - World shots: `source: world` with its one set in `refs.sets`, only in a set listed for world shots (**World shots**, below).
   - Text, highlights, transition, style refs, and character refs when relevant.
   - Every component a motion shot, motion layer, or overlay names that the registry does not hold gets an entry in the top-level `components` list: `{ name, purpose, craft? }`, the PascalCase name the shots use, its purpose in one sentence (the art director judges it by that), and the craft style it is built in. The assets stage builds each entry as its own asset package (`assets-plan`); until then `validate` warns that the component is not built yet. A component the list leaves out gets no package, so nothing builds it.
   - A motion shot of a production whose `style.yaml` sets `motion.craft` names a component already built in that craft, or plans a new one with that `craft` in its `components` entry.
   - `model_choice` on a shot only when the user asks for another model for that shot in a shot round (a contact-sheet note's `change`, or the user's words): the same shape as in `project.yaml`, e.g. `model_choice: { video: { provider: fal, model: kling-4 } }`: a group (`image`, `video`, `lipsync`) or a single operation (`first_last_frame`, `image_edit`, …) with a catalog model id of `config/models.yaml` at that provider. The shot's operations then run on it; `npm run cli -- models projects/<slug> --shot <id>` shows the result.
   - `focus: { x, y }` (0–1) when the essential subject sits off-centre, such as a mirror reflection or a face at the edge, so that 9:16 and 1:1 crops keep it in view. It applies only to formats narrower than 16:9.
   - A project that cuts Shorts marks its Short openers (**Short openers**, below).
   - AI shots follow the composition rules below and name their continuity references (next section).
4. Run `npm run cli -- validate projects/<slug>`. Fix schema errors, unresolved anchors, gaps, overlaps, missing references, and source-rule violations.
5. Run `npm run cli -- contact-sheet projects/<slug>`.
6. Write `storyboard.md` with a human-readable table, the "Short openers" table, the "Camera shots" table (below, when any shot names a camera shot), the "Blockouts" table (when any shot plans a blockout), the "Guide frames" table (when any shot names guide frames) and the coverage notes. Keep it derived from the YAML; do not invent shots there.
7. Ask the art-director or a storyboard critic to review the visual flow. Make at most three automatic revisions, then stop and record the remaining concerns in the review report.
8. Update the state with `npm run cli -- stage-done <project> storyboard --outputs storyboard.yaml,storyboard.md,review/contact-sheet.svg`.

## Episodes

For a project with `kind: episode` the storyboard covers the episode track instead of a song. What changes:

- Inputs: `script.yaml` replaces the treatment and lyrics. Style, characters, and sets come from the series canon in `projects/<series>/`; the project has no copies. You never change existing canon entries from an episode; you may only append plates, props, and character states (see "Continuity references").
- Each scene is one section. Anchor shots to `section` and `line` edges; an episode has no beats, so `beat` and `downbeat` anchors fail.
- A shot in a set names it in `refs.sets`. It must be the set of the shot's scene, and so must its plate; a cutaway to another place is its own scene in the script.
- Show chat lines with `motion.component: ChatWindow` and `motion.props.lines: [<chat line ids>]`, chat lines of the shot's own scene. The window types each message at the script's typing speed.
- Prompts name the set's prompt anchor from `sets.yaml`, so keyframes of one set match across episodes.
- Keep text overlays out of the lower fifth of a 9:16 frame: burned-in subtitles sit there.
- Copy lyric `text` from `lyrics.txt` as written, parentheses included. The renderer drops Suno parentheses on screen (`My Machine (my machine)` shows as `My Machine my machine`); leave out a backing vocal you do not want on screen.
- A lip-sync shot (`lipSync: { character: <id> }`) is driven by that character's speaker stem. Only characters with the display rule `full` or `screen-only` can have one. `validate` rejects a shot longer than `maxDuration` of `video.lipsync` for the selected provider or than `limits.lipsync_seconds_max` of the series; anchor it to the line's `start` and `end`.

## A music video's post-credits scene

A music video with `script.yaml` ends with a post-credits scene after the song (ADR 0063). Once `post-credits-track` built its track, the effective timing holds the song's sections and lines and then the scene's: each scene of `script.yaml` is one section, its script lines are lines, all starting at or after the song's end.

- Inputs: `script.yaml` and the treatment's **Post-credits scene** section, next to the treatment.
- The storyboard covers both: the last shots run from the song's end to the scene's end, or `validate` refuses it.
- Anchor the scene's shots to its `section` and `line` edges; the scene has no beats.
- A shot in a scene's set names it in `refs.sets`, as for an episode.
- Lip-sync is allowed for a speaker of the scene: `lipSync: { character: <id>, source: audio/stems/post-credits/<id>.wav }`, anchored to the line's `start` and `end`. The speaker's stem starts at 0 where the song ends (`ai-clips`).

## Memes

A project with `kind: meme` covers its episode track like an episode, but is one 9:16 clip of at most 30 seconds.

- A shot may land on the hit of a library sound: give a `line` anchor the edge `cue` (`edge: cue`) on a sound line – an `sfx` line with `sound: <id>`. It resolves to the line's start plus the library entry's cue, and an offset in seconds still applies.
- `edge: cue` on any other line, on a library sound without a cue, or on a sound the library no longer holds (its cue is gone with the entry) fails validation.
- The cue comes from the library entry, even when the line's take is an import: the anchor means "where the library sound's hit is", not where the imported audio peaks.

## Terminal shots

A project with a terminal recording (`terminal/<name>.yaml`) shows that session with `motion.component: Terminal`: use it where the point is what was typed and what came back. Props, layouts, and the recording's format: `remotion-motion`, "Terminal recordings".

- **A range per spoken line:** each line that talks about the session gets its own shot with the `entries` it speaks of, instead of one long shot over many lines. Earlier entries stay on screen as scrollback, so a later shot goes on where the last one stopped.
- **Cut back to the speaker** between terminal shots.
- **Layout:** `full` is the default, in every format. In a 16:9 master, make a terminal shot `camera` now and then, for variety between terminal shots. `inset` is for short passages only, over the speaker's footage or clip in a mixed shot.
- **Overrun:** `validate` warns `Terminal shot "<id>" plays <n> s past its end; the shot cuts it off.` Shorten the range, raise `cps`, lower `maxPause`, or end the shot later.

## Continuity references

A keyframe re-imagines everything its references do not pin down. Pin down what must stay the same (ADR 0025):

- **Plate:** an AI shot in a recurring framing names it as `refs.plate: <set>/<plate>`; its keyframe will be an edit of that empty frame. Shots that cut between each other in the same framing name the same plate.
- **Props:** `refs.props` lists every recurring object visible in the shot, by its prop id in `sets.yaml`.
- **States:** `refs.states: { <character>: <state> }` names how each character looks from the moment the story changed them, in every shot after that moment, not only the first. Write down where attachments lead in the shot's prompt as well ("the red cable runs from his open hatch to the Walkman on the shelf").
- Missing plates, props, or states: add them first. A music video adds them to its own `sets.yaml` and `characters.yaml`; an episode may **append** them to the canon, never change an existing entry. Generate and review them as the `style-bible` and `character-bible` skills describe before the assets stage uses them.
- Placement: say where a character stands relative to the plate's furniture ("on the floor in front of the shelf", not "at the shelf"), so nobody lands inside it.

## Detail, not effects

A rule for every description and every prompt of the production: keyframe, end keyframe, guide frame, video, and world direction. The other skills point here.

- **Detail is the place itself:** set dressing, materials and their wear, practical lights, depth from foreground to background, and a precise description of the look. Write it richly, above all in the keyframe prompt; the video prompt anchors it and adds the action.
- **Impact comes from light, camera, composition, and one clear action.** A drop is a camera move that lands, a cut to a stronger frame, a head that turns, a change of light the shot is about. A quiet shot may stay quiet.
- **Light is constant unless its change is the shot's story point.** Say so in the video prompt: "the lamps burn steadily, the light stays the same from the first to the last frame". Where the change is the point, the `description` says it, and the prompt names the one source, what it does and what stays as it is ("the three lamps above the gate come on; the robots' heads stay dull, unlit metal"). In an AI clip, light that strikes on, pulses or runs over a surface spreads: heads light up like bulbs and eyes start to glow.
- **An effect needs a cause in the story.** Splashes, spray, bursts of steam or smoke, dust clouds, sparks, debris, leaking fluids and shockwaves are **decorative effects** unless the shot's `description` names what causes them and why the story needs them ("she cuts the chain to free him; the grinder throws sparks"). A beat, a drop or "something has to happen here" is no cause: decorative effects look cheap, so leave them out. Ongoing weather (rain, falling snow) and still haze are set dressing and allowed.
- **Crowds and machines stand still or make one precise shared movement** ("all heads turn to the gate"). They never jitter, pulse or bounce to the beat.

| Decorative | Instead |
|---|---|
| "On the drop, water bursts from the pipes, sparks rain down and the crowd bounces." | "Riveted pipes run above stained concrete, enamel signs flake, a caged lamp burns steadily every few metres into the dark. On the drop the camera comes to rest low in front of the crowd; all heads turn to the gate, the light unchanged." |

## Composition rules for AI shots

Image and video models reliably break hands, limbs, and touching bodies. Prompting against a defect rarely fixes it; compose so it cannot occur.

- **Hands:** no hand-on-hand contact, interlaced fingers, or hands manipulating small objects (controllers, cups, phones) in close-up. Keep hands out of frame, resting, or at a distance; cut to the face instead.
- **Groups:** no seated groups or people overlapping in depth (table scenes, over-the-shoulder shots across several people). Use single-person shots, or a frontal shot with clear gaps between people.
- **Full body in motion:** walking or spinning wide shots risk extra limbs. Prefer medium framing, or hide the lower legs behind foreground objects.
- **Prompt form:** when the project's image model is Ideogram 4.6 (`npm run cli -- models`), write `prompts.keyframe` by `.claude/skills/ai-clips/ideogram.md`.
- **Location:** every `prompts.keyframe` names the scene's location explicitly (for example "on the gravel path between headstones in the cemetery"). Close-ups otherwise drift into a generic default background such as a city street.
- **Lip-sync keyframes:** frontal face, modest clothing (high neckline, covered shoulders), neutral wording. Lip-sync models reject revealing outfits and words such as "sexy", "intimate", or "seductive".

## Camera shots

An AI clip whose moment a camera move carries names a **Camera Shot** (ADR 0072, 0076) in `cameraShot: <slug>`: read `.claude/skills/h3-camera-shots/shots/INDEX.md` and pick by what a viewer sees, then read the shot's recipe.

- **A highlight, not the default:** choose a camera shot where the move carries the moment – the theme, a peak of the song or script, the genre. Most AI clips keep their ordinary `camera` direction.
- **AI clips only:** only an AI clip that is no lip-sync shot takes `cameraShot`, and a camera shot of two or three subjects needs that many characters in `refs.characters` (`validate` refuses the rest).
- **Mind the library's needs:** check the recipe's opening framing, its subjects, and whether it needs a place with foreground or a horizon; stock framing or a missing foreground turns the move into another shot.
- **From the keyframe:** the clip starts on the shot's keyframe and runs on the shot's video model like every other clip (ADR 0076), so write the keyframe at the recipe's opening framing. Only when the move must not be held back by a keyframe, set `cameraRoute: reference`: the clip is then reference-to-video without a keyframe on MiniMax H3 Max, on the settings of the shot's pick (ADR 0072, ADR 0077).
- **Shorter than the clip:** the library's clip is 124 frames (5.17 s) or 192 frames (8 s); a storyboard shot is often shorter. After `ai-clips` watches the clip, set the shot's `clipIn` to the second where its best window starts.
- **In `storyboard.md`,** list each camera shot with its reason in a "Camera shots" table:

| Shot | Camera shot | Why it carries the moment |
|---|---|---|

## Blockouts

A shot a prompt cannot place reliably plans a **Blockout** (`blockout: true`, ADR 0073): grey mannequins, simple props
and a camera path that `blockout <project> <shot>` renders into a preview and a control video, and that steers the
clip through MiniMax H3's Fun ControlNet (`ai-clips`, `blockout.md`). It gives place and motion only, so the shot's description and
prompts carry the full look, and `refs` name every figure and prop in it.

- **Plan one where a prompt cannot place the shot reliably:** several characters moving against each other, exact
  blocking, a camera path the Shot Library lacks or that follows the figures, action H3 would read freely. A blockout
  is a highlight, never every shot's default; most AI clips keep their ordinary `camera` direction and prompts.
- **AI clips only, one plan per shot:** only an AI clip that is no lip-sync shot and names no camera shot takes
  `blockout: true`; `validate` refuses the rest. The shot keeps its keyframe prompt for the contact sheet; its clip is
  generated without a keyframe.
- **In `storyboard.md`,** list each blockout with its reason in a "Blockouts" table:

| Shot | Why a prompt cannot place it |
|---|---|

## Guide frames and chained shots

Both are made for a MiniMax H3 Max model as the shot's video model (`npm run cli -- models projects/<slug> --shot <id>` names
`minimax-h3-max`, `-fast` or `-draft`). On any other model, guide frames are refused, and a chained shot starts from
its predecessor's last frame as a fresh clip: chain there only to continue a movement, not to split a long take.

**Guide frames** (ST-234) are pictures the shot's clip passes through at a moment inside the shot: a pose on a
downbeat, an object revealed on a word, a turn on the line's last syllable. The clip starts on the keyframe and
reaches each guide frame at its anchor.

- **A highlight, not the default:** give guide frames where the timing names a moment the picture must hit; most
  AI clips have none.
- **At most three,** each an anchor (`downbeat`, `word`, `line`, `beat`, like the shot's `start`) and a keyframe
  prompt. Each lies at least 0.5 s after the shot's start and after the guide frame before it, and no later than the
  shot's end (`validate`).
- **The prompt says what differs** from the shot's keyframe – the pose, the gesture, the revealed object – and keeps
  the keyframe's framing, set and light: the guide frame is an edit of the keyframe.
- **Only on a plain AI clip:** never on a lip-sync shot, a camera shot, a blockout shot or a chained shot (`validate`
  refuses them).

```yaml
- id: shot-012
  source: ai-clip
  start: { type: line, id: chorus_1_l1, edge: start }
  end: { type: line, id: chorus_1_l2, edge: start }
  prompts:
    keyframe: "Medium shot, the robot stands at the workbench in the workshop, arms at its sides, facing the lens."
    video: "The robot slowly raises its right arm and points at the lens."
  guideFrames:
    - at: { type: downbeat, index: 33 }
      prompt: "The same shot; the robot's right arm is raised and points straight at the lens."
```

**Chained shots** carry one take across several clips. A take longer than one clip (a clip is at most 10 s, and a
chained clip on a Max model at most about 9 s) becomes several shots; each later one names
`chaining: { enabled: true, from: <the shot before> }` and has no keyframe. On a Max model the chained clip continues
its predecessor's motion and sound (Extend), so the cut between them is a cut of zero duration: `transition: cut`, the
same set, characters and light, no change of framing at the cut.

- Prefer chaining over a new keyframe whenever a clip continues the movement of the clip before it in the same
  framing, also when both are short: a second keyframe restarts the movement.
- Keep each chained shot's clip under 9 s; a longer one starts from the predecessor's last frame instead and shows a
  visible seam.
- The predecessor needs a clip with sound, which every H3 model makes.
- A chained shot names no guide frames.

In `storyboard.md`, list each guide frame with its reason in a "Guide frames" table:

| Shot | Guide frame | At | Why the clip must hit it |
|---|---|---|---|

## World shots

A **World Shot** (`source: world`, ADR 0075) plays a clip Meridian renders from its set's set world; the `world-shots` skill writes its world direction from the shot's description and renders it in the assets stage.

- **Only in a listed set:** plan world shots only in a set that the part `## Set worlds` of the treatment (an episode: the series bible) lists with the use `world shots` or `both`. Without that part, the storyboard has no world shot.
- **What fits a world shot:** the place itself, a vehicle or a machine, a camera move through the set, one clear event on a beat – a door that opens on the downbeat, a row of lamps that switches on with the drop. Where a character is in the set, the shot is an AI clip on a rendered plate (`refs.plate` of a plate `world plates` rendered); typography and the cut stay with the film.
- **The description is the brief:** the world direction is written from it, so it says what moves, on which beat or line, and how the camera moves ("the camera flies down the aisle; on downbeat 33 the rack door swings open").
- **What `validate` checks:** exactly one set in `refs.sets`, and that set names a set world (`world`); no character, state, prop, lip-sync, prompts, asset, layers, motion, camera shot, blockout, guide frames, chaining or `clipIn`; at least 2 frames long; and no shot chains from a world shot. `text`, `transition` and `focus` stay as for every shot.

## Short openers

A project that cuts Shorts (ADR 0066) opens each Short on a hook line chosen here, before any shot is written.

1. **Pick.** At least three hook lines on three different lines: the line with the title, the one with the punchline, the one with the strongest image. The intro is one only when it is the punchline. Read `learnings/shorts.md` first when it exists: it lists every measured Short with its hook line, frame 0 and numbers, and each pick names the past result it applies. A single result is a hint, not a rule; compare loop cuts by engaged views, because a loop cut inflates views; never copy a hook line's wording from another song.
2. **Mark.** The shot that starts on each hook line gets `shortOpener: true`; it starts exactly on that line (a `line` or `word` anchor) and shows the line from its first frame. `validate` checks what is mechanical: three openers on three lines, the anchor, the line on screen, the hard cut (ST-132, ST-133). Fix what it reports.
3. **Compose** (nothing checks this; the art director judges the keyframe):
   - The subject fills about 60 % of the 9:16 frame height.
   - There is motion from the first frame: the subject's action or the camera, never a decorative effect.
   - No fade-in, no title card, no establishing shot.
   - An AI shot's `prompts.keyframe` frames the subject large and says so ("the face fills most of the frame").
   - `focus` keeps the subject inside the 9:16 crop of a 16:9 master.
4. **Table.** `storyboard.md` gets a "Short openers" table:

| Shot | Hook line | Why a stranger stops | Applies |
|---|---|---|---|

"Applies" names the past Short and the number the pick rests on (`<project>/<Short>: viewed 38.9 % at 7 d`), or reads "no measured Short yet".

The contact sheet marks each opener with "Short opener". `video-qa` cuts its three Shorts on these shots (`release.md`, section 2).

## Completion criteria

- `storyboard.yaml` passes schema validation.
- Every AI shot follows the composition rules.
- Every effect in a description or prompt has its cause and its reason in the shot's `description`; crowds and machines stand still or make one shared movement; the light is constant or its change is the shot's story point, its source named (**Detail, not effects**).
- Shots start at 0, end at the song duration (or at the post-credits scene's end), and have no gaps or overlaps.
- Every style, character, plate, prop, and state reference exists.
- Every AI shot after a story change names the character's state.
- Every source-specific rule is satisfied.
- Every camera shot is an AI clip without lip-sync with the library's subjects on screen, has its reason in `storyboard.md`, and its shorter shot has `clipIn` set after the clip is watched.
- Every blockout shot is an AI clip without lip-sync or camera shot, has its reason in `storyboard.md`, and writes the scene the blockout plans in its description and prompts.
- Every shot with guide frames runs on a MiniMax H3 Max model, is a plain AI clip, has at most three, each with an anchor, a prompt that changes only what differs from the keyframe, and its reason in `storyboard.md`.
- Every chained shot on a Max model cuts with `transition: cut` and keeps its clip under 9 s.
- Every world shot is in a set listed for world shots, and its description says what moves, on which beat, and how the camera moves.
- Every Terminal overrun warning of `validate` is fixed, or its cut-off is meant.
- A project that cuts Shorts has at least three Short openers on three different lines, each composed as above, and its "Short openers" table in `storyboard.md`, each row with its "Applies" cell.
- `storyboard.md` and the contact sheet reflect the YAML.
- No shot uses an unlicensed asset or an unresolved character.

## Common failures

- Hard-coded seconds instead of anchors.
- A gap hidden by a long crossfade.
- A mixed shot with only one layer.
- A splash, smoke burst or shower of sparks on the beat because the shot seemed to need an event: sharpen its light, camera, composition or action instead.
- Text highlights that are not in the on-screen text.
- A Short opener on a wide establishing shot, a title card or a fade-in; a hook line picked because it is the chorus.
- A storyboard that ignores a whole section of the song.
- A camera shot on every AI clip, on a lip-sync shot, or without the recipe's opening framing or foreground.
- A blockout on every AI clip, on a lip-sync shot, or on a shot with a camera shot.
- Guide frames on every AI clip, on a model other than MiniMax H3 Max, or with a prompt that redraws the whole scene instead of the change.
- A world shot in a set the treatment does not list for world shots, or one that should show a character (an AI clip on a rendered plate instead).
- Continuity kept only in prose: a state change described in one shot's description and forgotten in the next shots' refs.
