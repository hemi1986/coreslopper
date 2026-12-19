# coreslopper — engineering

This repository builds coreslopper: the CLI, the board, the providers, the Remotion compositions, and the media workflow every workspace gets. Work here is engineering on the product. Videos are produced in workspaces, never here.

## Two layers

- **Engineering layer**: this file, the root `CLAUDE.md` and `.claude/`, and the engineering workflow's documents. It is for working on this repository and never ships.
- **Workspace payload**: everything a workspace gets. The product code and docs ship at their own paths; `workspace/` becomes the workspace root (`workspace/.claude/` with the media skills, agents, commands, and hook; `workspace/AGENTS.md`; `workspace/CLAUDE.md`; `workspace/skills-lock.json`).

`scripts/runtime-files.mjs` classifies every tracked file: shipped, shipped from `workspace/`, or not shipped. The runtime build and `tests/runtime-files.test.ts` fail on a tracked file no list covers, so a new top-level path or docs page gets classified there in the same change. Agent docs (`AGENTS.md`, `CLAUDE.md`) outside `workspace/` never ship, at any depth.

Read `workspace/AGENTS.md` before changing the pipeline, a stage, a CLI command, a schema, or a skill: it is the product description, and its rules hold for the code here too. The skills in `workspace/.claude/skills/` are product files; in this repository they apply only to work under `workspace/`.

## Trying the media workflow

`npm run dev:workspace [-- <dir>]` builds the runtime and creates or updates a sandbox workspace (default `../coreslopper-sandbox`). Run `/new-video`, `/video-next`, and the board there. The sandbox stays outside this repository because Claude Code also loads the `CLAUDE.md` of parent directories.

## Checks

```bash
npm test              # Vitest, mock provider, no API keys
npm run typecheck
npm run python:test   # pytest for the audio-analysis helpers
```

CI runs the same without API keys. GPU tests are opt-in. After a schema change, `npm run schema` regenerates `schema/`.

## Distribution

The root package is published as `coreslopper`. `npm run build` writes the workspace payload into `runtime/` and bundles `packages/cli/src/npx.ts` into `dist/cli.js`; `prepack` runs the same build and `npm run pack:check` inspects the tarball. The npm package ships the onboarding CLI plus the runtime, not the Remotion dependency tree. `npx coreslopper init` copies `runtime/` into a private workspace; `update` merges a newer runtime against the workspace's baseline. Release automation is release-please (`CONTRIBUTING.md`).

## Conventions

- Repository artifacts are in English; use the terms in `docs/glossary.md`.
- Commits and pull request titles are Conventional Commits; a story's work message ends with its ID, e.g.
  `feat(meme): create a meme in the wizard (ST-008)` (`CONTRIBUTING.md`, `/implement`).
- Decisions that are hard to reverse get an ADR in `docs/adr/` (`domain-modeling`), opening with the `status`/`date`
  frontmatter of `.claude/skills/architect/ADR-FORMAT.md`: `protect-files` guards only `status: accepted`.
- Load `writing-for-agents` before writing a skill, an agent, a command, or an `AGENTS.md`/`CLAUDE.md`. Own skills use only `name`, `description`, and `license` in frontmatter; vendored skills keep theirs (`grill-me` keeps `disable-model-invocation: true` as a Claude Code hint).
- Generated media, secrets, and copyrighted material are never committed.

<!-- kataster:begin – managed by kataster; edits inside are overwritten on upgrade -->
## coreslopper – agent workflow (Kataster)

Skills live in `.claude/skills/`, the OpenCode wiring in `.opencode/`.

- **Profile:** `.claude/project.json` – stack, languages, commands, backlog backend (with a tracker `docs/stories/` is the mirror, `/backlog` syncs). Read it first.
- **Map:** `docs/workflow.md` – sources of truth, commands, phases, rules. Read it when unsure.
- **Repo map (brownfield):** `docs/architecture/repo-map.md` – packages, edges, adopted slices.
- **Start:** greenfield → `/bootstrap`, existing code → `/adopt`.
- **Never guess:** unclear → a hotspot (`HS-n`) or `[OPEN]` plus a row in `OPEN_QUESTIONS.md`.
- **Checks:** `docs/engineering/checks.yaml`, `docs/architecture/boundaries.yaml` (only new violations fail).
- **Language:** domain terms exactly as in `CONTEXT.md`; UI words from its `_UI (<lang>)_` lines. Write docs, stories
  and ADRs in `languages.artifacts` (translate the English templates). Frontmatter, the markers in `docs/workflow.md`, Gherkin keywords and IDs stay as in
  the template.
- **1-command rule:** one story = one command + its events on one aggregate, at most 4 Gherkin scenarios
  (`type: domain`); UI tweaks, refactors, dependencies and setup are `type: chore` or `task`.
- **Spec gate:** `node .claude/skills/user-stories/scripts/lint-story.ts <file>` must be green; then the story is
  `ready-for-human-review`, and only the user approves `ready`.
- **Traceability:** every domain scenario has a test titled `ST-NNN: <scenario title>`; domain IDs come from
  `docs/domain/events.yaml`.
- **ADRs:** new ones are `proposed`; only the user sets `accepted`. A `done` story is never reopened.
- **Reviews:** `code-reviewer` and `acceptance-tester` report findings and never create stories.
  Review files in `docs/reviews/` are committed with the story.
- **Workflows:** `/implement` (`--worker`: `story-worker`), `/marathon`, `/research`, `/feature` – the skill of that
  name holds the rules. `marathon.json` changes only through `marathon-state.ts`. `kataster staffellauf`: the user starts it
  in a terminal, an agent never.
- **Query:** `node .claude/skills/domain-model/scripts/q.ts <ID|command>` – read a file whole only to edit it.
- **Gate:** `node .claude/skills/implement/scripts/verify.ts`.
- **Metrics:** skills mark phases with `story-metrics.ts mark` (skill `metrics`); never edit
  `docs/stories/metrics/`, commit it with the work.
<!-- kataster:end -->

<!-- kataster:repo:begin -->
<!-- Generated from docs/architecture/repo-map.json by repo-map.ts. Do not edit inside this block. -->
## Repository map

- **Tooling:** npm workspaces · **Packages:** 6 · **Adopted:** 1 of 6
- **Layout:** `packages/` (4), `scripts/` (2)
- **Detail:** `docs/architecture/repo-map.md` – package list, dependency edges, consumers, adoption ranking.
- **Concept slices:** `blockout` (cli, core, remotion, tests), `terminal` (cli, core, remotion, tests), `pose` (cli, core, scripts, tests), `openverse` (cli, core, providers, tests), `agent` (cli, core, tests) – candidates for `/adopt`, not confirmed domains.
- **Adopted slices:** `packages/remotion`, concept `timing`, concept `bench`, concept `board`, concept `release`, concept `review`, concept `thumbnail`, concept `media`, concept `render`, concept `publish`, concept `character`, concept `pipeline`, concept `verdict`, concept `storyboard`, concept `generation`, concept `series`, concept `workspace`. Everything else is **not adopted**: run `/adopt` before inferring domain there.

## Commands

| Scope | Command |
|---|---|
| Install | `npm install` |
| Typecheck | `npm run typecheck` |
| Test | `npm run test` |
| One package | `npm run test --workspace <package>` |
| Gate | `node .claude/skills/implement/scripts/verify.ts` |

## Read next

- `docs/architecture/repo-map.md` – where domains and shared libraries live
- `docs/engineering/conventions.md` – how code is built in this repository
- `CONTEXT.md` – domain language; this file stays free of domain rules on purpose
- Package docs: `<package>/AGENTS.md` (loaded when you work there) with `<package>/CLAUDE.md` as the Claude Code entry
<!-- kataster:repo:end -->

## Hard conventions

- Package import direction: `core` imports no other package; `providers` and `remotion` import only `core`.
  Enforced by `tests/package-boundaries.test.ts` (package names) and `docs/architecture/boundaries.yaml`
  (relative imports, `docs/engineering/checks.yaml`).
- `runtime/` is build output; read and change the sources. Enforced by `boundaries.yaml` (`no-build-output`).
