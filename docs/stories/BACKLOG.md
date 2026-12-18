# Backlog

> Generated from `docs/stories/ST-*.md` – **do not edit manually**. Change the story files instead.

**Progress: 112 of 116 domain stories done** · scenarios 411 of 427

**235 stories** · In Progress: 0 · Ready: 1 · Ready for Human Review: 9 · In Review: 0 · Draft: 0 · Done: 225 · Superseded: 0

Within each section: by priority, then by story ID, with dependencies pulled in front. Open questions: [OPEN_QUESTIONS.md](OPEN_QUESTIONS.md)

Done and superseded stories: [DONE.md](DONE.md)

## Ready

| ID | Title | Type | Context | Priority | Size | Risk | Depends on |
|---|---|---|---|---|---|---|---|
| [ST-219](ST-219-bench-camera-shots-on-pika.md) | Bench whether camera shots work on Pika H3 Flex | spike | – | could | – | – | ST-215, ST-218 |

## Ready for Human Review

| ID | Title | Type | Context | Priority | Size | Risk | Depends on |
|---|---|---|---|---|---|---|---|
| [ST-233](ST-233-the-max-adapter-runs-extend-and-multiframe.md) | The Max adapter runs the Extend and Multiframe modes | task | – | should | – | medium | ST-232 |
| [ST-234](ST-234-a-storyboard-shot-names-guide-frames.md) | A storyboard shot names the guide frames its clip passes through | domain | Storyboard | should | – | medium | – |
| [ST-235](ST-235-the-queue-makes-guide-frame-keyframes-and-a-clip-that-carries-them.md) | The queue makes a keyframe item per guide frame and a clip item that carries them | domain | Generation queue | should | – | medium | ST-234 |
| [ST-236](ST-236-an-item-with-guide-frames-runs-in-the-multiframe-mode.md) | An item with guide frames runs on MiniMax H3 Max in the Multiframe mode | domain | Generation | should | – | medium | ST-233, ST-235 |
| [ST-237](ST-237-a-chained-clip-on-a-max-model-continues-its-predecessor.md) | A chained clip on a MiniMax H3 Max model continues the clip it chains from | domain | Generation | should | – | medium | ST-233 |
| [ST-239](ST-239-agents-plan-guide-frames-and-chains-on-max.md) | The storyboard, ai-clips and art-director agents plan, prompt and judge guide frames and continued clips | task | – | should | – | medium | ST-236, ST-237 |
| [ST-240](ST-240-spike-ripple-on-the-local-gpu.md) | Spike whether Ripple edits a clip of master size on the local GPU | spike | – | should | – | medium | ST-232 |
| [ST-238](ST-238-the-contact-sheet-shows-a-shots-guide-frames.md) | The contact sheet shows a shot's guide frames | task | – | could | – | low | ST-235 |
| [ST-241](ST-241-h3-max-phase-2-feature-check.md) | Guide frames and a continued clip go from the storyboard to the render | feature-check | – | should | – | medium | all of `h3-max` |
