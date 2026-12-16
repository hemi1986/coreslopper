# Code review – ST-213: A shot names the clip in-point it plays its clip from
Base: marathon/2026-12-16 · Round: 1 · Reviewed commit: 8c2d15695f82 · Date: 2026-12-16

_Rendered by `kataster run` from the run's state; the findings in it are the reviewer's JSON._

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|

No open finding.

Verdict: ready to merge

ST-213 is implemented as specified: `clipIn` is an optional number on the shot schema (schema regenerated), validation enforces zero-or-more and rejects any source other than AI clip or footage with the exact scenario message, and the three scenario tests pass at the `resolveStoryboard` seam with the resolved shot carrying `clipIn`. No findings.
