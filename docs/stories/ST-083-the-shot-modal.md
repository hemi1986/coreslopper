---
id: ST-083
title: A shot's card opens its keyframe, clip attempts and prompts
type: task
ui: true
priority: should
size: null
risk: null
depends_on: [ST-081]
labels: [feature:shot-workbench]
feature: shot-workbench
status: in-progress
---

## Task
Feature `shot-workbench`, decided by the user on 2026-11-29 (all attempts, the filed one marked). The user sees what was
generated for a shot, how, and why the agent kept it.

- A click on a card opens a modal (instead of the keyframe in a new tab): the keyframe or still large; the shot's
  description, text, section and times; its model choice per purpose with the "Shot override" chip (ST-081).
- **Clip:** a player with the filed clip (`asset` of the shot, or the queue item's `out`), and below it a strip of
  every attempt from the queue (`attempts/<shot>-a<n>`): number, score and verdict, the provider and model that made
  it (from `assets/manifest.jsonl`), and a mark on the filed one. A click plays that attempt.
- **Prompts:** `prompts.keyframe` and `prompts.video` as read-only text, each with a copy button; a shot without a
  prompt says "no prompt".
- The modal's URL is `#/p/<slug>/contact-sheet/<shot>`, so it can be linked.
- **From the review view:** each note lists its shots (as today); each shot id becomes a link to that URL.
- One API route returns the shot's details: `/api/production/projects/<slug>/contact-sheet/<shot>`.

## Acceptance Criteria
- [ ] A card of an AI shot with three attempts opens the modal with the filed clip playing and three attempts, the filed one marked
- [ ] An attempt shows its score, verdict, provider and model
- [ ] A motion shot's modal shows its still and no clip strip
- [ ] A shot id in a review note opens that shot's modal
- [ ] An unknown shot in the URL shows "This shot is not in the storyboard" and the grid

## Out of Scope
- Editing anything in the modal (ST-084)
- Filing another attempt than the agent did

## Open Questions
- none
