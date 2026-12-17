# Acceptance – ST-216: A crash zoom is ramped to three frames after the render
Base: marathon/2026-12-16-2 · Round: 2 · Reviewed commit: 20d77931b0fb · Date: 2026-12-17

_Rendered by `kataster run` from the run's state; the findings in it are the reviewer's JSON._

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|

No open finding.

Verdict: accepted

AT-1 is fixed: crash-zoom items now hash a post-process version marker into the cache key, so pre-ramp cached clips miss and regenerate ramped, with tests covering reuse and the pre-ramp miss. All three ST-216 scenario tests plus the cache tests pass, and no new gaps were found.
