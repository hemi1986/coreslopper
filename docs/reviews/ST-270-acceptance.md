# Acceptance – ST-270: The board opens Meridian's plan viewer in a sandbox
Base: staffellauf/2026-12-19 · Round: 1 · Reviewed commit: 55dddb9cf4c4 · Date: 2026-12-19

_Rendered by `kataster staffellauf` from the run's state; the findings in it are the reviewer's JSON._

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| AT-1 | minor · fix now | docs / glossary | docs/board-guide.md:71 | The new guide paragraph says "3D sets from Meridian" (German, docs/board-guide.de.md line 71: "3D-Sets aus Meridian"). The glossary lists "3D set" under Set World as a term to avoid. The UI label "3D world" is the story's own wording and is not affected. | Glossary, Set World: "_Avoid_: 3D set, venue, level, scene, world (alone)"; AGENTS.md convention to use the terms in docs/glossary.md | Say "set worlds" (German "Set-Welten"), for example "With set worlds built by Meridian, **3D world** lists them …", in both guides. |
| AT-2 | minor · fix now | docs / engineering rules | .claude/rules/board.md:70 | The board rule still says without exception "A served file never runs a script", which the new plan viewer routes now contradict. A later builder or reviewer could treat the exception as a violation. The route description of CMD-OpenBoardFile in docs/domain/events.yaml also does not list /world-plan or /series-world-plan. | ADR 0075 decision 9 (amends ADR 0030 for that route only); HS-309 | Add the one exception to the boundary line (the two plan viewers on their own routes, sandboxed, HS-309) and name the two routes in the command's description. |

## Questions

- (product) A project's or series' view shows "Plan" beside every set world as soon as plates.html exists, but `world plates --set <id>` writes a viewer that holds only that set. A set world added after the last run is missing from it too. Is that acceptable? – evidence: packages/cli/src/world-plates.ts: with options.set, `named = [one]`, and only those sets are staged and installed as review/worlds/plates.html. packages/cli/src/board-production.ts setWorlds lists every set with `world` whenever the file exists, which is what the story asks for.
  - A (recommended): Keep it as built: the plan is that of the last staged run, and the guide says so – No code change here. After a --set run, another set's "Plan" link can open a page without that set until a run over all sets (for example `world plates --plan`).
  - B: Make world plates stage every set world for the viewer, also with --set – Every link always shows all sets, but it changes the behaviour of the done ST-257, needs new work outside this story and costs more Meridian staging time.

Verdict: accepted with remarks

Accepted with remarks: from reading the code and tests, all acceptance criteria hold and there is no merge blocker; the only findings are two documentation minors. I could not run tests or typecheck myself (the sandbox denied it), so green rests on the gate record .claude/state/last-verify.json, which shows typecheck and tests ok, on a clean tree, at HEAD 55dddb9c.
