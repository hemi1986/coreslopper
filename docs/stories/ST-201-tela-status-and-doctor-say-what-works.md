---
id: ST-201
title: tela status and doctor say what works on the tela provider and what is missing
type: task
context: BC-Generation
ui: false
priority: must
size: null
risk: null
depends_on: [ST-180, ST-182]
labels: [feature:tela-provider]
feature: tela-provider
sources: [docs/research/tela-local-provider.md]
status: ready-for-human-review
---

## Task
Give the user and the agents one place that says whether the tela provider can run, and the exact command when it
cannot (read models RM-TelaStatus and RM-ModelSets; user, 2026-12-14: "`doctor` names missing files with the
command and the login hint").

## Acceptance Criteria
- [ ] `npm run cli -- tela status [--json]` prints: the server URL; reachable or not; whether the workspace started
      it; its version and the minimum version; ready or loading; generations running and waiting; free and total
      GPU memory; the checkpoints the server lists. It exits 0 also when no server runs ("No Tela server at
      http://127.0.0.1:8765. Start it with: npm run cli -- tela start").
- [ ] `npm run cli -- tela install --list [--json]` (ST-180) and `tela status` share one reading of the model sets:
      per set its files present and missing, size, licence, source, gated, and the catalog models that need it.
- [ ] `doctor` gets a Tela group, shown only when Tela is installed or a project's providers or model choice name
      `tela`: the binary (`TELA_BIN`) and its version against the minimum, with the update hint of ST-182 when it is
      too old; the server (reachable, managed, ready), marked as "only needed when a provider is tela" when it does
      not answer; one line per model set a catalog model of a project needs, with its missing files and
      `Run: npm run cli -- tela install <set>`; for a missing set that is gated, the hint
      `Log in first: hf auth login, and accept the licence at <source URL>`; a missing `hf` with its install hint.
- [ ] `doctor` shows the GPU memory budget a start would use: the size of `TELA_VRAM_BUDGET`, or for `auto` three
      quarters of the GPU's total memory in whole GB (HS-301), for example "GPU memory budget 12gb (auto, 16 GB GPU)".
- [ ] `doctor --json` carries the same checks with stable ids (`tela`, `tela-version`, `tela-server`,
      `tela-set-<name>`, `tela-hf`, `tela-vram-budget`).
- [ ] A too-old Tela, a missing set of a model a project uses, and a missing binary while a project uses `tela` are
      failures; everything else in the group is information or a warning.
- [ ] `.env.example` lists `TELA_URL`, `TELA_API_KEY`, `TELA_VRAM_BUDGET`, `TELA_BIN`, `TELA_MODELS` and
      `TELA_START_TIMEOUT_MINUTES` with their defaults; `docs/providers.md` gets the Tela section: install Tela with
      its installer, `tela install`, `tela start`, the model sets and their licences, what runs only on tela.
- [ ] Tests against a fake Tela server and a temporary model folder: status with and without a server; doctor's
      group for a missing set, a gated set, a too-old version, and a workspace that never names tela (no group).
