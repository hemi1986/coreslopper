# Code review – ST-113: Update leaves the workspace's local/ folder alone
Base: marathon/2026-12-05-2 · Commits: 6 · Date: 2026-12-05

Scope: `packages/cli/src/update.ts`, `tests/update.test.ts`, `docs/onboarding.md`. Bug-focused pass over the install
path (upstream loop: add, update, overwrite with `--force`, conflict copy) and the removal path (baseline loop:
remove, kept-removed-upstream, directory pruning).

Result of the bug pass: no path writes, removes or reports a file below `local/`. The upstream loop skips the path
before `nextFiles` is set, so nothing below `local/` reaches the baseline, the `apply`/conflict-copy writes or
`changes`/`keptLocal` – with and without `--force` and `--dry-run`. The removal loop skips baseline entries below
`local/` before `existsSync`/`hashFile`/`rm`, so an old baseline that still lists such a file (third test) neither
deletes nor reports it, and `pruneEmptyDirectories` only walks up from a removed path, which is never below `local/`.
The spoken-text migration touches only `projects/`. Both scenario tests check their "Then" lines through the public
seam (`updateWorkspace`, `printUpdateSummary`, the marker file); the extra test covers the dry run and the removal
path. `check-language.ts`: OK.

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| 1 | minor | Robustness | packages/cli/src/update.ts:242, 290 | The guard is a case-sensitive `startsWith('local/')`. On a case-insensitive file system (macOS default, Windows) a runtime path such as `Local/motion/manifest.ts` passes the guard, is written over the workspace's `local/motion/manifest.ts`, and enters the baseline; on a later update the removal loop could delete the user's file if it matched the baseline. Not tagged as a merge blocker: the only source of such a path is the product's own runtime build, not client input, and Linux (CI, sandbox) is case-sensitive. ST-114 ("nothing ships below local/") is where the runtime side is closed. | ADR 0065 §5; AGG-WorkspaceMarker invariant "local/ belongs to the workspace" | Compare a lower-cased copy (`path.toLowerCase().startsWith(WORKSPACE_ONLY_PREFIX)`) in both loops, or have ST-114's runtime check refuse any case variant of `local/`. |

Verdict: ready to merge
Most important finding: #1 – the `local/` guard is case-sensitive, so on macOS/Windows a runtime path `Local/…` would get past it (minor, only the runtime could ship one).
