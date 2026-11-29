---
status: superseded by ADR-0062
date: 2026-11-29
---

# Model choice per purpose: keyframe, clip, lip-sync

## Status

Accepted — 2026-11-29 (feature `model-choice`; the user decided binding, catalog and scope in the grilling).
Extends [ADR 0006](0006-fal-adapter-cache-budget.md) (a model switch is a configuration change). It changes the
`AGG-ModelRoles` invariant from HS-88: the user now sets a project's model choice in the board, not only the agent.

## Context

Which model generates a still or a clip is not visible today. `project.yaml` names a provider per kind
(`providers.image`, `providers.video`, `providers.lipsync`), `config/models.yaml` names a model per role and provider,
and the agent picks the role per item (`video.image_to_video.fast`, `.quality`, `.premium`, `.budget`) and sometimes
another provider with `--provider`. The user sees none of it before the money is spent.

## Decision

- **Three purposes, each a provider and a model.** `project.yaml` gets `model_choice` with `keyframe`, `clip` and
  `lipsync`, each `{ provider, model }`. The board wizards for a music video, a series and a meme offer them as
  "Provider → Model"; an episode copies its series' choice like its providers.
- **Purposes cover roles.** `keyframe` covers `image.keyframe` and `image.keyframe.budget`; `clip` covers
  `video.image_to_video.*`; `lipsync` covers `video.lipsync`. Every other role (edits, character sheets, background
  removal, text-, first/last-frame- and reference-to-video, audio) follows the purpose's provider through
  `providers.*` as before.
- **The catalog is `config/models.yaml`.** A purpose offers, per provider, every distinct model its roles name there,
  with that entry's params and price. A model the catalog does not list is rejected; a hand edit of `models.<role>`
  in `project.yaml` stays possible.
- **Binding, with visible exceptions.** A batch item of a covered role runs on the choice whatever tier the agent
  wrote. A shot may override a purpose in `storyboard.yaml` (`model_choice` on the shot, same shape); the agent may
  write such an override, and the contact sheet shows it on the shot's card.
- **Order.** `--provider` of a batch > the shot's override > the project's choice > the role's resolution as today.
  A project without `model_choice` resolves exactly as today, so no migration.

## Considered options

- **One image model and one video model.** Rejected: an edit with references needs a model that takes references; a
  text-to-image keyframe model often does not.
- **Write the choice into `models.<role>` overrides.** Rejected: a clip choice would be copied into four tier roles,
  and the user's choice could not be told apart from a hand override.
- **The choice as a starting point the agent may leave.** Rejected by the user: it keeps the model invisible.

## Consequences

- The agent's tier choice for a clip has no effect when the project has a clip choice; `ai-clips` says so, and a
  hero shot that needs another model gets a shot override instead.
- The budget check prices an item at the chosen model's price, so the estimate in the wizard and the run agree.
- Changing the choice of an existing project is a hand edit of `project.yaml` for now; the contact sheet's
  per-shot override is the board's way to change a single shot (feature `shot-workbench`).
