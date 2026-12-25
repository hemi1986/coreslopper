# Pipeline Runbook

This page is the stage-by-stage operating manual. The project is autonomous by default; these are the commands a human or an agent runs when a stage needs attention.

## Before the pipeline

Create a workspace and a first project with the onboarding CLI:

```bash
npx coreslopper init my-video
cd my-video
npm run cli -- doctor
```

The wizard installs dependencies and stores optional `FAL_KEY` and Higgsfield credentials in `.env`. Open Claude Code in the workspace and run `/new-video` (or `/new-video my-video` for the project the wizard created). See [onboarding.md](onboarding.md) for flags and troubleshooting.

## Stage IDs

`setup`, `brief`, `treatment`, `audio-analysis`, `style-character`, `storyboard`, `assets`, `assembly`, `qa-export`. A music video with a post-credits scene adds `voice-track` and `post-credits-track` between `style-character` and `storyboard`; see [Post-credits scene](#post-credits-scene). An episode and a meme have their own lists; see [Episodes](#episodes) and [Memes](#memes).

The first three are **interactive**: the `new-video` skill runs them in the main session with the user. `/video-next` refuses to start while one of them is open and points back to `/new-video <slug>`. Every later stage runs autonomously in a fresh `stage-runner`.

A question whose answer needs the user's eyes or ears – which voice, which sound, which of several takes – goes to the board's agent panel (`ask`, skill `board-questions`, [board.md](board.md#the-agent-panel)). The interactive skills ask there (`new-series` and `character-bible` for a voice, `new-meme` for a sound), and so does a `review-fix` runner when a note asks for options or a fix left several passed candidates; every other question stays in the conversation. The autonomous stages decide with the art director and ask nothing.

The song always exists already. There is no lyric-writing or song-generation stage.

## 1. Setup

- Skill: `new-video`, or the board's wizard for the same steps ([board.md](board.md#new-projects))
- Input: project data, pasted lyrics, the song at `audio/song.wav` and the vocal stem at `audio/stems/vocals.wav`, and optional user references (`references.yaml`, files in `assets/references/`)
- Output: `project.yaml`, `lyrics.txt`, `song.json`, `audio/song.wav`, `audio/stems/vocals.wav` (optional)

```bash
npm run cli -- new my-video --budget 50 --title "My Video" --visual fal
# user pastes lyrics → lyrics.txt with section tags
# user drops audio/song.wav and audio/stems/vocals.wav
npm run cli -- import-song projects/my-video
npm run cli -- stage-done projects/my-video setup --outputs lyrics.txt,song.json,audio/song.wav
```

`import-song` uses WAV files as they are and converts another format with the same name (`song.mp3`, `stems/vocals.flac`, …) to 48 kHz WAV. It merges path, duration, and stem status into `song.json`, keeping the title, artist, language, and rights the skill wrote, and warns when stem and mix differ in length. Pass `--song <file>` or `--vocals <file>` to import from elsewhere. Loudness normalization stays a separate, optional step: `npm run cli -- normalize-audio`.

Completion: every lyric line under a confirmed section tag, `audio/song.wav` exists, `song.json` records language and rights.

## 2. Brief

- Skills: `grilling`, `video-brief`
- Input: `project.yaml`, `lyrics.txt`, `song.json`, the user's answers, brand kit
- Output: `brief.md`

Completion: topic, source, audience, length, formats, style, constraints, success criteria; budget and formats match `project.yaml`; the grilling frontier is empty.

## 3. Treatment

- Skills: `grilling`, `video-treatment`
- Input: `brief.md`, `lyrics.txt`, brand kit
- Output: `treatment.md`

Completion: one-sentence core idea, visual world, section-by-section dramaturgy, explicit shot mix; the user accepted it.

## 4. Audio analysis

- Skill: `audio-analysis`
- Input: `audio/song.wav`, `audio/stems/vocals.wav` (optional), `lyrics.txt`
- Output: `timing.json`, `timing.report.md`

```bash
cd scripts/audio-analysis
uv sync
uv sync --extra asr --extra stems   # WhisperX + Demucs
uv run python analyze.py --project ../../projects/my-video --device cuda
cd ../..
npm run cli -- validate projects/my-video
```

Completion: timing validates; sections cover the song; low-confidence boundaries reviewed; overrides untouched.

## 5. Style & character bible

- Skills: `style-bible`, `character-bible`
- Input: brief, treatment, brand kit, model config
- Output: `style.yaml`, `characters.yaml`, character sheets/refs, character states; `sets.yaml` with sets, plates, and props when AI shots return to the same place or object

Completion: style validates; every storyboard style key exists; every recurring character has a sheet and reference image; every plate, prop, and character state has a reference image; art-director passes each on its own.

Plates, prop references, and character states are the continuity references ([ADR 0025](adr/0025-plates-props-character-states.md)): a plate is an empty frame of a set from one fixed camera angle, a prop reference the one look of a recurring object, a character state a named look the story puts a character in (hatch open, cable plugged in). Shots name them in `refs.plate`, `refs.props`, and `refs.states`, and keyframes in a plate are edits of it.

Characters from the workspace's character library ([ADR 0034](adr/0034-character-library.md)) arrive in `characters.yaml` with `library: <id>`, taken during setup or the brief (`character use`, or the board); the character bible keeps their sheet and references and adds what this video needs. `stage-done … style-character` takes the finished characters back into the library.

Sets from the workspace's set library ([ADR 0052](adr/0052-set-library.md)) arrive in `sets.yaml` with `library: <id>`, taken during the brief or while grilling (`set use`, or the board's set page); the set bible keeps their references and every plate and adds what this production needs on top. `stage-done … style-character` takes the finished sets back into the library.

## 6. Storyboard

- Skill: `storyboard`
- Input: treatment, effective timing, style, characters, sets
- Output: `storyboard.yaml`, `storyboard.md`, `review/contact-sheet.svg`; new plates, props, or character states the story needs, appended to `sets.yaml` and `characters.yaml`

```bash
npm run cli -- validate projects/my-video
npm run cli -- contact-sheet projects/my-video
```

A project that cuts Shorts marks at least three **Short openers** (`shortOpener: true`) on three different hook lines; the stage reads `learnings/shorts.md` before it picks them and names the past result each opener applies in the "Applies" column of `storyboard.md`; the art director judges their keyframes in the 9:16 crop, the contact sheet marks them, and `qa-export` cuts the Shorts there ([ADR 0066](adr/0066-shorts-open-on-hook-lines.md)).

Completion: schema, anchors, coverage, references (including plates, props, and states), source rules, highlights, and chaining all pass; the Short openers are marked; contact sheet exists.

## 7. Asset production

- Skills: `remotion-motion`, `ai-clips`, `footage`, `world-shots`
- Input: storyboard, style, characters, model config
- Output: components, keyframes, clips, footage proxies, `assets/manifest.jsonl`, and for world shots the world directions and the world render in `assets/worlds/` ([Set worlds and world shots](#set-worlds-and-world-shots))

```bash
npm run cli -- estimate --role image.keyframe --units 8 --project projects/my-video
npm run cli -- generate projects/my-video --batch assets/batches/scene-01.json
```

A motion figure that moves like a person in a reference clip plays a pose track instead of keyed motion ([ADR 0054](adr/0054-pose-tracks-from-reference-clips.md)). The clip is a motion source only:

```bash
npm run cli -- pose-extract projects/my-video --input assets/references/dance.mp4 --name dance-a --from 0:12 --to 0:26 --preview
```

It writes `assets/poses/dance-a.json` (COCO-17 keypoints of one tracked person per frame, normalized, with confidence) and prints a quality report: detection rate, confidence per limb, jitter, people in frame, camera cuts, and gaps. The first run installs the Python engine in `scripts/pose/` and downloads the RTMPose models into `.cache/pose/models/`.

Each operation runs on the model the project's **Model Choice** resolves to in `config/models.yaml` (ADR 0062; `npm run cli -- models projects/<slug>` prints it). On a Higgsfield project lip-sync runs on Higgsfield Speak v2 unless `providers.lipsync` names another provider (fal.ai OmniHuman is cheaper for short lines, see [providers.md](providers.md#lip-sync)). With `providers.video: comfyui`, clips and lip-sync render locally from `comfyui/workflows/` at $0 ([comfyui/README.md](../comfyui/README.md), [ADR 0053](adr/0053-local-lipsync-by-default.md)); `new` writes `providers.lipsync` into `project.yaml`, so set it to `fal` there to lip-sync in the cloud.

Before a clip item is generated, the art director judges what it hands to the model – prompt, references, keyframe, control video – beside the neighbouring shots (the **Clip Check**, [ADR 0079](adr/0079-check-a-clip-item-before-it-is-generated.md)). `queue run` and `generate` both do it, in the background beside the generation. An item it fails is not generated: in the queue it waits as `needs-fix` with its issues, `generate` names it and exits 1 after the batch's other items. A check that cannot run (no `claude`, a timeout) holds the item as `error`. The mock provider is not checked. An unchanged item is judged once; `queue retry … --skip-check "<reason>"` or `generate … --skip-check "<reason>"` is your recorded decision to generate it all the same.

The storyboard says what a shot plays: an `ai-clip` shot in its `asset`, a mixed shot in the `asset` of its AI-clip layer. When the queue files a shot's approved clip at `assets/clips/<shot>.mp4` (a pass verdict, `queue accept`, a lip-sync item), it writes that path into `storyboard.yaml`, checked as the hook checks the file and without touching anything else in it; a Ripple with `--replace` does the same for the clip it replaces. A shot that names another file (a still, another shot's clip) keeps it. When the storyboard cannot take the path (it does not validate, or the shot is gone), the clip stays filed, the queue log and the end of `queue run` say why, and the batch stays open.

Three checks hold the stage to that:

- `assets-plan` reports a batch done only when every queue item of its shots has passed and each of those shots names a file that exists. `asset path not written: <shots> (run queue assets <project>)` means the clip is filed but not named; `no asset` means there is no filed clip to name; `asset file missing` names the path.
- `validate` refuses an AI shot without a file to play once `assets` is done, and warns about a filed clip the storyboard does not name while the stage runs. The hook (`validate-file`) does not block such an edit, so a fix pass can add a shot before its clip exists.
- `qa` fails its `Assets` check for an AI shot without an `asset`.

```bash
npm run cli -- queue assets projects/my-video   # writes the path of every filed clip the storyboard does not name; generates nothing
```

`queue assets` repairs a project whose clips were filed without their paths, as 0.25.0 left them: every asset package done, every clip filed, and an "ASSET PENDING" placeholder for every AI shot in the render. Running a package's `queue run` again writes its paths too. A mixed shot's AI-clip layer without an `asset` of its own plays the shot's `asset`, as storyboards before the layer field wrote it; the checks count that as named.

The renderer has no fallback to `assets/clips/<shot>.mp4` for a shot that names nothing, on purpose: a file at that path may be a clip the user replaced by a still or another shot's clip, a mixed shot's layers could not tell which of them it belongs to, and QA, the contact sheet, the board and the release credits all read the storyboard, so a render that guessed would show something they do not know about. `render` prints which AI shots draw the placeholder instead.

Completion: every shot has its source asset or a documented reason; every AI shot names the file it plays; every character shot used references; a shot with `refs.plate` has a keyframe edited from its plate, with its states and props as references; manifest and budget reconciled; art-director passes.

### Set worlds and world shots

Optional, with [Meridian](adr/0075-meridian-as-an-installed-tool-for-set-worlds.md), a local 3D studio that renders on the workspace's GPU without a provider call. The part `## Set worlds` of the treatment or the series bible says which set is built in 3D and what for. The `set-world` skill builds it in `style-character` and renders its plates. The storyboard plans a shot of source `world` only in a set listed for world shots; the `world-shots` skill writes one world direction per such shot and renders them all in one world render.

```bash
npm run cli -- meridian install                       # once per workspace; optional
npm run cli -- meridian status --json                 # ready, or why not
npm run cli -- meridian run -- catalog --json         # Meridian's own command line
npm run cli -- world plates projects/my-video --set server-room --plan
npm run cli -- world plates projects/my-video --set server-room
npm run cli -- world shots projects/my-video --json   # frames and anchors per world shot
npm run cli -- world render projects/my-video --plan  # solve every camera, render nothing
npm run cli -- world render projects/my-video --draft # 640x360
npm run cli -- review-image projects/my-video --world shot-007
npm run cli -- world render projects/my-video         # final quality
```

| Files | What they hold |
|---|---|
| `sets/<set>/world/` | The set world: the venue file and its prefab libraries |
| `sets/<set>/plates/<plate>.png`, `sets/<set>/world-plates.json` | The rendered plates and the record of what they were rendered from |
| `assets/worlds/<shot>.yaml` | A world shot's world direction, written by the agent |
| `assets/worlds/<shot>.16x9.mp4`, `<shot>.9x16.mp4`, `render.json`, `stage.json` | The clips of the world render, its record, and Meridian's stage record |
| `review/worlds/plates.html`, `shots.html` | Meridian's plan viewers |

A final world render takes about 2 s a frame and orientation at 1920x1080 on a recent mid-range GPU, and never runs beside a local generation batch: Meridian and a local ComfyUI share one GPU. After a new world render, the film is rendered again. An episode's world render continues from the earlier episode that used the same set, unless it runs with `--fresh`.

Installation, the GPU under WSL, continuity across episodes, limits, and licenses: [meridian.md](meridian.md).

## 8. Assembly

- Skill: `assembly-render`
- Input: validated storyboard, assets, audio
- Output: `renders/preview-<master>.mp4` (`16x9` for a 16:9 master), then master/derivatives

```bash
npm run cli -- render projects/my-video --format 16x9 --preview
npm run cli -- render projects/my-video --format 16x9
npm run cli -- render projects/my-video --format 9x16
npm run cli -- render projects/my-video --format 1x1
```

Completion: preview plays with the song; master is 1080p30 H.264; derivatives use designed layouts; no clipping.

### Review notes and rounds

The user watches renders in the board's review view (`npm run cli -- board`, tab **Review**), leaves notes on exact frames or ranges, and sends them to the agent as a **review round** ([ADR 0032](adr/0032-web-review-rounds.md), [board.md](board.md#review)). The round is frozen in `review/rounds/<NNN>.json` with each note's shots and section; `status` prints a `Review:` line while it is open, and `/video-next` answers it before any stage: a `review-fix` runner follows `assembly-render`, re-renders the preview, and writes one reply per note to `review/rounds/<NNN>.replies.json`, which the board shows beside the notes. A round from the board's contact sheet (`source: contact-sheet`, no render) is answered the same way, starting with `review-apply`, which writes each note's prompt and model change into `storyboard.yaml` verbatim; its marks are repaired as regions of the keyframe (`patch`), the changed shots are generated again, and a render is redone only when it shows a changed shot. A round sent while a session runs reaches it after its current tool step, through the workspace hook `announce-rounds.mjs`.

Draft notes live in `review/notes/<video-stem>.json` until they are sent. No stage waits for them.

## 9. QA & export

- Skill: `video-qa`
- Input: all renders, manifest, state, generated stills, brief, lyrics, `song.json`, the `release:` block of `project.yaml`, and `config/channel.yaml` if present
- Output: `review/report.md`, `review/upload.yaml`, and the release folder `renders/release/`

A project with `distribution: internal` in `project.yaml` is never released publicly (a teaser sent by mail or chat; `new <slug> --distribution internal` or the wizard's box writes it, and unset is `public`). Its `qa-export` ends after the render checks: no thumbnails, Shorts, upload texts, or release package, and `qa` runs none of those checks, so READY rests on the renders. `release` refuses such a project and the board lists it, once every stage is done, as "Done – not released publicly" without a release tab; an approval of it is refused before its `project.yaml` or release status changes. Everything below is for a public project.

Once the master passes, the skill makes three YouTube thumbnails: the main character, the cameo or key scene, and the ensemble. The agent picks the stills and writes the hook; the `thumbnail` command composes each image deterministically with the brand fonts and the style bible's palette, as a 1280x720 sRGB JPEG under 2 MB. The art director reviews all three ([ADR 0018](adr/0018-thumbnails.md)).

Then it builds the rest of the release package ([ADR 0019](adr/0019-release-package.md), [ADR 0024](adr/0024-release-folder-manual-distribution.md)). The agent picks three Short hook lines (the lines with the title, the punchline or the strongest image; the intro only when it is the hook), reading `learnings/shorts.md` first and naming the past result each one applies in `hook.applies`, each Short starting on its line and ending on a downbeat, 10–20 s by default; the `short` command cuts them from `renders/9x16.mp4`, frame-accurately, with a fade-out or, with `--loop`, as a loop cut of whole bars, and refuses more than 60 s and a window that ends after the song. `short-opening` judges each cut's first two seconds: on `SWIPE` the agent cuts again at most twice, then drops the Short and writes `shorts_note` ([ADR 0066](adr/0066-shorts-open-on-hook-lines.md)); `qa` fails a Short without a `STAY` verdict or a hook, and warns for a hook without `applies` once `learnings/shorts.md` lists a measured Short. Each Short gets a 1080x1920 thumbnail (`thumbnail --format 9x16`), the song a 3000x3000 cover (`thumbnail --format 1x1`, artist and title only). The agent writes every platform's texts into `review/upload.yaml` in the project's language: YouTube title, description, tags, pinned comment, and community post; per Short the YouTube, Instagram, and TikTok texts; the Spotify Artist Pick and pitch; the announcement a week before; the X post; the LinkedIn decision (post or skip, from the song's theme) and post; and the microsite page texts ([ADR 0028](adr/0028-release-board-and-calendar.md), platform rules in [release-platforms.md](release-platforms.md)). Then `release` plans the release calendar and assembles the folder:

```text
renders/release/
  README.md            what goes where, the order, the open TODOs
  manifest.json        every file with size, SHA-256, specification, source
  video/               <slug>-<format>.mp4 for every format, <slug>.<lang>.srt
  thumbnails/          thumb-1.jpg … thumb-3.jpg (1280x720)
  shorts/              <name>-9x16.mp4 + <name>-thumb.jpg
  audio/               <artist> - <title>.wav (PCM 16/24 bit, ≥ 44.1 kHz, stereo, no normalisation)
  streaming/           cover-3000x3000.jpg, canvas-9x16.mp4 (3–8 s, silent loop), lyrics.txt, lyrics.lrc
  texts/               youtube.md, shorts.md, instagram.md, tiktok.md, spotify.md, x.md, linkedin.md, release-plan.md
  calendar.ics         the release calendar for a calendar app
  microsite/           <slug>.json: the song page data for the artist microsite (schema/microsite-song.schema.json)
```

The release calendar `review/calendar.yaml` takes the next free release day and Short slots under the workspace's `config/release-schedule.yaml` (default: Friday, the song at 00:00 and the video at 18:00 as a Premiere, distributor T−21, pitch T−14, announcement T−7, Shorts Mo/We/Fr with songs interleaved, no releases on Christmas and New Year; time zone of the computer unless set), so no two projects collide. `release.release_date` in `project.yaml` wins; without it the date is a proposal. Times already planned stay; `calendar --replan` plans again.

`npm run cli -- board` serves the workspace's page; its release view covers every release folder: per platform the posts with their files, the texts to copy with counters, the settings to check, and the links; the calendar of all projects with an `.ics` export. The user ticks off what is posted and enters live URLs (`review/release-status.json`); the live YouTube URL fills the link in the X and LinkedIn texts and the microsite data. A project finished before the calendar existed, or a song that is already out, joins through the `release-backfill` skill: it records what is published, writes the missing texts, plans the open slots, and marks the past done (`calendar --done-until`).

**Approve release** on the board hands the release to the release autopilot ([ADR 0029](adr/0029-release-autopilot.md), [publishing.md](publishing.md#release-autopilot)): `release-run`, on the timer `release-timer install` sets up, posts each event a platform API can post at its calendar time and leaves the rest on the board. Nothing in the pipeline approves a release or runs the autopilot.

`release` renders a format only when it is missing or stale (its inputs hash in `state.json` changed), hardlinks or copies every other file, converts the song only when it is not already a deliverable WAV, cuts the canvas from a lyric-free window near the first chorus with a crossfaded seam, and rewrites only its own files. Missing release facts (songwriters, genres, AI credits, release date) and `<ID>` links from `config/channel.yaml` become TODOs in `README.md` and in the texts; they never fail the stage. `review/upload.md` stays as a pointer to the folder.

```bash
npm run cli -- thumbnail projects/my-video --still assets/image/keyframe/<hash>-0.png \
  --text "THE HOOK|OF THE SONG" --tag LIVE --layout left --focus 0.6,0.35 \
  --out projects/my-video/renders/thumbnails/thumb-1-hero.jpg
npm run cli -- short projects/my-video --from line:l12 --to downbeat:20 --name M2-klick
npm run cli -- thumbnail projects/my-video --format 9x16 --still assets/image/keyframe/<hash>-0.png \
  --text "THE HOOK" --out projects/my-video/renders/shorts/M2-klick-thumb.jpg
npm run cli -- thumbnail projects/my-video --format 1x1 --still assets/image/keyframe/<hash>-0.png \
  --text "ARTIST|TITLE" --out projects/my-video/renders/cover-3000x3000.jpg
npm run cli -- release projects/my-video              # renders/release/; --canvas-from <anchor>, --no-render
npm run cli -- upload-text projects/my-video          # review/upload.md, a pointer to the folder
npm run cli -- qa projects/my-video                   # PASS / FAIL / TODO per release check
```

The distributor upload stays manual: `texts/spotify.md` lists the form in the distributor's order. A fixed release date and an editorial pitch need at least three weeks' lead time (on DistroKid, a chosen date needs Musician Plus).

Completion: schema, assets, sync, readability, determinism, budget reconciliation, all formats, and the release package pass; the remaining TODOs are facts only the user can give.

## After the pipeline: publish

Uploading is not a stage: `/video-next` ends with `qa-export`, and the user runs `publish` when they want to ([ADR 0023](adr/0023-publish-command.md)). It uploads the main video and the Shorts to YouTube as private videos (or scheduled with `--schedule`) and the Shorts to TikTok as inbox drafts, from `review/upload.yaml`. Nothing becomes public; the user reviews each upload and publishes it on the platform.

```bash
npm run cli -- publish-auth youtube                 # once per workspace; opens the browser
npm run cli -- publish-auth tiktok
npm run cli -- publish projects/my-video --dry-run  # plan, limits, quota; no network calls
npm run cli -- publish projects/my-video            # upload what is not uploaded yet
npm run cli -- publish projects/my-video --only Z2-chorus --platform tiktok
```

Every attempt goes into `review/publish.json` with the file hash; a second run skips what is already uploaded with the same file (`--force` uploads again). A YouTube batch that would exceed the daily quota stops before the first upload. After the run, `publish` prints the manual steps: the related video of each Short in YouTube Studio, and the TikTok caption to paste. Setup of the Google Cloud project and the TikTok app: [publishing.md](publishing.md).

## Running the demo

```bash
npm install
npm run demo:audio
npm run cli -- validate projects/demo
npm run cli -- contact-sheet projects/demo
npm run cli -- render projects/demo --format 16x9
```

To exercise the Python analyzer without changing the committed timing fixture:

```bash
npm run demo:analyze
```

The demo is motion-only and uses no paid provider. It is the fastest way to check the pipeline and the renderer.

## Post-credits scene

A music video may end with a post-credits scene after the song ([ADR 0063](adr/0063-post-credits-scene.md)): at most 30 seconds of its own sound, built from `script.yaml` like a meme's script (speech in the song's language, sound effects, library sounds, pauses, ambience; no subtitles, no music). With a scene the stages are:

`setup` ✋, `brief` ✋, `treatment` ✋, `audio-analysis`, `style-character`, `voice-track`, `post-credits-track`, `storyboard`, `assets`, `assembly`, `qa-export`.

- **Treatment.** `new-video` asks for the scene at the end of the treatment, grills it with the user, picks its sounds from the sound library as `new-meme` does, and writes a section "Post-credits scene" into `treatment.md` and the scene into `script.yaml`. The hook checks every edit of `script.yaml` like a meme's (library sounds, known lengths within 30 seconds, scene ids apart from the song's section ids) and records the accepted scene in `state.json`, which adds the two stages.
- **Style and characters.** `style-character` writes the scene's sets and speakers into the bibles and gives every speaker a reference voice (a voice design from the character's description, or the user's recording; never the song's vocal stem). From then on the hook checks the scene's speakers and sets against the bibles.
- **Takes and track.** `voice-track` makes the scene's takes and ambience as for a meme; `post-credits-track` places them one after another into `audio/post-credits.wav`, levelled to the song's integrated loudness under `render.true_peak_dbtp`, writes `timing.post-credits.json` and the speaker stems in `audio/stems/post-credits/`, and stops on a track over 30 seconds. The song's `timing.json` and WAV stay as they are; the effective timing appends the scene's sections and lines at the song's end.
- **Storyboard and render.** The storyboard covers the song and then the scene; shots in the scene anchor to its sections and lines, and lip-sync is allowed from a speaker's stem. Every render plays the song, then the track. The contact sheet groups the scene's shots under "Post-Credits Scene", and the production card shows the scene's length.
- **Release.** The song's WAV, the Shorts, the canvas, and the lyrics stay song only: `short` refuses a window that ends after the song. YouTube gets a chapter for a scene of 10 seconds or more.
- **Change or remove.** The agent edits `script.yaml` when the user asks; a changed scene returns every stage from `storyboard` on to pending. `npm run cli -- post-credits remove projects/<slug>` deletes the scene and its two stages. Once the release has started (a calendar event ticked off or with a live URL) the hook and `post-credits remove` refuse every change.

```bash
npm run cli -- validate-file projects/my-video/script.yaml   # what the hook runs on every edit
npm run cli -- voice-track projects/my-video
npm run cli -- post-credits-track projects/my-video
npm run cli -- post-credits remove projects/my-video          # the scene and its two stages are gone
```

## Episodes

An episode of a series is a project with `kind: episode` (see [ADR 0016](adr/0016-episode-projects.md)). Its canon (style, characters, sets) lives in `projects/<series>/`; its audio is built from `script.yaml` instead of a song. The stages:

`setup` ✋, `script` ✋, `voice-track`, `episode-track`, `storyboard`, `assets`, `assembly`, `qa-export`.

The `new-episode` skill runs the two interactive stages: it creates the project and grills the user into `script.yaml`. `/video-next <slug>` then runs the autonomous stages, and `/series-status <series>` (`npm run cli -- series-status <series>`) shows every episode of the series.

```bash
# setup: formats, providers, and brand are copied from series.yaml
npm run cli -- new night-desk-02 --kind episode --series demo-series --episode 2 --budget 20
# script: the skill writes script.yaml; check it at any time
npm run cli -- validate-file projects/night-desk-02/script.yaml

# voice-track: takes for audible lines, ambience per scene
npm run cli -- import-takes projects/night-desk-02     # optional: own recordings in audio/lines/<line-id>.*
npm run cli -- voice-track projects/night-desk-02 --dry-run
npm run cli -- voice-track projects/night-desk-02

# episode-track: placement, timing.json, audio/episode.wav, speaker stems
npm run cli -- episode-track projects/night-desk-02
npm run cli -- validate projects/night-desk-02

# storyboard and assets as for a music video; an sfx line whose action is on screen
# then takes its sound from the clips under it, and the episode track is mixed again:
npm run cli -- clip-audio projects/night-desk-02 --line l07
npm run cli -- episode-track projects/night-desk-02

npm run cli -- render projects/night-desk-02 --preview          # master format, e.g. renders/preview-9x16.mp4
npm run cli -- render projects/night-desk-02                    # renders/9x16.mp4
npm run cli -- render projects/night-desk-02 --subtitles en     # renders/9x16.en.mp4
npm run cli -- subtitles projects/night-desk-02                 # renders/night-desk-02.en.srt
npm run cli -- qa projects/night-desk-02
```

- **Takes.** `takes.json` (tracked) records each take's source, duration, text hash, and file hash. `voice-track` generates only missing or stale generated takes; a recording the user swapped in, or an imported take whose text changed, stops the stage until the user runs `import-takes` or deletes the file.
- **Speech levelling.** `episode-track` measures every speech take (`dialogue`, `voiceover`, `announcement`) as it enters the mix and mixes it at the gain that brings it to `render.speech_lufs` (default -20 LUFS), so voices from different sources sit at one loudness; it prints each take's measured loudness and gain. The take files and `takes.json` stay untouched, a silent take keeps gain 1, and `sfx` takes, ambience, and `audio/music.wav` keep their levels. The speaker stems use the same gains; the finished mix is then levelled to `render.loudness_lufs`.
- **Ambience beds.** Each scene's ambience fills its whole scene. `episode-track` loops only the audible part of the ambience take (leading and trailing silence and slow fades, more than 6 dB under its median level, are left out) with 0.5 s crossfades at the seams. Where two scenes with ambience meet, both beds reach 0.4 s over the border and crossfade with equal power; before a scene without ambience, and at the end, a bed fades out over up to 1.5 s inside its own scene.
- **Sound cues.** A one-shot sound under a shot (a chime on an incoming chat message, a slice of a typing take) goes into the shot's `motion.props.chimes` instead of the script; `render` mixes it over the episode track (see `packages/remotion/README.md`, "Shot sound cues"). A cue sound the project lacks comes from the sound library; when the library lacks it too, fetch an SFX or sting from Openverse into the library (`openverse fetch <project> <id> --type audio --as <id> --use-when "…"`, [providers](providers.md#openverse)) and set `src` to `../../library/sounds/<id>/sound.wav`. The release credits every library sound a cue plays.
- **Effects from the clips.** An `sfx` line whose action is on screen uses the sound the video model generated with the clip: `clip-audio` cuts it from every clip shot under the line (or `--shots`), at the clip's on-screen position, levels it to -20 LUFS, and registers it as an imported take. Write the sound into the clip prompt, and run `episode-track` again afterwards.
- **Re-timing.** Change `pause_after` in the script or add a line or section to `timing.overrides.json`, then run `episode-track` again. The mix follows the effective timing, so sound and picture move together.
- **Lip-sync.** A lip-sync shot is driven by the character's speaker stem; cut its segment with `npm run cli -- audio-segment <project> --start <s> --end <s> --name <shot-id> --character <id>`. Characters with the display rule `silhouette` or `voice-only` cannot have one, and `validate` rejects a shot longer than `maxDuration` of `video.lipsync` for the selected provider or `limits.lipsync_seconds_max` of the series.
- **Continuity references.** Plates, props, and character states live in the canon. An episode's storyboard may append new ones when its story needs them (a hatch opens, headphones go on); it never changes an existing entry.
- **QA** adds the episode checks: complete `text_en`, canon references, `limits.episode_seconds` of the series, and the SRT.

A series starts with the `new-series` skill. It creates the canon and generates its references through the series budget:

```bash
npm run cli -- new-series night-desk --budget 200 --format 9x16 --audio-provider comfyui
npm run cli -- generate --series night-desk --batch canon-batch.json --dry-run
npm run cli -- generate --series night-desk --batch canon-batch.json
npm run cli -- series-status night-desk
```

`series.yaml` `budget_usd` is an umbrella: canon generations are booked in `projects/<slug>/state.json` and `projects/<slug>/assets/manifest.jsonl`, each episode keeps its own budget, and `new --kind episode` refuses an episode whose budget does not fit in what is left.

The demo episode runs on the mock provider:

```bash
npm run demo:episode            # placeholder reference voices for projects/demo-series
npm run cli -- voice-track projects/demo-episode
npm run cli -- episode-track projects/demo-episode
npm run cli -- render projects/demo-episode
```

## Memes

A meme is a project with `kind: meme` (see [ADR 0051](adr/0051-memes-and-the-sound-library.md), proposed): a standalone 9:16 video of at most 30 seconds with no song and no series. Its stages:

`setup` ✋, `script` ✋, `style-character`, `voice-track`, `episode-track`, `storyboard`, `assets`, `assembly`, `qa-export`.

The board wizard's meme form, or `new <slug> --kind meme --idea "…" [--setting "…"] [--budget <usd>]` (10 USD by default), creates it from `templates/meme/`: the kind and the one 9:16 format from the template's `project.yaml`, the idea and the setting in `pitch.md` in the user's words, the chosen library characters, and `setup` done. An empty idea, a taken slug, an unknown library character, or a budget under the minimum is refused before any folder exists. The two interactive stages belong to `/new-meme <slug>`: it creates the meme itself when no wizard run did, reads the pitch, the references, the chosen characters, and `sound list --json`, grills the user to the punchline (setup, twist, payoff), proposes one to three library sounds per moment for the user to pick (or a generated sound line, noted as a library candidate), and writes `script.yaml` of about 15 seconds. `status` and the board's production view name it while one is open, and `/video-next` refuses to start. Unlike an episode, a meme has a `style-character` stage after the script: its style, set, and character bible are its own, in the project folder. Its script names library sounds (`sound: <id>` on an `sfx` line, no duration – the length is the sound's trim) or a `prompt` with a `duration` for a generated effect, exactly one of the two. The hook checks every edit of `script.yaml` against the sound library; before `style-character` its speakers and sets are checked as ids only, afterwards against the meme's own bibles; and the lengths the script already knows (pauses, effects, library sounds) must stay within 30 seconds. Its audio is built like an episode's, and `episode-track` refuses a track longer than 30 seconds as a hard stop, before it writes the timing or mixes anything: shorten the script, then run `voice-track` and `episode-track` again.

## Hard stops and resume

A stage stops when:

- the next batch exceeds the budget or `batch_cap_usd`;
- the configured provider is missing credentials;
- validation fails after the stage's retries;
- a meme's episode track lasts longer than 30 seconds;
- a script would overwrite `timing.overrides.json` or `project.yaml`.

After fixing the cause, re-run `/video-next <slug>` or the specific stage with `--stage <stage>`. The state machine skips completed stages and resumes the failed one. To deliberately re-run a completed stage after changing an input, reset it first:

```bash
npm run cli -- stage-reset projects/my-video storyboard
```

## State inspection

```bash
npm run cli -- status projects/my-video
```

The status table shows every stage, attempts, outputs, spend, remaining budget, batch cap, and the next stage.

## Troubleshooting

- **`ffmpeg` missing:** run `./scripts/install-ffmpeg.sh` on Linux x64, or install it with your package manager. The motion-only demo still renders without it; footage and loudness normalization need it.
- **WhisperX/Demucs missing:** install the `asr`/`stems` extras. Do not silently skip word alignment for a real lyric video.
- **FAL_KEY missing:** switch `providers.image`/`providers.video` to `mock` or add the key to `.env`. If only lip-sync uses fal.ai, set `providers.lipsync: fal` and add `FAL_KEY`; the rest of the project can stay on Higgsfield or mock. Topview lip-sync needs `TOPVIEW_UID` and `TOPVIEW_OPENAPI_KEY` in addition to the platform key.
- **ComfyUI unreachable or workflow missing:** start ComfyUI or set `COMFYUI_URL` in `.env`, export the workflow with Export (API) into `comfyui/workflows/`, and check with `npm run cli -- doctor`. Or switch `providers.video` to a cloud provider.
- **Higgsfield credential missing or rejected:** add `HIGGSFIELD_API_KEY` (or `HF_API_KEY_ID` + `HF_API_KEY_SECRET`) to `.env`, or switch the provider to `mock` or `fal`.
- **Storyboard gap/overlap:** inspect the anchors. Prefer a symbolic anchor over a `time` escape hatch.
- **Render too slow:** use `--preview`, lower the concurrency, or render a still first.
- **Audio/video out of sync:** check `timing.effective.json` and the normalized song; re-run validation before re-rendering.
