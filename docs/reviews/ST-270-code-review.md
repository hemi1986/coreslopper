# Code review – ST-270: The board opens Meridian's plan viewer in a sandbox
Base: staffellauf/2026-12-19 · Round: 1 · Reviewed commit: 55dddb9cf4c4 · Date: 2026-12-19

_Rendered by `kataster staffellauf` from the run's state; the findings in it are the reviewer's JSON._

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| CR-1 | minor | design | packages/cli/src/board-production.ts:379 | productionSeries parses the canon's sets.yaml a second time with readYamlFile. collectSeriesStatus (packages/cli/src/series.ts:123) already reads the same file, so every series view and the production list now parse it twice, from two places that can drift apart. | Code smell: Duplicated Code | Let the series status return the set bible it already read, and pass that to setWorlds instead of reading the file again. |

Verdict: ready to merge

Pass. The plan viewer route matches the raw request path against two fixed names and board-known project and series folders. It sends the HS-309 policy exactly, and the file routes keep ADR 0030's no-script policy. Links open with noopener noreferrer and appear only when the file exists. The only finding is a minor duplicated read of the series' sets.yaml. I could not run the tests or the language check here because Bash was denied, so the result rests on reading the code and tests only.
