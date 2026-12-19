# Code review – ST-247: The file list and doctor name what Ripple needs
Base: origin/main · Commits: 1 · Date: 2026-12-19

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| 1 | minor | Design | packages/cli/src/doctor.ts:146-157, :79-99 | `hasNode` copies the fetch, 3 s timeout, `ok` check and catch-to-`undefined` from `loaderFiles`; only the part that reads the reply differs. | Duplicated Code | One `objectInfo(baseUrl, classType, fetchImpl)` helper that returns the class entry or `undefined`, used by both. |
| 2 | minor | Scope | docs/stories/ST-247-…md (Task) | The Task's first sentence still says to add the three to "its ComfyUI lock in `config/models.yaml`"; the next sentence and the code say the Max graph has no lock and doctor asks `/object_info`. | Story text | Cut the `config/models.yaml` part of the first sentence. |

Verdict: ready to merge
Most important: #1 – `hasNode` duplicates the `/object_info` fetch of `loaderFiles`; a small structural point, not a defect.

Checked and found nothing to flag: the README names ComfyUI-WepeNerd and both LoRAs and no longer says Ripple does not run; doctor skips the checks when ComfyUI is unreachable or `/object_info` cannot be read; an unknown node class (`{}`) reads as missing; the checks are `required: false`, `group: 'local'`, with ids like the control checks; `h3-max.json` names both LoRAs by bare file name, so the exact match behaves as ComfyUI does; the tests go through the exported function with a fake `/object_info` server.

## Triage (by the implementer, delegated, not reviewed by the user)
The reviewer could not write in the worktree (hook); this file is its report, written by the implementer with the user's standing go.
- Fixed: #1 (`objectInfo` shared by `loaderFiles` and `hasNode`), #2.
- A real run of `rippleModelChecks` against the local ComfyUI (2026-12-19) reported the node pack and both LoRAs present.
