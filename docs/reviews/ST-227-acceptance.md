# Acceptance – ST-227: An item with a control video runs on plain MiniMax H3 with the Fun ControlNet patch
Base: staffellauf/2026-12-17-4 · Round: 2 · Reviewed commit: b5223243421a · Date: 2026-12-17

_Rendered by `kataster staffellauf` from the run's state; the findings in it are the reviewer's JSON._

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|

No open finding.

Verdict: accepted

All four earlier findings (AT-1, AT-2, AT-3, AT-4) are fixed and verified in code and tests: control prompt phrases are normalised and refused with extra spaces/line breaks/hyphens/underscores, mock text-to-video control items complete, control node_inputs cannot override strength or video in generate or the ComfyUI adapter, and a control video path must be an existing file with item-id-prefixed errors. All four scenario tests pass by exact title, the story tests and typecheck are green, and no new gaps were found.
