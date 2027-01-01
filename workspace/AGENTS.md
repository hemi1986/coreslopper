# coreslopper

An open-source, Claude Code-native workflow for producing music videos for an existing song, episodes of a series from a script, and (planned) short vertical memes, from setup to final renders. Creative work is done by agent skills; mechanical work is done by tested TypeScript and Python scripts. A workspace is both the workflow and the home of its video projects.

## Principles

- **Tool-independent core.** Skills live in `.claude/skills/<name>/SKILL.md` with minimal frontmatter (`name`, `description`, optional `license`). `AGENTS.md` describes the project; `CLAUDE.md` imports it and adds Claude Code specifics.
- **Creative vs. mechanical.** Ideas, treatments, storyboards, and prompts are agent work. Song import, audio analysis, validation, caching, budget checks, rendering, and export are scripts.
- **Flexible image source.** A shot can be motion graphics, an AI clip, real footage, mixed, or a world shot. The decision is made per shot in the storyboard.
- **Interactive setup, autonomous pipeline.** The `new-video` skill collects project data, lyrics, and the song, then grills the user into brief and treatment. After that there are no creative approval gates: `review_mode: auto` runs the pipeline; it stops only for budget, missing credentials, or an unrecoverable validation failure. Quality comes from upfront grilling, automated critics, schema validation, and deterministic rendering.
- **The user picks the models.** They pick them in the board's wizard and change them there later, for a production or as the workspace's default models (`config/model-choice.yaml`, ADR 0078). Per group (images, video, lip-sync, audio) the user picks a provider and a model of the catalog in `config/models.yaml`, and may pick another for a single operation (`model_choice`, ADR 0062); a model with settings also takes a preset and single settings in the pick – speed or LoRA, megapixels, upscale (ADR 0077) – and no shot type changes them. Every operation – text to image, image edit, character sheet, background removal, text to video, image to video, first/last frame, reference to video, upscale, lip-sync, speech, sound, music – then resolves to one model; what the chosen provider cannot do runs on the local ComfyUI workflows shipped in `comfyui/workflows/`. Agents pick the operation, never the model.
- **Resumable and thrifty.** `state.json` tracks stages, hashes, attempts, and spend. Generated assets are cached by a hash of model, prompt, seed, references, and params.
- **No secrets.** API keys live in environment variables; `.env.example` documents them. Generated media and copyrighted material are gitignored.
- **Nothing goes public without the user's approval.** `publish` is the user's command and uploads private videos and drafts only; the release autopilot posts a release only after the user approved it on the release board ([ADR 0029](docs/adr/0029-release-autopilot.md)).
- **Open source.** MIT for our code and docs. Remotion is source-available and documented separately.

## Quickstart

Create a workspace with the published onboarding CLI:

```bash
npx coreslopper@latest init my-video
cd my-video
claude
```

The wizard checks and optionally installs Node-adjacent tools, validates optional fal.ai, Higgsfield, and Topview credentials, and creates the first project. In Claude Code, run `/new-video my-video` to add lyrics, import the song, and write the brief, then `/video-next my-video`. Use `--yes` for a non-interactive run and see `docs/onboarding.md` for all flags.

Try the demo, which needs no API keys:

```bash
npm install
npm run demo:audio
npm run cli -- validate projects/demo
npm run cli -- contact-sheet projects/demo
npm run cli -- render projects/demo --format 16x9
```

The demo is a 12-second motion-only project. `projects/demo-episode` is a 9:16 demo episode of `projects/demo-series` on the mock provider: `npm run demo:episode`, then `voice-track`, `episode-track`, and `render` (see `docs/pipeline.md`).

Create a real project:

```bash
npm run cli -- new my-video --budget 50
```

Or open Claude Code and run `/new-video`, which asks for the project data itself. Then run `/video-next my-video`.

## Workspace map

```text
.claude/
  skills/          Own stage skills + vendored Matt Pocock skills
  commands/        /video-next, /video-status, /series-status
  agents/          art-director, opening-judge, qa-checker, stage-runner
  hooks/           PostToolUse validation for project artifacts
  settings.json    Hook registration
AGENTS.md          This file: the project description agents read
CLAUDE.md          @AGENTS.md + Claude Code specifics
config/            models.yaml and defaults.yaml
comfyui/           README + workflows/ (tagged API exports) + sources/ for local ComfyUI generation; vast/ ships the MiniMax H3 workflows of the vast provider
compose.yaml       The board and its watchdog in a container (image in docker/)
docs/              glossary.md, architecture.md, pipeline.md, ADRs, third-party notices
packages/
  core/            Zod schemas, state, timing resolver, hash, cost, project loader
  providers/       image, video, lip-sync, and audio operations; fal.ai + Higgsfield + Topview + ComfyUI + mock; cache/manifest runner;
                   publish adapters (YouTube, TikTok, mock), post adapters (X, LinkedIn, Instagram)
  cli/             validate, status, new, render, contact-sheet, stage-*, estimate, doctor, board (page in src/board/), watch
                   npx entry, onboarding, tool checks, workspace init
  remotion/        MusicVideo composition, motion components, effects, 3D
local/motion/      The workspace's own motion components; `update` never touches it (docs/motion-kits.md)
library/           The workspace character and set libraries: characters/<id>/character.yaml, sets/<id>/set.yaml (media gitignored); ships with the character claudia
schema/            Generated JSON Schema for cross-language validation
scripts/           Audio analysis and pose extraction (Python/uv), fixture generators
templates/project/ Project template used by the new-video skill
templates/episode/ Episode template used by the new-episode skill
templates/meme/    Meme template: project.yaml (kind meme, 9:16) and an empty pitch.md
templates/series/  Series canon template used by the new-series skill
templates/channel/ Optional config/channel.yaml (links, footer, hashtag sets) and config/release-schedule.yaml templates
brand/example/     Neutral synthwave/cyberpunk brand kit with OFL fonts
bench/             Model bench: cases, targets, budget (fixtures and runs gitignored)
gpu/rentals.json   The workspace's vast GPU rentals: price, running time, and cost of each (`gpu up`, `gpu down`); tracked, holds no token
learnings/shorts.md Generated: every measured Short of every project with its hook line, frame-0 sentence, length and numbers, newest post first (`short-learnings`, and every measurement saved on the board); never edit it by hand, `update` leaves it alone
projects/          Every production: music videos and episodes (project.yaml), series canons (series.yaml); media gitignored
```

## Pipeline

| # | Stage ID | Skill(s) | Output | Automated check |
|---|---|---|---|---|
| 1 | `setup` ✋ | `new-video` | `project.yaml`, `lyrics.txt`, `song.json`, `audio/song.wav`, vocal stem | User confirms section tags; `import-song` |
| 2 | `brief` ✋ | `grilling`, `video-brief` | `brief.md` | Budget/formats present; grilling frontier empty |
| 3 | `treatment` ✋ | `grilling`, `video-treatment` | `treatment.md` | Critic vs. brief; user accepts |
| 4 | `audio-analysis` | `audio-analysis` | `timing.json`, `timing.report.md` | Schema; confidence flags |
| 5 | `style-character` | `style-bible`, `character-bible`, `set-world` | `style.yaml`, `characters.yaml`, `sets.yaml` (plates, props), refs, character states; characters and sets into the library | Schema; image QA per reference |
| 6 | `storyboard` | `storyboard` | `storyboard.yaml`, `storyboard.md`, contact sheet | Schema, anchors, coverage, refs, source rules |
| 7 | `assets` | `remotion-motion`, `ai-clips`, `footage`, `world-shots` | Components, keyframes, clips, footage, world render | Per-batch cost + QA; cache |
| 8 | `assembly` | `assembly-render` | `renders/preview-16x9.mp4` | Preview; sync/legibility |
| 9 | `qa-export` | `video-qa` | `review/report.md`, `review/upload.yaml`, release folder `renders/release/` (all formats, 3 thumbnails, 3 Shorts on hook lines, WAV, cover, canvas, lyrics, platform texts, release calendar, microsite data) | Sync, readability, determinism; art director on thumbnails and cover; release checks (PASS/FAIL/TODO) |

A music video may end with a **post-credits scene** after the song ([ADR 0063](docs/adr/0063-post-credits-scene.md)): `new-video` asks for it at the end of the treatment and writes `script.yaml` with the user, like a meme's script (speech in the song's language, sound effects, library sounds, pauses, ambience; no subtitles, no music, at most 30 seconds). The hook records an accepted scene, and the project gets two more stages between `style-character` and `storyboard`; `post-credits remove` takes them out again, and once the release has started the scene can no longer be added, changed, or removed. Every render plays the song and then the scene; the song's WAV, the Shorts, the canvas, and the lyrics stay song only.

| # | Stage ID | Skill(s) | Output |
|---|---|---|---|
| 5a | `voice-track` | `voice-track` | the scene's takes and ambience: `takes.json`, `audio/lines/`, `audio/ambience/`; every speaker's reference voice comes from `style-character` |
| 5b | `post-credits-track` | `post-credits-track` | `audio/post-credits.wav` after the song at the song's loudness, `timing.post-credits.json`, `audio/stems/post-credits/<character>.wav`; a track over 30 seconds is a hard stop |

The song always exists already; the workflow never writes lyrics or generates music. ✋ marks the **interactive stages**: the `new-video` skill runs them in the main session with the user (project data, lyrics, song import, grilling). `/video-next` refuses to start while one is open.

A question of the grilling whose options are files to compare – stills, clips, voices, sounds – goes to the board (`board-questions`, `ask`): the user looks or listens there and clicks the answer. Every other question stays in the conversation. The autonomous stages ask nothing; a review round's fix pass asks only where `assembly-render` names the question.

### Episodes

A project with `kind: episode` is one episode of a series ([ADR 0016](docs/adr/0016-episode-projects.md)). Its style, characters, and sets come from the canon in `projects/<series>/`, and its audio is built from `script.yaml` instead of a song.

| # | Stage ID | Skill(s) | Output |
|---|---|---|---|
| 1 | `setup` ✋ | `new-episode` | `project.yaml` (copies formats, providers, brand from `series.yaml`) |
| 2 | `script` ✋ | `grilling`, `new-episode` | `script.yaml` |
| 3 | `voice-track` | `voice-track` | `takes.json`, `audio/lines/`, `audio/ambience/` |
| 4 | `episode-track` | `episode-track` | `timing.json`, `audio/episode.wav`, `audio/stems/<character>.wav` |
| 5–8 | `storyboard`, `assets`, `assembly`, `qa-export` | as above | renders in the master format, `renders/<slug>.en.srt` |

### Memes

Partly built ([ADR 0051](docs/adr/0051-memes-and-the-sound-library.md), proposed): the `meme` kind with its stages, the board wizard's meme form and `new <slug> --kind meme --idea "…" [--setting "…"]` (from `templates/meme/`, `pitch.md` written and setup done), the `new-meme` skill, the `sound` command, and the meme's release folder (`release`, `qa-export`: one 9:16 video, a 1080x1920 cover, and the TikTok, YouTube Shorts, and Instagram Reels texts, with no Shorts, WAV, canvas, lyrics, or announcement) exist; copying library sounds in `voice-track` does not yet. `status` and the board name `/new-meme <slug>` while an interactive stage is open. A project with `kind: meme` is a standalone 9:16 video of about 15 seconds (at most 30) with speech in the project's language and its subtitles burned in as spoken. The board's wizard writes the user's idea and setting to `pitch.md`, the starting point of the grilling; `new-meme` grills from it to the punchline. A sound line (`kind: sfx`) names exactly one of a library sound from the workspace's sound library (`library/sounds/<id>/`, `sound: <id>`, no duration: the sound's trim is its length) or a `prompt` with a `duration`; `voice-track` is to copy a library sound into the meme as a take (until then it stops on such a line: put the sound at `audio/lines/<line-id>.wav` and run `import-takes`). The hook checks every edit of `script.yaml` against the library and the 30 seconds the known lengths (pauses, effects, sounds) may fill; speakers and sets are ids until `style-character` writes the meme's bibles, then they must be in them.

| # | Stage ID | Skill(s) | Output |
|---|---|---|---|
| 1 | `setup` ✋ | board wizard, `new-meme` | `project.yaml` (kind `meme`, the one 9:16 format), `pitch.md`, chosen library characters, user references |
| 2 | `script` ✋ | `grilling`, `new-meme` | `script.yaml` |
| 3 | `style-character` | `style-bible`, `character-bible`, `set-world` | style, set, and character bible from pitch and script, without asking; every speaker in the character bible; invented characters and sets into the library |
| 4–5 | `voice-track`, `episode-track` | as for episodes | takes (generated or copied from the sound library), `timing.json`, `audio/episode.wav`; a track over 30 seconds is a hard stop |
| 6–9 | `storyboard`, `assets`, `assembly`, `qa-export` | as above | one 9:16 video, a 1080x1920 cover, TikTok, Shorts, and Reels texts |

From `audio-analysis` (or `voice-track`) on, no stage waits for a human. A stage can stop the pipeline only on a hard stop: budget exceeded, missing credentials, or a validation/QA failure that cannot be fixed after its retries.

A project with `distribution: internal` in `project.yaml` (`new <slug> --distribution internal`, or the wizard's "internal only" box) is never released publicly – a teaser sent by mail or chat. Its `qa-export` stops after the renders: no thumbnails, Shorts, upload texts, or release package; `qa` skips those checks, and the board shows the project as "Done – not released publicly". The release autopilot also leaves it alone: it posts nothing of it, also with an approval from before it became internal, and `release-run --plan` lists no event of it; an approval of it is refused before anything is written. Without the option nothing is written and the project is public. To release it later, edit `distribution` and run `qa-export` again.

Publishing is not a stage. After `qa-export` the user approves the release on the release board, and the release autopilot (`release-run`, on a timer) posts each calendar event a platform API can post at its time; the rest stays on the board for the user ([ADR 0029](docs/adr/0029-release-autopilot.md)). `publish` uploads YouTube videos as private and TikTok videos as inbox drafts by hand ([ADR 0023](docs/adr/0023-publish-command.md), [docs/publishing.md](docs/publishing.md)). Agents and stage runners never approve a release, run `release-run` or `watch`, or install the timer.

## Context discipline

- `/video-next` dispatches **one fresh `stage-runner` subagent per stage**, and per asset package in `assets`.
- The only interface is the project directory plus a short summary.
- The orchestrator reads `state.json`, `project.yaml`, `review/report.md`, and summaries; it never loads raw assets or full transcripts.
- The `assets` stage runs as asset packages (`assets-plan`): one fresh `stage-runner` per planned component, per batch of AI shots (`asset_batch_size`, default 5), and one for all world shots.
- Stage runners do mechanical work only through `npm run cli -- …`; a step without a command is a missing command, not a reason for a shell one-liner.

## State, budget, cache

- `project.yaml` requires `budget_usd`. `batch_cap_usd` defaults to 30 % of the remaining budget.
- `state.json` tracks `pending`, `running`, `done`, `failed`, and `skipped` for every stage, plus attempts, outputs, input hashes, errors, and spend.
- Generated assets are cached under `.cache/generations/<hash>/`; every call is appended to `assets/manifest.jsonl`.
- `timing.overrides.json` is user-owned, always wins at load time, and is never overwritten.

## Schemas

Zod is the source of truth in `packages/core/src/schema.ts`. Generated JSON Schema lives in `schema/`; Python validates `timing.json` against it. Regenerate with:

```bash
npm run schema
```

## Commands

| Command | Purpose |
|---|---|
| `npm run cli -- validate <project>` | Validate timing, style, characters, and storyboard coverage. Once `assets` is done it also refuses an AI shot that would render the ASSET PENDING placeholder – an `ai-clip` shot, or the AI-clip layer of a mixed shot, without an `asset` or with one that names a missing file – and names `queue assets`; while the stage runs, a filed clip the storyboard does not name is a warning. |
| `npm run cli -- status <project>` | Show stage state and budget. |
| `npm run cli -- contact-sheet <project> [--stills]` | Write `review/contact-sheet.svg`; `--stills` also renders the missing and outdated stills of motion, mixed and footage shots into `review/stills/` (the board's **Render stills**). |
| `npm run cli -- render <project> [--format <id>]` | Render with Remotion in segments; the default is the master format. `--frames <a>-<b>` renders a test range. A meme burns in its subtitles from `subtitles` in `project.yaml`; `--subtitles en` burns in an episode's English subtitles. |
| `npm run cli -- thumbnail <project> --still <file> --text "<a\|b>" --out <file>` | Compose a 1280x720 JPEG thumbnail with the brand fonts and palette; `--format 9x16` for a 1080x1920 Short thumbnail, `--format 1x1` for the 3000x3000 streaming cover (artist and title only); `--tag`, `--layout left\|right\|bottom`, `--accent <role>`, `--focus x,y`, `--look slabs\|plain`. |
| `npm run cli -- short <project> --from <anchor\|s> --to <anchor\|s> --name <stem> [--loop]` | Cut a Short (10–20 s by default, at most 60 s) from `renders/9x16.mp4` into `renders/shorts/<stem>-9x16.mp4`; start on a hook line (`--from line:<id>` or `word:<line>:<n>`), end on a downbeat (`--to downbeat:<n>`); a start off a hook line or an end off a bar boundary warns. A window that ends after the song (in a music video's post-credits scene) is refused. `--loop` moves the end so the Short lasts whole bars from its start and has no fade-out; a timing without downbeats refuses it. |
| `npm run cli -- short-opening <project> --name <stem>` | Judge a Short's first two seconds: extracts the frames at 0, 0.5, 1 and 2 s (360 px wide) as `renders/shorts/<stem>-opening-0000.jpg` … `-2000.jpg`, measures each frame's near-black share, lets the blind opening judge (`claude -p --agent opening-judge`, frames and shares only) answer STAY or SWIPE, and writes the opening check into the Short record. Prints it as JSON; exit code 2 on SWIPE. A missing Short, an answer without a verdict, or one that lacks a field of the record is refused and records nothing. |
| `npm run cli -- short-learnings` | Write `learnings/shorts.md` again from the records of every project: per measured Short (one with at least one saved measurement) its project, post day, length, loop cut, the Short it varies, its Short opener, hook line text, frame-0 sentence, why a stranger stops, the result it applied, the opening check's stopper and first line, a row per platform and measurement point with its numbers and hours after the post (YouTube also the swiped-away share), and the note; newest post first, "–" for a missing value. The same records give the same bytes. The board writes it on every saved measurement; the storyboard stage and the Short pick read it. A project whose `review/short-measurements.json` does not read is named and left out. |
| `npm run cli -- short-numbers pull [--project <slug>] [--mock]` | Fill the empty 7-day fields (views, engaged views, average percentage viewed) of every posted YouTube Short at least 10 days old, of one project or of every publicly released project, from the YouTube Analytics API; a user command, never a stage. The video is the one of the post's live URL, else of its autopilot or publish log entry; a younger post and a Short without a video are skipped and named. A number you entered stays, the viewed percentage and the 48 h point are never pulled, and a pulled point without its viewed percentage stays incomplete: the board card says "Viewed: still to enter" and the measure event stays open until you type it. `--mock` shows what would be pulled from made-up numbers and writes nothing. Needs the analytics scope (`publish-auth youtube` asks for it; without it the command fails before any request and names that command). Writes each project's numbers under its release lock and `learnings/shorts.md` again. |
| `npm run cli -- media-link <project> [--move]` | Move `assets/` and `renders/` to `CORESLOPPER_MEDIA_DIR` and symlink them. |
| `npm run cli -- new <slug> --budget <usd> [--distribution internal]` | Create a project from the template; `internal`: never released publicly. |
| `npm run cli -- new <slug> --kind episode --series <s> --episode <n> --budget <usd>` | Create an episode of a series. |
| `npm run cli -- voice-track <project> [--dry-run]` | Episode: generate missing or stale takes and scene ambience. |
| `npm run cli -- import-takes <project> [--lines <ids>]` | Episode: register recordings in `audio/lines/` as takes. |
| `npm run cli -- clip-audio <project> --line <id> [--shots <ids>]` | Episode, meme, or a music video's post-credits scene: replace an `sfx` take with the sound of the clips that play during the line (cut at their on-screen position, levelled to -20 LUFS); then `episode-track` (the scene: `post-credits-track`). |
| `npm run cli -- episode-track <project>` | Episode: place takes, write `timing.json`, mix the episode track and speaker stems. |
| `npm run cli -- post-credits-track <project>` | Music video: build the post-credits scene's track from its takes, `audio/post-credits.wav` after the song at the song's loudness, and its speaker stems. |
| `npm run cli -- post-credits remove <project>` | Music video: remove the post-credits scene (`script.yaml` and its two stages); every stage from `storyboard` on returns to pending. Refused once the release has started. |
| `npm run cli -- subtitles <project>` | Episode: write `renders/<slug>.en.srt`. |
| `npm run cli -- series-status <series>` | Series canon, budget, planned and created episodes, stages, spend, length. |
| `npm run cli -- new-series <slug> --budget <usd> [--format <id>]` | Create a series canon in `projects/<slug>/`. |
| `npm run cli -- generate --series <series> --batch <file>` | Run a canon generation batch against the series budget. |
| `npm run cli -- generate <project> --batch <file> [--provider <p>] [--lipsync-provider <p>] [--skip-check "<reason>"]` | Run a cached, budget-checked generation batch; the art director checks each clip item first (**Clip Check**, ADR 0079), and one it fails, or whose check cannot run, is not generated: the other items run, the command names it and exits 1 (`--skip-check` is the user's decision to generate it as it is, recorded with the reason; the mock provider is not checked); an item's `out` files its result at that path; `--provider` overrides the project provider for one batch (lip-sync keeps its own), `--lipsync-provider` the lip-sync provider. |
| `npm run cli -- qa <project> [--determinism <frame>]` | Write `review/report.md`; optionally check frame hashes. |
| `npm run cli -- release <project> [--no-render] [--canvas-from <anchor\|s>] [--canvas-seconds <n>]` | Build `renders/release/`: every format, thumbnails, Shorts, WAV, cover, canvas, lyrics, platform texts, README, manifest; renders only missing or stale formats; idempotent. |
| `npm run cli -- calendar <project> [--replan] [--done-until <date>]` | Plan `review/calendar.yaml` (when what goes online where) in the next free slots of `config/release-schedule.yaml`, without colliding with other projects; `release` does it too. `--done-until` marks a published song's past events done. |
| `npm run cli -- board [--port <n>] [--host <a>]` | User command (alias `release-board`): the workspace's local page. Production: every project and series with stages, budget, queue, reviews, renders, and the next Claude Code command. Release: per platform files, texts, limits, settings, and links, the calendar of all projects (`.ics`), and what is posted (`review/release-status.json`). |
| `npm run cli -- ask <project> --key <key> --title <title> --surface <file> [--wait <seconds>]` | Put a question on the board (ADR 0069): the surface is a JSON array of A2UI 1.0 messages from the surface catalog, its media files the board serves for the project or series. Stores `review/questions/<key>.json` without a running board, waits for the answer – at most `--wait` seconds (540 by default; give the Bash call `timeout: 600000`) – and prints one line of JSON: `status`, the question's `address` on the board, and `board` (`running` or how to start it). `answered` holds the `action`, `context` and `data` of the answer; `dismissed` means do not ask this key again; `open` (with `waited_seconds` since the question was asked) means run the same command again; `left-open` comes at once when 30 minutes have passed since the question was asked: tell the user that it waits on the board and end the step. An answered or dismissed result is recorded as delivered, once; one that came after the call stopped waiting reaches the session that works on the project by itself – as a line of the session hook at its next tool step – so do not ask the user to repeat it. The same key with the same title and surface asks nothing new, another title or surface replaces an open question and starts the 30 minutes again, and an answered or dismissed key returns its result. A refused surface prints one line per fault (`<JSON pointer>: <reason>`) on stderr and exits 1. |
| `npm run cli -- agent-report <project> --key <key> --title <title> --surface <file>` | Put a report on the project's Agent tab (ADR 0069): a surface – a JSON array of A2UI 1.0 messages from the surface catalog, e.g. a QA summary with its stills – that asks nothing. Stores `review/reports/<key>.json` without a running board, does not wait, and prints one line of JSON: `status` `shown`, the `key` and the tab's `address`. The same key replaces the report; a project keeps at most 20 ("This project already has 20 reports. Remove one first."). A report with a Button that sends an action to the agent is refused ("A report cannot ask: remove the action at <JSON pointer>, or use ask."); every other fault prints as `<JSON pointer>: <reason>` on stderr, and the command exits 1. `agent-report <project> --key <key> --remove` (no `--title` or `--surface`) deletes that report instead and prints `status` `removed`; the files it showed stay, and a key with no report exits 1 with "No report \"<key>\" in this project.". |
| `npm run cli -- upload-text <project>` | Render `review/upload.md` (a pointer to the release folder) from `review/upload.yaml`. |
| `npm run cli -- publish <project> [--platform youtube\|tiktok\|all] [--only main\|shorts\|<name>] [--schedule <iso>] [--dry-run] [--force]` | User command, never a stage: upload the release package to YouTube (private or scheduled) and TikTok (inbox drafts); idempotent through `review/publish.json`. |
| `npm run cli -- publish-auth youtube\|tiktok\|x\|linkedin\|instagram` | One-time consent; stores the tokens in `.env`. |
| `npm run cli -- release-approve <project> [--revoke]` | User command: approve a release for the autopilot (the board's button); a proposed release day becomes `release.release_date`. |
| `npm run cli -- release-run [--project <slug>] [--dry-run] [--plan]` | The release autopilot's round: post what is due of every approved release that is released publicly by API; run by the timer, never by a stage. |
| `npm run cli -- watch [--every <min>] [--no-autopilot]` | The watchdog round: `release-run`, then the production scan (stage, render, queue, budget events and stalled stages in `.cache/watch/`), and with `VAST_API_KEY` the shutdown of an idle or overdue vast GPU; run by the timer or the board container (`board --watch`, `docker compose up -d`), never by a stage. |
| `npm run cli -- gpu up\|down\|status [--json]` | User command, never a stage: rent the vast GPU for the `vast` provider and wait until it is ready, shut it down (destroy, never stop), or show its state, price, running time, cost so far, and idle time left; each rental's cost is recorded in `gpu/rentals.json`, not billed to a project budget; the ready rental's ComfyUI URL and token go to `.env` (`VAST_COMFYUI_URL`, `VAST_COMFYUI_TOKEN`) and are removed on shutdown. |
| `npm run cli -- release-timer [show\|install\|remove\|status] [--every <min>]` | User command: the timer that runs `watch` (Windows Task Scheduler under WSL, systemd, launchd); not with the board container. |
| `npm run cli -- lyrics <project> --file <txt> [--propose]` | Write `lyrics.txt` once every line sits under a section tag; `--propose` prints proposed tags (repeated blocks become `[Chorus]`). |
| `npm run cli -- reference list\|add\|link\|remove [<project> \| --series <s>]` | The user references (`references.yaml`, files in `assets/references/`): mood boards, photos, storyboards, concepts, footage, voices, links, with kind, subject, and note. |
| `npm run cli -- migrate-layout [--dry-run]` | Move series canons from the old `series/<slug>/` to `projects/<slug>/` and rewrite the paths into them (ADR 0035); the user runs it once per old workspace. |
| `npm run cli -- migrate-spoken-text [--dry-run]` | Rename a script line's `text_de` to `text` and `subtitles: de` to `spoken` in every project (ADR 0064); `update` runs it, and a second run changes nothing. |
| `npm run cli -- character list\|import\|new\|add-file\|use\|remove` | The workspace character library (`library/characters/<id>/`): `import <project> [--series] [--id] [--into]` takes characters in (runs by itself at `stage-done … style-character`); `use <project> <id> [--series] [--states <ids>\|all]` copies one into a music video, meme, or canon with `library: <id>`. |
| `npm run cli -- set list\|import\|new\|add-file\|use\|remove` | The workspace set library (`library/sets/<id>/`): `list` shows every set with its references, plates, tags, and the productions that used it; `import <project> [--series] [--id] [--into]` takes sets in (runs by itself at `stage-done … style-character`); `use <project> <id> [--series]` copies one, with its references and every plate, into a music video or canon with `library: <id>`; `new`, `add-file`, and `remove [--file]` manage an entry by hand. |
| `npm run cli -- meridian install` | Install the pinned Meridian, the optional local 3D studio, into `.tools/meridian/`. |
| `npm run cli -- meridian status [--json]` | Whether Meridian is ready, on which device, and where it is installed (`dir`). |
| `npm run cli -- meridian run -- <args…>` | Meridian's own command line with the workspace's installation and GPU environment, e.g. `catalog --json`. |
| `npm run cli -- world plates <project>\|--series <s> [--set <id>] [--plan]` | Render every plate with a plate view from its set world into `sets/<set>/plates/`; current plates are skipped. Run it once for a set copied with `set use`, so the release credits its plates. No provider, no cost. |
| `npm run cli -- world shots <project> [--json]` | Every world shot with its set, frames, world direction, and the state of the world render; `--json` adds the anchors inside each shot. Writes nothing. |
| `npm run cli -- world render <project> [--plan \| --draft] [--fresh]` | Render every world shot from its set world and world direction into `assets/worlds/`; `--plan` renders nothing, `--draft` renders 640x360. The final quality takes about 2 s a frame and orientation at 1920x1080 on a recent mid-range GPU; never beside a local generation batch. |
| `npm run cli -- openverse search <query> --type image\|audio [--limit <n>] [--aspect wide\|tall\|square]` | Search Openverse for openly licensed images or sounds; only CC0, Public Domain Mark, CC BY, and CC BY-SA. One JSON line per result with licence and attribution. |
| `npm run cli -- openverse fetch <project> <id> --type image\|audio --as <name> [--use-when <text>]` | Fetch one result: an image into `assets/openverse/<name>.<ext>` with its sidecar `<name>.source.yaml`, a sound into the sound library (`--use-when` required) with licence, source, and credit. The release credits every fetched image the storyboard uses. |
| `npm run cli -- import-song <project>` | Register `audio/song.wav` and `audio/stems/vocals.wav` in `song.json`; converts other formats. |
| `npm run cli -- normalize-audio <project> --input <file>` | Normalize audio to −14 LUFS / −1 dBTP. |
| `npm run cli -- footage <project> --input <file> --name <name>` | Normalize a footage proxy. |
| `npm run cli -- frame <project> --input <clip> --position first\|middle\|last` | Extract a review or chaining frame; `--at <seconds>` takes the frame at a time, also from a render. |
| `npm run cli -- pose-extract <project> --input <clip> --name <id> [--from <s\|m:ss>] [--to <s\|m:ss>] [--person largest\|center\|<n>] [--preview]` | Pose track of one person in a reference clip into `assets/poses/<id>.json` (COCO-17 keypoints, normalized, with confidence) and a quality report; `--preview` adds `<id>.preview.mp4` for review. A motion source only. |
| `npm run cli -- import-run <file> [project] [--name <name>] [--max-lines <n>] [--from <seq>] [--to <seq>] [--force]` | Writes `terminal/<name>.yaml` from the shell calls and commits (as `git show`) of a `kataster.run` file (version 2): a terminal recording for a Terminal shot. Long outputs keep their first and last lines; an existing recording needs `--force`. |
| `npm run cli -- review-image <project\|series> --image <png[,png]>\|--clip <mp4> --shot <id>\|--ref <kind:id>` | Art-director verdict on one image or clip, headless in its own context; `--clip` extracts the first, middle, and last frame itself and measures the first against the keyframe. Prints `{verdict, score, issues, fix_prompt}` and appends to `verdicts.jsonl` (exit 2 on fail). |
| `npm run cli -- review-image <project> --component <Name> [--attempt <n>] [--focus <text>]` | Art-director verdict on a motion component: renders the first, middle, and last frame of each shot that draws it (at most 4 shots) in the project's 16:9, 9:16, and 1:1 into one labelled sheet `assets/review/sheets/component-<Name>.png`, and judges it against the component's purpose and the style bible. Subject `component:<Name>` in `verdicts.jsonl`; exit 2 on fail. |
| `npm run cli -- review-image <project> --world <shot> [--attempt <n>] [--focus <text>]` | Art-director verdict on a world shot: the first, middle, and last frame of each of its rendered clips on one labelled sheet, judged against the shot's and the set's description. Subject `world:<shot>`; exit 2 on fail. |
| `npm run cli -- queue add <project> --kind keyframe\|clip [--shots <ids>] [--overrides <file>] [--no-review]` | Queue keyframes or clips built from `storyboard.yaml` (prompt, references, dependencies) on the shot's or project's `model_choice`; `--batch <file>` queues hand-written items with `id` and `out`; `--no-review` files every result without the art director's verdict. |
| `npm run cli -- queue run\|wait\|status <project>` | Work `assets/queue.json`: check each clip item before it is generated (**Clip Check**: a failed one waits as `needs-fix`, one whose check cannot run as `error`), generate in order, review each result in the background, requeue failed images with the fix prompt, file approved results at `out`, and write a shot's filed clip into `storyboard.yaml` as what the shot plays (`asset`; on a mixed shot the `asset` of its AI-clip layer); `run --package batch:<n>` or `--shots <ids>` works one asset package's items only; `wait` blocks until an item needs a fix or the run ended. |
| `npm run cli -- queue retry\|accept\|drop <project> <id>` | Put an item back (`--prompt`, `--item <file>`; `--provider <p>` is the user's hand run on another provider; `--skip-check "<reason>"` is the user's decision to generate a clip without its Clip Check), approve an attempt by hand, or remove an item. |
| `npm run cli -- queue assets <project>` | Write the `asset` path of every clip the queue has filed into `storyboard.yaml`, where the shot names no file yet; a shot that names a still, another shot's clip, or its `_upscaled` clip keeps it. `queue run` and `queue accept` write the path of each clip they file, so this is the repair of a project whose clips were filed without their paths (0.25.0). Generates nothing; a second run changes nothing. |
| `npm run cli -- review-apply <project> --round <n>` | Fix pass on a contact-sheet review round: write each note's change into its shot in `storyboard.yaml` verbatim; print the regions to repair (with their `patch` box), the shots to generate again, and the renders that show them. |
| `npm run cli -- patch <project> --image <png> --box <x,y,w,h> --prompt "<edit>" [--refs <png,…>] [--shot <id>] [--replace]` | Edit one region: crop (grown to a standard aspect ratio), `image.edit` through `generate` (cache, manifest, budget), paste back with a soft edge and without stretching, file as the next attempt. `--series <s>` for a canon image. |
| `npm run cli -- ripple <project> --clip <mp4> --at <s> --prompt "<change>" [--refs <png,…>] [--shot <id>] [--replace]` | **Ripple Edit** of a clip: edit its frame at the second whole (`image.edit`), let the MiniMax H3 Max Ripple carry the change through the clip (motion, length and sound kept; local, about 6 min per 3 s), file it as the next attempt, and record it in `assets/review/ripples.jsonl`. Every check runs before the edit. |
| `npm run cli -- sheet <project> --images <png,…> [--box <x,y,w,h>]` | Put images side by side (optionally zoomed into one region) as `assets/review/sheets/<name>.png`. |
| `npm run cli -- verdicts <project\|series> [--failed]` | Last art-director verdict per shot, reference, motion component, and world shot. |
| `npm run cli -- assets-plan <project> [--json] [--next]` | The assets stage's asset packages, derived from the files: one `component:<Name>` per entry of the storyboard's `components`, then the AI shots in batches `batch:<n>` of `asset_batch_size` (`config/defaults.yaml`, default 5), then `world` with every world shot. A component is done when it is registered and its latest verdict passes, or after 3 failed verdicts; a batch when every queue item of its shots has passed or was accepted and each of those shots names a file to play that exists (a filed clip the storyboard does not name keeps it open: `asset path not written … (run queue assets <project>)`); `world` when the final world render is current and each world shot has a verdict on it that passes, or has 3 failed verdicts. One line per package, then `Next: <id>` or `All asset packages done.`; `--next` prints only the next open id (nothing when all are done). Writes nothing. |
| `npm run cli -- storyboard <project> [--header] [--shots <a>..<b>\|<id>,<id>] [--component <Name>] [--section <id>]` | Read `storyboard.yaml` in excerpts: each selected block as it stands in the file, preceded by `# lines <from>-<to>` – a Read with that offset and limit returns the same lines, so the block can be edited. `--header` is everything outside `shots` (the `components` list included); `--component` selects the shots that draw it (motion component, motion layer, or overlay). Selections combine: the header first, then the shots in storyboard order. Without a selection, one line per shot: id, lines, section, source, components. An unknown shot, section, or component is an error naming it. Writes nothing. |
| `npm run cli -- probe <file…>` | Size, length, frame rate, and codecs of images, clips, and audio. |
| `npm run cli -- comfy status\|restart` | ComfyUI server, queue, and VRAM; restart through `COMFYUI_RESTART_COMMAND`. |
| `npm run cli -- audio-segment <project> --start <s> --end <s> --name <shot-id> [--mute <a-b,...>] [--format wav]` | Cut a lead-only vocal segment for a lip-sync shot: backing words (parenthesized lyrics) and `--mute` spans are silenced; cuts from `audio/stems/lead.wav` when it exists. |
| `npm run cli -- stage-start/-done/-fail/-skip/-reset` | Update `state.json` from the orchestrator. |
| `npm run cli -- estimate --role <role> --units <n>` | Check a generation cost against the budget. |
| `npm run cli -- models <project> [--shot <id>]` | Show the provider and model every operation runs on, and why; with `--shot`, whether the shot runs on the basic or the hard pick. |
| `npm run cli -- validate-file <file>` | Validate one changed artifact (used by the hook). |
| `npm run cli -- bench list\|import\|run\|report` | Model bench: compare models and servers on fixed scenes from past projects (`bench/README.md`). |
| `npm run cli -- doctor` | Check workspace, tools, fonts, Remotion, and keys. |
| `npx coreslopper init [dir]` | Create a workspace, install tools, configure fal.ai, Higgsfield, and Topview. |
| `npx coreslopper@latest update [dir]` | Update a workspace to the latest workflow; keeps local edits (`--dry-run`, `--force`). |
| `npx coreslopper doctor` | Check a workspace from outside it. |
| `npx coreslopper new <slug> --budget <usd>` | Create a project inside a workspace. |

In Claude Code: `/new-video`, `/new-series`, `/new-episode`, and `/new-meme` (skills), `/video-next`, `/video-status`, `/series-status`.

## Motion components

The motion registry ([ADR 0065](docs/adr/0065-local-motion-kits.md)) is the list of known components: the built-in manifest (`packages/core/src/motion-registry.ts`) and the workspace's `local/motion/manifest.ts`. A local component takes its props from `motion.local`; `motion.props` belongs to the built-in ones. Read [docs/motion-kits.md](docs/motion-kits.md) before writing, using or moving a local component.

The built-in `Terminal` component plays a project's terminal recording (`terminal/<name>.yaml`): its props and the recording's format are in the `remotion-motion` skill (**Terminal recordings**).

## Camera shots

A storyboard AI clip may name a **Camera Shot** from the **Shot Library** (`.claude/skills/h3-camera-shots/`, ADR 0072): the `storyboard` skill picks it by what a viewer sees, `ai-clips` writes its H3 prompt from the recipe (`ai-clips`, `h3.md`), and the art director judges the move against the recipe's "what a viewer sees" (`h3-shot-iteration` diagnoses a failed one). `queue add --kind clip` builds a camera-shot clip as reference-to-video without a keyframe, or text-to-video without references; `generate` renders it at the library's length (124 or 192 frames) on MiniMax H3 Max (local or on vast) in its R2V or T2V mode with the settings of the shot's pick (ADR 0077), ramps a crash zoom to three frames, and a shot shorter than its clip plays it from `clipIn` after the clip is watched. No camera shot changes the model or its settings: a move the pick's speed does not make is a `hard` shot on the user's hard pick. Another video model refuses the item.

## Blockouts

An AI clip a prompt cannot place reliably plans a **Blockout** (`blockout: true`, ADR 0073): grey mannequins, simple props and camera keys in `assets/blockouts/<shot>.json`, written by `ai-clips` (`ai-clips`, `blockout.md`). `blockout <project> <shot>` validates the blockout and renders `<shot>.preview.mp4` and `<shot>.depth.mp4` locally without a provider call (the preview is also the pose control video, which the pose graph reads through SDPose, ADR 0074), and the art director judges the preview (`blockout:<shot>`) against the shot before the clip is queued. `queue add --kind clip` builds a blockout clip without a keyframe as reference-to-video from the shot's character and prop references, or text-to-video without any, carrying the control video of the blockout's type (depth the depth video; pose the grey preview), its strength and the blockout's length; `generate` renders it with the Fun ControlNet Union 2.0 patch on MiniMax H3 Max (local or on vast) in its ControlNet mode with the settings of the shot's pick (ADR 0077). Its H3 prompt describes the real scene and never names the control. A shot plans a blockout or a camera shot, never both, and lip-sync shots plan none. A render is current only while the blockout file and the shot's characters on screen are unchanged; the art director judges a clip with a control video against its preview, and a mannequin's place, move or camera move the clip does not follow is a blocking defect. The contact sheet shows the preview beside the keyframe.

## Guide frames and continued clips

A storyboard AI clip on MiniMax H3 Max may name up to three **Guide Frames** (`guideFrames`, each an anchor and a prompt): pictures its clip passes through at a moment inside the shot; never on a lip-sync, camera, blockout or chained shot. `queue add --kind keyframe` makes one keyframe item per guide frame, an edit of the shot's keyframe filed as `assets/keyframes/<shot>.guide-<n>.png`; `queue add --kind clip` hands them with their seconds to the clip item, which `generate` runs in the Multiframe mode (an `h3` prompt for it takes the reference form). The contact sheet shows them beside the keyframe.

With **Frame Chaining** (`chaining: { enabled: true, from: <shot> }`), MiniMax H3 Max continues the predecessor clip's motion and sound (Extend) and files the continued clip from the frame after its last. A clip too long to extend, a predecessor without sound and every other model start from the last frame.

`review-image` shows the art director a guide frame beside the shot's keyframe, a clip's frame at each guide frame's second beside that guide frame, and a continued clip's first frame beside its predecessor's last.

## Set worlds and world shots

With Meridian ([ADR 0075](docs/adr/0075-meridian-as-an-installed-tool-for-set-worlds.md)), a set the part `## Set worlds` of the treatment or series bible lists is built in 3D: its **set world** in `sets/<set>/world/`, which the set names in `world` (`set-world` skill). Its plates are rendered from it (`world plates`). A storyboard shot of source `world` names one such set, shows no character, and plays what Meridian renders: the `world-shots` skill writes its world direction `assets/worlds/<shot>.yaml`, and one `world render` files `<shot>.16x9.mp4` and `<shot>.9x16.mp4` beside it, with `render.json` and Meridian's `stage.json`.

## Skills

Own skills: `new-video`, `video-brief`, `video-treatment`, `audio-analysis`, `style-bible`, `character-bible`, `set-world`, `storyboard`, `remotion-motion`, `ai-clips`, `footage`, `world-shots`, `assembly-render`, `video-qa`, and for series and episodes `new-series`, `new-episode`, `voice-track`, `episode-track`, for memes `new-meme`, and for a music video's post-credits scene `post-credits-track`. `board-questions` puts a question whose answer needs the user's eyes or ears on the board. Outside the pipeline: `model-bench` compares models and servers before a model switch; `release-backfill` brings an existing or already published project into the release board and calendar.

Vendored from Matt Pocock (MIT, see `docs/THIRD_PARTY.md`): `grill-me`, `grilling`.

Vendored from loopforge (MIT, see `docs/THIRD_PARTY.md`): `h3-camera-shots` (the Shot Library) and `h3-shot-iteration`.

Vendored craft references (Remotion, motion design, anidoodle, papercraft, mg-styles; `docs/THIRD_PARTY.md`) live in `.claude/skills/remotion-motion/craft/` and are read only through `remotion-motion`; `style.yaml` `motion.craft` picks a style. Our rules win over vendored text: it never makes an agent ask the user, add sound, render outside `render`, or create a project outside `projects/<slug>/`.

Use `grilling` before briefs, treatments, and storyboards.

## Conventions

- Repository artifacts are in English.
- Use the terms in `docs/glossary.md` in schemas, skills, docs, and code.
- Own skills use only `name`, `description`, and `license` in frontmatter.
- Time values in a storyboard are symbolic anchors, never hard-coded seconds unless there is no alternative.
- Remotion animation is frame-driven: `useCurrentFrame()`, `random(seed)`, no wall clock, no `useFrame` clock, no time-based CSS animation.
- Generated media, secrets, and copyrighted material are never committed.

## Documentation

- `docs/glossary.md` — ubiquitous language.
- `docs/architecture.md` — data flow, state, cache, providers, rendering.
- `docs/pipeline.md` — stage-by-stage runbook.
- `docs/motion-kits.md` — the workspace's own motion components.
- `docs/providers.md` — provider selection, credentials, the model catalog, batches, and budget.
- `docs/adr/` — architecture decision records.
- `docs/THIRD_PARTY.md` — vendored skills, licenses, fonts, providers.
- `docs/mcp.md` — optional exploration MCP servers; provider adapters.
- `docs/board.md` — the board: production view, the watchdog, and the board container.
- `docs/board-guide.md` — the board tour for a user new to the board, with screenshots (German: `board-guide.de.md`).
- `docs/sound-library.md` — the workspace sound library: the entry's fields, cues, `sound add|edit|remove|list|check`, hand edits, licences (German: `sound-library.de.md`).
- `docs/publishing.md` — `publish` and the release autopilot: YouTube, TikTok, X, LinkedIn, and Instagram setup, limits, quota.
- `docs/release-platforms.md` — what each platform takes (fields, limits, links), posting times, legal notes for Germany.
- `docs/adr/0024-release-folder-manual-distribution.md` — the release folder and the manual distributor upload.

## License

MIT. Remotion is source-available under its own license; see `docs/THIRD_PARTY.md`. Do not commit songs, stems, generated fal.ai/Higgsfield/Topview media, or copyrighted music to this repository.
