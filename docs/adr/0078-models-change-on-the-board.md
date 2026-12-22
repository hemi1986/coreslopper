---
status: accepted
date: 2026-12-22
---

# The models of a production change on the board, and the workspace has default models

Extends [ADR 0062](0062-operation-model-catalog.md).

## Context

The wizard wrote `model_choice` once. Afterwards the user edited `project.yaml` or `series.yaml` by hand, the episode
wizard offered no models, and every new production started from the same built-in preselection. A project that already
has assets raises a second question: whether those are made again on the new model. That costs money or hours of local
GPU time, so no default may answer it.

## Decision

1. **The board changes the model choice of a project and a series**, with the wizard's own fields. `providers.<group>`
   follows the group's pick, and the rest of the file stays as written.
2. **Assets are made again only on the user's answer** (user, 2026-12-22). A change that would move an item with an
   attempt or a filed result to another model, preset or setting is refused without a yes or no. "No" changes the choice
   only.
3. **"Yes" makes the affected shot assets again** (user, 2026-12-22): keyframes, clips and lip-sync clips whose model
   changes, and those that start from one of them, because the film would else still show the old picture. Characters,
   sets, voices and sounds stay. They return to the generation queue as their next attempt, so earlier attempts are
   kept, and the stages from `assets` on return to pending. The board generates nothing itself.
4. **A prompt in the old model's form** is built again when it came from the storyboard; one written by hand that the
   new model does not take becomes `needs-fix` for the agent.
5. **A series asks which existing episodes change too** (user, 2026-12-22). An episode keeps its own copy
   ([ADR 0042](0042-series-and-episode-audio.md)), may pick its own models in the wizard, and answers decision 2 for itself.
6. **Default models** in `config/model-choice.yaml` preselect the models of a new music video, series or meme (user,
   2026-12-22). `new` and `new-series` use them when the command names no provider. They never change an existing production.
7. **Refusals**: any change while the queue runs; "yes" also while a stage runs, once the release has started (as for a
   post-credits scene, [ADR 0063](0063-post-credits-scene.md)), and while it is approved, because the autopilot would
   post the old videos.

## Consequences

- Assets made outside the queue have no item, so the change neither counts nor repeats them.
- After a "no", the project mixes models. The item records no model, so the board cannot offer the same repeat later;
  a shot round on the contact sheet makes single shots again.
