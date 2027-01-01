---
description: Run the next open pipeline stage, or all remaining stages, in fresh contexts.
argument-hint: <slug> [--stage <stage>] [--dry-run]
allowed-tools: Bash, Read, Write, Edit, Glob, Grep, Task
---

# /video-next

Run the autonomous pipeline for one project: a music video or an episode of a series. The default is to run **all** open stages until the project is done. Do not ask for creative approval; the project uses `review_mode: auto` unless configured otherwise.

## Setup

1. Parse `$ARGUMENTS`: the first token is the project slug. Flags: `--stage <stage>` to run exactly one stage; `--dry-run` to show the next stage and cost without running it.
2. Run `npm run cli -- status projects/<slug>`. Read the project title, the `Kind:` line, the stage table, budget, and the `Next:` line. The kind decides the stage list; `status` already walks the right one.
3. If `--dry-run`, stop after printing the kind, the next stage, its skills, and the remaining budget.
4. If `status` prints `Review:` lines, answer those review rounds first (see "Review rounds" below), then run `status` again.
5. If the next stage is missing because everything is done: when `status` prints a `Release:` line (an internal project's `Release: none · distribution: internal` included), report success and stop. Without it the release folder is missing, and it is qa-export's output: run `npm run cli -- stage-reset projects/<slug> qa-export` and continue with the stage loop.
6. If the `Next:` line says `interactive`, stop: the stage needs the user. Tell them to run the setup skill of the kind, which resumes where the project stands: `/new-video <slug>` for a music video (`setup`, `brief`, `treatment`), `/new-episode <slug>` for an episode (`setup`, `script`), `/new-meme <slug>` for a meme (`setup`, `script`). The `Next:` line names the command. Never dispatch an interactive stage to a stage runner.

## Review rounds

Each `Review:` line of `status` is an open round: notes the user sent from the board's review view. Answer them oldest first, one runner per round:

1. Dispatch **one** `stage-runner` with the project path, the stage ID `review-fix`, the skill `assembly-render` (section "Review rounds"; for a round from the contact sheet its part "A round from the contact sheet"), the round file, and the replies file to write. Add `ai-clips` when a note asks for new or changed generated media, and always for a round from the contact sheet.
2. On `STATUS: blocked`, print the reason and stop; the round stays open.
3. On success, check the answer: `npm run cli -- validate-file projects/<slug>/review/rounds/<NNN>.replies.json`.
4. If `qa-export` was done and the fixes changed the picture, run `npm run cli -- stage-reset projects/<slug> qa-export`, so the stage loop builds QA and the release again from the fixed renders.

Done when `status` prints no `Review:` line.

A round the user sends while this command runs reaches the session after its current tool step, as a hook line "Review round <n> of <slug> … is open". Finish the step in front of you (a stage runner you are waiting for, a `stage-done`), then answer the round as above before the next stage.

## Stage loop

Repeat until the project is done or a hard stop occurs:

1. Determine the next stage and its skills from the `Next:` line of `status`. The autonomous stage IDs are:
   - music video: `audio-analysis`, `style-character`, `storyboard`, `assets`, `assembly`, `qa-export`. With a post-credits scene (`script.yaml`), `voice-track` and `post-credits-track` come between `style-character` and `storyboard`; a track over 30 seconds is a hard stop;
   - episode: `voice-track`, `episode-track`, `storyboard`, `assets`, `assembly`, `qa-export`. An episode has no style stage: its style, characters, and sets are the series canon in `projects/<series>/`, which a stage runner reads and never writes;
   - meme: `style-character`, `voice-track`, `episode-track`, `storyboard`, `assets`, `assembly`, `qa-export`. Its bibles are its own, written in `style-character` after the script; an episode track over 30 seconds is a hard stop.
2. Mark it running: `npm run cli -- stage-start projects/<slug> <stage>`.
3. Dispatch **one** `stage-runner` subagent with a fresh context; for `assets`, run the package loop instead (**Asset packages**, below). The prompt must include:
   - the project path,
   - the stage ID and the project kind,
   - the skill(s) for that stage, from the `Next:` line,
   - the instruction to read `.claude/skills/<skill>/SKILL.md`,
   - the instruction to write only the stage outputs,
   - the instruction to return a compact summary with `STATUS: ok`, `STATUS: handoff`, or `STATUS: blocked`, the output paths, warnings, and spend.
   Do not paste raw images, audio, or full transcripts into the subagent prompt.
4. If the runner returns `STATUS: blocked` or a fatal validation error:
   - `npm run cli -- stage-fail projects/<slug> <stage> --error "<short reason>"`,
   - print the reason and stop. Budget, missing credentials, and unrecoverable validation are hard stops.
5. If the runner succeeds, mark done:
   `npm run cli -- stage-done projects/<slug> <stage> --outputs <comma-separated paths>`.
   Use the output paths the runner reports.
6. If `review_mode: final` and the next stage is `qa-export`, stop and ask for the final review. Otherwise continue.

## Handoffs

A stage runner stops before its context reaches 150,000 tokens and returns `STATUS: handoff` with a handoff file. The stage stays `running`:

1. Dispatch a fresh `stage-runner` for the same stage (or package, or review round) with the same prompt and the path of the handoff file. Never resume the old runner with a message: that keeps its full context.
2. A handoff does not count as one of a package's two runners.
3. When two handoffs in a row close no open item, run `stage-fail` with the open items and stop.

New instructions for a stage that already ran long also go to a fresh runner, not to the old one.

## Asset packages

The `assets` stage runs as asset packages: one `stage-runner` per package, each in a fresh context, in the order `assets-plan` gives them. After `stage-start`:

1. Run `npm run cli -- assets-plan projects/<slug>`. It prints one line per package (`<id>  <status>  <shots>  <reason>`), then `Next: <id>` or `All asset packages done.`
2. On `All asset packages done.`, run `stage-done` (step 5 above) with the outputs the runners reported, and go on with the stage loop.
3. Dispatch one `stage-runner` for the `Next:` package. Beside what step 3 above names, the prompt carries the package id, its shots from the plan line, and its skill: `remotion-motion` for `component:<Name>`, `ai-clips` for `batch:<n>`, `world-shots` for `world`. The runner does only that package and returns its summary.
4. On `STATUS: blocked`, handle it as step 4 above.
5. Run `npm run cli -- assets-plan projects/<slug> --next`. A different id, or nothing: back to 1. The same id again: dispatch one more runner for it, with the reason from the plan line. When it is still open after that second runner, run `stage-fail` with `"<id> still open: <reason>"` and stop.

## Context discipline

- The main context may read `state.json`, `project.yaml`, `review/report.md`, and the runner's short summary.
- The main context must not read raw assets, full storyboard YAML, or full timing JSON.
- If a stage needs a large artifact, the stage-runner reads it; the main context only gets the summary.
- Asset production runs as asset packages (**Asset packages**): this command reads `assets-plan` and dispatches one runner per package; the plan's lines are all it reads of the stage.

## Hard stops

- Budget exceeded or batch cap exceeded.
- Missing credentials when a real provider is configured.
- Validation failure that the stage cannot fix after its bounded retries.
- A required user-owned file would be overwritten (`timing.overrides.json`, `project.yaml`, an imported take, or the series canon).

Report the hard stop with the exact command the user can run to continue.

## After the pipeline

The pipeline ends with `qa-export`. Uploading is the user's step: `publish` reaches YouTube and TikTok, so this command never runs `publish` or `publish-auth`, and neither does a stage runner. When the project is done, point the user to the board's release view (`npm run cli -- board`, a server they start themselves), where they post, tick off what went live, and approve the release for the autopilot; [docs/publishing.md](../../docs/publishing.md) covers `publish` and the autopilot.
