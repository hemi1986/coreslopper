# End of the run

The run ends (see `SKILL.md`) when the plan or `claim` says `STOP` – nothing left to plan, a limit or the budget reached, the
foundation gate, a red verify on the integration branch – or when the user ends it.

1. `node .claude/skills/marathon/scripts/marathon-state.ts finish` (the reason is the `STOP` reason; when the user
   ended the run: `--reason "<why>"`).
2. Run the `collect --since …` command `finish` printed: it adds what the run's sessions spent outside a phase –
   this session is still open, so the hooks have not collected it yet. Commit what it wrote as `chore(metrics): collect` (skip when metrics are local).
   Then `node .claude/skills/marathon/scripts/marathon-state.ts summary --out .claude/state/marathon-pr.md` – the
   summary, the escalations with their reasons, the open questions that need the user, the possible merge blockers,
   the decisions taken with a default (by a worker or by you), the minors that were noted instead of fixed, the
   test files `verify.ts` found flaky and the metrics of every story of the run.
3. Commit what `git status` lists – the summary's bookkeeping, `.claude/state` aside – so the pull request holds
   everything the run produced, then `git push -u origin <integration branch>` and open the pull request to the
   default branch: title `Marathon <run>: <n> stories`, body = that file (`gh pr create --base <default branch>
   --body-file …`; as `--draft` when the run ended on a red verify). Without `gh`: the compare URL `git push` prints.
4. `node .claude/skills/marathon/scripts/marathon-state.ts finish --pr <url>`. With a tracker, push the mirror once
   (the `push` of the `backlog` skill) – the tracker is synced from here only, never by a worker.
5. Leave the checkout ready: `git switch <default branch>` and `git pull`. The user continues from there; the
   metrics the hooks write once this session ends are the next run's step 3, never a question to the user.
6. Wait for the pull request's checks (`gh pr checks <url> --watch`) so the user merges a pull request that is
   green – red checks go into the message, unfixed.
7. Tell the user: the pull request, what was merged, what was escalated, the decisions taken with a default, the
   noted minors and flaky test files as counts with a pointer to the summary, what they have to decide, and – when `finish` printed `CHECK` – a section *Possible merge blockers – please check* with
   every entry of that summary section, and the run's tokens and cost (the `**Run:**` line of the summary). **The user merges.**
