# Target context map – coreslopper

> Where the domain is going, not what the code does today. The as-is map is `context-map.as-is.md` and is
> written only by `/adopt`; the gap register links both sides. `/bootstrap`, `/shape`, `/feature`,
> `/event-storming`, `domain-architect` and `/improve-codebase-architecture` write this file.

Contexts and aggregates are those of `docs/domain/events.yaml`. The cut is a documentation cut: several contexts
share a package today (`packages/cli`), and nothing here asks the code to move. Scripted audio (HS-258) and the
sound library (feature `meme`, ADR 0051, proposed) were drawn with care; Agent dialogue (feature `a2ui-board`,
2026-12-13, ADR 0069, accepted) is the newest context. Meridian (feature `meridian`, 2026-12-19, ADR 0075, proposed)
is the first external system drawn on the map; it adds aggregates to Workspace, Bibles and Render and no context.

```mermaid
flowchart LR
  Workspace[BC-Workspace]
  Board[BC-Board]
  Pipeline[BC-Pipeline]
  Series[BC-Series]
  Scripted[BC-ScriptedAudio]
  Sounds[BC-SoundLibrary]
  Timing[BC-Timing]
  Bibles[BC-Bibles]
  Library[BC-Library]
  Storyboard[BC-Storyboard]
  Queue[BC-GenerationQueue]
  Generation[BC-Generation]
  Render[BC-Render]
  Review[BC-Review]
  Release[BC-Release]
  Publish[BC-Publish]
  Bench[BC-Bench]
  Dialogue[BC-Dialogue]
  Meridian[EXT-Meridian]

  Series -->|Customer/Supplier: creates episode projects| Pipeline
  Pipeline -->|Customer/Supplier: voice-track, episode-track stages| Scripted
  Series -->|Customer/Supplier: episode length limit| Scripted
  Bibles -->|Conformist: speakers, sets, reference voices by id| Scripted
  Sounds -->|Customer/Supplier: copied as a take, by id and hash| Scripted
  Scripted -->|Published Language: timing.json, line:id:cue anchors| Timing
  Scripted -->|Customer/Supplier: takes through runBatch| Generation
  Library -->|Customer/Supplier: copies on character use and set use| Bibles
  Bibles -->|Customer/Supplier: finished characters and sets on import| Library
  Timing -->|Published Language: effective timing| Storyboard
  Bibles -->|Conformist: continuity references| Storyboard
  Storyboard -->|Customer/Supplier: shots to queue| Queue
  Queue -->|Customer/Supplier: attempts| Generation
  Generation -->|Customer/Supplier: planned spend| Pipeline
  Storyboard -->|Published Language: resolved storyboard, Short openers| Render
  Scripted -->|Customer/Supplier: episode track, subtitles| Render
  Render -->|Customer/Supplier: renders| Review
  Render -->|Customer/Supplier: renders, composed images, Short records, world render credits| Release
  Release -->|Published Language: Short learnings| Storyboard
  Release -->|Published Language: Short learnings| Render
  Scripted -->|Customer/Supplier: takes and subtitles| Release
  Sounds -->|Customer/Supplier: licence of every used sound| Release
  Release -->|Customer/Supplier: approved release| Publish
  Generation -->|Customer/Supplier: funnel and cache| Bench
  Board -->|Conformist: hosts every view, writes through the owner| Pipeline
  Workspace -->|Published Language: runtime snapshot| Board
  Board -->|Conformist: hosts the agent panel and Agent tab, writes through Dialogue| Dialogue
  Board -->|Conformist: served-file rule for a surface's media| Dialogue
  Pipeline -->|Conformist: next action's command as the first message| Dialogue
  Meridian -->|Conformist: doctor, behind one adapter| Workspace
  Meridian -->|Conformist: catalog, schema, stage, frame, behind one adapter| Bibles
  Meridian -->|Conformist: stage, produce, behind one adapter| Render
  Workspace -->|Published Language: Meridian status| Bibles
  Workspace -->|Published Language: Meridian status| Render
  Bibles -->|Conformist: set worlds, rendered plates by set id| Render
  Bibles -->|Customer/Supplier: credits of rendered plates| Release
```

## Contexts

### BC-Pipeline – Pipeline
Purpose: drives one project – a music video, an episode or a meme – from setup to qa-export through the stages
of its project kind, and keeps its budget. Creates a meme from the wizard's pitch (`CMD-CreateMeme`).
Core terms: Project, Project Kind, Stage, Production Phase, Pitch, Meme.
Owner role: the orchestrator runs the stages; the user owns `project.yaml`; the board wizard completes setup.

### BC-Series – Series
Purpose: keeps a series' umbrella budget and episode plan and creates its episodes with the series' formats,
providers and brand. Since HS-258 it no longer owns the script or the audio built from it.
Core terms: Series, Episode, Episode Plan, Series Budget, Uncommitted Series Budget, Canon.
Owner role: the user, through the new-series and new-episode skills and the wizard.

### BC-ScriptedAudio – Scripted audio
Purpose: turns the script of an episode or a meme into takes – generated, imported, taken from clips or copied
from the sound library – and the takes into an episode track with speaker stems, subtitles and lip-sync audio:
the scripted project's replacement for the song.
Aggregates: `AGG-Script`, `AGG-TakeRegistry`, `AGG-EpisodeTrack` (as-is; moved from Series, code unchanged).
Core terms: Script, Scene, Script Line, Speaker, Take, Take Registry, Take Status, Voice Track, Ambience,
Episode Track, Speaker Stem, Subtitles.
Owner role: the agent writes the script (new-episode, new-meme) and only it; the user imports takes; the stage
runner builds takes and track.
Relationships:
- Downstream of Pipeline: its commands run inside the `script`, `voice-track` and `episode-track` stages, and
  their generations bill the project budget through Generation.
- Downstream of Series for an episode only: the episode length limit (HS-114). A meme has no series (HS-264).
- Conformist to Bibles: a speaker is a character, a scene plays in a set, a speech take uses the speaker's
  reference voice – all by id. For a meme the bibles come after the script (HS-262).
- Customer of the sound library: a sound line names a library sound; the voice track copies its trimmed audio as a
  take (source `library:<id>`) and records its hash. No live link: a changed sound makes the take stale, a removed
  one only warns (HS-260). Lines stay strictly sequential (HS-257, ADR 0016).
- Supplier to Timing in Timing's published language: it writes `timing.json` with one section per scene and one
  line per script line; the user's timing overrides stay Timing's. The anchor edge `line:<id>:cue` resolves a sound
  line's sound cue.

### BC-SoundLibrary – Sound library
Purpose: keeps the workspace's recurring meme sounds – the user adds, describes, corrects and removes library
sounds; the meme skill picks from them by what they are used for, and the voice track copies a chosen sound into
a meme as a take.
Aggregate: `AGG-LibrarySound` (target).
Core terms: Sound Library, Library Sound, Sound Cue.
Owner role: the user. Update and init never overwrite it; the agent only reads it (`RM-SoundLibrary`).
Relationships:
- Supplier to Scripted audio (above). It knows nothing of memes; where a sound is used is derived from the takes.
- Supplier to Release: the release check reads the licence of every sound a meme used; unknown or needing credit
  is a TODO, never a failure (HS-261; the credit text has no field yet, HS-265).
- Trending platform audio is outside it: no public API lists the general sound library, a trending sound may not be
  mixed into a file outside TikTok, and the Content Posting API cannot attach one – it is added in the TikTok app
  (HS-259, `docs/research/tiktok-trending-audio.md`).

### BC-Timing – Timing
Purpose: turns the song and lyrics – or the episode track's timing – into the effective timing with the user's
overrides, and resolves symbolic anchors to seconds.
Core terms: Lyrics, Timing, Effective Timing, Timing Override, Anchor, Section, Line, Word.
Owner role: the analysis and Scripted audio write the measured timing; only the user's request writes overrides.

### BC-Bibles – Bibles
Purpose: what a production must look and sound like before any shot – style, character and set bibles, user
references – per music video, per meme, or once per series canon that episodes only add to.
Aggregate added by feature `meridian`: `AGG-SetWorld` (target) – a set's world for Meridian and the plates rendered
from it.
Core terms: Style Bible, Character Bible, Set Bible, Plate, Prop Reference, Character State, User Reference, Set
World, Plate View.
Owner role: the agent in style-character (for a meme from pitch and script, inventing characters when none were
chosen); the user owns the user references. The set-world skill writes a set world only for a set the treatment or
the series bible gives one; a set world the user put into the folder is used as it is.
Relationships (feature `meridian`):
- Conformist to Meridian: a set world is laid out as Meridian's venue file and prefab libraries, built from what its
  catalog and schemas offer, and its plates are rendered through `stage` and `frame`; nothing is coded into Meridian.
- Downstream of Workspace's Meridian status: no set world is written and no plate rendered while Meridian is not
  ready.
- Supplier to Render (the set worlds the world shots are rendered from) and to Release (the credits Meridian reports
  for the references of a set whose rendered plate a shot names).

### BC-Library – Library
Purpose: the workspace's reusable characters and sets; takes finished characters and sets in and copies a
character's identity with its chosen states, or a set with its references, every plate and its set world, into a
music video, a meme or a series canon. The library and the bibles exchange copies only (ADR 0043, ADR 0052).
Aggregates: `AGG-LibraryCharacter` (as-is), `AGG-LibrarySet` (target, feature `set-library`).
Core terms: Character Library, Library Character, Character Use, Set Library, Library Set, Set Import, Set Use.
Owner role: the user. The sound library stays its own context (ADR 0051): its entries are used as takes, not
copied into a bible.

### BC-Storyboard – Storyboard
Purpose: turns treatment or script, effective timing and bibles into an ordered, checked list of shots.
Core terms: Storyboard, Shot, Shot Source, Anchor, Short Opener, Hook Line, World Shot. Owner role: the agent, only in its stage or at the
user's request.
It marks the Short openers – the hook lines where Shorts start – before anything is generated (ADR 0066, accepted), and
reads the Short learnings of BC-Release when it chooses them.

### BC-GenerationQueue – Generation queue
Purpose: gets every generated image and clip approved before anything derives from it.
Core terms: Generation Queue, Attempt, Verdict. Owner role: the queue run and the art director; the user's
accept is final.

### BC-Generation – Generation
Purpose: turns batch items into provider calls for a model role, budget-checked, cached and billed at the planned
cost. Core terms: Model Role, Generation Cache, Manifest, Batch Cap, GPU Rental. Owner role: the agent changes
model roles at the user's request; the user rents the GPU rental (`AGG-GpuRental`, target), the user or the watchdog round
shuts it down.

### BC-Render – Render
Purpose: renders every format from one composition, cuts Shorts, composes images, keeps media in the media
directory. Core terms: Render, Preview, Short, Short Record, Loop Cut, Short Variant, Opening Check, Composed Image,
Motion Registry. Owner role: the stage runner.
A Short starts on a Short opener of the storyboard; its Short record and opening verdict (from the opening judge,
which sees only four frames) are read by BC-Release's QA, and the Short pick reads the Short learnings (ADR 0066, accepted).
The motion registry (ADR 0065) is read by BC-Storyboard as a published language: validation checks shot sources
and props against it, the renderer draws from it, and a workspace extends it from `local/motion/` only.
Aggregate added by feature `meridian`: `AGG-WorldRender` (target) – the world directions and clips of a production's
world shots, with the record of what they were rendered from. Core terms added: World Direction, World Render,
World State.
Relationships (feature `meridian`):
- Conformist to Meridian: `world render` writes Meridian's stage input from the validated storyboard, the set worlds
  and the world directions, and takes Meridian's clips, checks and credits as they come, through `stage` and
  `produce`. Timing, anchors and filing stay here.
- Conformist to Bibles: the set worlds a world shot is rendered from, by set id.
- Downstream of Workspace's Meridian status: a run while Meridian is not ready is refused.
- Supplier to Release: the credits of the world render reach the platform texts. Inside Render, the format render
  plays a world shot's clip as rendered.

### BC-Review – Review
Purpose: the user's frame-accurate notes on renders, sent in rounds and answered note by note.
Core terms: Review Note, Review Round, Fix Pass. Owner role: the user writes notes; the agent writes replies.

### BC-Release – Release
Purpose: the release folder, platform texts, release calendar and release board with the one approval. For a
meme: one 9:16 video, a 1080x1920 cover and the TikTok, Shorts and Reels texts.
Core terms: Release Package, Release Calendar, Release Status, Release Approval, Short Measurement, Measurement
Point, Short Learnings. Owner role: the user approves.
Aggregate `AGG-ShortMeasurements` (target): the user's numbers of posted Shorts, entered on the release board. Their
Short learnings (`learnings/shorts.md`) are a published language read by the storyboard stage and the Short pick; a
Short judged SWIPE is never released (ADR 0066, accepted).

### BC-Publish – Publishing
Purpose: gets an approved release onto the platforms, by hand or by the autopilot, never twice.
Core terms: Publish Log, Release Autopilot, Platform Credentials, Watchdog. Owner role: the user; agents never run it.

### BC-Workspace – Workspace
Purpose: a private, self-contained workspace kept current by init, update and doctor; upstream decides what ships.
Core terms: Workspace, Runtime Snapshot, Baseline, Conflict Copy, Meridian. Owner role: the user runs it.
Aggregate added by feature `meridian`: `AGG-MeridianInstall` (target) – the pinned Meridian in `.tools/meridian/`,
or the user's own checkout named by `MERIDIAN_DIR`; only `meridian install` changes it, init and update never do.
Its status (`RM-MeridianStatus`) is read by Bibles, Render and the setup skills and is never a required check.

### BC-Bench – Model bench
Purpose: replays fixed scenes on several targets before a model switch, with its own budget, never producing
project assets. Core terms: Bench Case, Bench Target, Bench Run. Owner role: the user, with the model-bench skill.

### BC-Board – Board
Purpose: the workspace's local page hosting every context's views – including the wizard that creates a meme and
Agent dialogue's agent panel and Agent tab – behind one navigation; it owns no state and writes only through the
owning context. Target (ADR 0069, accepted; HS-285): it updates its open pages live when what they show changes
(`POL-AnnounceBoardChanges`), never while the user types or a medium plays, and keeps the Refresh button; on the
user's click it starts an agent session, whose state stays with Agent dialogue.
Core terms: Board. Owner role: the user starts it.
It serves exactly Meridian's plan viewers `review/worlds/*.html` of a project or canon on their own route, with
scripts allowed in a sandbox without origin and network (HS-309); every other served file still never runs a script.

### BC-Dialogue – Agent dialogue
Purpose: carries what passes between an agent session and the user beside the pipeline's files – board questions
with their answers, agent reports, and the agent sessions the board hosts with their messages and permission
requests – and keeps one live agent session per project or series. The board hosts its views; the CLI (`ask`,
`agent-report`) and the session hook are the agent's side, so a terminal session takes part too.
Aggregates: `AGG-BoardQuestion`, `AGG-AgentSession`, `AGG-AgentReport` (all target; feature `a2ui-board`).
Core terms: Board Question, Surface, Surface Catalog, Agent Session, Session Claim, Permission Request, Agent Report.
Owner role: the user answers questions, decides permission requests and starts, stops, ends and resumes hosted
sessions; the agent session asks questions and shows reports. A hosted session is the installed, unmodified Claude
Code (`EXT-ClaudeCode`); its cost is only shown, never recorded as project spend.
Relationships:
- Hosted by the Board as a Conformist, like every other context: the agent panel and the Agent tab are Dialogue's
  read models (`RM-WaitingForUser`, `RM-AgentConversation`, `RM-AgentTab`, `RM-SessionClaim`), and every click writes
  through Dialogue's commands.
- Conformist to the Board's served-file rule (`CMD-OpenBoardFile`): every medium of a surface must be a file the
  board may serve for the question's or report's own project or series; Dialogue keeps no list of its own
  (recommendation, not reviewed by the user – delegated, 2026-12-13).
- Conformist to Pipeline's next action (`RM-NextAction`): Start in board sends the action's command unchanged as the
  hosted session's first message; Pipeline neither knows nor adapts to the session that runs it (recommendation, not
  reviewed by the user – delegated, 2026-12-13).

## External systems

### EXT-Meridian – Meridian
The optional local 3D studio (`github.com/hemi1986/meridian`, MIT): a Python command line that builds sets from data
files and renders stills and per-shot clips on the workspace's GPU; it calls no service (`docs/research/meridian-studio.md`
F1, F13, F14).
Pattern: coreslopper is a Conformist to Meridian's general command line contract – `stage`, `produce`, `frame`,
`doctor`, `catalog`, `schema` – one JSON object per call with Meridian's exit codes (F1–F4, F10–F12), behind one
adapter module. It does not use Meridian's own CoreSlopper adapter (`slots`, `board`, `publish`, `handoff`), which
pins the schemas of coreslopper 0.24.0 and refuses a shot source it does not know (F17; HS-307; ADR 0075, proposed).
Used by: Workspace (`AGG-MeridianInstall`: install and `doctor`), Bibles (`AGG-SetWorld`: `catalog`, `schema`,
`stage`, `frame`) and Render (`AGG-WorldRender`: `stage`, `produce`).
Limits taken as they are: no depth video, motion reference or alpha, figures only as prepared plates or rigged models,
and only 16:9 and 9:16 (F18, HS-308); a world shot shows no character.
