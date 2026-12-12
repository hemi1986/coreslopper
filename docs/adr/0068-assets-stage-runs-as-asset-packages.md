---
status: accepted
date: 2026-12-12
---

# The assets stage runs as asset packages, one fresh runner each

[ADR 0003](0003-stage-isolated-execution.md) gives every stage its own fresh context and splits asset production into batches of 5 shots, but one stage runner still worked through every batch of the assets stage, so its context grew with the project. We decide that the assets stage runs as asset packages: one fresh stage runner per planned component and per batch of AI shots (`asset_batch_size`, default 5), dispatched by `/video-next` from `assets-plan`, until `assets-plan` reports every package done. ADR 0003 stays in force for every other stage. Feature `stage-context-budget`, stories ST-153 to ST-157.
