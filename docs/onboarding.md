# Onboarding with npx

`npx coreslopper init` creates a self-contained workspace and configures the tools and credentials the pipeline needs. It is the fastest path from a clean machine to a first project.

## Requirements

- Node.js 22 or newer (needed to run `npx` and the TypeScript pipeline).
- npm (ships with Node).
- Optional but recommended: `uv`, Python 3.12+, `ffmpeg`, `git`, and Claude Code. The wizard checks all of them and offers to install what it can.

## Interactive

```bash
npx coreslopper@latest init my-video
```

The wizard:

1. Picks a target directory and refuses to overwrite a non-empty directory unless you confirm or pass `--force`.
2. Checks Node, npm, git, uv, Python, ffmpeg, and Claude Code.
3. Offers to install uv, Python 3.12 (via uv), ffmpeg, and Claude Code.
4. Asks how visuals are generated:
   - `mock` — motion graphics and dry runs, no API key;
   - `fal` — AI keyframes and image-to-video, needs `FAL_KEY`;
   - `higgsfield` — AI keyframes and image-to-video, needs a Higgsfield credential;
   - `topview` — AI keyframes and image-to-video, needs `TOPVIEW_API_PLATFORM_KEY`.
5. Validates optional fal.ai, Higgsfield, and Topview credentials and writes them to `.env` with mode `0600`.
6. Creates the first project and runs `npm install` plus `uv sync --group dev`.

At the end, open Claude Code in the workspace and run `/new-video <slug>`. The skill asks for the lyrics, tells you where to put the song and its vocal stem, and grills you into the brief and treatment. Then `/video-next <slug>` runs the rest. coreslopper always works from a finished song; it does not generate music.

## Non-interactive

Use `--yes` in scripts, CI, or when you already know the answers:

```bash
npx coreslopper@latest init my-video \
  --yes \
  --visual higgsfield \
  --budget 50 \
  --project my-video
```

`--yes` uses the `mock` visual provider by default. Set `FAL_KEY`, `HIGGSFIELD_API_KEY`, or `TOPVIEW_API_PLATFORM_KEY` in the environment for a real provider. Prefer environment variables or the interactive prompt; a key passed on the command line can end up in your shell history. Use `--image-provider` and `--video-provider` to mix providers, for example Higgsfield for keyframes and fal.ai for video.

Add `--install-tools` to let the non-interactive run install missing uv, Python, ffmpeg, and Claude Code.

## Flags

| Flag | Default | Purpose |
|---|---|---|
| `[dir]` | `.` | Target workspace directory. |
| `-y, --yes` | off | Skip prompts and use defaults. |
| `--force` | off | Merge into a non-empty directory. |
| `--no-install` | install | Skip `npm install` and `uv sync`. |
| `--no-git` | git init | Do not initialize a git repository. |
| `--install-tools` | off | Install missing uv, Python, ffmpeg, and Claude Code in non-interactive mode. |
| `--no-tool-install` | off | Do not offer to install system tools in interactive mode. |
| `--visual <mock\|fal\|higgsfield\|topview>` | `mock` | Image and video provider for the first project. |
| `--image-provider <mock\|fal\|higgsfield\|topview>` | `--visual` | Image provider override. |
| `--video-provider <mock\|fal\|higgsfield\|topview\|comfyui>` | `--visual` | Video provider override. `comfyui` renders clips locally ([comfyui/README.md](../comfyui/README.md)). |
| `--budget <usd>` | `50` | First project budget. Minimum $5. |
| `--project <slug>` | target folder name | First project slug. |
| `--title <title>` | derived from slug | First project title. |
| `--fal-key <key>` | `FAL_KEY` | fal.ai API key. |
| `--higgsfield-key <key>` | `HIGGSFIELD_API_KEY` | Higgsfield credential (`key_id:key_secret`). |
| `--topview-key <key>` | `TOPVIEW_API_PLATFORM_KEY` | Topview platform API key. |
| `--youtube-client-id <id>` | `YOUTUBE_CLIENT_ID` | Optional: YouTube OAuth client for `publish` ([publishing.md](publishing.md)). |
| `--youtube-client-secret <secret>` | `YOUTUBE_CLIENT_SECRET` | Optional: its secret. |
| `--tiktok-client-key <key>` | `TIKTOK_CLIENT_KEY` | Optional: TikTok client for `publish`. |
| `--tiktok-client-secret <secret>` | `TIKTOK_CLIENT_SECRET` | Optional: its secret. |
| `--skip-project` | off | Create the workspace without a first project. |

Run `npx coreslopper init --help` for the current list.

## What gets created

```text
my-video/
  .claude/                 skills, commands, agents, hooks
  .env                     local secrets (gitignored, mode 0600)
  coreslopper.workspace.json
  GETTING_STARTED.md
  config/                  defaults and the model catalog
  docs/                    workflow documentation
  local/motion/            your local motion kit, with an example component
  packages/                core, CLI, providers, Remotion composition
  projects/
    demo/                  demo production: the license-safe motion demo "Neon Rain"
    demo-episode/          demo production: the episode "After Midnight"
    demo-series/           demo production: the series "Night Desk"
    my-video/              your first project
  scripts/                 audio analysis and fixtures
  templates/project/       template for new projects
  templates/local-motion/  the example local motion kit
  package.json
```

The workspace is private and self-contained. It is not a git clone; `npx coreslopper init` copies a versioned runtime snapshot into the folder. That makes onboarding deterministic and independent of GitHub availability.

## Credentials

`.env` is gitignored and created with mode `0600`.

```bash
# fal.ai
FAL_KEY=...

# Higgsfield: complete credential from open.higgsfield.ai ...
HIGGSFIELD_API_KEY=key_id:key_secret

# ... or the split values. HF_API_KEY, HF_KEY, and HF_CREDENTIALS are also accepted.
HF_API_KEY_ID=...
HF_API_KEY_SECRET=...

# Topview: platform API key from platform.topview.ai/api-keys (TOPVIEW_API_KEY also works)
TOPVIEW_API_PLATFORM_KEY=...

# Optional, for publish: OAuth clients; the refresh tokens come from `publish-auth`
YOUTUBE_CLIENT_ID=...
YOUTUBE_CLIENT_SECRET=...
TIKTOK_CLIENT_KEY=...
TIKTOK_CLIENT_SECRET=...
```

The interactive onboarding asks whether to set up publishing; it checks each client against the platform's token endpoint, writes it to `.env`, and lists the `publish-auth` commands to run once (they open the browser). `doctor` reports whether each client and its refresh token are set. Setup in Google Cloud and the TikTok developer portal: [publishing.md](publishing.md).

The song needs no credential; you bring it yourself. The mock provider and the motion-only demo need no credentials.

## Day-to-day commands

Inside the workspace, use the local CLI:

```bash
npm run cli -- doctor
npm run demo
npm run cli -- new another-video --budget 50
npm run cli -- status another-video
npm run cli -- validate another-video
npm run cli -- render another-video --format 16x9
```

`npx coreslopper` also works inside a workspace for `doctor`, `new`, `status`, and `validate`:

```bash
npx coreslopper doctor
npx coreslopper status my-video
```

Rendering and asset generation use the workspace's own dependencies, so run them through `npm run cli -- ...`.

When a project is done, publish from the board's release view (`npm run cli -- board`): **Approve release** there lets the autopilot post it at the calendar times once you set up the platforms and the watchdog: the board container (`docker compose up -d`, [board.md](board.md)) or the timer (`npm run cli -- release-timer install`, [publishing.md](publishing.md#release-autopilot)). Your release rules (weekday, times, time zone, Short slots) go in `config/release-schedule.yaml`; copy `templates/channel/release-schedule.yaml` to start. `init` and `update` never create or overwrite it, like `config/channel.yaml`.

For real lyric alignment and stem separation, add the optional WhisperX and Demucs extras:

```bash
cd scripts/audio-analysis
uv sync --extra asr --extra stems
```

The base install is enough for the motion-only demo and for projects that import a song with existing timing.

## Demo productions

Every workspace ships three demo productions: `projects/demo` ("Neon Rain", a music video), `projects/demo-episode` ("After Midnight", an episode) and `projects/demo-series` ("Night Desk", its series). They are there for the docs, `npm run demo:*` and the tests. `demo: true` in their own `project.yaml` or `series.yaml` marks them: a demo has no next action on the board, and the watchdog reports nothing for it. A demo is not released either: `release` still builds its release package and its own calendar, but that calendar takes no release day or Short slot from your projects, the release autopilot and `release-run --plan` leave the demo alone, and an approval of it is refused. An episode does not inherit the flag from its series, and nothing but a hand edit sets it.

You can delete the demos when you no longer need them. `update` does not bring a deleted demo back; a demo file that changed upstream shows up as `skipped (deleted locally)`.

## Local motion kit

Your own motion components live in `local/motion/` ([ADR 0065](adr/0065-local-motion-kits.md)). `local/` is yours: `update` leaves it alone, and the workspace's `.gitignore` does not ignore it, so commit it with your projects. `init` writes an example kit there, unless the folder already has a `local/`:

| File | What it holds |
|---|---|
| `manifest.ts` | the name, props schema and flags of each component. `validate` reads it in Node, so it imports only from `@coreslopper/core/browser` and `zod` |
| `index.ts` | the same names with their React components, for the render and Remotion Studio |
| `ExampleCard.tsx` | an example 2D component: a title card |
| `ExampleCard.test.ts` | checks that the kit loads into the motion registry and that the schema refuses a wrong prop |

A storyboard shot uses the example like this:

```yaml
motion:
  component: ExampleCard
  local: { title: Hello, subtitle: From my kit }
```

A component takes its props from `motion.local`. Import from `@coreslopper/core/browser`, `remotion` and `zod`, and `defineMotionComponents` and `MotionComponentProps` from `../../packages/remotion/src/motion/registry`; other files under `packages/` are internals that an update may change. `npm test` runs every `local/**/*.test.ts`, and `npm run typecheck` covers `local/`. When you rename or remove `ExampleCard`, change its test with it.

A workspace created before `init` wrote the kit gets the template with `update`, in `templates/local-motion/`. Copy it by hand, only when you have no `local/motion/` yet:

```bash
mkdir -p local && cp -R templates/local-motion local/motion
```

The tests and the type check of `local/` need the current `vitest.config.ts` and `tsconfig.json`: if you changed one of them, merge its `.coreslopper-new` copy.

## Updating a workspace

The workspace is a snapshot. Pick up a newer workflow version with `update`, run from inside the workspace. Commit first, so `git diff` shows exactly what the update changed:

```bash
git add -A && git commit -m "chore: before coreslopper update"
npx coreslopper@latest update --dry-run   # optional: preview
npx coreslopper@latest update
```

`update` compares three states per file: the **baseline** recorded in `coreslopper.workspace.json` at the last init or update, your workspace, and the new runtime.

| Your file | Upstream | Result |
|---|---|---|
| unchanged | changed | updated |
| unchanged | removed | deleted |
| changed | unchanged | kept |
| changed | changed | kept; new version written as `<file>.coreslopper-new` |
| changed | removed | kept |
| deleted | any | stays deleted (except `package-lock.json`) |

Merge each `.coreslopper-new` file into the original and delete it. `--force` writes the upstream version over a file changed on both sides instead; a file only you changed is kept even then.

`projects/`, the old `series/` folder (until `migrate-layout` moved it), `library/`, and the model bench's `bench/bench.yaml`, `bench/targets.yaml` and `bench/cases/`, and the GPU rental record `gpu/rentals.json` belong to you: `update` adds new upstream files there but never overwrites or deletes anything, apart from the spoken-text rename below. `.env`, `.mcp.json` (if you added one), and `GETTING_STARTED.md` are never touched. `package-lock.json` always follows upstream and comes back when you delete it. When `update` changed a file, it runs `npm install` and `uv sync` afterwards; pass `--no-install` to skip them.

`local/` is yours alone ([ADR 0065](adr/0065-local-motion-kits.md)); your local motion kit lives in `local/motion/`. `update` never reads, writes, removes or reports a file below it, also with `--force` and in a dry run, and unlike in the folders above it adds nothing there.

| Flag | Effect |
|---|---|
| `--dry-run` | List the changes without writing anything. |
| `--force` | Overwrite files changed on both sides (every changed file without a baseline); also allows a downgrade. |
| `--no-install` | Skip `npm install` and `uv sync`. |

**Series moved into `projects/`.** Since [ADR 0035](adr/0035-series-in-projects.md) a series canon is a folder in `projects/` like every other production. A workspace with series in `series/` keeps working only after one move: commit, then

```bash
npm run cli -- migrate-layout --dry-run   # what moves, which paths are rewritten
npm run cli -- migrate-layout
```

It moves each `series/<slug>/` to `projects/<slug>/`, rewrites the paths of episodes and other projects that point into it (`../../series/<slug>/` becomes `../<slug>/`), and stops without a change when a slug exists in both places. `update` and `doctor` remind you until it ran.

**Spoken text renamed.** Since [ADR 0064](adr/0064-spoken-text-field.md) a script line's spoken words are `text`, in the project's language, and the subtitle setting `de` is `spoken`. `update` renames both in every project's `script.yaml` and `project.yaml` – the one change it makes to your files in `projects/` – and keeps comments, order, and every take. To run the rename by hand, or to preview it:

```bash
npm run cli -- migrate-spoken-text --dry-run
npm run cli -- migrate-spoken-text
```

A second run changes nothing. A music video's post-credits scene stays recorded and its track current, also after its release has started. A file that is a link, lies outside `projects/`, is not UTF-8, or holds an old name the rename cannot rewrite safely is left as it is and named; rename it by hand, then run the command again: the next run carries the scene's records over to the renamed script. A project folder that is a link is not entered, and a scene whose `state.json` or `timing.post-credits.json` is a link is not carried; the line names what to replace first. Until then, `validate` and the hook refuse a `text_de` line or `subtitles: de` and name the command.

Workspaces created before `update` existed have no baseline, so every file that differs from upstream counts as a conflict once. Commit, then run a plain `npx coreslopper@latest update`: it writes a `.coreslopper-new` copy for each of these files and records the baseline, so later updates merge normally. Merge the copies you want and delete them. `--force` would overwrite your local edits instead.

## Troubleshooting

- **`uv: command not found` after installation** — open a new shell or add `~/.local/bin` to `PATH`.
- **ffmpeg missing** — on Linux x64, run `./scripts/install-ffmpeg.sh` in the workspace; otherwise install it with your package manager. It is optional for the motion-only demo.
- **`FAL_KEY` rejected** — create a key on the `API` preset at <https://fal.ai/dashboard/keys> and update `.env`.
- **Higgsfield credential rejected** — create or rotate an API key in the Higgsfield Console at <https://console.higgsfield.ai> and update `.env`. Use `key_id:key_secret` as one value or set `HF_API_KEY_ID` and `HF_API_KEY_SECRET`.
- **Topview key rejected** — create a key with `models:generate` and `requests:read` at <https://platform.topview.ai/api-keys> and update `.env`. A `payment_required` task means the Topview workspace balance is short; top it up and the task settles without a new submission.
- **`npm install` failed** — run it again in the workspace. The rest of the onboarding output is still valid.
- **`uv sync` failed** — run `npm run python:sync` inside the workspace. Audio analysis needs it; the motion-only demo does not.
- **A paid generation is refused** — check the project budget and the batch cap with `npm run cli -- status <slug>`.
