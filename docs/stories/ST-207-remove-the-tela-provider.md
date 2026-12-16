---
id: ST-207
title: Remove the tela provider
type: chore
ui: false
priority: must
size: null
risk: null
depends_on: [ST-205]
labels: [feature:tela-provider]
feature: tela-provider
status: done
---

## Context
The user decided on 2026-12-16 to take the `tela` provider out of coreslopper completely; ADR 0071 is rejected.
The removal is a change of its own, not a `git revert`: the groundwork that does not depend on Tela stays – the
provider table (ST-178), the **H3 Prompt** for plain MiniMax H3 models on `vast` (ST-186), the prompt guides for
MiniMax H3 and Ideogram (ST-203) and the `h3-prompt` bench cases on `vast` (ST-205). The **Clip Edit**, the
**Clip Extension**, the **Clip Dub**, the **Control Video**, the **Reference Module**, the **GPU Handover** and the
fix operation of a failed clip existed only on `tela` and go with it.

## Task
Remove the provider, its server and install commands, its catalog models and operations, its board options, its
bench targets and its documentation for the user. A workspace that still names `tela` gets an error that says
what to change instead of a schema dump.

## Acceptance Criteria
- [x] `tela` is no row of the provider table; `tela start`, `tela stop`, `tela install`, `tela status`, `tela free`,
      the Tela group of `doctor`, the GPU handover, `config/tela-models.yaml` and its schema are gone
- [x] The catalog operations `video_edit`, `video_extension`, `video_dub`, the generation operations `editVideo`,
      `extendVideo`, `dubVideo`, `bakeReference`, the catalog fields `control` and `requires`, the pose control
      video and the art director's `fix_operation` are gone; the catalog field `h3` stays for `vast`
- [x] A workspace that names `tela` – as a provider in a project, a series or a model choice, as a catalog provider
      in `config/models.yaml`, as a bench target or in a `--…-provider` option – fails with one message that names
      the file and says to choose another provider (`comfyui` locally, `vast` on a rented GPU, or a cloud
      provider); `doctor` names `TELA_*` settings left in `.env`, and the old `tela` commands say they are gone
- [x] The prompt guides `ai-clips/h3.md` and `ai-clips/ideogram.md` and the provider table stay, without `tela`;
      `ai-clips/tela.md` is gone; the media agents and skills name no tela operation
- [x] ST-205 is `done`: the `h3-prompt` cases and their `vast` targets stay, the tela targets are gone
- [x] ADR 0071 is `rejected` with its reason; the domain model, the glossary, `docs/providers.md` and
      `.env.example` name no Tela that a user could still reach
- [x] The scenarios of the done tela stories are recorded as superseded by ST-207; `npm test`,
      `npm run typecheck` and the gate are green, `npm run schema` leaves no diff

## Out of Scope
- Cleaning a workspace's `.cache/tela/` or the Tela model folder: they are the user's files
- A replacement for the clip edit, extension and dub on another provider

## Open Questions
- none
