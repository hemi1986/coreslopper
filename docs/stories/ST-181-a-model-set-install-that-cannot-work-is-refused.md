---
id: ST-181
title: A model set install that cannot work is refused before it downloads
type: domain
context: BC-Generation
aggregate: AGG-ModelSet
command: CMD-InstallModelSet
ui: false
priority: must
size: null
risk: null
events: [EVT-ModelSetInstalled, EVT-ModelSetInstallRefused]
depends_on: [ST-180]
labels: [feature:tela-provider]
feature: tela-provider
sources: [docs/research/tela-local-provider.md]
status: ready-for-human-review
---

## Story
As a user, I want `tela install` to tell me why a download cannot work before it fills my disk, so that I can fix
the cause instead of reading a failed download's log.

## Context
Feature `tela-provider`, decided by the user on 2026-12-14. The command's rules (CMD-InstallModelSet) and the
invariants of AGG-ModelSet:

- **Gated repositories.** The Ideogram 4.6 files come from a gated repository: Hugging Face serves them only to a
  login that accepted the licence on the repository's page (F6, F10 in `docs/research/tela-local-provider.md`). The
  command checks this before the first download of the set.
- **Disk space.** The sizes of the missing files are known from `config/tela-models.yaml`; the free space of the
  Tela model folder's disk is checked against their sum plus 1 GB before the first download.
- **The download tool.** Downloads use the `hf` command with the user's own login; coreslopper stores no token.
- **A partly downloaded set is not installed.** A download that fails leaves the files that arrived and names the
  ones that are missing; the next run continues with them (ST-180).

Each rejection names its cause and the way out, as the texts below.

## Acceptance Criteria

Scenario: A gated set without an accepted licence is refused
  Given the set "ideogram-4.6" from a gated repository and a login that did not accept its licence
  When the user runs tela install ideogram-4.6
  Then the command fails with "\"ideogram-4.6\" comes from a gated repository. Accept its licence at https://huggingface.co/ideogram-ai/Ideogram-4.6-dev-Comfy, log in with hf auth login, and run this again."
  And no file of the set is downloaded

Scenario: Too little disk space is refused before the first download
  Given a model set whose missing files need 62 GB and a Tela model folder with 40 GB free
  When the user runs tela install for that set
  Then the command fails with "Not enough disk space in" followed by the folder and "63 GB needed, 40 GB free."
  And nothing is downloaded

Scenario: A missing download tool is named
  Given a machine without the hf command
  When the user runs tela install
  Then the command fails with "The hf command is missing. Install it with: pip install -U huggingface_hub"
  And nothing is downloaded

Scenario: A failed download leaves the set not installed and names what is missing
  Given a set of three missing files whose second download fails
  When the user runs tela install for that set
  Then the command exits with an error that names the two files still missing
  And tela install --list shows the set as not installed with the first file present

## Out of Scope
- Checking whether a licence fits the user's use: the command names the licence, the user decides (HS-297)
- Retrying a failed download inside one run

## Open Questions
- none
