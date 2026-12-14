---
id: ST-180
title: Install the model sets of the tela provider
type: domain
context: BC-Generation
aggregate: AGG-ModelSet
command: CMD-InstallModelSet
ui: false
priority: must
size: null
risk: null
events: [EVT-ModelSetInstalled, EVT-ModelSetInstallRefused]
depends_on: [ST-179]
labels: [feature:tela-provider]
feature: tela-provider
sources: [docs/research/tela-local-provider.md]
status: ready-for-human-review
---

## Story
As a user, I want one command that downloads the model files a tela model needs into the Tela model folder,
so that I do not have to find repositories, file names and folders myself.

## Context
Feature `tela-provider`, decided by the user on 2026-12-14 ("missing models are installed through Tela"). Tela
downloads no model file itself (F10 in `docs/research/tela-local-provider.md`); the documented way is `hf download`
into `$TELA_MODELS`. `npm run cli -- tela install` does that for the **Model Sets** of `config/tela-models.yaml`
(ST-179). The agent runs it at the user's request.

- **Which sets.** Without a name: the sets required by the tela catalog models marked `default: true`. With names:
  those sets. `--all`: every set. `--list` shows every set (files present and missing, size, licence, source, gated,
  installed) and downloads nothing; `--dry-run` prints what a run would download.
- **Installed** means every file of the set exists in the Tela model folder (`TELA_MODELS`, default
  `~/.tela/models`) at the size its source names (AGG-ModelSet). Only missing files are downloaded. No model file is
  deleted or overwritten.
- **Folders.** A file goes to the folder Tela reads it from (`diffusion_models/`, `text_encoders/`, `vae/`, `loras/`,
  `model_patches/`). A file its repository keeps elsewhere (the INT4 checkpoints under `dit/`, F10) is moved there
  after the download.
- **Licence.** Before a set's download the command prints the licences of its files with their licence pages and
  the source repositories (a set can span repositories, HS-302). Nothing is downloaded from a source no file names.
- The model files never enter the workspace, the repository or the generation cache.

Adopted: the README's INT8 files with the INT4 text encoder as the default set (HS-291), the Comfy-Org LoRA file
names that exist in the repository (the README's `…_768p…` name of the 8-step LoRA does not, "Conflicts" in the
research file). The refusals are ST-181.

## Acceptance Criteria

Scenario: The default model sets are installed into the Tela model folder
  Given an empty Tela model folder and a Hugging Face login
  When the user runs tela install without a name
  Then every file of the sets the default tela models require is in the folder Tela reads it from
  And the command names each set's licence, licence page and source repository before its download
  And tela install --list shows these sets as installed

Scenario: Only missing files are downloaded
  Given a Tela model folder that holds every file of the set "minimax-h3" except its text encoder
  When the user runs tela install minimax-h3
  Then only the text encoder is downloaded
  And no existing model file is changed

Scenario: A file kept in another folder of its repository lands where Tela reads it
  Given the set "minimax-h3-int4", whose checkpoints sit under dit/ in their repository
  When the user runs tela install minimax-h3-int4
  Then the checkpoints are in diffusion_models/ of the Tela model folder
  And no dit/ folder is left in the Tela model folder

Scenario: An unknown model set is refused with the known ones
  Given the model sets of config/tela-models.yaml
  When the user runs tela install nope
  Then the command fails with "Unknown model set \"nope\". Known: " followed by the names of every set
  And nothing is downloaded

## Out of Scope
- Installing or updating Tela itself: the user runs Tela's installer; `doctor` names the version (ST-201)
- Removing model files
- Model files for ComfyUI

## Open Questions
- none
