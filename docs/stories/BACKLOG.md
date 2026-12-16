# Backlog

> Generated from `docs/stories/ST-*.md` – **do not edit manually**. Change the story files instead.

**Progress: 101 of 111 domain stories done** · scenarios 371 of 407

**224 stories** · In Progress: 0 · Ready: 9 · Ready for Human Review: 11 · In Review: 0 · Draft: 0 · Done: 204 · Superseded: 0

Within each section: by priority, then by story ID, with dependencies pulled in front. Open questions: [OPEN_QUESTIONS.md](OPEN_QUESTIONS.md)

Done and superseded stories: [DONE.md](DONE.md)

## Ready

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

## Ready for Human Review

| ID | Title | Type | Context | Priority | Size | Risk | Depends on |
|---|---|---|---|---|---|---|---|
| [ST-220](ST-220-spike-h3-controlnet-from-a-blockout.md) | Spike whether MiniMax H3 follows a control video rendered from a grey blockout | spike | – | should | – | medium | – |
| [ST-221](ST-221-vendor-the-mannequin-library.md) | The workspace ships the mannequin library and its moves | task | – | should | – | low | ST-220 |
| [ST-222](ST-222-a-storyboard-shot-plans-a-blockout.md) | A storyboard shot plans a blockout | domain | Storyboard | should | – | low | ST-212 |
| [ST-223](ST-223-the-blockout-composition-renders-preview-and-control-videos.md) | The blockout composition renders a preview, a depth video and a pose video | tech-task | – | should | – | medium | ST-220, ST-221 |
| [ST-224](ST-224-a-blockout-is-checked-and-rendered.md) | A blockout is checked and rendered into its preview and control videos | domain | Render | should | – | medium | ST-222, ST-223 |
| [ST-225](ST-225-controlnet-workflows-on-comfyui-and-vast.md) | MiniMax H3 workflows with the Fun ControlNet patch on the local server and on vast | task | – | should | – | medium | ST-220, ST-215 |
| [ST-226](ST-226-the-queue-makes-a-blockout-clip-a-control-item.md) | The queue makes the clip of a blockout shot an item with its control video | domain | Generation queue | should | – | medium | ST-224, ST-214 |
| [ST-227](ST-227-an-item-with-a-control-video-runs-on-h3-controlnet.md) | An item with a control video runs on plain MiniMax H3 with the Fun ControlNet patch | domain | Generation | should | – | medium | ST-225, ST-226 |
| [ST-229](ST-229-agents-plan-write-and-judge-blockouts.md) | The storyboard, ai-clips and art-director agents plan, write and judge blockouts | task | – | should | – | medium | ST-224, ST-226, ST-227, ST-218 |
| [ST-228](ST-228-the-contact-sheet-shows-a-shots-blockout.md) | The contact sheet shows a shot's blockout | task | – | could | – | low | ST-224 |
| [ST-230](ST-230-blockout-control-feature-check.md) | A blockout shot goes from the storyboard to the render with its control video | feature-check | – | should | – | medium | all of `blockout-control` |
