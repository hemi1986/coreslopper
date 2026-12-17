# Code review – ST-227: An item with a control video runs on plain MiniMax H3 with the Fun ControlNet patch
Base: staffellauf/2026-12-17-4 · Round: 2 · Reviewed commit: b5223243421a · Date: 2026-12-17

_Rendered by `kataster staffellauf` from the run's state; the findings in it are the reviewer's JSON._

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|

No open finding.

Verdict: ready to merge

CR-1 is fixed: controlPromptViolation normalises case, whitespace runs and hyphen/underscore separators, and the new tests cover newline, extra-space, hyphen and underscore variants; the four scenarios pass, typecheck is clean and no new blockers or majors were found.
