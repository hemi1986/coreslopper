# Vision – coreslopper

<!--
  Source of truth for scope. `/bootstrap` and `/adopt` grill this file with the user and remove every
  answered `[OPEN]`. Keep it short enough that someone reads it before a decision.
-->

## Problem

Making a video from an idea takes many tools and many hand steps: writing, images, clips, voice, timing, editing,
thumbnails, platform texts and uploads. An agent can do most of it, but without a workflow it forgets decisions,
redoes paid work and produces videos that look generated. coreslopper is a general film workflow for Claude Code
(and OpenCode): creative work is agent work, mechanical work is tested scripts, and every step is a file that can be
resumed, checked and reviewed. It is built first for its maintainer's channels and is meant to enable other creators
to make the same kinds of videos.

## User groups

| Group | What they need | Where they are |
|---|---|---|
| The maintainer (primary) | Music videos, series, memes and narrated explainers for his own channels, produced locally where possible; his decisions shape the workflow first | A desktop with a local GPU (ComfyUI), WSL, Claude Code |
| Other creators | A workspace they can set up with `npx` and run from the docs alone, with cloud providers when they have no GPU | Their own computer, a desktop browser for the board |

## Goals

- One workflow for every kind of film: a new project kind is a profile entry and its stages, not a branch of
  `if kind ===` through the code.
- A project runs from setup to the release package without hand edits other than the user-owned files.
- Paid work is never repeated: every generation is cached, estimated and booked against a budget before it runs.
- What a video claims is checked: lyrics, script lines, terminal recordings and exhibits are files that validation
  reads, and a shot can only show what they hold.
- Local first: every step that can run on the user's own machine can, at no cost.
- The board is where the user runs the workflow: they start an agent on it, talk to it, and answer what it asks
  with the stills, clips and takes in view. The terminal stays a full second way, and a project's files stay the truth
  for both (user, 2026-12-13).
- The core stays general: what only one setup or one channel needs goes into the workspace's `local/` extensions,
  not into the shipped workflow.

## Non-goals

- Generating songs or lyrics. The song always exists already.
- Faking people. No AI persona presents facts as if it were a real person, and nothing imitates a real person.
- A hosted service, a paid edition or a skill marketplace listing. coreslopper stays open source on GitHub and npm.
- Publishing without the user. Every public post needs the user's approval.
- A mobile layout for the board.

## Success criteria

- By March 2027 a narrated explainer series runs through the workflow week by week: one long video and its Shorts
  per week, with the user's own work limited to choosing the task, editing the script draft and recording it.
- Music videos and memes keep working unchanged through the same period; adding the explainer kind changes no
  behaviour of the existing kinds, and their tests stay green.
- Every project kind has a demo project that renders on the mock provider in a fresh `npx coreslopper init`
  workspace, without keys and without a GPU.
- At least one creator other than the maintainer has produced and published a video with coreslopper.

## Constraints

- Devices: the board is used in a desktop browser on the computer it runs on. A 1440 px wide window is the design
  size, and nothing needs horizontal scrolling down to 1280 px. There is no mobile layout (user, 2026-11-27).
- Platforms: YouTube's monetization rules for generic, repetitive or template-based content and for AI personas on
  sensitive topics apply to every channel the workflow serves.
- Languages: a project's content is in the language the project sets (`release.language`), any language; the
  workflow and its documents are English.
- Licence: MIT for the repository; Remotion is source-available under its own licence.
- Budget: a budget per project and per series; local runs cost nothing.

## Domain in one paragraph

A project is one film of a kind: a music video built from an existing song, an episode of a series built from a
script, a meme built from a pitch, or an explainer built from recordings of real work. Its stages turn the source
into timing, bibles, a storyboard, generated or rendered assets, a render and a release package. The agent writes
the creative artifacts; scripts measure, validate, generate through providers, render and publish. The user owns the
inputs, the budget, the overrides and every decision to publish.