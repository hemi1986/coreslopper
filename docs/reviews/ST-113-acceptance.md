# Acceptance – ST-113: Update leaves the workspace's local/ folder alone

Date: 2026-12-05 · Tests run: `npx vitest run tests/update.test.ts` → 18 passed, 0 failed · Preview: none

`npm test`, `verify.ts` and the typecheck were not run (the caller reports verify green). `check-scenarios.ts ST-113`: 2/2 scenarios covered. No own probe setups.

## Scenarios

| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| A workspace with a local motion kit updates without a conflict | `ST-113: A workspace with a local motion kit updates without a conflict` (`tests/update.test.ts`) | Yes. Given: a workspace on a runtime with `ShotRenderer.tsx` and `timing.ts`, three kit files in `local/motion/`, a storyboard naming `PulseCard`. When: `updateWorkspace` to a runtime that changed both files, then `printUpdateSummary`, the two calls the npx `update` command makes. Then: no `.coreslopper-new` anywhere; the file list and the bytes below `local/` are unchanged; the captured output names the renderer and no `local/`. By reading `update.ts`, this scenario also held before the change (the story's Context says so), so it guards against regression. | passed |
| A runtime file below local/ is never installed | `ST-113: A runtime file below local/ is never installed` (`tests/update.test.ts`) | Yes. Given: the workspace's own `local/motion/manifest.ts` and a new runtime carrying that path with other content. When: `updateWorkspace` with `force: true`. Then: the content is still `mine`; the baseline has no entry below `local/`; the changes name only `skills/a.md`. | passed |

The extra test `neither adds, removes nor reports a file below local/ that a runtime carried, also in a dry run` covers the rest of the Context: a recorded baseline with `local/` entries; files upstream dropped, changed or added there; a file deleted locally; a dry run and then a real run.

## Definition of done

| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Usable at the design size | no | `ui: false` | – |
| Lists fast with realistic data | no | no list | – |
| Command writes its journal entry | no | the project has no event journal (`docs/engineering/conventions.md`, Commands and events) | – |
| Texts from the message catalogs | no | no new user-facing text in the code | – |
| No personal data in logs | no | no new output | – |
| Critical security advisories within 48 hours | no | no dependency change | – |
| `local/` listed with the workspace-owned paths in `docs/onboarding.md` | yes | new paragraph below the user-owned paths | yes |
| Never installed, in the baseline or in the report, also with `--force` and in a dry run | yes | both loops of `updateWorkspace` skip the prefix before any hash, write or record (`packages/cli/src/update.ts`); tests above | yes |
| The other writer in `update` stays out of `local/` | yes | the spoken-text migration writes only inside `projects/` (`packages/cli/src/migrate-spoken-text.ts`) | yes |

## Edge cases not covered by the story

| Case | Expected by a rule? (cite) | Recommendation: fix now / question |
|---|---|---|
| Minor (documentation): the Boundaries of `.claude/rules/workspace.md` name `USER_OWNED_FILES` and `USER_OWNED_PREFIXES` as the places for a user-owned path, but not `local/` or the new `WORKSPACE_ONLY_PREFIX`, which behaves differently (nothing is added there). | The rule file itself; no story rule is violated. | Remark: add one sentence. |

## Verdict

**Accepted with remarks.** Both scenarios have a real test and pass. Blockers 0, majors 0, minors 1, questions 0, merge blockers 0.
