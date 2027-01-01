@AGENTS.md

# Claude Code specifics

## Commands

- The board's wizard (`npm run cli -- board`, **+ New**) can do the form part first: project data, lyrics, song, and user references (`references.yaml`); the skills below then resume at the grilling.
- `/new-video [slug]` — skill that creates a project for an existing song (or resumes one): asks for project data and lyrics, imports the song and vocal stem, then grills the user into the brief and treatment. Runs in the main session, not in a stage runner.
- `/new-series [slug]` — skill that creates a series canon (bible, characters, sets, episode plan, references) through the series budget. Runs in the main session.
- `/new-episode [slug]` — skill that creates an episode of a series (or resumes one) and grills the user into `script.yaml`. Runs in the main session.
- `/new-meme [slug]` — skill that creates a meme (or resumes one the wizard created), grills the pitch to the punchline with the user, picks library sounds, and writes `script.yaml`. Runs in the main session.
- `/video-next <slug>` — run all open autonomous stages of a music video (from `audio-analysis` on), an episode (from `voice-track` on), or a meme (from `style-character` on); the kind comes from `status`. Add `--stage <stage>` to run one stage, or `--dry-run` to inspect the next stage.
- `/video-status [slug]` — read-only stage and budget report.
- `/model-bench` — skill that compares models, workflows, or ComfyUI servers on the bench cases in `bench/` and scores them with `art-director` agents.
- Review: the user watches renders in the board's review view and sends notes to the agent as review rounds (`review/rounds/<NNN>.json`; `status` prints a `Review:` line per open round). `/video-next` answers open rounds first, through the "Review rounds" section of `assembly-render`.
- `/series-status <series>` — read-only series overview: canon, episodes, stages, spend, length.
- `/release-backfill <slug>` — skill that brings an existing or already published project into the release calendar: asks what is out, writes the missing release texts, plans the open slots, marks the past done.
- `npm run cli -- board` — the user's local page over the workspace. Production shows every project and series and the next command to run here; **Characters** is the character library (`character use` by click); release shows per project and platform the files, texts, and settings, the release calendar of all projects, checkboxes for what is posted, and **Approve release**, which hands the release to the autopilot (`release-run` on a timer, `release-timer install`).
- `npm run cli -- publish <slug>` — uploads a finished release package (YouTube private, TikTok drafts); a user command, not a stage. See `docs/publishing.md`.

`/video-next` dispatches one `stage-runner` subagent per stage. Do not inline a whole stage into the main context.

## Workspace setup

Create a workspace with `npx coreslopper init <dir>` (or `npx coreslopper@latest init`). The onboarding CLI checks tools and writes `FAL_KEY`, Higgsfield, and Topview credentials to `.env`. The workspace is a private runtime snapshot, so run day-to-day commands with its local `npm run cli -- ...`; `npx coreslopper doctor` works from anywhere. See `docs/onboarding.md`.

## Agents

- `stage-runner` — executes exactly one stage in a fresh context and returns a compact summary.
- `art-director` — reviews stills, keyframes, character sheets, and clip frames against the style bible.
- `opening-judge` — a blind judge of a Short's first two seconds: reads only four frames, answers STAY or SWIPE; run by `short-opening`.
- `qa-checker` — runs schema, asset, sync, readability, determinism, and budget checks; writes `review/report.md`.

## Hooks

`.claude/settings.json` registers a `PostToolUse` hook for `Write|Edit|MultiEdit`. It validates changes to `storyboard.yaml`, `ink-lyrics.yaml`, `timing.json`, `timing.overrides.json`, `project.yaml`, `state.json`, `style.yaml`, `characters.yaml`, `script.yaml`, `series.yaml`, `sets.yaml`, `references.yaml`, `review/upload.yaml`, `review/calendar.yaml`, the replies to review rounds (`review/rounds/<NNN>.replies.json`), and the Openverse sidecars (`assets/openverse/<name>.source.yaml`) in projects and series canons, the workspace's `config/channel.yaml`, `config/model-choice.yaml` (the default models) and `config/release-schedule.yaml`, and the libraries' `library/characters/<id>/character.yaml` and `library/sounds/<id>/sound.yaml`. Exit code 2 blocks the edit and returns the validation message.

The hook calls `npm run cli -- validate-file <file>`, which is also runnable by hand.

A second `PostToolUse` hook runs after every tool step: `announce-rounds.mjs` tells the main session once about each open review round it has not announced yet ("Review round 3 of <slug> from the contact sheet is open …"), so a round sent from the board while a session runs reaches it after its current step. It claims each announced round with a marker file in `.claude/state/announced-rounds/<slug>/<NNN>`, so parallel tool steps announce it once; a subagent's tool step announces nothing, and the hook never fails a tool step.

A third `PostToolUse` hook, `session-claim.mjs`, keeps one session per project (ADR 0069). When a tool step touches `projects/<slug>` – a file path under it, a command that names it, or a command that runs in a folder under it – the session holds that project's claim in `.cache/agent-sessions/<slug>.json` for 10 minutes after its last step, and the board shows it. When another session's live claim exists, the claim stays and the hook tells the agent once in 5 minutes: "A terminal session is working on projects/<slug> (since 14:02). Stop and tell the user: two sessions on one project overwrite each other." – stop and tell the user then. The warning goes to the main session only: a subagent's step keeps the claim but is told nothing, and the main session's next step on that project is told. It never blocks a tool step, and the headless review runs (`CORESLOPPER_HEADLESS_REVIEW` is set) claim nothing.

A fourth `PostToolUse` hook, `context-limit.mjs`, keeps a stage runner's context below 150,000 tokens: from 110,000 on it tells the runner to finish its item, from 130,000 on to hand off at once (`STATUS: handoff`, a handoff file in `review/handoff/`); `/video-next` then dispatches a fresh runner. It says nothing to other agents and never blocks a tool step.

## MCP

The pipeline and `publish` need no MCP server. The song is always supplied by the user. fal.ai, Higgsfield, and Topview are used through the pipeline adapters (`FAL_KEY`, `HIGGSFIELD_API_KEY`, `TOPVIEW_API_PLATFORM_KEY`), YouTube and TikTok through the publish adapters, X, LinkedIn, and Instagram through the post adapters, not through MCP. If you want to explore fal.ai models interactively, see `docs/mcp.md` and add a project-scoped MCP server for fal.ai; keep it out of the pipeline.

## Permissions and safety

- Never echo, commit, or hard-code API keys.
- Never commit `audio/`, `assets/`, `renders/`, or `.env`.
- Generated media belongs to the project, not the workflow repo.
- Do not overwrite `timing.overrides.json` or `project.yaml` from a stage runner.
- A paid batch must pass the cost estimate and the project budget before the first call.
- `publish`, `publish-auth`, `release-approve`, `release-run`, `watch`, `release-timer`, and `docker compose` for the board run only when the user asks for them; `/video-next` and stage runners never run them. `publish` uploads private videos and drafts; only the user's approval on the release board lets the autopilot post publicly.

## Subagent orchestration

The main session is the orchestrator. It should:

1. Read `state.json`, `project.yaml`, and `review/report.md`.
2. Dispatch `stage-runner` with the project path, stage ID, and skill names.
3. Mark the stage done or failed through the CLI.
4. Stop on budget, credential, or unrecoverable validation failures.
5. Never paste raw assets or full transcriptions into the main context.

See `AGENTS.md` for the full pipeline and `docs/adr/` for the rationale.
