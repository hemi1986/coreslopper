# Acceptance – ST-250: Under WSL Meridian renders on the GPU the workspace names
Date: 2026-12-19 · Tests run: `npx vitest run tests/meridian-install.test.ts` → 24 passed, 0 failed; `npm run typecheck` green; `check-scenarios.ts ST-250` 4/4 covered · Preview: none

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| Under WSL the install selects the NVIDIA GPU | tests/meridian-install.test.ts | Given: WSL_DISTRO_NAME set, fresh workspace without .env, fake nvidia-smi answers. When: `installMeridian` (the install command's core; `runMeridianInstall` is a thin wrapper). Then: `.env` contains `MERIDIAN_GPU_ADAPTER=NVIDIA`; doctor env holds GALLIUM_DRIVER `d3d12` and MESA_D3D12_DEFAULT_ADAPTER_NAME `NVIDIA` as literals. | OK |
| A driver the environment sets is kept | tests/meridian-install.test.ts | WSL plus GALLIUM_DRIVER `zink`; asserts the doctor ran with `zink` (literal). | OK |
| Outside WSL no driver variable is set | tests/meridian-install.test.ts | No WSL variable; asserts neither variable is on the doctor env, nvidia-smi is not called, no .env is written. | OK |
| The CPU as the device is named | tests/meridian-install.test.ts | Doctor answers `llvmpipe (LLVM 20.1.2, 256 bits)`; goes through `runMeridianInstall`; asserts kind `installed` and the exact advice line from the story. | OK |

Extra tests cover: an adapter already in `.env` is kept (no nvidia-smi call, .env untouched), a MESA variable from the environment is kept, no nvidia-smi means no `.env` write while the driver is still set, and `callMeridian` adds the variables on every call.

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Journal entry per command | No (CLI install; no journal in this feature's story) | n/a | OK |
| Texts from message catalogs | CLI line, English only like the neighbouring install lines | `meridianCpuAdvice` in core, text matches the story literally | OK |
| No personal data in logs | Applies | The `.env` write holds only `MERIDIAN_GPU_ADAPTER=NVIDIA`; no secrets logged | OK |
| Input handling | Applies | The adapter value from `.env`/environment goes only into the child's environment (no shell, no query, no HTML); `updateEnvFile` writes a constant under a lock, mode 0600, atomic rename | OK |
| Invariant "Under WSL ... GALLIUM_DRIVER ... MESA ..." | Applies | `meridianGpuEnvironment` and `callMeridian` apply it to every call, not only to the install | OK |
| Typecheck | Applies | `npm run typecheck` green | OK |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation |
|---|---|---|
| Empty or whitespace `GALLIUM_DRIVER` / `MESA_D3D12_DEFAULT_ADAPTER_NAME` in the environment | Treated as not set (trimmed) – consistent with "unless the environment sets it" | none, handled |
| `MERIDIAN_GPU_ADAPTER=` empty in `.env` | Counts as missing, so the install writes NVIDIA when nvidia-smi answers; defensible | none |
| `.env` written before the doctor, and the doctor then fails | No rule; the key stays in `.env` and is correct for a retry | remark, no change |
| AMD or Intel GPU under WSL (nvidia-smi absent) | Story: only NVIDIA is auto-selected; the CPU advice names how to set the adapter | none, covered by the CPU-advice scenario |
| The CPU row for `status`/`doctor` | ST-251 builds it (interaction note) | not reported here |

## Verdict
accepted

Findings: blocker 0, major 0, minor 0, question 0. Merge blockers: 0.
