# Backlog

> Generated from `docs/stories/ST-*.md` – **do not edit manually**. Change the story files instead.

**Progress: 81 of 101 domain stories done** · scenarios 291 of 371

**200 stories** · In Progress: 1 · Ready: 28 · Ready for Human Review: 0 · In Review: 0 · Draft: 0 · Done: 171 · Superseded: 0

Within each section: by priority, then by story ID, with dependencies pulled in front. Open questions: [OPEN_QUESTIONS.md](OPEN_QUESTIONS.md)

Done and superseded stories: [DONE.md](DONE.md)

## In Progress

| ID | Title | Type | Context | Priority | Size | Risk | Depends on |
|---|---|---|---|---|---|---|---|
| [ST-178](ST-178-provider-facts-live-in-one-table.md) | Provider facts live in one table | chore | – | must | – | – | – |

## Ready

| ID | Title | Type | Context | Priority | Size | Risk | Depends on |
|---|---|---|---|---|---|---|---|
| [ST-179](ST-179-tela-models-and-clip-operations-in-the-model-catalog.md) | The tela provider, its models and three clip operations enter the model catalog | task | – | must | – | – | ST-178 |
| [ST-180](ST-180-install-the-model-sets-of-the-tela-provider.md) | Install the model sets of the tela provider | domain | Generation | must | – | – | ST-179 |
| [ST-181](ST-181-a-model-set-install-that-cannot-work-is-refused.md) | A model set install that cannot work is refused before it downloads | domain | Generation | must | – | – | ST-180 |
| [ST-182](ST-182-start-the-tela-server.md) | Start the Tela server from the workspace | domain | Generation | must | – | – | ST-179 |
| [ST-183](ST-183-stop-the-tela-server.md) | Stop the Tela server the workspace started | domain | Generation | must | – | – | ST-182 |
| [ST-184](ST-184-the-two-local-providers-hand-the-gpu-over.md) | ComfyUI and Tela hand the GPU over before a local generation | domain | Generation | must | – | – | ST-182 |
| [ST-185](ST-185-the-tela-provider-generates-minimax-h3-clips.md) | The tela provider generates MiniMax H3 clips from text, a keyframe, or a first and last frame | domain | Generation | must | – | – | ST-179, ST-180, ST-182, ST-184 |
| [ST-186](ST-186-an-h3-prompt-is-checked-and-rendered-for-plain-minimax-h3-models.md) | An H3 prompt is checked and rendered for plain MiniMax H3 models | domain | Generation | must | – | – | ST-179 |
| [ST-187](ST-187-bake-a-reference-module.md) | Bake a reference module from a character's, a character state's or a set's references | domain | Generation | must | – | – | ST-185 |
| [ST-188](ST-188-reference-to-video-on-the-tela-provider.md) | Reference-to-video clips run on the tela provider, with reference modules for recurring subjects | domain | Generation | must | – | – | ST-185, ST-186, ST-187 |
| [ST-189](ST-189-lip-sync-on-the-tela-provider.md) | Lip-sync clips run on the tela provider | domain | Generation | must | – | – | ST-185 |
| [ST-190](ST-190-stills-and-edits-on-the-tela-provider.md) | Stills and image edits run on the tela provider | domain | Generation | must | – | – | ST-185 |
| [ST-197](ST-197-the-queue-run-handles-a-failed-tela-generation.md) | The queue run retries a failed tela item after a free and stops when Tela is not usable | domain | Generation queue | must | – | – | ST-184, ST-185 |
| [ST-201](ST-201-tela-status-and-doctor-say-what-works.md) | tela status and doctor say what works on the tela provider and what is missing | task | Generation | must | – | – | ST-180, ST-182 |
| [ST-202](ST-202-the-board-offers-the-tela-provider.md) | The board offers the tela provider and its models | chore | Board | must | – | – | ST-178, ST-179, ST-201 |
| [ST-203](ST-203-prompt-guides-for-minimax-h3-and-ideogram.md) | Prompt guides for MiniMax H3 and Ideogram 4.6, picked by the model an item runs on | task | Generation | must | – | – | ST-186 |
| [ST-191](ST-191-the-restore-pass-on-the-tela-provider.md) | A tela clip gets the restore pass only on request, upscaled by RelayVSR | domain | Generation | should | – | – | ST-185 |
| [ST-192](ST-192-edit-a-clip-that-exists.md) | Edit a clip that exists by a prompt, inside a mask, or as a face fix | domain | Generation | should | – | – | ST-185 |
| [ST-193](ST-193-swap-a-character-or-carry-edited-keyframes-through-a-clip.md) | Swap the character of a clip, or carry edited keyframes through it | domain | Generation | should | – | – | ST-192 |
| [ST-194](ST-194-continue-a-clip-with-a-clip-extension.md) | Continue a clip with a clip extension | domain | Generation | should | – | – | ST-185 |
| [ST-195](ST-195-give-a-clip-a-new-soundtrack-with-a-clip-dub.md) | Give a clip a new soundtrack with a clip dub | domain | Generation | should | – | – | ST-185 |
| [ST-196](ST-196-a-control-video-steers-a-clip.md) | A control video steers the motion or the layout of a clip | domain | Generation | should | – | – | ST-185 |
| [ST-198](ST-198-a-region-patch-on-tela-sees-the-whole-image.md) | A region patch on the tela provider runs as a masked edit or a face fix | domain | Generation queue | should | – | – | ST-190 |
| [ST-204](ST-204-the-media-agents-use-the-tela-operations.md) | The media agents know when to use a clip edit, an extension, a dub, a control video and a reference module | task | Pipeline | should | – | – | ST-187, ST-188, ST-192, ST-193, ST-194, ST-195, ST-196, ST-203 |
| [ST-199](ST-199-the-art-director-names-a-fix-operation-for-a-failed-clip.md) | The art director names a fix operation for a failed clip | task | Review | could | – | – | ST-192, ST-195 |
| [ST-200](ST-200-a-failed-clip-is-requeued-as-a-clip-edit-or-a-clip-dub.md) | A failed clip whose verdict names a fix operation is requeued as a clip edit or a clip dub | domain | Generation queue | could | – | – | ST-192, ST-195, ST-199 |
| [ST-205](ST-205-bench-targets-for-the-tela-provider.md) | Bench targets for the tela provider and a bench case for the H3 prompt on the rented GPU | task | Model bench | could | – | – | ST-185, ST-186, ST-188, ST-189, ST-190 |
| [ST-206](ST-206-a-pose-track-becomes-a-control-video.md) | A pose track is rendered as a control video | task | Render | could | – | – | ST-196 |
