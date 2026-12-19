---
id: ST-249
title: meridian install puts the pinned Meridian into the workspace
type: domain
context: BC-Workspace
aggregate: AGG-MeridianInstall
command: CMD-InstallMeridian
ui: false
priority: should
size: null
risk: high
events: [EVT-MeridianInstalled, EVT-MeridianInstallRefused]
depends_on: []
touches: ["packages/core/src/meridian.ts", "packages/core/src/index.ts", "packages/cli/src/meridian.ts", "packages/cli/src/index.ts", "tests/**"]
labels: [feature:meridian]
feature: meridian
sources: [docs/research/meridian-studio.md]
status: ready-for-human-review
---

## Story
As a user, I want `meridian install` to set up Meridian in my workspace, so that the pipeline can build set worlds without my installing Python packages by hand.

## Context
Feature `meridian`, ADR 0075 decision 1 (proposed). Meridian has no package: an installation is its source at a tag
plus a Python 3.12 environment with its pinned `requirements.txt` (F13 in `docs/research/meridian-studio.md`); it installs unchanged with uv on
Linux (`docs/research/meridian-spike/README.md`). `npm run cli -- meridian install`:

1. needs `git` and `uv` (`detectTools`); without one it is refused with
   "meridian install needs uv – run init --install-tools" (or git), and nothing changes;
2. on macOS it is refused with "Meridian needs OpenGL 4.3, which macOS does not have";
3. clones the pinned tag of `https://github.com/hemi1986/meridian` into a folder beside `.tools/meridian/` and
   checks that its commit is the pinned one – tag `v0.3.0`, commit `e1913cc3c545d1f85f77da2f05a20d196ddee860`, one
   constant in `packages/core/src/meridian.ts`; another commit is refused with both ids;
4. builds `.venv` with `uv venv --python 3.12` and `uv pip install -r requirements.txt`;
5. runs Meridian's `doctor --json` (F3) and only then renames the folder to `.tools/meridian/` – an earlier
   installation is replaced only by one that answered ok.

Every call of Meridian goes through one module (`packages/cli/src/meridian.ts`): it finds the installation
(`MERIDIAN_DIR` of `.env`, else `.tools/meridian/`) and the Python of its `.venv` (`bin/python`, on Windows
`Scripts/python.exe`), runs `studio.py <args> --json` without a shell, and reads the answer – one JSON object on
stdout; exit 0 with `ok`, exit 2 an error with `message`, exit 3 a negative check (F1). The tests replace git, uv
and Meridian with stand-ins; no test needs the network, Python or a GPU. Technical decisions are recommendations, not reviewed by the user (delegated, 2026-12-19).

## Acceptance Criteria

Scenario: Meridian is installed at the pinned version
  Given a workspace without ".tools/meridian" on a computer with git and uv
  When the user runs "meridian install"
  Then ".tools/meridian" holds Meridian "v0.3.0" with its Python environment in ".tools/meridian/.venv"
  And the command ends with the version, the device and the OpenGL version Meridian's doctor reports

Scenario: The pinned version that is already installed changes nothing
  Given ".tools/meridian" holds Meridian "v0.3.0" and its doctor answers ok
  When the user runs "meridian install"
  Then nothing is downloaded
  And the command says "Meridian v0.3.0 is installed"

Scenario: An own checkout is left alone
  Given ".env" sets MERIDIAN_DIR to a folder that holds Meridian
  When the user runs "meridian install"
  Then nothing is installed
  And the command says that the checkout of MERIDIAN_DIR is used as it is

Scenario: A failed install keeps the earlier installation
  Given ".tools/meridian" holds Meridian "v0.2.0"
  And the doctor of the downloaded "v0.3.0" answers "OpenGL 4.3 is not available"
  When the user runs "meridian install"
  Then the install is refused with "OpenGL 4.3 is not available"
  And ".tools/meridian" still holds Meridian "v0.2.0"

## Out of Scope
- Installing uv, git or a GPU driver
- Windows without WSL and macOS
- Installing Meridian during `init`

## Open Questions
- none
