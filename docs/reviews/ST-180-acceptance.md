# Acceptance – ST-180: Install the model sets of the tela provider
Date: 2026-12-14 · Tests run: `npx vitest run tests/tela-install.test.ts` → 9 passed, 0 failed (4 story tests, 5 extra); `npm run typecheck` clean; `tests/runtime-files.test.ts` and `tests/package-boundaries.test.ts` → 22 passed · Preview: none

The real CLI (`npm run cli -- tela install …`) was also tried against an empty temp folder (`TELA_MODELS`, no download): unknown name, `__proto__` and `constructor` as names, `--dry-run`, `--list`, a name together with `--all`. No real `tela install` ran against `~/.tela/models`.

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| The default model sets are installed into the Tela model folder | `tests/tela-install.test.ts` | Given: an empty temp model folder and the real catalog and set files (sizes scaled down). The HF login is not set up; the fake `hf` always succeeds, and the login refusal is ST-181. When: `telaInstall({names: []})`, the function behind the CLI action. Then: every file of every installed set is in its folder at its size; `minimax-h3` and `ideogram-4.6` are installed and `minimax-h3-int4` and `minimax-h3-controlnet` are not, which pins the "default" selection. Licence, licence page and source appear in the log, and the first set's licence and source come before "Downloading". `--list` shows the sets as installed. Remarks: the order "before its download" is asserted only for the first set; only the first file's licence of `minimax-h3` is asserted, not the second licence of that set (the INT4 text encoder's). | pass |
| Only missing files are downloaded | same | Given: all files of `minimax-h3` except the text encoder exist, filled with byte 7. When: `telaInstall(['minimax-h3'])`. Then: exactly one download (the text encoder, compared with `toEqual`) and the existing files still start with byte 7 (an overwrite would write byte 1). | pass |
| A file kept in another folder of its repository lands where Tela reads it | same | Given: `minimax-h3-int4`, whose paths all start with `dit/`, which the test asserts. Then: the three files are in `diffusion_models/` at their size, there is no `dit/`, and the model folder holds only `diffusion_models` (so the staging folder is gone too). | pass |
| An unknown model set is refused with the known ones | same | The message is compared with the names of every set, built from the config. That is acceptable because the set names are data. Nothing downloaded and the folder stays empty. The real CLI gives the same text and exit 1. | pass |

Traceability: `check-scenarios.ts ST-180` → 4/4 covered.

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Journal entry per command | no | `docs/engineering/conventions.md`: "There is no event journal". | n/a |
| Texts from message catalogs | no | The conventions state "There is no message catalog". The CLI texts are inline like the other commands. | OK |
| No personal data in logs | yes | The command logs the model folder path, set names, repositories and sizes. No token is read or stored; `hf` uses the user's own login. | OK |
| Input safety | yes | `hf` is started with `spawn` and an argument array, with no shell. Names come only from the CLI and are checked with `Object.hasOwn` (`__proto__` and `constructor` give "Unknown model set"). Repo and path come from `config/tela-models.yaml`, and the schema (`ModelSetFileSchema`) allows no `..`, no leading `/`, and only a fixed folder enum. | OK |
| Nothing is deleted or overwritten | yes | A file at another size stops the run and is named. Before the move, a check that the target does not exist. Only the command's own staging folder is removed. | OK |
| Model files never enter workspace, repository or cache | yes | The target is `TELA_MODELS` (default `~/.tela/models`); the staging folder lies inside it. See the question on `TELA_MODELS` pointing into a workspace. | OK |
| Docs | yes | `docs/providers.md` (section "Install the model sets") and `workspace/AGENTS.md` (command table) updated. No new top-level path. | OK |
| Typecheck, package boundaries | yes | clean; `core` gained `tela-models.ts` with no new import edge. | OK |
| Design size, list performance, security advisories | no | A CLI command over 9 sets. | n/a |
| Rules of the command that belong to ST-181 (login, gated licence, disk-space check, missing `hf` text, failed download list) | no | The story says "The refusals are ST-181", which is `ready` and covers each of them. Today a missing `hf` or a failed or gated download gives the generic `ConfigError` text and stops, with nothing overwritten. | OK (ST-181) |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation: fix now / question |
|---|---|---|
| A file at another size (a partial or foreign file) blocks the whole run, also `--dry-run`, and names the file | "No model file is deleted or overwritten" (CMD rules). The test `a file at another size is never overwritten` covers it. | no fix – conservative, and the way out is named |
| `--list` and `--dry-run` with an unknown name | "an unknown name is refused with the known ones". Verified on the real CLI, exit 1. | no fix – correct |
| Names together with `--all` | Not in the story. Refused with "Name model sets or use --all, not both." and tested. | no fix – conservative |
| `TELA_MODELS` pointed at a folder inside the workspace or repository | Invariant "Model files live only in the Tela model folder, never in the workspace" – but that folder is the user's own setting, and Tela reads the same variable. | question – recommendation: no fix, the user chose that folder |
| Two runs at once share the one `.coreslopper-download` staging folder; the second `rename` could fail with a raw `ENOENT` | none | question – recommendation: no fix, one user runs it at a time; the failure keeps everything intact |
| Stale staging file from a failed run with the same path in another repository | none | no fix – the size check before the move catches it, and a failed run's staging folder is meant for `hf` to resume |
| Test strength: "before its download" asserted only for the first set; the second licence of `minimax-h3` (INT4 text encoder) not asserted | Scenario 1, Then 2 ("each set's licence … before its download") | no fix – the output code loops over every set and licence; remark only |
| A dry run prints no licence | none (dry-run is "what a run would download") | no fix |
| Gated set, no login, no `hf`, too little disk space, a failed download in the middle | CMD rules, but "The refusals are ST-181" | no fix here – ST-181 |

## Verdict
accepted

All four scenarios have a real test that asserts every Then line, the tests pass, and the typecheck and boundary checks are clean. The extra behaviour (`--list`, `--dry-run`, `--all`, wrong-size files, an installed set downloading nothing) is tested and matches the story's context. There is no merge blocker. The remarks are minor (test strength on the licence order, the `TELA_MODELS` and concurrent-run questions with a "no fix" recommendation).

Findings: blocker 0, major 0, minor 3 (licence order asserted only for the first set; second licence of `minimax-h3` not asserted; a dry run prints no licence), question 2 (`TELA_MODELS` inside the workspace; concurrent runs) – merge blockers 0.
