---
id: ST-095
title: Bench MiniMax H3 in Full HD and up to 15 s on vast
type: task
ui: false
priority: should
size: null
risk: null
depends_on: []
labels: [feature:h3-full-hd]
feature: h3-full-hd
status: in-progress
---

## Task
Feature `h3-full-hd`. MiniMax H3 can do up to 2K and 15 s; our vast workflows run at 0.4/0.9 MP and 10 s.

- Bench cases in `bench/` (`model-bench` skill) for vast: `h3-i2v` and `h3-flf2v` at 0.9 MP and 2.07 MP
  (1920x1080, 1080x1920 for 9:16), each with and without the Lightning LoRA; one 15 s case; `h3-ref2va-lipsync` at
  0.4 MP against 2.07 MP.
- The vast workflows take the resolution through `cs:aspect` from params and the length from the item.
- Before `gpu up` the run prints the estimated rent time and cost; the user starts the run.
- Measured per case: the art director's verdict (identity, anatomy, artifacts, face sharpness), compute time per
  clip, rent cost per clip. A case that runs out of memory is recorded as failed, not retried.
- Results go into `bench/` and a short summary in the story.

## Acceptance Criteria
- [ ] The bench config lists all cases and a dry run prints rent time and cost without starting a GPU
- [ ] A test: a vast item with 1920x1080 params and 15 s passes resolution and length to the workflow
- [ ] After the user's run: verdict, time and cost per case are recorded

## Out of Scope
- 1:1 and 2K beyond 1080p
- Changing the catalog (ST-096)

## Open Questions
- none
