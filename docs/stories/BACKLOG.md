# Backlog

> Generated from `docs/stories/ST-*.md` – **do not edit manually**. Change the story files instead.

**Progress: 101 of 107 domain stories done** · scenarios 371 of 391

**213 stories** · In Progress: 0 · Ready: 0 · Ready for Human Review: 9 · In Review: 0 · Draft: 0 · Done: 204 · Superseded: 0

Within each section: by priority, then by story ID, with dependencies pulled in front. Open questions: [OPEN_QUESTIONS.md](OPEN_QUESTIONS.md)

Done and superseded stories: [DONE.md](DONE.md)

## Ready for Human Review

| ID | Title | Type | Context | Priority | Size | Risk | Depends on |
|---|---|---|---|---|---|---|---|
| [ST-211](ST-211-vendor-the-shot-library.md) | The workspace ships the shot library of H3 camera shots | task | – | should | – | – | – |
| [ST-212](ST-212-a-storyboard-shot-names-a-camera-shot.md) | A storyboard shot names a camera shot of the shot library | domain | Storyboard | should | – | – | ST-211 |
| [ST-213](ST-213-a-shot-plays-its-clip-from-an-in-point.md) | A shot names the clip in-point it plays its clip from | domain | Storyboard | should | – | – | – |
| [ST-214](ST-214-the-queue-makes-a-camera-shot-clip.md) | The queue makes a camera-shot clip a reference-to-video item without a keyframe | domain | Generation queue | should | – | – | ST-212 |
| [ST-215](ST-215-a-camera-shot-renders-without-turbo.md) | A camera-shot item renders on plain MiniMax H3 without the turbo LoRA | domain | Generation | should | – | – | ST-211 |
| [ST-217](ST-217-the-render-plays-a-clip-from-its-in-point.md) | The render plays a shot's clip from its clip in-point | domain | Render | should | – | – | ST-213 |
| [ST-218](ST-218-agents-pick-and-prompt-camera-shots.md) | The storyboard and ai-clips agents pick, prompt and judge camera shots | task | – | should | – | – | ST-211, ST-212, ST-213, ST-214, ST-215 |
| [ST-216](ST-216-a-crash-zoom-is-ramped-after-the-render.md) | A crash zoom is ramped to three frames after the render | domain | Generation | could | – | – | ST-215 |
| [ST-219](ST-219-bench-camera-shots-on-pika.md) | Bench whether camera shots work on Pika H3 Flex | spike | – | could | – | – | ST-215, ST-218 |
