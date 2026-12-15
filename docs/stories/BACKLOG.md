# Backlog

> Generated from `docs/stories/ST-*.md` – **do not edit manually**. Change the story files instead.

**Progress: 95 of 101 domain stories done** · scenarios 347 of 371

**200 stories** · In Progress: 0 · Ready: 11 · Ready for Human Review: 0 · In Review: 0 · Draft: 0 · Done: 189 · Superseded: 0

Within each section: by priority, then by story ID, with dependencies pulled in front. Open questions: [OPEN_QUESTIONS.md](OPEN_QUESTIONS.md)

Done and superseded stories: [DONE.md](DONE.md)

## Ready

| ID | Title | Type | Context | Priority | Size | Risk | Depends on |
|---|---|---|---|---|---|---|---|
| [ST-202](ST-202-the-board-offers-the-tela-provider.md) | The board offers the tela provider and its models | chore | Board | must | – | – | ST-178, ST-179, ST-201 |
| [ST-192](ST-192-edit-a-clip-that-exists.md) | Edit a clip that exists by a prompt, inside a mask, or as a face fix | domain | Generation | should | – | – | ST-185 |
| [ST-193](ST-193-swap-a-character-or-carry-edited-keyframes-through-a-clip.md) | Swap the character of a clip, or carry edited keyframes through it | domain | Generation | should | – | – | ST-192 |
| [ST-194](ST-194-continue-a-clip-with-a-clip-extension.md) | Continue a clip with a clip extension | domain | Generation | should | – | – | ST-185 |
| [ST-195](ST-195-give-a-clip-a-new-soundtrack-with-a-clip-dub.md) | Give a clip a new soundtrack with a clip dub | domain | Generation | should | – | – | ST-185 |
| [ST-196](ST-196-a-control-video-steers-a-clip.md) | A control video steers the motion or the layout of a clip | domain | Generation | should | – | – | ST-185 |
| [ST-204](ST-204-the-media-agents-use-the-tela-operations.md) | The media agents know when to use a clip edit, an extension, a dub, a control video and a reference module | task | Pipeline | should | – | – | ST-187, ST-188, ST-192, ST-193, ST-194, ST-195, ST-196, ST-203 |
| [ST-199](ST-199-the-art-director-names-a-fix-operation-for-a-failed-clip.md) | The art director names a fix operation for a failed clip | task | Review | could | – | – | ST-192, ST-195 |
| [ST-200](ST-200-a-failed-clip-is-requeued-as-a-clip-edit-or-a-clip-dub.md) | A failed clip whose verdict names a fix operation is requeued as a clip edit or a clip dub | domain | Generation queue | could | – | – | ST-192, ST-195, ST-199 |
| [ST-205](ST-205-bench-targets-for-the-tela-provider.md) | Bench targets for the tela provider and a bench case for the H3 prompt on the rented GPU | task | Model bench | could | – | – | ST-185, ST-186, ST-188, ST-189, ST-190 |
| [ST-206](ST-206-a-pose-track-becomes-a-control-video.md) | A pose track is rendered as a control video | task | Render | could | – | – | ST-196 |
