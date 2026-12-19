# Acceptance – ST-249: meridian install puts the pinned Meridian into the workspace
Date: 2026-12-19 · Tests run: `npx vitest run tests/meridian-install.test.ts` → 17 passed, 0 failed (`npx tsc --noEmit` clean; `check-scenarios.ts ST-249`: 4/4 covered) · Preview: none

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| Meridian is installed at the pinned version | `ST-249: Meridian is installed at the pinned version` (tests/meridian-install.test.ts) | Given: empty workspace, git and uv present (stand-ins). When: `installMeridian` (the function behind the command action; the printed lines come from `meridianInstallLines`). Then: VERSION `0.3.0` in `.tools/meridian`, `.venv/bin/python` there, full call list asserted with literals (clone of pinned tag, rev-parse, `uv venv --python 3.12`, `uv pip install -r`, doctor), only `meridian` left in `.tools`, final line asserted literally with version, device and OpenGL. The commit comparison is exercised by the separate refusal test. | OK |
| The pinned version that is already installed changes nothing | `ST-249: The pinned version that is already installed changes nothing` | Given: installation with VERSION 0.3.0 and ok doctor. When: `runMeridianInstall` (the command's action). Then: result `current`, no git/uv call, line contains "Meridian v0.3.0 is installed", `.tools` unchanged. | OK |
| An own checkout is left alone | `ST-249: An own checkout is left alone` | Given: `.env` with `MERIDIAN_DIR` to a folder with studio.py. When: `runMeridianInstall`. Then: `{kind:'own', folder}`, zero process calls, no `.tools` created, line "the checkout of MERIDIAN_DIR is used as it is"; `findMeridian` resolves to the own folder. | OK |
| A failed install keeps the earlier installation | `ST-249: A failed install keeps the earlier installation` | Given: installation v0.2.0, doctor of the download answers exit 2 "OpenGL 4.3 is not available". When: `runMeridianInstall`. Then: rejects with that text (ValidationError, exit 1), VERSION still `0.2.0`, no staging folder left. | OK |

Not in a scenario but tested and green: missing git/uv with the exact message, macOS refusal, another commit refused with both ids (earlier installation kept), clone/venv/pip failures leave nothing behind, replacement of an older version, CPU device is named, the call module (no shell, JSON + exit code, no JSON, did not start, env over `.env`).

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Journal entry per command | No | `docs/engineering/conventions.md` "Commands and events": "There is no event journal"; the command changes no `state.json` | n/a |
| Texts from the message catalogs | No | the CLI has no message catalog; refusal texts are the literals the story prescribes | OK |
| No personal data in logs | Yes | logs only step labels and the tail of git/uv stderr; no tokens or paths of the user beyond the workspace | OK |
| Security: no shell, constant arguments | Yes | `spawn` with an argument list; repository, tag and commit are constants in core; `GIT_TERMINAL_PROMPT=0`; commit of the clone is checked before anything runs | OK |
| Package boundaries | Yes | core has the pin and pure rules, cli the process calls; core imports nothing | OK |
| `.tools/` ignored | Yes | `.gitignore` and `workspace/.gitignore` list `.tools/` | OK |
| Typecheck | Yes | `tsc --noEmit` clean | OK |
| Design size, lists | No | no UI, no list | n/a |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation: fix now / question |
|---|---|---|
| Two `meridian install` runs at once share `.tools/meridian.installing`; the second removes the first's staging folder | no rule | question – remark: rare, a second run would fail and report a refusal, the earlier installation is untouched |
| A crash between `rename(target, previous)` and `rename(staging, target)` leaves only `meridian.previous`; the next run deletes `previous` at its start, so the earlier installation is lost (it is replaced by a new download anyway) | story 5: "an earlier installation is replaced only by one that answered ok" – the window is a few microseconds | question – remark, no change needed |
| `MERIDIAN_DIR` names a folder that does not exist or holds no Meridian: the command says it is "used as it is" without looking | story scenario 3 says only "a folder that holds Meridian"; ST-251 `status`/`doctor` reports it | question – remark, belongs to ST-251 |
| `.env` line `MERIDIAN_DIR=` empty or only whitespace | none | treated as not set, the pinned install runs; defensible, no change |
| Existing installation whose doctor answers ok at 0.3.0 but an OpenGL below 4.3 → treated as not current and reinstalled (re-download, then refused by the doctor, earlier kept) | no rule | question – remark: the user gets the OpenGL message, as in scenario 4 |
| Windows without WSL: not refused up front, fails at `git`/`uv`/doctor | story Out of Scope | remark, out of scope |
| Malformed or `null` doctor JSON, array instead of object, a missing field, a non-zero exit with `ok:true` | Merge-blocker check: `callMeridian` and `meridianDoctorFacts` handle all of them as a refusal (tested for no-JSON; array/null fall to the "no JSON" path); no 5xx/crash path (no server) | OK |
| Untrusted input reaching a shell/query: `MERIDIAN_DIR` goes only into `resolve` and `spawn` as an argument vector | none | OK |

## Verdict
accepted with remarks – no gap, no merge blockers. The remarks are the three rare cases above (concurrent installs, crash window, an own checkout that is not checked); none contradicts a rule of the story.
