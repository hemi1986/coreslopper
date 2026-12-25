# Video Workflow

The shared language of the workflow, its projects (music videos and series episodes), and its artifacts. Definitions describe what a term **is**, not how it is implemented. Code identifiers, schema keys, and skill descriptions use these terms.

## Language

**Workspace**:
A self-contained directory created by `npx coreslopper init` that holds the workflow runtime, configuration, credentials, and one or more projects. It is the unit a user opens in Claude Code.
_Avoid_: repo, checkout

**Runtime Snapshot**:
The versioned copy of the workflow files that `npx coreslopper init` writes into a workspace. It is not a git clone and is updated with `npx coreslopper@latest update`, which merges against the **Baseline**.
_Avoid_: install, template, runtime assets

**Baseline**:
Upstream's SHA-256 of every file of the runtime snapshot last installed or offered, stored in the **Workspace Marker**. It also holds the files `update` kept as a conflict, a local change, or a local deletion. `coreslopper update` compares it with the workspace to tell local edits from untouched workflow files.
_Avoid_: lockfile, manifest

**Workspace Marker**:
`coreslopper.workspace.json` at the workspace root: the runtime version, when the workspace was created and last updated, the first project, and the **Baseline**. Only `init` and `update` write it; a directory with it is a workspace.
_Avoid_: config, manifest

**Conflict Copy**:
`<file>.coreslopper-new`, upstream's version of a workflow file that changed both in the workspace and upstream, written by `update` beside the user's file. The user merges it into the file and deletes it; `--force` overwrites the file instead.
_Avoid_: conflict file, backup

**Onboarding**:
The interactive `npx coreslopper init` on a terminal: it asks for the directory, the tools to install, the providers and their keys, the first project, and the publishing clients, then creates the workspace.
_Avoid_: wizard (the board's **+ New**), setup (a **Stage**)

**Doctor**:
`doctor`: the check of a workspace, its layout, the files it needs, the keys, the tools, and ComfyUI. Only a required check fails it; the rest warn.
_Avoid_: health check, validate (the **validate** command checks projects)

**Legacy Layout**:
A workspace whose series canons are still in `series/` beside `projects/`. `migrate-layout` moves them into `projects/` once; until then `update` adds no copy of a canon to `projects/`, and `update` and `doctor` remind the user.
_Avoid_: old structure

**Board Container**:
The board and its **Watchdog** in Docker (`compose.yaml`, `docker/`): the workspace mounted, the dependencies in a volume installed again when `package-lock.json` changes, the port on the computer's loopback only. It runs the watchdog instead of `release-timer`, never beside it. After an update changed `docker/`, the image is built again.
_Avoid_: server, Docker board

**Brief**:
The one-page statement of topic, source, audience, length, formats, and style that anchors every later creative decision.
_Avoid_: concept, pitch

**Treatment**:
The visual and dramatic interpretation of the brief: core idea, imagery, dramaturgy, and shot mix. Music videos only.
_Avoid_: outline, script (a **Script** belongs to an episode)

**Lyrics**:
The authoritative lyric text with section tags, supplied by the user. Word text and spelling come from here, never from speech recognition. Every sung line sits under a section tag; words in parentheses are backing vocals, sung and timed like any other word.
_Avoid_: transcript

**Song Import**:
Registering the user's finished mix (`audio/song.wav`) and vocal stem (`audio/stems/vocals.wav`) in `song.json`, converting other formats to WAV. Every project starts from an existing song; coreslopper never generates music.
_Avoid_: song generation, upload

**Interactive Stage**:
A stage a setup skill runs with the user in the main session: `setup`, `brief`, and `treatment` for a music video, `setup` and `script` for an episode. `/video-next` never dispatches one.
_Avoid_: approval gate

**Stem**:
An isolated audio part such as vocals, drums, bass, or other, used for analysis and mixing.
_Avoid_: track (except in **Episode Track**)

**Lead Stem**:
The vocal stem without backing vocals (`audio/stems/lead.wav`), split off by the optional `separate_lead.py`. Lip-sync segments of a music video are cut from it when it exists.
_Avoid_: lead track, dry vocal

**Echo Span**:
A time range of backing vocals that the lead singer does not sing: parenthesized lyric words (Suno backing markup) or an unwritten echo found in the vocal stem. `audio-segment` silences echo spans so a lip-sync face does not mouth them.
_Avoid_: ad-lib (when the lead sings it), backing track, unwritten vocals, backing span

**Timing**:
The relationship between a project's audio and time: sections, lines, words, and energy, plus BPM, beats, downbeats, and onsets for a song. Measured for a music video, constructed for an episode.
_Avoid_: sync data

**Effective Timing**:
The result of merging `timing.json` with `timing.overrides.json`, made whenever a project is loaded; the only timing the renderer and every later stage read. `timing.effective.json` is a snapshot of it for agents and scripts.
_Avoid_: final timing, merged timing

**Timing Override**:
A user-authored correction to timing that always wins and is never overwritten. It moves times only (BPM, beats, downbeats, and the start and end of a section, line, or word); the user says what sits wrong and the agent enters it in `timing.overrides.json`. Changing the sections themselves means changing the lyrics and analyzing again.
_Avoid_: fix, patch

**Timing Report**:
The report the song analysis writes beside `timing.json` (`timing.report.md`): the sections with the confidence of their boundaries, lyric lines with a low alignment confidence or placed without a recognized word, and the echo spans. The agent reads it to propose timing overrides.
_Avoid_: analysis log, confidence report

**Section**:
A labeled span of the audio with a start, end, and the confidence of its boundaries: a song part such as intro, verse, or chorus, named by its section tag in the lyrics, or one **Scene** of an episode.
_Avoid_: part, segment

**Line**:
One lyric line or one **Script Line**, with a start, end, and optional words. It lies inside its section.
_Avoid_: phrase, entry

**Word**:
One lyric word with a start and end, inside its line; the unit for word pops and highlight words.
_Avoid_: token

**Beat**:
A musical pulse detected in the song; the unit for rhythmic motion.
_Avoid_: pulse

**Downbeat**:
The first beat of a bar; the unit for larger structural motion.
_Avoid_: bar start

**Onset**:
The detected start of a musical event, used for visual accents.
_Avoid_: hit

**Energy**:
A frame-level measure of musical intensity, used to drive visual intensity.
_Avoid_: loudness, volume

**Anchor**:
A symbolic reference from a shot boundary to timing: section, line, word, beat, downbeat, or an explicit time escape hatch. Section, line, and word anchors also name the edge (`start` or `end`); a line anchor on a meme's sound line may name the cue (`cue`, the moment the library sound lands, counted from the line's start). Every anchor but `time` takes an offset in seconds.
_Avoid_: timestamp

**Shot**:
The smallest unit of visual direction: one continuous visual idea in a section, from a start anchor to an end anchor, with a shot source, a description, a camera direction, optional on-screen text with highlights, a transition, continuity references, and what its source needs (a motion component, keyframe and video prompts, an asset, or layers). Ids run `shot-001`, `shot-002`, … in playing order.
_Avoid_: clip, scene (a **Scene** is a part of a script), cut (a **cut** is a transition)

**Storyboard**:
The ordered, validated list of shots that covers the whole song or episode track: `storyboard.yaml`, one model for both project kinds. The agent writes it in the storyboard stage and changes it when the user asks, in the chat or in a review round; the user does not edit it by hand. Two commands write single fields of it: `review-apply` a round's changes, and the queue the `asset` of a shot whose clip it filed.
_Avoid_: shot list

**Shot Source**:
The provenance of a shot's imagery: motion, AI clip, footage, world, or mixed (two or more layers).
_Avoid_: type, medium, source (alone: a lip-sync shot's audio source is a stem, not a shot source)

**Layer**:
One part of a mixed shot: a motion component, an AI clip, or footage, stacked by its order. A layer has a layer type, never a shot source of its own.
_Avoid_: track, overlay

**Shot Overlay**:
An element drawn on top of a shot's picture, whatever its shot source: from the prod kit a neon sign, a word on a drawn banner, typed lines, a stamp, or an end card, placed on a box or a hand-measured track of boxes on the 16:9 source and timed by anchors; or a component of the local motion kit that may be drawn as an overlay. Set in the shot's `motion.props.overlay` as a list of `{component, props}`.
_Avoid_: layer (a **Layer** is one part of a mixed shot), caption

**Motion Component**:
A piece of the renderer that draws a motion shot, a motion layer of a mixed shot, or a shot overlay from the style bible, the timing and its props: built in, or from the workspace's local motion kit. A shot names it in `motion.component` or a layer's `component`.
_Avoid_: effect, widget, template

**Motion Registry**:
The one list of every motion component a run knows – the built-in ones and the local motion kit's – with each one's props schema, whether it draws in 3D, may be a shot overlay, wraps the media below it or draws the shot's text itself, and the project files it reads. Validation and the renderer read only the registry; a local name equal to a built-in one refuses it.
_Avoid_: component list, switch

**Planned Component**:
A motion component the storyboard needs but the motion registry does not hold yet: an entry of the storyboard's `components` list with its name, purpose, and optional craft. A shot may name it until the assets stage is done or skipped; the assets stage builds it in the local motion kit.
_Avoid_: missing component, todo component

**Local Motion Kit**:
The workspace's own motion components in `local/motion/`: `manifest.ts` names them for validation, `index.ts` pairs them with their React components for the render. `init` writes an example kit from `templates/local-motion/`, and `update` never touches `local/`. A shot's local components take their props from `motion.local`.
_Avoid_: custom kit, plugin, fork

**Project Data File**:
A YAML file in the project folder that a component of the local motion kit declares in its manifest. Validation checks it by the declared schema when the project has it, and its parsed value reaches the components as `localData.<key>`.
_Avoid_: config file, sidecar

**Terminal Recording**:
A recorded terminal session of a project in `terminal/<name>.yaml`: its entries in recorded order, each a command or its output with the time it was recorded. A `Terminal` shot plays a range of its entries, retimed to the shot, as a full window, a camera that follows the cursor, or a window beside the shot's media.
_Avoid_: terminal log, screencast, cast (an asciinema file is not a terminal recording)

**Ink Lyrics**:
The prod kit's running lyrics: one lyric line at a time in the lower third over the whole video, needled in on the sung word times, in the look of the shot the line starts in. A project has them when it has `ink-lyrics.yaml`.
_Avoid_: subtitles (burned-in **Subtitles** come from a script), lyric overlay (the text of one shot)

**On Twos**:
A shot's media held on every second frame (or every `frameHold` frames), so a drawn world moves like hand animation. Set with `motion.props.onTwos`.
_Avoid_: low frame rate, stutter

**Continuity Reference**:
What a shot pins down from the bibles so its keyframe cannot re-imagine it: style tokens, characters, sets, a plate, prop references, and character states. Every one must exist, and a character state belongs to a character on screen in the shot.
_Avoid_: refs, reference (a **User Reference** is the user's material)

**Lip-Sync Shot**:
An AI-clip shot whose frontal face keyframe is animated by the vocal segment between the shot's start and end: the vocal stem of a music video, the speaker stem of an episode. Its character shows a face, and the shot fits the lip-sync model's maximum length and, in an episode, the series' creative limit.
_Avoid_: talking shot, singing shot

**Highlight**:
A word, or a run of consecutive words, of a shot's on-screen text that the renderer emphasises.
_Avoid_: accent, emphasis

**Focus Point**:
The point of a shot's media, as fractions of its width and height, that a narrower format's crop keeps in view. The default is the centre.
_Avoid_: crop point, anchor (an **Anchor** points into the timing)

**Coverage**:
The property that shots start at zero, end at the duration of the song or episode track (for a music video with a **Post-Credits Scene**, at the end of the scene after the song), and leave no gaps or overlaps, each within one frame.
_Avoid_: completeness

**Post-Credits Scene**:
An optional short scene of a music video after the song: at most 30 seconds, with its own audio built from a script like a meme's (speech, sound effects, library sounds, pauses, ambience); no music is generated. It starts where the song ends, without overlap, and is part of every video render, but never of the song's WAV, the Shorts, the canvas, or the lyrics. A music video whose release has started gets none and keeps the one it has.
_Avoid_: outro (a song section), credits, end credits, epilogue
_UI (de)_: Post-Credits-Szene
_UI (en)_: Post-Credits Scene

**Post-Credits Track**:
The audio of a music video's post-credits scene: `audio/post-credits.wav`, built by `post-credits-track` from the scene's takes, at most 30 seconds, levelled to the song's integrated loudness and played right after the song. Its timing is `timing.post-credits.json`; the speaker stems for lip-sync sit in `audio/stems/post-credits/`.
_Avoid_: outro track, end track

**Keyframe**:
A still image that establishes a shot's look and serves as the start frame for image-to-video.
_Avoid_: still, frame

**Restore Pass**:
A SeedVR2 run on a finished local clip at `quality: final`: `restore` sharpens at the same size, `upscale` scales a half-size render up to the master. The result sits next to the clip as `<clip>_upscaled.mp4` with the clip's audio; the clip itself stays unchanged.
_Avoid_: upscale step, enhancer

**AI Clip**:
A generated video segment made from a keyframe and prompt, silent by default.
_Avoid_: generation, render

**Frame Chaining**:
Using the last frame of one AI clip as the first frame of the next to preserve continuity. On a MiniMax H3 Max model the next clip continues the previous one instead: its last 22 frames and their sound start the new clip, and the filed clip begins on the frame after them.
_Avoid_: stitching

**Decorative Effect**:
A splash, spray, burst of steam or smoke, dust cloud, sparks, debris, leaking fluid or shockwave in a shot whose description names no cause for it in the story. Prompts leave it out (`storyboard` skill, "Detail, not effects"). The art director fails a picture that shows one. Ongoing weather and still haze are set dressing, not decorative effects.
_Avoid_: VFX, accent, special moment

**Hard Shot**:
A storyboard AI clip marked `hard: true`, with a short `hard_reason`: fast motion, three or more people, small faces, a crowd, guide frames or chaining, or a lip-sync shot with a small face, a wide framing, several people or a moving camera. Its clips run on the project's hard pick.

**Hard Pick**:
The optional model of a project's `model_choice` for hard shots: `video_hard` for their clips, `lipsync_hard` for their lip-sync clips. Without one, a hard shot runs on the basic pick (`video`, `lipsync`); a shot's own `model_choice` still wins.
_Avoid_: quality model (a catalog model's name), premium pick

**End Keyframe**:
The frame an AI clip lands on, named in the storyboard as `prompts.endKeyframe`: an edit of the shot's keyframe that says what differs from it. Its clip is first-and-last-frame from the keyframe to the end keyframe.

**Guide Frame**:
A keyframe an AI clip passes through at a set moment inside its shot, named in the storyboard with an anchor and its own prompt. A shot has at most three; its clip is generated on a MiniMax H3 Max model, which starts on the shot's keyframe and reaches each guide frame at its moment.
_Avoid_: mid keyframe, waypoint, guide image

**Style Bible**:
The authoritative palette, typography, look references, and motion rules of a music video or series canon. An episode uses its series' style bible.
_Avoid_: moodboard

**Postfx Stack**:
The ordered list of postprocessing effects (bloom, chromatic aberration, glitch, noise, vignette, scanline) drawn over a shot's 3D layers: `motion.postfx` in the style bible, overridden per shot by `motion.props.postfx` (`[]` = none). It applies to 3D components only.
_Avoid_: filters, post effects

**Openverse Sidecar**:
The provenance file `assets/openverse/<name>.source.yaml` next to an image fetched from Openverse: source, id, landing URL, creator, licence, licence URL, credit, and retrieval date. When the storyboard uses the image, the release credits it from the sidecar and checks its licence.
_Avoid_: metadata file, licence file

**Character Bible**:
The authoritative recurring characters of a music video or series canon, each with its description, display rule, character sheet, reference images, reference voice, and character states. Character ids are unique and name the character's folder.
_Avoid_: cast list

**Set Bible**:
The sets of a music video or series canon with their plates, and the prop references, in `sets.yaml`. A music video has one when its AI shots return to a place or an object.
_Avoid_: sets file, location list

**Character Sheet**:
A reference image showing a character's design from multiple angles or expressions. Every recurring character the screen shows has one that passed the art director before anything derives from it; a one-off figure needs none. The `sheet` command's side-by-side comparison image is not a character sheet.
_Avoid_: portrait

**Character Identity**:
What stays the same about a character across productions: name, description, prompt, display rule, character sheet, reference images (face, turnaround, outfits), and reference voice. Character states are not part of it.
_Avoid_: outfit (an outfit image is one of its reference images), look

**Character Library**:
The workspace's collection of characters to reuse across music videos and series, in `library/characters/<id>/`. Characters of finished character bibles and canons come in by themselves; a project or canon takes a copy with `character use`, and its entry then names the library character in `library`.
_Avoid_: character database, cast

**Library Character**:
One entry of the character library: a character's identity, the character states of earlier productions, tags, where it came from first, and the history of later imports. A character of a bible that names it in `library` is a copy of it.
_Avoid_: library entry, figure

**Character Import**:
Taking the characters of a character bible into the character library, each into the library character it came from or a new one. Files are stored once by content; an existing library character keeps its identity and gains new reference images and states. Every file of a library character is named by it.
_Avoid_: sync, export

**Character Use**:
Copying a library character into a music video or series canon: its identity always, each character state only when chosen, together with the states it derives from. An episode takes its characters from its series canon.
_Avoid_: import (the other direction), take

**Set Library**:
The workspace's collection of sets to reuse across music videos and series, in `library/sets/<id>/`. Sets of finished set bibles and canons come in by themselves; a project or canon takes a copy with `set use`, and its set then names the library set in `library`.
_Avoid_: location database, set catalogue

**Library Set**:
One entry of the set library: a set's name, description, prompt, reference images, and plates with their camera angles, tags, where it came from first, and the history of later imports. A set of a set bible that names it in `library` is a copy of it.
_Avoid_: library entry, location

**Set Import**:
Taking the sets of a set bible into the set library, each into the library set it came from or a new one. Files are stored once by content; an existing library set keeps its name, description, and prompt and gains new reference images and plates. Every file of a library set is named by it.
_Avoid_: sync, export

**Set Use**:
Copying a library set into a music video or series canon: its reference images and every plate. An episode takes its sets from its series canon.
_Avoid_: import (the other direction)

**Brand Kit**:
A reusable package of logo, colors, fonts, tokens, and style guide, stored under `brand/<kit>/`.
_Avoid_: theme

**Contact Sheet**:
A grid of the storyboard's shots for a fast visual review on the board: per shot its id, source, section, times, description, text, its model choice, and its keyframe once one exists (a still for a motion or footage shot). The shots of a music video's **Post-Credits Scene** follow under their own heading. A card opens the shot's keyframe, clip attempts and prompts, and takes **Shot Notes**.
_Avoid_: thumbnail sheet, shot overview

**Thumbnail**:
The composed image that represents a finished video on a platform such as YouTube: a generated image with the hook on solid slabs. Its format follows the video it represents: a horizontal main video gets three 1280x720 thumbnails of different subjects, and the user picks one; a vertical main video gets one; each Short and each **Short Episode** gets one at 1080x1920.
_Avoid_: poster, cover, preview image

**Composed Image**:
An image the `thumbnail` command makes from a generated image, the hook, and the style bible's colours and fonts: a thumbnail, a Short's thumbnail, a TikTok cover, the cover, or a feed or announcement image. It has its format's exact size, stays under the size limit, and keeps its **Thumbnail Recipe** beside it; the same inputs give the same pixels. The art director judges whether it reads at a quarter of its size.
_Avoid_: graphic, artwork

**Short**:
A vertical excerpt of the finished video for YouTube Shorts and similar feeds: 9:16, cut from the current 9:16 render, inside the song (never in a **Post-Credits Scene**), stored as `renders/shorts/<name>-9x16.mp4` with its **Short Record** beside it. It starts on a **Hook Line**, never on a section boundary for its own sake, and lasts 10–20 s by default (the target in `config/defaults.yaml`); a longer one, never over 60 s, names its reason in the upload data. It ends on a bar boundary with a short fade-out, or is a **Loop Cut**. The agent picks the excerpts, from the storyboard's **Short Openers** when it has them. A video over 3 minutes gets three on three different hook lines and may get a **Short Variant** on top; a horizontal episode of at most 3 minutes posts its **Vertical Version** instead, and a **Short Episode** gets none. Only a Short whose **Opening Check** says `STAY` is released.
_Avoid_: clip (an AI clip is a generated shot), teaser, reel

**Hook Line**:
The lyric or script line a Short opens on: the line that carries the title, the punchline, or the strongest image. A Short's window starts on it, anchored by `line:<id>` or `word:<line>:<n>`. The intro is a hook line only when it is itself the punchline.
_Avoid_: hook (alone: on a thumbnail the hook is its text), moment, section start

**Short Opener**:
A shot the storyboard marks as the first shot of a Short (`shortOpener: true`), chosen before anything is generated. It starts exactly on a **Hook Line** with a hard cut, shows that line on screen from its first frame, and is composed for the 9:16 frame: the subject large (about 60 % of the frame height), motion from the first frame, no fade-in, no title card, no establishing shot. The storyboard of a project that cuts Shorts marks at least three, on different lines.
_Avoid_: hook shot, intro shot

**Short Record**:
`renders/shorts/<name>.short.json`, written by `short` beside the video: the window as given and as resolved, the length, the line it starts on (its hook line, unless it is a **Short Variant**), the Short opener it starts on (if any), whether it is a loop cut, the 9:16 render it was cut from, and the result of its **Opening Check**. `qa` and `release` read it instead of guessing from the file.
_Avoid_: short metadata, short recipe

**Loop Cut**:
A Short cut with `short --loop`: no fade-out, and a whole number of bars long from its start, so the beat stays in step when a player repeats it. Its fade-in is only as long as a click needs.
_Avoid_: seamless short, loop (alone)

**Short Variant**:
A further Short of a release on the same **Hook Line** as another one, starting at a different point (a line earlier, or a word later), posted in a later Short slot. The two differ only in their opening, so their numbers compare openings, not songs.
_Avoid_: variant (alone: a derivative format is never a variant), A/B short, alternate

**Opening Check**:
The judgement of a Short's first two seconds before it is released. `short-opening` extracts the frames at 0, 0.5, 1 and 2 s, scaled to 360 px width, measures their near-black share, and hands only those frames to the opening judge: an agent that knows neither the project nor the rest of the video and answers as a stranger scrolling a feed. Its opening verdict is `STAY` or `SWIPE`; reassurance, calm, "it gets good later", or any doubt is `SWIPE`. The verdict is kept in the **Short Record** and holds for that cut only.
_Avoid_: verdict (alone: that is the art director's pass or fail), hook check, thumbnail review

**Short Measurement**:
The numbers of one posted Short on one platform (YouTube Shorts, TikTok, Instagram) at one **Measurement Point**, as the platform's analytics show them: on YouTube the views, the viewed percentage (the rest swiped away), the average percentage viewed, and optionally the engaged views and the second of the steepest drop; on TikTok and Instagram the views and what those apps show (average watch time, watched-full percentage, skip rate). The user enters it on the Short's post card of the release board; it is kept in `review/short-measurements.json` with the hours since the post.
_Avoid_: stats, analytics (the platform's page), KPI, performance record

**Short note**:
The Short's one note "What I take from this", at most 500 characters, entered with a **Short Measurement** and shared by all platforms the Short is posted on.
_Avoid_: comment, remark

**Measurement Point**:
When a posted Short is measured: `48h` or `7d` after its post. Each point of a Short has a measure event in the release calendar; a late entry is taken and keeps its real hours.
_Avoid_: checkpoint, snapshot

**Short Learnings**:
`learnings/shorts.md` at the workspace root: every measured Short of every project with its hook line, its frame-0 description, its length, whether it is a loop cut or a Short variant, and its measurements. Generated on every saved measurement and by `npm run cli -- short-learnings`, never edited by hand; `update` leaves the `learnings/` folder alone. The storyboard stage and the Short pick read it and name the past result they apply; a single result is a hint, not a rule.
_Avoid_: analytics report, insights, lessons file

**Upload Data**:
`review/upload.yaml`: the structured upload texts of the main video and of every Short, per platform (YouTube, Instagram, TikTok, Spotify for Artists, X, LinkedIn, the microsite) and the announcement, with file, thumbnail, language, and the made-for-kids and synthetic-content declarations. The source of the upload text, the release texts, and every publish.
_Avoid_: metadata, upload manifest

**Upload Text**:
`review/upload.md`: the main video and the Shorts of the upload data rendered for people, with a pointer to the release folder. It is generated, never edited by hand.
_Avoid_: metadata, copy, upload package (the **Release Package** is everything to upload)

**Release Shape**:
Which posts and files a release has: a music video, a meme, an episode, or a **Short Episode**. It is derived from the project's kind, its master's format, and its length, recorded in the release manifest, and kept once a post is ticked off or has a live URL.
_Avoid_: release path, release type, release mode

**Release Package**:
Everything a finished song and video need to be published, collected in the **Release Folder**: every format, thumbnails, Shorts, the song as WAV, cover, canvas, lyrics, the platform texts, and the release plan.
_Avoid_: deliverables, export bundle

**Distribution**:
`distribution` in `project.yaml`: `public` (the default) for a project released on the platforms, `internal` for one that never is – a teaser sent by mail or chat. An internal project gets no **Release Package** and no **Release Calendar**: `qa` skips the thumbnail, Shorts, upload and release-package checks, and the project is finished once every stage is done. An earlier calendar stays on disk but books no release day and no slot for another project's plan. The release autopilot leaves an internal project alone: it posts nothing of it, also with an approval from before it became internal, and `release-run --plan` lists no event of it; the autopilot log and the earlier files stay as they are. An approval of it is refused before anything is written, also with a calendar from before it became internal. `new <slug> --distribution internal` and the board wizard write it; unset is `public`.
_Avoid_: release mode, visibility (a platform's privacy setting)

**Demo Production**:
A project or series whose `project.yaml` or `series.yaml` says `demo: true`: one of the examples every workspace ships (`projects/demo`, `projects/demo-episode`, `projects/demo-series`), kept for the docs, `npm run demo:*` and the tests. Only its own file counts; an episode does not inherit it from its series, and nothing but a hand edit writes it. A demo has no next action, and the production watch never reports it. The board hides demos unless **Show demos** is on or the workspace has no other project or series yet, and then shows them in a group of their own. A use in a demo does not count for a library entry while demos are hidden. A demo is not released, as an internal project is not: its **Release Package** and its own **Release Calendar** are still built, but the calendar books no release day and no slot for another project's plan and is not on the board's calendar, `release-run --plan` and the autopilot leave it alone, and an approval of it is refused. A user may delete the demos; `update` does not bring them back.
_Avoid_: fixture (in user-facing text), sample, example project

**Release Folder**:
`renders/release/`, the one place the user uploads from. `release` assembles it again whenever its sources change; a run never removes a file it could not refresh.
_Avoid_: export folder, output

**Release Manifest**:
`renders/release/manifest.json`: every file of the release folder with size, hash, specification, and source, and the open TODOs. `release` writes it last; QA compares the folder against it.
_Avoid_: file list, index

**Release Metadata**:
The `release:` block of a project: the facts a distributor asks for, such as artist, genres, songwriters, release date, and AI credits. Only the user supplies them, per project or once as the channel's release defaults; a missing one is a TODO.
_Avoid_: tags, song info

**AI Credits**:
How much of the lyrics, music, vocals, and instrumental an AI tool made (none, partial, or full), with the tool and the licence basis, as distributors and platforms ask for it.
_Avoid_: AI tag, disclaimer

**Cover**:
The square 3000x3000 image a song carries in streaming stores, showing artist and title only. A composed image, made like a thumbnail from the strongest generated image; its recipe carries the release's announcement images.
_Avoid_: artwork, thumbnail (a **Thumbnail** represents a video)

**Canvas**:
The silent 3–8 s vertical loop Spotify plays behind a song, cut from the 9:16 render.
_Avoid_: loop, visualizer

**Channel Config**:
`config/channel.yaml`: the workspace's channel with its handles, links, footer lines, hashtag sets, limit overrides, AI disclosure defaults, and the release defaults (release metadata shared by every song). Optional.
_Avoid_: brand kit (a **Brand Kit** is visual), profile

**Distributor**:
The service that delivers a song to streaming stores, such as DistroKid. Its upload stays manual.
_Avoid_: label, aggregator

**Release Schedule**:
`config/release-schedule.yaml`: the workspace's release rules: release weekday and times, lead steps, Short slots and posting times, holidays, booked slots. Optional; the defaults are a Friday release in the computer's time zone.
_Avoid_: posting plan, cadence

**Release Calendar**:
`review/calendar.yaml`: when what goes online where for one project, planned in the next free slots of the release schedule without colliding with other projects. Each entry is a **Calendar Event**. A new release day plans every event again; times moved by hand are kept only while the day stays.
_Avoid_: release plan (the plan is the calendar's table in the release folder), timeline

**Calendar Event**:
One entry of a release calendar: a stable id, a time with its offset, a platform, a step (such as `distributor`, `announce`, `post`, `short`, `measure`), and the item it concerns (the main video, a Short, or the announcement). The board shows each event as a card; a done mark or a live URL belongs to it. A `measure` event is the user's reminder to enter a **Short Measurement**; nothing is posted for it.
_Avoid_: post, task (both are only labels on the board), slot

**Proposed Release Day**:
The release day the calendar picked from the release schedule because the project has no `release.release_date` yet. It stays the project's day until the user moves it, and the user fixes it without approving the autopilot; until then it is a TODO.
_Avoid_: tentative date, draft date

**Board**:
The workspace's local page (`board`; `release-board` is only an old alias of the command). It hosts the **Board Views** behind the **Board Navigation**: its **production view** shows every project and series as the pipeline leaves them, with the next command for Claude Code; its release view is the release board. The board guards every write with its **Write Guard** and owns no state of its own: every write goes to the context that owns it. The user opens it only on the computer it runs on. It tells its open pages what changed over one server-sent event stream, and they reload what they show; **Refresh** stays.
_Avoid_: dashboard, studio, release board (one view of it)

**Board View**:
One view of the board, chosen by the address after `#`: the production view (the overview, a project, a series), the **Project List**, a project's review and release views, the release calendar, the character, set and sound libraries, the wizard, and the guide (the board guide and the other top-level pages of the workspace's `docs/`). A project's views are its tabs. The release view speaks the project's language, every other view the browser's.
_Avoid_: page, screen, tab (only the switch between a project's views)

**Board Navigation**:
The bar across the top of the board with its fixed entries in two groups – work (production, the **Project List**, the release calendar) and library (characters, sets, sounds) – and **+ New**, the guide and the refresh set apart. It lists no project and no series; those are in the project list.
_Avoid_: sidebar, menu

**Live Channel**:
The one server-sent event stream (`GET /api/events`) over which the board tells its open pages what changed – a kind (state, queue, review, renders) and a project, nothing else. A page reloads what it shows, never under the user's hands; a page that loses the channel says so and reconnects by itself. The board watches only while a page holds it.
_Avoid_: websocket, polling, push

**Project List**:
The board view that lists every music video, meme, episode and series, newest activity first, to find one and open it: searchable by title and slug, filterable by kind, state and series, and groupable by series, where a series shows its episodes with the planned ones. A project whose files do not load shows its error instead of disappearing.
_UI (de)_: Projekte
_UI (en)_: Projects
_Avoid_: catalogue, overview (the production view), project browser

**Write Guard**:
The board's check on every request that is not a read: the board's loopback address, the board's own page as origin, and a JSON body (an upload: a raw file body that names its origin). It keeps any other web page in the browser from approving a release or changing a project.
_Avoid_: CSRF token, login, auth (the board has no users)

**Activity**:
What the **Watchdog**'s production scan recorded for the board: the last round and its interval, the **stalled** projects, and the latest events (stages, renders, queue, budget). The production view shows it; the board never changes it.
_Avoid_: log, feed, notifications

**Agent Session**:
A Claude Code session that works on one project or series: its main agent and its subagents. It runs in a terminal the user opened, or the board hosts it: the board then starts the installed Claude Code on the user's click and shows the conversation in the **Agent Panel**. Both kinds use the same skills, commands and files. The headless review runs (art director, opening judge) are no agent sessions.
_UI (de)_: Sitzung
_UI (en)_: Session
_Avoid_: chat, run, agent run, board session

**Session Claim**:
The mark that one **Agent Session** works on a project or series. At most one claim is live per project: a hosted session holds it while its Claude Code runs, a terminal session for 10 minutes after its last tool use there. The board starts no second session on a claimed project, and the session hook warns a session that touches one.
_Avoid_: lock (it warns a terminal session, it does not block it), reservation

**Board Question**:
Something an agent asks the user on the board instead of in text: a **Surface** with the stills, clips or takes to compare and the actions to answer with. It is a file of its project (`review/questions/<key>.json`), is open until the user answers or dismisses it, and outlives the session that asked. The agent asks with `ask` and gets the answer from it.
_UI (de)_: Frage
_UI (en)_: Question
_Avoid_: prompt, form, ticket, dialog, review note (the user's own remark on a render)

**Surface**:
The description of what a **Board Question** or an **Agent Report** shows: an A2UI 1.0 document of components from the **Surface Catalog**, with the data they are bound to. The agent writes it, the board draws it. It holds no HTML, no script and no address outside the project.
_Avoid_: layout, template, widget, page

**Surface Catalog**:
The components a **Surface** may use: a subset of the A2UI Basic Catalog (text, rows, columns, cards, image, video, audio player, choice picker, text field, check box, slider, button) and coreslopper's own (the candidate picker, the shot reference). A surface with anything else is refused.
_Avoid_: component library, design system

**Permission Request**:
A hosted **Agent Session**'s question whether a tool call may run that the workspace's permission rules do not allow. The turn waits until the user allows it once, allows it always, or denies it in the **Agent Panel**.
_UI (de)_: Berechtigungsanfrage
_UI (en)_: Permission request
_Avoid_: approval (the release approval), confirmation

**Agent Report**:
A **Surface** without a question that an agent puts on a project's Agent tab, e.g. a QA summary with its stills. It is a file of its project (`review/reports/<key>.json`); showing it again under its key replaces it.
_UI (de)_: Bericht
_UI (en)_: Report
_Avoid_: agent view (a board view is a view of the board), dashboard, bench report (the model bench's page)

**Agent Panel**:
The collapsible panel at the right of a project's and a series' board views: what waits for the user (open **Board Questions**, waiting **Permission Requests**), the conversation of the hosted **Agent Session**, and the message input.
_UI (de)_: Agent
_UI (en)_: Agent
_Avoid_: chat window, sidebar, console

**Release Board**:
The board's release view over all release folders: per platform the posts with files, texts, limits, and settings, the calendar of all projects, and the user's done state and live URLs in `review/release-status.json`.
_Avoid_: dashboard, CMS

**Release Status**:
`review/release-status.json`: per calendar event the user's or the autopilot's **Done Mark** and **Live URL**, and the **Release Approval**. Written only under the project's release lock.
_Avoid_: progress, tracker

**Done Mark**:
The record that a calendar event went online, with when and by whom – the user ticking it off on the release board, or the autopilot after posting. A fact: it stays when the release day moves or the approval is withdrawn.
_Avoid_: posted (an autopilot state), checked

**Live URL**:
The public address of a calendar event's post, entered on the release board or recorded by the autopilot. The live YouTube URL goes into every text that points to the main video, and into the microsite data.
_Avoid_: link (a channel link is a profile), permalink

**Release Approval**:
The user's one click on the release board that hands a release to the release autopilot, for one release day. It covers the day, not the content; when the day moves the user approves again. Before it nothing goes out by itself; withdrawing it stops what the autopilot has not sent yet and keeps the done marks. A YouTube upload already scheduled still goes public at its time unless the user changes it in Studio.
_Avoid_: go-live, publish (the **Publish** command uploads privately)

**Release Autopilot**:
`release-run`, run by every **Watchdog** round: for an approved release it posts each calendar event that a platform API can post, at the event's time, and leaves the rest to the user. A post it cannot be sure about waits for the user instead of going out twice.
_Avoid_: scheduler, bot, cron job

**Watchdog**:
The round `watch` runs every few minutes (the board container or `release-timer`, one of the two, never both): the release autopilot, then the production scan, which records stage, render, queue, and budget events and **stalled** stages (running, but no file changed for an hour) for the board. It reads and records; it never changes a stage or starts Claude Code.
_Avoid_: monitor, daemon, supervisor

**Autopilot Log**:
`review/autopilot.json`: one entry per autopilot step on a calendar event (running, posted, uploaded, scheduled, draft, failed) and the user's retry and force marks.
_Avoid_: publish log (the **Publish Log** records uploads of `publish`)

**Announcement**:
The release's posts a week before: a story and a post image with the release date on them, the teaser, and the announcement text. A full `release` composes the images from the cover's still again whenever the date moves.
_Avoid_: teaser post, pre-save

**Thumbnail Recipe**:
`<image>.recipe.json` beside every composed image: the source image, focus, text, and options it was made from, so `release` can compose further images from the same source.
_Avoid_: preset, template (a **Template** seeds a project)

**Microsite**:
The artist's own website, built elsewhere. A song's page is built from `renders/release/microsite/<slug>.json`, the microsite data: texts, lyrics, images, credits, the AI disclosure line, and the live URLs.
_Avoid_: landing page, link-in-bio

**TODO**:
A gap in the release package that only the user can close, such as a missing songwriter, a proposed release day, or an `<ID>` link. It never fails QA; QA reports it as TODO, never as a warning.
_Avoid_: warning, error

## Publishing

**Publish**:
The user's explicit act of uploading a release package to platforms, as private videos or drafts. It is never a stage, and it never makes a video public. The release autopilot uploads YouTube and TikTok the same way.
_Avoid_: release, post, deploy

**Post**:
What goes public on a platform at a calendar event's time: by the user's hand, or by the release autopilot through a **Post Adapter** or TikTok's direct mode. A post that may have gone out is never sent again by itself.
_Avoid_: publish (a **Publish** upload stays private), tweet, share

**Platform**:
A service a release is published on: YouTube, TikTok, Instagram, X, LinkedIn, Spotify, or the microsite.
_Avoid_: channel, network, provider (a **Provider Adapter** generates media)

**Publish Adapter**:
The small implementation that uploads one item of upload data to YouTube or TikTok: a private or scheduled video, or a draft. Only TikTok's direct mode, which the autopilot uses after TikTok's audit, posts with it. Mock is the test adapter.
_Avoid_: uploader, integration, publisher

**Post Adapter**:
The small implementation that posts one post to X, LinkedIn, or Instagram. The post is sent once; an answer that is lost marks it a **Stuck Post**. Mock is the test adapter.
_Avoid_: social adapter, publish adapter

**Platform Credentials**:
The tokens a platform's API needs, stored only in the workspace's `.env` after the one-time consent of `publish-auth`, renewed by the adapters as they rotate. A platform without them is blocked for the autopilot; `doctor` and the release board say which are ready.
_Avoid_: login, auth, keys, access

**Autopilot State**:
What the release autopilot will do with a calendar event now: manual, unapproved, waiting, due, blocked, running, pending, done, failed, stuck, or missed. It is worked out every round from the release status, the autopilot log, and the clock, and never stored.
_Avoid_: status (the **Release Status** holds the user's marks)

**Take-over**:
The user's "Do it myself" on a calendar event: the autopilot leaves it alone until the user gives it back. It is a mark in the release status, beside the done mark.
_Avoid_: manual mode, opt-out
_UI (en)_: Do it myself

**Stuck Post**:
A post the autopilot sent and may have gone out, because the answer was lost or the platform failed after receiving it, or an attempt that has run for over an hour. It is never tried again by itself: the user checks the platform and marks it live or tries again.
_Avoid_: lost post, uncertain post, duplicate
_UI (en)_: not sure it is live

**Missed Post**:
A post whose calendar time passed by more than `late_hours` before the autopilot's first attempt, usually because the computer was off. It waits for the user's "Post now" or a take-over.
_Avoid_: late post, overdue

**Pinned Comment**:
The comment under the main video from the upload data, posted by the autopilot once the video is public. Pinning it stays a click in YouTube Studio.
_Avoid_: first comment

**Story Caption**:
The optional caption of an Instagram story that shows a video, at most 120 characters (`limits.instagram.story_caption`). A story that shows only an image has none, and a story carries no other text.
_Avoid_: story text
_UI (de)_: Bildunterschrift
_UI (en)_: Caption

**Publish Log**:
`review/publish.json`: one entry per upload attempt with platform, item, file hash, remote ID, URL, status, and time. A file already in it for a platform is not uploaded again.
_Avoid_: upload history, manifest (the **Manifest** records generations)

**Draft**:
A TikTok upload waiting in the user's inbox for sound, caption, and posting.
_Avoid_: private video (a YouTube upload that is not public)

**Publish Plan**:
What a publish run will upload and skip, with the problems and the quota it found, before any network call. A dry run prints only the plan.
_Avoid_: preview (a **Preview** is a render)

**Manifest**:
The append-only record of every **Generation** of a project or series canon in `assets/manifest.jsonl`: operation, role, provider, model, prompt, seed, references, planned cost, whether it was reused from the cache, and whether it failed. A reuse is recorded at $0. Its costs add up to the project's recorded spend.
_Avoid_: log

**Generation Batch**:
A JSON or YAML array of one or more generation requests executed with budget, cache, and manifest checks. Its worst-case estimate, reuses included, must fit the remaining budget and the **Batch Cap** before the first call. The generation queue sends one item per batch.
_Avoid_: job

**Generation**:
One request of a batch item run on the model its operation resolves to: a new result from the provider, a reuse from the **Generation Cache**, or a failure. Each one is one line in the **Manifest**.
_Avoid_: job, call, request (the batch item it comes from)

**Generation Operation**:
The kind of a generation: `generateImage`, `editImage`, `textToVideo`, `imageToVideo`, `firstLastFrameToVideo`, `referenceToVideo`, `lipSync`, `generateAudio`, or `upscaleVideo` (the **Restore Pass**). It decides which references, audio, and duration an item needs.
_Avoid_: endpoint, task, mode

**Model Choice**:
The models a production runs on: per **Model Group** a provider and a catalog model, and optionally another model for a single **Catalog Operation**, in `model_choice` of `project.yaml` (an episode copies its series' `series.yaml`). The user picks it in the board wizard and may change it later on the board (ADR 0078); a shot may override a group or an operation in the storyboard when the user asks for it in a shot round, and the contact sheet shows every override. Each operation runs on the model the choice resolves to (ADR 0062); an agent never picks a model.
_Avoid_: model preset, model role

**Default Models**:
The **Model Choice** a new production of its own (a music video, a series, a meme) starts with, in `config/model-choice.yaml` of the workspace. The board writes it; a change never touches an existing production, and an episode starts from its series' models instead.
_UI (en)_: Default models
_Avoid_: global models, standard models

**Model Catalog**:
The list in `config/models.yaml` of every model coreslopper runs: per model a provider, an id, a label, and per **Catalog Operation** the slug or **ComfyUI Workflow** it sends with its params, price, and length limit, one of them `default: true` per provider and operation. A **Model Choice** picks from it; what the chosen provider cannot do runs on the local default.
_Avoid_: model list, tier

**Model Group**:
One of the four groups a **Model Choice** picks a model for: `image`, `video`, `lipsync`, `audio`. Each has its provider in `providers.<group>`.
_UI (en)_: Images, Video, Lip-sync, Audio
_Avoid_: purpose, kind

**Catalog Operation**:
What a model does, the unit a **Model Choice** resolves: `text_to_image`, `image_edit`, `character_sheet`, `background_removal` (image); `text_to_video`, `image_to_video`, `first_last_frame`, `reference_to_video`, `video_upscale` (video); `lipsync`; `voice`, `voice_design`, `sfx`, `music` (audio). A batch item's **Generation Operation** and role decide its catalog operation; `npm run cli -- models <project>` shows what each one runs on.
_Avoid_: purpose, tier

**Model Role**:
The name in a batch item of what it is for, such as `image.keyframe`, `image.character_sheet`, or `video.lipsync`. With the **Generation Operation** it decides the item's **Catalog Operation**; it never picks a model (ADR 0062). The tiers `video.image_to_video.*` are all image to video.
_Avoid_: model, preset, tier

**Provider**:
What runs the generations of one kind for a project, set in `project.yaml` `providers` (`image`, `video`, `lipsync`, `audio`): a cloud provider (`fal`, `higgsfield`, `topview`), the local provider `comfyui`, the rented provider `vast` (MiniMax H3 Max on a **GPU Rental**), or `mock`. Lip-sync runs on the video provider, except that a Topview project lip-syncs on fal.ai. What the chosen provider has no model for runs on `comfyui`.
_Avoid_: backend, vendor, engine

**GPU Rental**:
One GPU the workspace rents on vast.ai, from renting to shutdown, running vast's ComfyUI image with the MiniMax H3 Max graph and the files of the weights it was rented with, for the `vast` provider. A workspace has at most one; shutting it down destroys it. It costs its hourly price for its running time, which is the workspace's cost, not a project's budget; a clip made on it costs nothing on its own. The user's own ComfyUI server stays the `comfyui` provider.
_Avoid_: cloud ComfyUI, remote server, instance (vast.ai's word for the machine)
_UI (en)_: vast GPU

**Generation Cache**:
The results of earlier generations under `.cache/generations/<cache key>/`, shared by every project and series of a workspace. A generation with the same **Cache Key** reuses the result at no cost as long as its files exist.
_Avoid_: asset store

**Project Budget**:
The `budget_usd` of a project, or the series budget for the canon. Every new paid generation is billed at its planned cost from the **Model Catalog**; the board shows the planned spend, not the provider's invoice. A batch or spend that would exceed it is a hard stop.
_Avoid_: credits, balance

**Asset Package**:
One unit of the assets stage that one stage runner does in a fresh context: a planned component, or one generation batch of AI shots (`asset_batch_size`, default 5). `assets-plan` derives the packages and whether each is done from the project's files – a batch is done when its queue items have passed and its shots name the files they play; the stage is done when every package is.
_Avoid_: work package, part (of a stage)

**Batch Cap**:
The most one generation batch may cost: `batch_cap_usd`, or 30 % of the remaining budget when it is not set, never more than the remaining budget.
_Avoid_: limit, quota

**Generation Queue**:
The list of a project's open generations in `assets/queue.json`, worked by one `queue run` at a time: each item is generated, judged by the art director, and filed at its `out` path once an attempt is approved; a shot's filed clip is also written into the storyboard as the file the shot plays (`asset`); a failed image is requeued with the verdict's fix prompt; an item waits for the items it derives from.
_Avoid_: worker, job list

**Attempt**:
One generated or patched version of a queue item, kept as `attempts/<name>-a<n>` next to its `out` path with its verdict. An item has at most three local attempts and one cloud attempt since it was last replaced. An attempt is approved by a pass verdict or an accept; only an approved attempt is filed. Putting an item back for its next attempt is a requeue.
_Avoid_: retry, version

**H3 Prompt**:
The structured prompt of MiniMax H3 (`h3` in a batch item, for MiniMax H3 Max locally and on `vast`): the shots with their start times, the soundscape, the music, and for reference-to-video the subjects and what each reference keeps. `generate` checks it and writes the text form the model was trained on. On a Pika speed the Max graph takes the Flex or FL2VA prompt instead, which have the same structure; an Ideogram model takes a plain prompt.
_Avoid_: H3 template, six-section prompt

**Camera Shot**:
A named cinematic camera move from the shot library – a dolly zoom, a whip pan, a crash zoom – that a storyboard shot names in `cameraShot`. Its clip starts on the shot's keyframe and runs on the shot's video model, with the camera clause of its recipe in the prompt; on the **Camera Route** `reference` it is rendered on plain MiniMax H3 reference-to-video without a keyframe and without the turbo LoRA.
_Avoid_: camera move (alone: the free-text `camera` direction of a shot), shot type

**Camera Route**:
How a camera shot's clip is made, `cameraRoute` on the shot: `keyframe`, the default, from the keyframe on the shot's video model; `reference`, the opt-in, reference-to-video without a keyframe on MiniMax H3 Max in its R2V or T2V mode, on the settings of the shot's pick.

**Shot Library**:
The camera shots the workspace ships in the `h3-camera-shots` skill: one recipe each with what a viewer sees, the camera clause, the opening framing, the clip length and its pitfalls. Vendored from loopforge's MIT-licensed `minimaxh3-shots-skills`.
_Avoid_: shot catalog, shot presets

**Clip In-Point**:
The second inside a shot's clip where the shot starts showing it (`clipIn`), so a clip longer than its shot plays its best window instead of its beginning.
_Avoid_: offset, trim, start frame

**Blockout**:
A shot planned in 3D before its clip is generated: grey mannequins that stand for the shot's characters and extras, simple props and a camera path, written by the agent as a file per shot (`assets/blockouts/<shot>.json`) and rendered locally into a grey preview and a control video. A storyboard shot plans one with `blockout: true` when a prompt alone cannot place the figures, their moves or the camera reliably.
_Avoid_: previs, layout pass, 3D storyboard

**Mannequin**:
A grey jointed figure of the blockout that stands for one character of the shot or an extra. It moves by mannequin moves along the path the blockout gives it.
_Avoid_: dummy, puppet, avatar

**Mannequin Move**:
A named movement of the workspace's mannequin library – walk, run, sit down, point – that a mannequin plays from a given second in a blockout.
_Avoid_: animation clip, clip (a generated video), action

**Control Video**:
A video rendered from a blockout that steers how a generated clip is laid out and moves, without any of its pixels showing in the clip: a depth video (near is bright), or for pose the blockout's grey preview, from which the workflow's SDPose finds the mannequins' skeletons. The clip is generated on MiniMax H3 with the Fun ControlNet patch.
_Avoid_: control map, guide video, driving video

**Ripple Edit**:
An edit of a clip from one edited frame (`ripple`): the frame at a second is edited as an image, and the Max workflow's Ripple mode renders every frame of the clip again so the change holds from the first frame to the last while motion, timing and sound stay. The result is the next attempt of the clip's queue item.
_Avoid_: video inpaint, edit propagation

**Region Patch**:
An edit of one box of an image that is pasted back with a soft edge (`patch`), so everything outside the box stays unchanged. The result is the next attempt of the image's queue item.
_Avoid_: inpaint, crop fix

**Provider Adapter**:
The small implementation of a **Provider** behind the generation operations. The cloud adapters for fal.ai, Higgsfield, and Topview make stills, edits, text-, image-, and first-last-frame-to-video clips, and lip-sync. The ComfyUI adapter runs tagged workflows on the user's GPU for stills, edits, every clip operation including reference-to-video, lip-sync, audio, and the restore pass. Mock is the deterministic test adapter.
_Avoid_: client, SDK, backend

**ComfyUI Workflow**:
A ComfyUI graph saved with Export (API) in `comfyui/workflows/<name>.json`, shipped with the workspace. A catalog model's operation names it as its `model`. The adapter finds the nodes it fills by **title tags** such as `cs_prompt` and `cs_start_image`; the image tags decide which clip operation the workflow fits.
_Avoid_: UI workflow (the non-API save format, which the adapter rejects)

**Mock Provider**:
A deterministic provider that returns placeholder assets and costs nothing; used by tests, CI, and no-account runs.
_Avoid_: fake

**Cache Key**:
The SHA-256 hash of a canonical generation request: what the provider is sent, the content hashes of its reference and audio files, and the ComfyUI workflow's own hash. It identifies a result in the **Generation Cache**.
_Avoid_: hash

**Stage**:
One isolated step of the pipeline with a contract, outputs, and a completion check.
_Avoid_: step, phase

**Review Mode**:
The project setting that controls whether the pipeline runs autonomously (`auto`) or stops for one final human review before `qa-export` (`final`). The orchestrator makes that stop.
_Avoid_: approval mode

**Hard Stop**:
A condition that fails the running stage and halts the autonomous pipeline: the budget or batch cap would be exceeded, a real provider's credentials are missing, validation or QA fails after the stage's bounded retries, or a user-owned file would be overwritten (`timing.overrides.json`, `project.yaml`, an imported take, the series canon).
_Avoid_: gate

**Stage Runner**:
The isolated subagent or process that executes exactly one stage, or one asset package of the assets stage, and returns a short summary.
_Avoid_: worker

**Stage Reset**:
The explicit action that returns a done, failed, or skipped stage, and every later stage, to pending so they run again after an input change. A running stage cannot be reset.
_Avoid_: rerun

**Stage Attempt**:
One start of a stage. A failed stage resumes with a new stage attempt; a stage reset starts the count again.
_Avoid_: retry, run

**Stage Skip**:
The user's manual decision to mark a stage as not needed for a project, so the pipeline continues after it. No skill or command skips a stage.
_Avoid_: bypass

**Production Phase**:
The coarse state of a whole project, derived from its stage states and shown on the board: `setup` (an interactive stage is open), `ready`, `running`, `failed`, or `done`.
_Avoid_: project stage, project status

**Art Director**:
The automated critic that gives a verdict on every generated image and clip (a clip by its frames), on continuity references, thumbnails, and covers, against the style bible, the character references, and the canon. It also scores bench results against a case rubric; those scores are not verdicts.
_Avoid_: reviewer

**Verdict**:
The art director's judgement of one attempt or image: pass or fail, a score from 0 to 10, its issues, and a fix prompt for the next attempt. Every verdict is recorded in `verdicts.jsonl`; the latest verdict per shot or reference counts. Only a blocking defect fails.
_Avoid_: review, rating

**Blocking Defect**:
An issue that fails a verdict, from a fixed list: a wrong or drifted character identity; a person, creature or robot in a shot that does not match its approved reference or has none; figures at the same distance whose heights contradict the character bible; a look clearly more reduced than the approved neighbouring shots or the plate; a thing that glows, pulses or switches on without the shot asking for it; a decorative effect the shot's description gives no cause (a splash, sudden smoke or steam, a dust burst, sparks); wrong anatomy, a wrong continuity state or attachment or something physically impossible, a missing or wrong named prop, character, or plate, misspelled screen text, a break with an approved neighbouring frame, a recognizable real person or trademark; the keyframe or clip frame of a Short opener (a shot with shortOpener: true) framed as a wide or establishing shot or as a title card, with the subject clearly under half the frame height of the 9:16 crop; a camera shot whose move did not happen as its recipe's "what a viewer sees" describes; a blockout preview missing a character or putting a character out of frame, a move the shot does not ask for, or a camera that does not show the action; a clip with a control video that does not follow a mannequin's place, a move or a camera move; a guide frame that changes the character, the set, the light or the framing of the shot's keyframe; a clip that does not reach a guide frame at its second; an end keyframe that changes the character, the set or the light of the shot's keyframe; a first-and-last-frame clip that does not land on its end keyframe; a continued clip whose first frame visibly jumps from the last frame of its predecessor; a Ripple attempt whose change does not hold from the first frame to the last, or that changes more than the change asks.
_Avoid_: error, fail reason

**Clip Check**:
The art director's judgement of a clip item before it is generated: its prompt, references, keyframe, guide frames and control video, against the designs, the set's plates and the neighbouring shots (ADR 0079). A failed item, or one whose check cannot run, is not generated. The answer is recorded in `clip-checks.jsonl` by the item's content, so an unchanged item is judged once; only the user skips it, with a reason.
_Avoid_: precheck, preflight, verdict (that judges what was generated)

**Verdict Note**:
Any issue in a verdict that is not a blocking defect, such as light, texture, or taste. It never fails a verdict and never causes a new attempt.
_Avoid_: note (alone), minor issue

**QA Checker**:
The automated critic that checks coverage, sync, readability, determinism, and manifest/cost consistency.
_Avoid_: tester

**Render**:
The encoded video of one whole format of a project: `renders/<format>.mp4`, or `renders/<format>.en.mp4` with English subtitles burned in; a meme's subtitles are burned into its `renders/<format>.mp4`. Every format is rendered from the same composition at its own size and the master's frame rate; a derivative is rendered again, never cropped from the master. A music video's sound is the song, followed by its **Post-Credits Track** when it has a post-credits scene, apart from the shots' **Sound Cues**.
_Avoid_: export, video file

**Sound Cue**:
A one-shot sound a shot plays on its own timeline, such as a chime on an incoming message or a slice of a typing take (`motion.props.chimes` of the shot: a project audio file, a time from the shot start, a gain, and optionally where in the file it starts and how long it plays). It never outlasts its shot. The render mixes it over the song or episode track and keeps the mix under the true-peak target.
_Avoid_: chime (except as the storyboard key), sound effect, sfx

**Master Format**:
The format a project is made for, `formats.master` in `project.yaml`: usually 16:9 for a music video and 9:16 for a series. `render` without `--format` renders it, and every check, preview, and fix pass starts with it.
_Avoid_: main format, primary format

**Derivative Format**:
Another format of the same project, from `formats.derivatives`: 9:16, 1:1, or 4:5. It is rendered after the master passes, and a shot whose subject would leave the frame gets a focus point.
_Avoid_: crop, variant

**Render Record**:
The two entries a whole render leaves in `state.json`: the hash of everything it was made from and the hash of the file. A render is current while its props, the song, the asset files, and the renderer's code are unchanged; `release` renders a stale or missing format again.
_Avoid_: render cache, render log

**Preview**:
A render for checks and inspection: a whole format at half scale (`renders/preview-<format>.mp4`), a passage (`--frames`), or one frame (`--still`). A preview is never recorded, never replaces a render, and never goes into the release.
_Avoid_: draft, test render

**Project**:
One music video, one episode, or one meme, stored in `projects/<slug>/`, with its own config, state, artifacts, and budget.
_Avoid_: video, job

**Project Kind**:
What a project produces: `music-video`, `episode`, or `meme`. It decides the project's stages.
_Avoid_: project type, mode

**Template**:
The skeleton copied by `npm run cli -- new` (called from the setup skill) into a new project, one per project kind: `templates/project/` for a music video, `templates/episode/`, and `templates/meme/` (with the meme's `project.yaml` and an empty `pitch.md`).
_Avoid_: boilerplate

**Media Directory**:
The folder outside the workspace that holds a project's large media, set with `CORESLOPPER_MEDIA_DIR` (`{slug}` stands for the project's folder). A project's `assets/` and `renders/` are links into it, so every project path keeps working; a new project is linked when it is created, an existing one with `media-link`.
_Avoid_: media drive, media link (the command)

**Export**:
The final step that produces all format renders, the review report, and the release package; also the optional extraction of a project into its own repository.
_Avoid_: render

**User Reference**:
Material the user hands over for the grilling and the bibles: mood boards, photos of people, places, their own storyboards, video concepts, footage, voice recordings, and links. Listed in `references.yaml` of a project or series canon (kind, subject, note), with the files in `assets/references/`; added in the board's wizard or with `reference add|link`. Not to be confused with the generated references of characters, sets, and props.
_Avoid_: moodboard (one kind of it), input files

**Pose Track**:
The moves of one person in a reference clip as data: per frame of a chosen window, the 17 body keypoints (COCO order) normalized to the source frame, each with a confidence, plus a quality report. Written by `pose-extract` to `assets/poses/<id>.json`; a motion component plays it on a cut-out figure. A motion source only: it holds no image or sound of the clip, and its preview video is for review, never for a render.
_Avoid_: mocap, skeleton (the drawing of one), motion capture

**Review Note**:
A user's free-text remark on one frame or a range of frames of a render, saved by the board's review view in `review/notes/<video-stem>.json` with its frame and time, or a **Shot Note**. A note without a round is a draft note (not a publishing **Draft**); a sent note never changes.
_Avoid_: annotation, comment, feedback

**Review Round**:
The draft notes of one render, or the draft shot notes of the contact sheet, that the user sent to the agent in one click, frozen in `review/rounds/<NNN>.json` with each note's shots and section. The agent answers every note in `<NNN>.replies.json` (`fixed`, `partly`, `not-fixed`, `question`); until a valid replies file answers every note, the round is open and `/video-next` works on it first. An answered round stays answered: the user follows up on a `question` or `not-fixed` reply with a new note in the next round.
_Avoid_: ticket, feedback batch, review pass, submission

**Shot Note**:
A **Review Note** on one shot of the contact sheet instead of a render, saved in `review/notes/contact-sheet.json`: free text, numbered marks (circles on the shot's keyframe, each with its own comment), and optionally a change of the shot's keyframe or video prompt or of its **Model Choice**. The board never writes the change into the storyboard; the agent applies it verbatim in the fix pass.
_Avoid_: annotation, shot comment, edit

**Fix Pass**:
The agent's work on one review round: map the notes to shots, fix, re-render, and answer every note; it ends with the replies. Each round gets exactly one. `review-fix` is the stage runner's label for it, not a stage.
_Avoid_: review-fix (as a term), review stage

## Series and episodes

**Series**:
A set of episodes that share one canon and one series budget, stored in `projects/<slug>/` (marked by its `series.yaml`) beside its episodes. A series is not a project: it has no stages.
_Avoid_: show, season

**Canon**:
What every episode of a series shares: the series bible, style bible, character bible, set bible, and their references. An episode's storyboard and assets stages may add plates, prop references, and character states to it, on the episode's budget; no episode changes or removes an entry.
_Avoid_: lore, shared assets

**Series Budget**:
The umbrella budget of a series: the canon's generations plus every episode's own budget must fit in it. Every series has one, set in `series.yaml`.
_Avoid_: season budget, pooled budget

**Uncommitted Series Budget**:
What is left of a series budget after the canon's spend and every episode's budget; a new episode's budget must fit in it.
_Avoid_: remaining budget, free budget

**Series Bible**:
The written premise, tone, world rules, and episode plan of a series.
_Avoid_: brief, treatment

**Episode Plan**:
The planned episodes of a series, each with a number, a title, and an optional logline.
_Avoid_: season plan, schedule

**Planned Episode**:
An entry of the episode plan. It may have no project yet; an episode whose number the plan does not list is an episode outside the plan.
_Avoid_: unplanned episode

**Canon Gap**:
What a series canon still lacks before episodes can use it: no characters or sets, an on-screen character with neither a character sheet nor a reference image, a set without a reference, or a character without a reference voice.
_Avoid_: missing asset, incomplete canon

**Creative Limit**:
An optional bound a series sets on its episodes, such as episode length or lip-sync shot length. Technical limits of a model are not creative limits.
_Avoid_: constraint, max duration

**Episode**:
One installment of a series: a project of kind `episode` with a number, a script, and its own budget. It copies the series' formats, providers, and brand once, when it is created.
_Avoid_: part, chapter

**Short Episode**:
An episode whose master is at least as tall as wide (9:16, 4:5, 1:1) and whose episode track lasts at most 180 seconds. It is released as one video on YouTube Shorts, TikTok, Instagram Reels, X, and the microsite, with no main video and no Shorts cut from it, and with assets in its own format.
_Avoid_: vertical episode, mini episode, Short (a Short is an excerpt)
_UI (de)_: Short-Folge
_UI (en)_: Short episode

**Vertical Version**:
The 9:16 render of a whole horizontal episode of at most 180 seconds. It is that episode's one Short on YouTube Shorts, TikTok, Instagram Reels, and X, beside the horizontal main video.
_Avoid_: vertical cut, Short (a Short is an excerpt)

**Script**:
The authoritative text of an episode, a meme, or a music video's **Post-Credits Scene**: its scenes and their script lines, in playing order. It is to an episode or a meme what lyrics are to a music video; a music video has one only for its post-credits scene.
_Avoid_: screenplay, treatment, transcript

**Scene**:
A continuous part of a script that plays in one set. It becomes one section of the timing.
_Avoid_: shot, sequence

**Script Line**:
One timed unit of a scene: spoken dialogue, a voice-over, an announcement, an on-screen chat message, a sound effect, or a pause.
_Avoid_: cue, lyric line

**Speaker**:
The character a script line belongs to.
_Avoid_: actor, voice

**Reference Voice**:
A recording of a character's voice with its exact transcript, used to speak that character's lines.
_Avoid_: voice sample, voice model

**Display Rule**:
How a character may appear on screen: full face, silhouette, on a screen only, or as a voice only.
_Avoid_: visibility

**Set**:
A recurring location of a series or a music video with a description, reference frames, and plates. A scene plays in exactly one set.
_Avoid_: location, background, stage (a **Stage** is a pipeline step)

**Plate**:
An empty frame of a set from one fixed camera angle, in the set's light. A keyframe in that framing is an edit of the plate with characters and props inserted.
_Avoid_: background plate, backdrop, location shot

**Meridian**:
The optional local 3D studio (`github.com/hemi1986/meridian`, MIT) that builds set worlds from data files and renders their plates and world shots on the workspace's own GPU, without a provider call. `meridian install` puts the version this workflow pins into the workspace.
_Avoid_: 3D provider (a **Provider** runs generations), renderer (the film's render is Remotion's), studio (alone)

**Set World**:
A set built in 3D for Meridian: the files in `sets/<set>/world/` beside the set's plates – its floor, light, fixtures and moving parts, named by the set in `world`. Plates and world shots of the set are rendered from it, so its geometry and light are the same in every one of them.
_Avoid_: 3D set, venue, level, scene (a **Scene** is a part of a script), world (alone)

**Plate View**:
The camera of a plate on its set's world (`view`): what it looks at and from where. A plate with a plate view is rendered from the set world instead of generated.
_Avoid_: camera angle (the plate's `angle` is its description in words), lens

**World Shot**:
A shot whose picture Meridian renders from the world of its one set (shot source `world`): a clip of exactly the shot's length in the master format's orientation and, when the project also has a format of the other orientation, a second clip with its own camera. It shows no character.
_Avoid_: 3D shot (a motion component may draw in 3D), CG shot, studio shot

**World Direction**:
What the agent asks of Meridian for one world shot, in `assets/worlds/<shot>.yaml`: the camera's target and move, the moves of the set world's parts, effects such as steam, dust or sparks, and the switches of its lights, each timed in frames of the shot or by an anchor.
_Avoid_: blockout (a **Blockout** steers an AI clip), camera plan, shot recipe

**World Render**:
One run that renders every world shot of a production from its set worlds and world directions (`world render`), as a draft or in final quality, and files the clips with a record of what they were rendered from. It is current only while those inputs are unchanged.
_Avoid_: 3D render, build (alone), render (alone: the film's **Render**)

**World State**:
Where the moved parts of a set world stand, and how bright its switched lights are, at the end of an episode's world render – an opened door, a sign that went out. The next episode that plays in the set starts from it.
_Avoid_: continuity (a **Continuity Reference** pins a shot's look), save state

**Prop Reference**:
The one look of a recurring object (shape, colour, what is attached), with reference images every shot showing it uses.
_Avoid_: prop asset, item

**Character State**:
A named look the story puts a character in from some shot on, such as an open hatch, a plugged-in cable, or headphones, with the reference image every such keyframe derives from.
_Avoid_: outfit, variant, pose

**Take**:
The audio of one audible script line (spoken or sound effect), generated, recorded by the user, or copied from the sound library, and registered in the take registry.
_Avoid_: clip, recording, segment

**Take Registry**:
The record of the takes and ambience of an episode, a meme, or a music video's **Post-Credits Scene** (`takes.json`): per take its source (generated, imported, or a library sound), length, the hash of what it was made from, and the hash of its file.
_Avoid_: take list, audio index

**Take Status**:
Whether a take still fits its script line: current, missing, stale (its line changed), replaced (someone swapped the file), or unregistered (a file without an entry). A replaced, unregistered, or stale imported take stops the voice track.
_Avoid_: take state

**Voice Track**:
The stage of an episode, a meme, or a music video with a **Post-Credits Scene** that makes the takes and ambience: it generates what is missing or stale and keeps every imported take.
_Avoid_: speaker stem, episode track

**Ambience**:
The background sound of a scene, such as room tone or machine hum, laid under its takes; its prompt is the scene's `atmo` field. In the episode track it fills its whole scene, looped without gaps, and crossfades into the next scene's ambience.
_Avoid_: background music, soundscape, atmo

**Episode Track**:
The finished audio of an episode or a meme, mixed from its takes, ambience, and optional music by the effective timing, together with its speaker stems. It takes the place of the song. A music video's post-credits scene gets a **Post-Credits Track** instead, which follows the song.
_Avoid_: soundtrack, song, mix, voice track

**Speaker Stem**:
The episode track reduced to one speaker's takes, at full length; the driving audio for that character's lip-sync.
_Avoid_: dialogue stem

**Subtitles**:
The text of the spoken and chat lines, timed by the effective timing, as the project's subtitle language says: English for an episode (the translation `text_en`, or `text` itself in an English project), as spoken (`text`, in the project's language) burned in for a meme, or off. An sfx line adds a cue only for on-screen text it names in English, so a meme's cues are its spoken and chat text.
_Avoid_: captions, lyrics

**Subtitle Language**:
What a project's burned-in subtitles show, set as `subtitles` in `project.yaml`: `spoken` (the words as spoken, in the project's language; a meme's default), `en` (English, an episode's default), or `off`. A meme accepts `spoken` or `off`; English subtitles for a meme are not supported yet. `de` was the old name of `spoken` (ADR 0064).
_Avoid_: caption language, subtitle mode

## Memes

**Meme**:
A standalone vertical video of about 15 seconds (at most 30) built on one punchline, made for TikTok, YouTube Shorts, and Instagram Reels: a project of kind `meme`. Its audio is built from a short script like an episode's, its characters come from the character library or its own character bible, and it belongs to no series. Its stages are `setup` ✋, `script` ✋, `style-character`, `voice-track`, `episode-track`, `storyboard`, `assets`, `assembly`, `qa-export`; `episode-track` refuses a track over 30 seconds as a hard stop.
_Avoid_: meme clip, short, reel, clip
_UI (de)_: Meme
_UI (en)_: Meme

**Pitch**:
The idea and the setting of a meme in the user's words, entered in the board's wizard (`pitch.md`). It is where the grilling starts, not a decision: the script may end up far from it.
_Avoid_: brief, concept, logline

**Sound Library**:
The workspace's collection of recurring meme sounds, in `library/sounds/<id>/`, maintained by the user. The agent picks from it when it writes a meme's script; a sound is used as it is, never generated again.
_Avoid_: sound database, soundboard, SFX folder

**Library Sound**:
One entry of the sound library: an audio file with its title, what it is typically used for (`use when`), tags, its measured length and loudness, and optionally its cue, a trim, its source, its licence, and the credit text a licence that asks for attribution needs.
_Avoid_: sample, sound effect (a generated **sfx** line), jingle

**Sound Cue**:
The moment inside a library sound where it lands, such as the hit of a boom, in seconds from the sound's (trimmed) start. Timing places the sound so its cue sits where the script wants the punch.
_Avoid_: hit point, sync point, onset (an **Onset** is detected in a song)

## Model bench

**Model Bench**:
The fixed comparison of generation models and servers on scenes from past projects, run in the workspace and stored in `bench/`. It informs model choices; it never produces project assets.
_Avoid_: test suite, eval, benchmark project

**Bench Case**:
One scene that once broke or was hard, with its prompt, seed, inputs, known good result, the failure it stresses (`focus`), and rubric, in `bench/cases/<id>.yaml`. A case is a fixed input, not a recommended prompt.
_Avoid_: test, scenario, shot (a **Shot** belongs to a storyboard)

**Bench Set**:
A named selection of bench cases, such as `core` (every case), `smoke` (a quick check that a target works at all), or `portrait`. A case belongs to one or more sets.
_Avoid_: set (a **Set** is a location), suite

**Bench Target**:
A named way to run operations: a provider, a ComfyUI workflow or model slug per operation, its params, and optionally another ComfyUI server. A target runs only the operations it lists; a case it cannot run is skipped, not failed.
_Avoid_: model, backend, config

**Bench Fixture**:
A media file a bench case needs (keyframe, reference, vocal segment, known good result), copied from the projects of the workspace, or of another workspace, by `bench import`. Fixtures are never committed.
_Avoid_: asset, sample

**Known Good Result**:
The result the source project accepted for a bench case, shown beside every target's result as the bar to meet, not a target to copy. A case without one loses only that column.
_Avoid_: golden, reference (a reference is an input)

**Bench Run**:
One execution of selected bench cases on selected bench targets, stored in `bench/runs/<id>/` with its results, scores, ratings, and comparison page. A run is extended by running again with its id.
_Avoid_: job, batch

**Bench Result**:
The outcome of one bench case on one bench target for one seed: ok, refused, error, or skipped, with its files, time, cost, size, VRAM peak, and, when asked for, whether a second render gave the same bytes and the word error rate of its speech. A refusal is a result; an error is not scored.
_Avoid_: generation, attempt (an **Attempt** belongs to the generation queue), cell

**Frame Strip**:
A row of frames of a bench result's clip at the case's positions, the first thing the art director and the user look at.
_Avoid_: contact sheet (a **Contact Sheet** belongs to a storyboard), thumbnails

**Rubric**:
The weighted criteria of a bench case, each naming one observable way the scene fails, scored 0 (fail), 1 (weak), or 2 (pass) by the art director.
_Avoid_: checklist, test

**Bench Score**:
The art director's points for one bench result against the case's rubric, with a pass, weak, or fail outcome and a note that names the frame and the failure. A bench score is not a **Verdict**: it never files or requeues anything.
_Avoid_: verdict, rating

**Rating**:
The user's own 1-5 grade of a bench result, with an optional note, given on the comparison page and exported as `ratings.json`. The user's ratings break ties between bench scores.
_Avoid_: score (the art director's rubric result), grade, stars

**Bench Budget**:
The `budget_usd` of the bench in `bench/bench.yaml`, with its spend in `bench/state.json`, separate from every **Project Budget**. A bench run whose estimate exceeds it is refused before the first call.
_Avoid_: project budget, credits
