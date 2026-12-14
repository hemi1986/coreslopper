# Code review – stage A of the tela provider (ST-180 round 3, ST-181, ST-183, ST-184, ST-201)
Base: origin/main · Commits: 25 (to 9821e58a) · Date: 2026-12-14

One review for the whole stage, as the developer chose. Each finding is **fix now** (a real defect or a broken story
rule or invariant) or **later** (robustness on rarer setups, test quality, wording). Only the fix-now rows are fixed
in this stage; #6 and #7 were fixed too, because they were one line each.

Narrow tests: `tela-install`, `tela-stop`, `gpu-handover`, `tela-status` – 51 passed. Checked on this machine (WSL2):
`hf` 2.7.0 has `download --dry-run` and writes `Access denied … requires approval` to stderr; `df` gives 573 GB free on
`/` and 199 GB on `/mnt/c`; on drvfs `realpath('/mnt/c/WINDOWS')` keeps the typed case and has the inode of
`/mnt/c/Windows`.

## ST-180 round 3
R2-1: the link case is fixed; the case folding did not hold on WSL2 (#1). R2-2, R2-3 and R2-4 are correct.

| # | Severity | Area | File:line | Finding | Source | Suggested direction | Fix |
|---|---|---|---|---|---|---|---|
| 1 | blocker | rule-bypass (fixed) | packages/core/src/tela-models.ts:52-61 | Case folding only on `darwin`/`win32`; WSL2 is `linux`, its `/mnt/c` ignores case and `realpath` keeps the typed case, so `TELA_MODELS=/mnt/c/…/WS/models` for a workspace `/mnt/c/…/ws` passes. | AGG-ModelSet invariant 2; ADR 0071 e | Compare identities (`dev`+`ino`) of the workspace with the model folder's nearest existing folder and every folder above it. | fix now |
| 2 | major | robustness (fixed) | packages/cli/src/tela-install.ts:144-154 | Under WSL2 `statfs` of `~/.tela/models` reads the virtual disk (573 GB), not the Windows drive behind it (199 GB). | ST-181 "Disk space" | Under WSL, for a folder outside `/mnt/`, use the smaller of the folder's and `/mnt/c`'s free space and name both. | fix now |
| 3 | major | correctness (fixed) | packages/cli/src/gpu-handover.ts:57 | The handover's constructor runs `telaSettings(env)`: any invalid Tela start setting fails every ComfyUI generation. | ST-184 "Only when needed" | Read only `TELA_URL`/`TELA_API_KEY`, lazily; an invalid one counts as no Tela running. | fix now |
| 4 | major | robustness | packages/cli/src/gpu-handover.ts:95-101 | A `/health` timeout counts as "not running", so a Tela too busy to answer is skipped. | ST-184 "Never under a running generation" | Treat a timeout as busy; verify whether Tela answers `/health` during a clip. | later |
| 5 | minor | robustness | packages/cli/src/gpu-handover.ts:104-115 | ComfyUI's `/free` answers before its worker has freed the memory. | ST-184 GPU Handover | Poll `/system_stats` briefly after the free, or verify it is harmless. | later |
| 6 | minor | correctness (fixed) | packages/cli/src/gpu-handover.ts:64-82 | `last` is set when the other server did not answer, so a Tela started mid-batch is never freed. | ST-184 GPU Handover | Remember the provider only after the other one answered. | later (fixed with #3) |
| 7 | minor | regression (fixed) | packages/cli/src/tela-server.ts:332, 553 | `env.HOME?.trim() ?? homedir()`: an empty `HOME` gives a relative model folder. | AGG-ModelSet invariant 2 | `||` instead of `??`. | later (fixed, one line) |
| 8 | minor | robustness | packages/cli/src/tela-install.ts:211-231 | On a disk without links the copy needs twice the space; a linked subfolder's disk is not checked. | ST-181 "Disk space" | Rename after the check where no link is possible, or count the largest file twice. | later |
| 9 | minor | wording | packages/cli/src/tela-status.ts:77, 82, 114 | A Tela that refuses the key shows as "No Tela server … start it". | RM-TelaStatus | Name the refused key on its own line. | later |
| 10 | minor | robustness | packages/cli/src/tela-server.ts:284-299 | `stopServer` returns right after SIGKILL. | ST-183 scenario 1 | Wait a few seconds more for the process to end. | later |
| 11 | minor | test quality | tests/gpu-handover.test.ts:82-90 | Two assertions cannot fail; the event kind and the `runItems` wiring are not tested. | tdd skill | Assert through the fakes' state and `loadEvents`; one `runBatch` test with a cache hit. | later |
| 12 | minor | robustness | packages/cli/src/tela-status.ts:205-206 | With `auto`, every `doctor` starts `tela doctor --json`. | hidden cost in a read model | Keep it out of any board poll. | later – no fix: CLI only |

Not findings: the gated check matches `hf` 2.7.0; the ST-181 refusals come before the lock and the first download;
`stopTela` takes the start lock; `withGpuHandover` leaves `fingerprint` and `name` alone, so a cache hit never reaches it.

Verdict: fix blockers first (all fix-now rows fixed in the following commit, not re-reviewed)
