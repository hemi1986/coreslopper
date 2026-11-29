---
id: ST-092
title: Skills and the stage runner pick no models or workflows
type: task
ui: false
priority: should
size: null
risk: null
depends_on: [ST-091]
labels: [feature:model-catalog]
feature: model-catalog
status: in-progress
---

## Task
Feature `model-catalog` (ADR 0061). `ai-clips` and `storyboard` set tiers and `--workflow pika-h3-flf2va` /
`qwen-edit-quality` per batch, which bypasses the user's choice.

- `queue add` and `patch` lose `--workflow`; a passed `--workflow` fails with a hint to the shot's `model_choice`.
- `ai-clips`, `storyboard` and `stage-runner` (workspace payload) name no tier, workflow or provider. They write a
  shot `model_choice` only when the user asks for it in a shot round (ST-085/086). Load `writing-for-agents` first.
- `--provider` stays for hand runs by the user; the skills do not use it.

## Acceptance Criteria
- [ ] `queue add --workflow …` fails with the hint
- [ ] A grep over `workspace/.claude/` finds no `--workflow`, no tier role and no `--provider` in a command the agent runs
- [ ] A clip batch the stage runner queues runs on the project's clip choice
- [ ] typecheck and vitest green

## Out of Scope
- The order of wizard and shot rounds (unchanged)

## Open Questions
- none
