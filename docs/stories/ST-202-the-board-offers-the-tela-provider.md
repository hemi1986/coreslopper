---
id: ST-202
title: The board offers the tela provider and its models
type: chore
context: BC-Board
ui: true
priority: must
size: null
risk: null
depends_on: [ST-178, ST-179, ST-201]
labels: [feature:tela-provider]
feature: tela-provider
sources: [docs/research/tela-local-provider.md]
status: ready-for-human-review
---

## Task
Show the tela provider wherever the board shows providers and models. Decided by the user on 2026-12-14 (Q12): the
board shows Tela in the provider and model selection, on the models page and in the status; no new screens.

## Context
One job per screen stays as it is; this chore adds options and lines to existing screens. Wording: "Tela (local
GPU)", "Clip edit", "Clip extension", "Clip dub", "not installed", "GPU memory freed". Recommendation, not reviewed
by the user – delegated.

## Acceptance Criteria
- [ ] The wizard's provider selects (image, video, lip-sync) offer `tela` next to `comfyui`, labelled "Tela (local
      GPU)", with the same "free" label as ComfyUI; the lists come from the provider table of ST-178, not from a
      copy in the board's code. Choosing `tela` offers the tela catalog models of the operation; the default model
      is the catalog's default for tela.
- [ ] A tela model whose model set is not installed is offered with the note "not installed" and the command
      `npm run cli -- tela install <set>` as its hint; the wizard does not block on it (`doctor` and `generate`
      name it again).
- [ ] The models page lists the tela models under their operations with the label "free · local GPU", their notes
      and licences from the catalog, and whether their model sets are installed. The new catalog operations have
      names: "Clip edit" (`video_edit`), "Clip extension" (`video_extension`), "Clip dub" (`video_dub`).
- [ ] The models page's model choice of a project and of a shot accepts `video_edit`, `video_extension` and
      `video_dub` like every operation.
- [ ] The production events `tela-started`, `tela-stopped` and `gpu-memory-freed` appear in the production view's
      event list with one line each ("Tela started · 12gb · ready after 13 min", "Tela stopped", "GPU memory freed
      · comfyui · handover"), like a ComfyUI restart today. There is no chip and no button for Tela: the cost chip
      of G11 is for running cost, and a local server has none.
- [ ] A queue run that stopped for Tela (ST-197) shows its stop message in the production view as every stop
      message is shown.
- [ ] The verdict view shows a verdict's fix operation (ST-199).
- [ ] Empty case: a workspace without Tela shows the tela models on the models page as "not installed"; nothing
      else in the board changes.
- [ ] Board tests: the wizard offers tela and its models; the models page marks an uninstalled set; the three
      production events render.
