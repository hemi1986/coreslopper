# Done and superseded

> Generated from `docs/stories/ST-*.md` – **do not edit manually**. Change the story files instead.

Open stories, progress and counts: [BACKLOG.md](BACKLOG.md). Within each section: by priority, then by story ID.

## Done

| ID | Title | Type | Context | Priority | Size | Risk | Depends on |
|---|---|---|---|---|---|---|---|
| [ST-001](ST-001-add-a-library-sound.md) | Add a library sound | domain | Sound library | must | – | – | – |
| [ST-002](ST-002-edit-a-library-sound.md) | Edit a library sound's description | domain | Sound library | must | – | – | ST-001 |
| [ST-005](ST-005-validate-hand-edited-sound-entries.md) | Validate a hand-edited sound entry | domain | Sound library | must | – | – | ST-001 |
| [ST-006](ST-006-list-the-sound-library.md) | List the sound library for the meme skill | task | – | must | – | – | ST-001 |
| [ST-007](ST-007-project-kind-meme.md) | Project kind meme with its stages | tech-task | – | must | – | – | – |
| [ST-008](ST-008-create-a-meme-in-the-wizard.md) | Create a meme in the board's wizard | domain | Pipeline | must | – | – | ST-007 |
| [ST-009](ST-009-validate-a-memes-script.md) | Validate a meme's script with library sounds | domain | Scripted audio | must | – | – | ST-001, ST-007 |
| [ST-010](ST-010-the-new-meme-skill.md) | The new-meme skill grills the pitch into a script | task | – | must | – | – | ST-006, ST-008, ST-009 |
| [ST-011](ST-011-take-library-sounds-into-a-meme.md) | The voice track takes library sounds into a meme | domain | Scripted audio | must | – | – | ST-009 |
| [ST-013](ST-013-style-and-characters-for-a-meme.md) | The style-character stage of a meme | task | – | must | – | – | ST-007, ST-010 |
| [ST-015](ST-015-a-memes-release-folder.md) | A meme's release folder | domain | Release | must | – | – | ST-007 |
| [ST-016](ST-016-licence-todo-for-library-sounds.md) | The release check flags sounds of unknown licence | domain | Release | must | – | – | ST-015 |
| [ST-003](ST-003-remove-a-library-sound.md) | Remove a library sound | domain | Sound library | should | – | – | ST-001 |
| [ST-004](ST-004-check-the-sound-library.md) | Check the sound library after hand edits | domain | Sound library | should | – | – | ST-001 |
| [ST-017](ST-017-document-the-sound-library.md) | Document how the user maintains the sound library | task | – | must | – | – | ST-001, ST-002, ST-003, ST-004 |
| [ST-021](ST-021-wizard-leads-to-the-project.md) | The wizard's last step leads to the new project or series | chore | – | must | – | – | – |
| [ST-022](ST-022-board-shows-loading-and-busy-buttons.md) | The board shows when it loads and when a button is working | chore | – | must | – | – | – |
| [ST-035](ST-035-level-speech-takes-in-the-episode-track.md) | The episode track levels speech takes to one loudness | task | – | must | – | – | – |
| [ST-036](ST-036-an-internal-project-gets-no-release-package.md) | An internal project gets no release package | domain | Release | must | – | – | – |
| [ST-037](ST-037-internal-projects-end-after-qa.md) | Internal projects are created as such and end after QA | task | – | must | – | – | ST-036 |
| [ST-038](ST-038-local-lip-sync-by-default-in-comfyui-projects.md) | ComfyUI projects lip-sync locally by default | task | – | must | – | – | – |
| [ST-043](ST-043-youtube-hashtags-without-hash-on-the-board.md) | The board lists YouTube hashtags comma-separated without "#" | chore | – | must | – | – | – |
| [ST-044](ST-044-a-story-has-only-a-caption-on-its-video.md) | A story carries no text, only an optional caption of at most 120 characters on its video | domain | Release | must | – | – | – |
| [ST-045](ST-045-the-main-video-reel-up-to-three-minutes.md) | The main video goes to Instagram as a Reel only up to 3 minutes | domain | Release | must | – | – | – |
| [ST-046](ST-046-x-carries-the-main-video.md) | The X post carries the main video by default | domain | Release | must | – | – | – |
| [ST-047](ST-047-the-release-shape-of-an-episode.md) | The release package records whether an episode is a short episode | domain | Release | must | – | – | – |
| [ST-048](ST-048-a-short-episodes-release.md) | A short episode is released as one video on every platform | domain | Release | must | – | – | ST-047 |
| [ST-050](ST-050-qa-expects-the-assets-of-the-release-shape.md) | QA expects the thumbnails and covers of the release shape | task | – | must | – | – | ST-047 |
| [ST-051](ST-051-the-release-shape-is-kept-once-posted.md) | The release shape is kept once the release has started | domain | Release | must | – | – | ST-047 |
| [ST-049](ST-049-a-short-horizontal-episode-posts-its-vertical-version.md) | A horizontal episode of up to 3 minutes posts its vertical version as its one Short | domain | Release | should | – | – | ST-047 |
| [ST-055](ST-055-skills-and-docs-for-platform-formats.md) | The release skill and the platform docs follow the release shapes | task | – | must | – | – | ST-044, ST-045, ST-046, ST-048, ST-049 |
| [ST-056](ST-056-the-board-has-a-top-navigation-and-full-width.md) | The board has a top navigation and uses the full width | task | – | must | – | – | – |
| [ST-057](ST-057-the-boards-project-list.md) | The board's project list with search, filters and series grouping | task | – | must | – | – | ST-056 |
| [ST-060](ST-060-the-boards-character-list.md) | The board's Characters view is a searchable, filterable table | task | – | must | – | – | – |
| [ST-061](ST-061-the-boards-set-list.md) | The board's Sets view is a searchable, filterable table | task | – | must | – | – | – |
| [ST-062](ST-062-the-boards-sound-list.md) | The board's Sounds view is a searchable, filterable table with playback | task | – | must | – | – | – |
| [ST-064](ST-064-the-new-character-wizard.md) | The New chooser offers the library, and a wizard creates or imports characters | task | – | must | – | – | – |
| [ST-065](ST-065-the-new-set-wizard.md) | A wizard creates or imports library sets | task | – | must | – | – | ST-064 |
| [ST-066](ST-066-the-new-sound-wizard.md) | A wizard adds a library sound and sets its cue while it plays | task | – | must | – | – | ST-064 |
| [ST-070](ST-070-spike-minimax-h3-on-vast.md) | Spike: MiniMax H3 on a rented vast.ai GPU – access, workflows, lip-sync | spike | – | must | – | – | – |
| [ST-071](ST-071-rent-a-gpu-on-vast.md) | Rent a GPU on vast.ai for MiniMax H3 | domain | Generation | must | – | – | ST-070 |
| [ST-072](ST-072-shut-down-the-gpu.md) | Shut down the rented GPU and record its cost | domain | Generation | must | – | – | ST-071 |
| [ST-073](ST-073-shut-down-an-idle-gpu.md) | The watchdog shuts down an idle or overdue GPU rental | domain | Generation | must | – | – | ST-072 |
| [ST-076](ST-076-vast-workflows-and-h3-prompting.md) | Ship the tagged MiniMax H3 workflows for vast, lip-sync included, and the H3 prompt guide | task | – | must | – | – | ST-070 |
| [ST-074](ST-074-generate-clips-on-the-vast-gpu.md) | The vast provider generates MiniMax H3 clips on the rented GPU | domain | Generation | must | – | – | ST-071, ST-076 |
| [ST-075](ST-075-the-queue-stops-without-the-vast-gpu.md) | The queue run stops when the vast GPU is gone | domain | Generation queue | must | – | – | ST-074 |
| [ST-077](ST-077-the-gpu-chip-in-the-board.md) | The vast GPU chip and panel in the board | task | – | must | – | – | ST-071, ST-072 |
| [ST-107](ST-107-one-motion-registry-for-the-built-in-components.md) | One motion registry for the built-in motion components | tech-task | – | must | – | – | – |
| [ST-108](ST-108-a-local-motion-kit-joins-the-registry.md) | A workspace's local motion kit joins the motion registry | domain | Render | must | – | – | ST-107 |
| [ST-109](ST-109-local-props-live-in-motion-local.md) | A local component's props live in motion.local and are checked by its own schema | domain | Storyboard | must | – | – | ST-108 |
| [ST-110](ST-110-local-data-files-and-project-files-are-checked.md) | A local component's project data files and project files are checked | domain | Storyboard | must | – | – | ST-109 |
| [ST-111](ST-111-the-render-draws-local-components.md) | The render draws local components with their data, their files and in 3D | domain | Render | must | – | – | ST-110 |
| [ST-113](ST-113-update-leaves-local-alone.md) | Update leaves the workspace's local/ folder alone | domain | Workspace | must | – | – | ST-108 |
| [ST-125](ST-125-a-short-is-cut-on-a-hook-line.md) | A Short is cut on a hook line and keeps a record of its cut | domain | Render | must | – | – | – |
| [ST-126](ST-126-a-loop-cut-lasts-whole-bars.md) | A loop cut lasts whole bars and has no fade-out | domain | Render | must | – | – | ST-125 |
| [ST-127](ST-127-the-opening-check-judges-the-first-two-seconds.md) | The opening check judges a Short's first two seconds | domain | Render | must | – | – | ST-125 |
| [ST-128](ST-128-the-opening-judge-agent.md) | The opening judge agent sees only a Short's opening frames | task | – | must | – | – | ST-127 |
| [ST-129](ST-129-the-upload-data-names-each-shorts-hook.md) | The upload data names each Short's hook | domain | Release | must | – | – | – |
| [ST-130](ST-130-qa-fails-a-short-without-stay-or-hook.md) | QA fails a Short whose opening is SWIPE or whose hook is missing | task | – | must | – | – | ST-125, ST-127, ST-129 |
| [ST-131](ST-131-the-release-skill-picks-hook-windows.md) | The release skill picks hook windows and checks every opening | task | – | must | – | – | ST-125, ST-126, ST-127, ST-128, ST-129, ST-130 |
| [ST-159](ST-159-the-surface-catalog-and-its-validator.md) | The surface catalog and its validator | tech-task | – | must | – | – | – |
| [ST-160](ST-160-ask-puts-a-board-question-into-the-project.md) | ask puts a board question into the project | domain | Agent dialogue | must | – | – | ST-159 |
| [ST-161](ST-161-ask-waits-for-the-answer-and-hands-it-to-the-agent.md) | ask waits for the answer and hands it to the agent | domain | Agent dialogue | must | – | – | ST-160 |
| [ST-162](ST-162-the-agent-panel-shows-what-waits-for-the-user.md) | The agent panel shows what waits for the user | task | – | must | – | – | ST-159, ST-160 |
| [ST-163](ST-163-the-user-answers-a-board-question.md) | The user answers a board question | domain | Agent dialogue | must | – | – | ST-162 |
| [ST-164](ST-164-the-user-dismisses-a-board-question.md) | The user dismisses a board question | domain | Agent dialogue | must | – | – | ST-162 |
| [ST-165](ST-165-the-skills-ask-on-the-board-where-the-user-has-to-look-or-listen.md) | The skills ask on the board where the user has to look or listen | task | – | must | – | – | ST-160, ST-161, ST-162, ST-163, ST-164 |
| [ST-178](ST-178-provider-facts-live-in-one-table.md) | Provider facts live in one table | chore | – | must | – | – | – |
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
| [ST-205](ST-205-bench-targets-for-the-tela-provider.md) | Bench targets for the tela provider and a bench case for the H3 prompt on the rented GPU | task | Model bench | could | – | – | ST-185, ST-186, ST-188, ST-189, ST-190 |
| [ST-207](ST-207-remove-the-tela-provider.md) | Remove the tela provider | chore | – | must | – | – | ST-205 |
| [ST-208](ST-208-first-last-frame-on-vast-runs-the-multiframe-graph.md) | First/last frame on vast runs the multiframe reference graph | chore | – | should | – | – | ST-207 |
| [ST-209](ST-209-plain-minimax-h3-on-the-local-server.md) | Plain MiniMax H3 runs on the local ComfyUI server | chore | – | should | – | – | ST-208 |
| [ST-220](ST-220-spike-h3-controlnet-from-a-blockout.md) | Spike whether MiniMax H3 follows a control video rendered from a grey blockout | spike | – | should | – | medium | – |
| [ST-211](ST-211-vendor-the-shot-library.md) | The workspace ships the shot library of H3 camera shots | task | – | should | – | – | – |
| [ST-215](ST-215-a-camera-shot-renders-without-turbo.md) | A camera-shot item renders on plain MiniMax H3 without the turbo LoRA | domain | Generation | should | – | – | ST-211 |
| [ST-225](ST-225-controlnet-workflows-on-comfyui-and-vast.md) | MiniMax H3 workflows with the Fun ControlNet patch on the local server and on vast | task | – | should | – | medium | ST-220, ST-215 |
| [ST-212](ST-212-a-storyboard-shot-names-a-camera-shot.md) | A storyboard shot names a camera shot of the shot library | domain | Storyboard | should | – | – | ST-211 |
| [ST-222](ST-222-a-storyboard-shot-plans-a-blockout.md) | A storyboard shot plans a blockout | domain | Storyboard | should | – | low | ST-212 |
| [ST-221](ST-221-vendor-the-mannequin-library.md) | The workspace ships the mannequin library and its moves | task | – | should | – | low | ST-220 |
| [ST-223](ST-223-the-blockout-composition-renders-preview-and-control-videos.md) | The blockout composition renders a preview and a depth video | tech-task | – | should | – | medium | ST-220, ST-221 |
| [ST-224](ST-224-a-blockout-is-checked-and-rendered.md) | A blockout is checked and rendered into its preview and control videos | domain | Render | should | – | medium | ST-222, ST-223 |
| [ST-214](ST-214-the-queue-makes-a-camera-shot-clip.md) | The queue makes a camera-shot clip a reference-to-video item without a keyframe | domain | Generation queue | should | – | – | ST-212 |
| [ST-226](ST-226-the-queue-makes-a-blockout-clip-a-control-item.md) | The queue makes the clip of a blockout shot an item with its control video | domain | Generation queue | should | – | medium | ST-224, ST-214 |
| [ST-227](ST-227-an-item-with-a-control-video-runs-on-h3-controlnet.md) | An item with a control video runs on plain MiniMax H3 with the Fun ControlNet patch | domain | Generation | should | – | medium | ST-225, ST-226 |
| [ST-232](ST-232-the-local-video-operations-run-on-minimax-h3-max.md) | The local video operations run on the MiniMax H3 Ultimate Max workflow | task | – | must | – | medium | ST-209, ST-225, ST-227 |
| [ST-279](ST-279-remove-the-chat-from-the-board.md) | Remove the chat from the board | chore | – | must | – | – | – |
| [ST-012](ST-012-a-shot-lands-on-the-sound-cue.md) | A shot lands on a sound's cue | domain | Storyboard | should | – | – | ST-011 |
| [ST-014](ST-014-burned-in-subtitles-for-a-meme.md) | A meme's render carries German subtitles | domain | Render | should | – | – | ST-007 |
| [ST-020](ST-020-episode-announcement-says-new-episode.md) | An episode's announcement images say "new episode", not "new song" | chore | – | should | – | – | – |
| [ST-023](ST-023-library-set-entries.md) | Library set entries and their validation | tech-task | – | should | – | – | – |
| [ST-024](ST-024-add-a-library-set-by-hand.md) | Add a library set by hand | domain | Library | should | – | – | ST-023 |
| [ST-025](ST-025-add-a-file-to-a-library-set.md) | Add a reference or a plate to a library set | domain | Library | should | – | – | ST-024 |
| [ST-026](ST-026-take-sets-into-the-library.md) | Take the sets of a production into the library | domain | Library | should | – | – | ST-023 |
| [ST-027](ST-027-finished-set-bibles-go-into-the-library.md) | The sets of a finished set bible go into the library by themselves | domain | Library | should | – | – | ST-026 |
| [ST-028](ST-028-use-a-library-set.md) | Use a library set in a music video or series canon | domain | Bibles | should | – | – | ST-025 |
| [ST-029](ST-029-update-a-library-set.md) | Update a library set's name, description, prompt and tags | domain | Library | could | – | – | ST-024 |
| [ST-030](ST-030-remove-a-file-from-a-library-set.md) | Remove a reference or a plate from a library set | domain | Library | could | – | – | ST-025 |
| [ST-031](ST-031-delete-a-library-set.md) | Delete a library set | domain | Library | could | – | – | ST-024 |
| [ST-032](ST-032-the-boards-sets-view.md) | The board's Sets view | task | – | should | – | – | ST-024, ST-025, ST-026, ST-028, ST-029, ST-030, ST-031 |
| [ST-033](ST-033-wizard-step-sets-from-the-library.md) | The wizard's step "Sets from the library" | task | – | should | – | – | ST-028 |
| [ST-034](ST-034-setup-skills-offer-library-sets.md) | The setup skills offer library sets while grilling | task | – | should | – | – | ST-028 |
| [ST-039](ST-039-restart-comfyui-only-when-stuck.md) | Restart ComfyUI only when it is stuck | task | – | should | – | – | – |
| [ST-040](ST-040-an-internal-calendar-books-no-slots.md) | An internal project's calendar books no slots | domain | Release | should | – | – | ST-036 |
| [ST-041](ST-041-the-autopilot-leaves-an-internal-project-alone.md) | The autopilot leaves an internal project alone | domain | Publishing | should | – | – | ST-036 |
| [ST-042](ST-042-an-internal-project-cannot-be-approved.md) | An internal project cannot be approved | domain | Release | should | – | – | ST-036 |
| [ST-052](ST-052-the-board-shows-the-release-shape.md) | The release board names the release shape and shows only its platforms | task | – | should | – | – | ST-047, ST-048 |
| [ST-053](ST-053-a-short-episode-joins-the-series-playlist.md) | A short episode's YouTube post asks for the series playlist | task | – | should | – | – | ST-048 |
| [ST-058](ST-058-the-contact-sheet-shows-the-keyframes.md) | The board's contact sheet shows each shot's keyframe | chore | – | should | – | – | – |
| [ST-059](ST-059-the-boards-werkstatt-look.md) | The board's "Werkstatt" look | chore | – | should | – | – | ST-056 |
| [ST-063](ST-063-delete-several-library-entries-at-once.md) | Select several library entries in a list and delete them at once | task | – | should | – | – | ST-060, ST-061, ST-062 |
| [ST-067](ST-067-demo-productions-make-no-work.md) | Demo productions are marked and make no work | task | – | should | – | – | – |
| [ST-068](ST-068-a-demo-production-is-not-released.md) | A demo production is not released | domain | Release | should | – | – | ST-067 |
| [ST-069](ST-069-the-board-hides-demo-productions.md) | The board hides demo productions unless Show demos is on | task | – | should | – | – | ST-067 |
| [ST-078](ST-078-choose-vast-for-a-new-production.md) | Choose MiniMax H3 on vast.ai when creating a production | task | – | should | – | – | ST-074 |
| [ST-079](ST-079-pick-the-model-choice-in-the-wizard.md) | Pick provider and model for keyframes, clips and lip-sync in the wizard | task | – | should | – | – | – |
| [ST-080](ST-080-generation-runs-on-the-model-choice.md) | Generation runs on the project's model choice, a shot may override it | domain | Generation | should | – | – | ST-079 |
| [ST-081](ST-081-the-contact-sheet-shows-the-model-choice.md) | The contact sheet shows each shot's provider and model | task | – | should | – | – | ST-080 |
| [ST-082](ST-082-stills-for-motion-and-footage-cards.md) | The contact sheet shows a still for motion and footage shots | task | – | should | – | – | – |
| [ST-083](ST-083-the-shot-modal.md) | A shot's card opens its keyframe, clip attempts and prompts | task | – | should | – | – | ST-081 |
| [ST-084](ST-084-shot-notes-with-marks.md) | Add a shot note with numbered marks and changes in the shot modal | domain | Review | should | – | – | ST-083 |
| [ST-085](ST-085-send-shot-notes-as-a-round.md) | Send the contact sheet's shot notes to the agent as one round | domain | Review | should | – | – | ST-084 |
| [ST-086](ST-086-the-agent-answers-shot-rounds-live.md) | The agent answers shot rounds, also in a running session | task | – | should | – | – | ST-085 |
| [ST-087](ST-087-vendored-motion-craft-for-the-agents.md) | Vendored motion craft and a style choice the motion agent follows | task | – | should | – | – | – |
| [ST-088](ST-088-3d-postprocessing-and-particles.md) | 3D layers get postprocessing effects and a particle component | task | – | should | – | – | – |
| [ST-089](ST-089-openverse-media-with-credits.md) | The agent finds openly licensed images and sounds on Openverse and credits them | task | – | should | – | – | – |
| [ST-090](ST-090-lottie-and-kinetic-lyrics.md) | Lottie animations and GSAP kinetic lyrics as motion components | task | – | should | – | – | ST-089 |
| [ST-091](ST-091-a-flat-model-catalog.md) | A flat model catalog per purpose with several models per provider | task | – | should | – | – | – |
| [ST-092](ST-092-the-agents-pick-no-models.md) | Skills and the stage runner pick no models or workflows | task | – | should | – | – | ST-091 |
| [ST-093](ST-093-the-card-shows-the-model-used.md) | The shot card shows the model that made the clip | task | – | should | – | – | ST-091 |
| [ST-094](ST-094-shot-modal-without-autoplay.md) | The shot modal does not autoplay and hides prompts for motion shots | chore | – | should | – | – | – |
| [ST-095](ST-095-bench-h3-full-hd-on-vast.md) | Bench MiniMax H3 in Full HD and up to 15 s on vast | task | – | should | – | – | – |
| [ST-096](ST-096-h3-full-hd-in-the-catalog.md) | H3 Full HD on vast as its own catalog model | task | – | should | – | – | ST-091, ST-095 |
| [ST-097](ST-097-a-music-video-takes-a-post-credits-scene.md) | A music video takes a post-credits scene, and loses it again | domain | Scripted audio | should | – | – | – |
| [ST-098](ST-098-build-the-post-credits-track.md) | The post-credits track follows the song, as loud as the song | domain | Scripted audio | should | – | – | ST-097 |
| [ST-099](ST-099-the-render-plays-the-post-credits-scene.md) | Every render plays the post-credits scene after the song | domain | Render | should | – | – | ST-098 |
| [ST-100](ST-100-the-release-keeps-the-song-apart.md) | The release keeps the song apart from the post-credits scene | domain | Release | should | – | – | ST-099 |
| [ST-101](ST-101-skills-board-and-docs-for-the-post-credits-scene.md) | Skills, board and docs for the post-credits scene | task | – | should | – | – | ST-097, ST-098, ST-099, ST-100 |
| [ST-102](ST-102-spoken-text-field.md) | A script line's spoken text is text, in the project's language | tech-task | – | should | – | – | ST-098 |
| [ST-104](ST-104-release-sees-a-refused-render.md) | A render the inputs no longer allow is not a current master | task | – | should | – | – | ST-099 |
| [ST-105](ST-105-a-scene-without-its-track-file-is-refused.md) | A recorded scene without its track file is refused, not rendered silent | task | – | should | – | – | ST-099 |
| [ST-112](ST-112-local-components-compose-with-the-shot.md) | Local components compose with the shot's media, overlays and text | domain | Render | should | – | – | ST-111 |
| [ST-114](ST-114-init-writes-an-example-local-motion-kit.md) | init writes an example local motion kit, and nothing ships below local/ | task | – | should | – | – | ST-108, ST-113 |
| [ST-115](ST-115-docs-and-fixture-workspace-for-local-motion-kits.md) | Docs and a fixture workspace for local motion kits | task | – | should | – | – | ST-111, ST-112, ST-113, ST-114 |
| [ST-122](ST-122-terminal-shots-and-their-recording-are-checked.md) | A Terminal shot and its terminal recording are checked by validation | domain | Storyboard | should | – | – | ST-107 |
| [ST-123](ST-123-the-render-plays-a-terminal-recording.md) | The render plays a terminal recording in each format's own layout | domain | Render | should | – | – | ST-122 |
| [ST-124](ST-124-terminal-recordings-in-docs-and-storyboard-craft.md) | Terminal recordings in the docs and the storyboard agent's craft | task | – | should | – | – | ST-123 |
| [ST-132](ST-132-a-short-opener-is-checked-by-validation.md) | A Short opener is checked by validation | domain | Storyboard | should | – | – | – |
| [ST-133](ST-133-a-storyboard-marks-three-short-openers.md) | A storyboard of a project that cuts Shorts marks three Short openers | domain | Storyboard | should | – | – | ST-132 |
| [ST-134](ST-134-a-short-names-the-opener-it-starts-on.md) | A Short names the Short opener it starts on | domain | Render | should | – | – | ST-125, ST-132 |
| [ST-135](ST-135-the-storyboard-skill-builds-short-openers.md) | The storyboard skill builds Short openers and the art director judges their keyframes | task | – | should | – | – | ST-131, ST-132, ST-133, ST-134 |
| [ST-136](ST-136-the-calendar-plans-measure-events.md) | The release calendar plans two measure events per Short | domain | Release | should | – | – | – |
| [ST-137](ST-137-measure-events-are-the-users-tasks.md) | Measure events are the user's tasks on the board and nothing the autopilot posts | task | – | should | – | – | ST-136 |
| [ST-138](ST-138-the-user-records-a-youtube-shorts-numbers.md) | The user records a YouTube Short's numbers on its post card | domain | Release | should | – | – | ST-125 |
| [ST-139](ST-139-tiktok-and-instagram-numbers-and-the-note.md) | The user records TikTok and Instagram numbers and a note per Short | domain | Release | should | – | – | ST-136, ST-138 |
| [ST-140](ST-140-the-short-learnings-file.md) | The workspace keeps one generated Short learnings file | task | – | should | – | – | ST-129, ST-138, ST-139 |
| [ST-141](ST-141-storyboard-and-short-pick-read-the-learnings.md) | The storyboard stage and the Short pick read the Short learnings | task | – | should | – | – | ST-130, ST-131, ST-135, ST-140 |
| [ST-146](ST-146-import-a-run-files-shell-calls-as-a-terminal-recording.md) | Import a run file's shell calls as a terminal recording | domain | Storyboard | should | – | – | ST-122 |
| [ST-147](ST-147-import-a-run-files-commits-as-git-show-entries.md) | Import a run file's commits as git show entries | domain | Storyboard | should | – | – | ST-146 |
| [ST-148](ST-148-kind-profile-in-core.md) | Kind profile in core, read by the existing kind helpers | tech-task | – | should | – | – | – |
| [ST-149](ST-149-core-reads-the-kind-profile.md) | Core reads the kind profile instead of naming kinds | tech-task | – | should | – | – | ST-148 |
| [ST-150](ST-150-cli-reads-the-kind-profile.md) | The CLI reads the kind profile instead of naming kinds | tech-task | – | should | – | – | ST-149 |
| [ST-151](ST-151-ideogram-4-6-local-image-model.md) | Ideogram 4.6 Dev as a local ComfyUI image model | chore | – | could | – | – | – |
| [ST-152](ST-152-ideogram-is-the-local-image-default.md) | Ideogram 4.6 is the local default for text to image and image edits | chore | – | should | – | – | ST-151 |
| [ST-153](ST-153-a-storyboard-plans-the-components-it-needs.md) | A storyboard plans the motion components the assets stage still has to build | domain | Storyboard | should | – | – | – |
| [ST-155](ST-155-review-image-judges-a-motion-component.md) | review-image judges a motion component from one sheet of rendered stills | task | – | should | – | – | – |
| [ST-154](ST-154-assets-plan-cuts-the-assets-stage-into-packages.md) | assets-plan cuts the assets stage into asset packages and says which are done | task | – | should | – | – | ST-153, ST-155 |
| [ST-156](ST-156-storyboard-excerpts-for-stage-runners.md) | A stage runner reads the storyboard in excerpts | task | – | should | – | – | – |
| [ST-157](ST-157-video-next-runs-one-runner-per-asset-package.md) | /video-next runs one stage runner per asset package | task | – | should | – | – | ST-153, ST-154, ST-155, ST-156 |
| [ST-166](ST-166-the-board-updates-live.md) | The board updates live | task | – | should | – | – | ST-162 |
| [ST-167](ST-167-spike-hosting-claude-code-from-the-board.md) | Spike: hosting the installed Claude Code from the board's server | spike | – | should | – | – | – |
| [ST-168](ST-168-the-user-starts-an-agent-session-on-the-board.md) | The user starts an agent session on the board | domain | Agent dialogue | should | – | – | ST-162, ST-166, ST-167 |
| [ST-169](ST-169-the-user-talks-to-the-agent-in-the-agent-panel.md) | The user talks to the agent in the agent panel | domain | Agent dialogue | should | – | – | ST-168 |
| [ST-170](ST-170-the-user-stops-the-agents-turn.md) | The user stops the agent's turn | domain | Agent dialogue | should | – | – | ST-169 |
| [ST-171](ST-171-an-agent-session-ends.md) | An agent session ends and frees its project | domain | Agent dialogue | should | – | – | ST-169 |
| [ST-172](ST-172-the-user-decides-a-permission-request.md) | The user decides a permission request | domain | Agent dialogue | should | – | – | ST-169 |
| [ST-173](ST-173-a-terminal-session-claims-the-project-it-works-on.md) | A terminal session claims the project it works on | domain | Agent dialogue | should | – | – | ST-168 |
| [ST-174](ST-174-the-user-resumes-an-ended-agent-session.md) | The user resumes an ended agent session | domain | Agent dialogue | should | – | – | ST-171 |
| [ST-175](ST-175-an-answer-nobody-waited-for-reaches-the-session.md) | An answer nobody waited for reaches the session on the project | domain | Agent dialogue | should | – | – | ST-161, ST-163, ST-164, ST-169, ST-173 |
| [ST-191](ST-191-the-restore-pass-on-the-tela-provider.md) | A tela clip gets the restore pass only on request, upscaled by RelayVSR | domain | Generation | should | – | – | ST-185 |
| [ST-192](ST-192-edit-a-clip-that-exists.md) | Edit a clip that exists by a prompt, inside a mask, or as a face fix | domain | Generation | should | – | – | ST-185 |
| [ST-193](ST-193-swap-a-character-or-carry-edited-keyframes-through-a-clip.md) | Swap the character of a clip, or carry edited keyframes through it | domain | Generation | should | – | – | ST-192 |
| [ST-194](ST-194-continue-a-clip-with-a-clip-extension.md) | Continue a clip with a clip extension | domain | Generation | should | – | – | ST-185 |
| [ST-195](ST-195-give-a-clip-a-new-soundtrack-with-a-clip-dub.md) | Give a clip a new soundtrack with a clip dub | domain | Generation | should | – | – | ST-185 |
| [ST-196](ST-196-a-control-video-steers-a-clip.md) | A control video steers the motion or the layout of a clip | domain | Generation | should | – | – | ST-185 |
| [ST-198](ST-198-a-region-patch-on-tela-sees-the-whole-image.md) | A region patch on the tela provider runs as a masked edit or a face fix | domain | Generation queue | should | – | – | ST-190 |
| [ST-204](ST-204-the-media-agents-use-the-tela-operations.md) | The media agents know when to use a clip edit, an extension, a dub, a control video and a reference module | task | Pipeline | should | – | – | ST-187, ST-188, ST-192, ST-193, ST-194, ST-195, ST-196, ST-203 |
| [ST-210](ST-210-minimax-h3-image-on-the-local-server.md) | MiniMax H3 Image runs on the local ComfyUI server | chore | – | should | – | – | ST-209 |
| [ST-213](ST-213-a-shot-plays-its-clip-from-an-in-point.md) | A shot names the clip in-point it plays its clip from | domain | Storyboard | should | – | – | – |
| [ST-217](ST-217-the-render-plays-a-clip-from-its-in-point.md) | The render plays a shot's clip from its clip in-point | domain | Render | should | – | – | ST-213 |
| [ST-218](ST-218-agents-pick-and-prompt-camera-shots.md) | The storyboard and ai-clips agents pick, prompt and judge camera shots | task | – | should | – | – | ST-211, ST-212, ST-213, ST-214, ST-215 |
| [ST-229](ST-229-agents-plan-write-and-judge-blockouts.md) | The storyboard, ai-clips and art-director agents plan, write and judge blockouts | task | – | should | – | medium | ST-224, ST-226, ST-227, ST-218 |
| [ST-228](ST-228-the-contact-sheet-shows-a-shots-blockout.md) | The contact sheet shows a shot's blockout | task | – | could | – | low | ST-224 |
| [ST-230](ST-230-blockout-control-feature-check.md) | A blockout shot goes from the storyboard to the render with its control video | feature-check | – | should | – | medium | all of `blockout-control` |
| [ST-231](ST-231-a-blockout-states-its-length-and-one-mannequin-per-character.md) | A blockout states its length and has one mannequin per character | domain | Render | should | – | low | ST-224, ST-229 |
| [ST-233](ST-233-the-max-adapter-runs-extend-and-multiframe.md) | The Max adapter runs the Extend and Multiframe modes | task | – | should | – | medium | ST-232 |
| [ST-234](ST-234-a-storyboard-shot-names-guide-frames.md) | A storyboard shot names the guide frames its clip passes through | domain | Storyboard | should | – | medium | – |
| [ST-235](ST-235-the-queue-makes-guide-frame-keyframes-and-a-clip-that-carries-them.md) | The queue makes a keyframe item per guide frame and a clip item that carries them | domain | Generation queue | should | – | medium | ST-234 |
| [ST-236](ST-236-an-item-with-guide-frames-runs-in-the-multiframe-mode.md) | An item with guide frames runs on MiniMax H3 Max in the Multiframe mode | domain | Generation | should | – | medium | ST-233, ST-235 |
| [ST-237](ST-237-a-chained-clip-on-a-max-model-continues-its-predecessor.md) | A chained clip on a MiniMax H3 Max model continues the clip it chains from | domain | Generation | should | – | medium | ST-233 |
| [ST-239](ST-239-agents-plan-guide-frames-and-chains-on-max.md) | The storyboard, ai-clips and art-director agents plan, prompt and judge guide frames and continued clips | task | – | should | – | medium | ST-236, ST-237 |
| [ST-240](ST-240-spike-ripple-on-the-local-gpu.md) | Spike whether Ripple edits a clip of master size on the local GPU | spike | – | should | – | medium | ST-232 |
| [ST-238](ST-238-the-contact-sheet-shows-a-shots-guide-frames.md) | The contact sheet shows a shot's guide frames | task | – | could | – | low | ST-235 |
| [ST-241](ST-241-h3-max-phase-2-feature-check.md) | Guide frames and a continued clip go from the storyboard to the render | feature-check | – | should | – | medium | all of `h3-max` |
| [ST-244](ST-244-a-ripple-item-runs-the-max-ripple-mode.md) | A Ripple item edits a clip from one edited frame in the Max workflow | domain | Generation | should | – | medium | ST-240 |
| [ST-245](ST-245-ripple-a-clip-from-one-edited-frame.md) | Ripple a clip from one edited frame | domain | Generation queue | should | – | medium | ST-244 |
| [ST-246](ST-246-the-art-director-judges-a-ripple-attempt.md) | The art director judges a Ripple attempt against its edited frame, and the agents know when to ripple | task | – | should | – | low | ST-245 |
| [ST-247](ST-247-ripple-files-in-the-file-list-and-doctor.md) | The file list and doctor name what Ripple needs | chore | – | should | – | low | ST-244 |
| [ST-248](ST-248-ripple-feature-check.md) | An edited frame ripples through a clip into the render | feature-check | – | should | – | medium | all of `ripple` |
| [ST-249](ST-249-install-meridian.md) | meridian install puts the pinned Meridian into the workspace | domain | Workspace | should | – | high | – |
| [ST-250](ST-250-meridian-renders-on-the-gpu-under-wsl.md) | Under WSL Meridian renders on the GPU the workspace names | domain | Workspace | should | – | medium | ST-249 |
| [ST-251](ST-251-meridian-status-and-doctor.md) | meridian status and doctor report Meridian | task | – | should | – | low | ST-250 |
| [ST-252](ST-252-meridian-run-passes-a-command-through.md) | meridian run passes a command to the installed Meridian | task | – | should | – | medium | ST-250 |
| [ST-253](ST-253-a-set-names-its-set-world.md) | A set names its set world and a plate its plate view | domain | Bibles | should | – | medium | – |
| [ST-254](ST-254-treatment-and-series-bible-plan-set-worlds.md) | The treatment and the series bible plan set worlds | chore | – | should | – | low | ST-251 |
| [ST-256](ST-256-world-plates-renders-plates.md) | world plates renders the plates of a set from its set world | domain | Bibles | should | – | medium | ST-250, ST-253 |
| [ST-257](ST-257-world-plates-plan-canon-and-current.md) | world plates plans, renders a canon, and skips current plates | domain | Bibles | should | – | low | ST-256 |
| [ST-255](ST-255-set-world-skill.md) | The set-world skill: the agent builds a set world and its plates | task | – | should | – | low | ST-252, ST-254, ST-257 |
| [ST-258](ST-258-a-storyboard-shot-of-source-world.md) | A storyboard shot can be a world shot | domain | Storyboard | should | – | medium | ST-253 |
| [ST-259](ST-259-a-world-direction-is-checked.md) | A world direction is checked when it is written | domain | Render | should | – | medium | ST-258 |
| [ST-260](ST-260-world-render-renders-the-world-shots.md) | world render renders the world shots into their clips | domain | Render | should | – | medium | ST-250, ST-256, ST-259 |
| [ST-261](ST-261-world-render-plan-draft-and-current.md) | world render plans, drafts, and renders nothing twice | domain | Render | should | – | low | ST-260 |
| [ST-262](ST-262-an-episode-continues-the-world-state.md) | An episode's world render continues where the earlier episode ended | domain | Render | should | – | medium | ST-261 |
| [ST-263](ST-263-world-shots-lists-the-world-shots.md) | world shots lists the world shots with their frames and anchors | task | – | should | – | low | ST-261 |
| [ST-264](ST-264-the-film-plays-world-shots-as-rendered.md) | The film plays a world shot as it was rendered | domain | Render | should | – | medium | ST-260 |
| [ST-265](ST-265-qa-checks-the-world-render.md) | qa fails on a missing, draft or outdated world render | task | – | should | – | low | ST-261 |
| [ST-266](ST-266-the-art-director-judges-a-world-shot.md) | The art director judges a world shot | task | – | should | – | low | ST-261 |
| [ST-267](ST-267-assets-plan-has-a-world-package.md) | The asset packages hold one package for the world shots | task | – | should | – | low | ST-266 |
| [ST-268](ST-268-world-shots-skill-and-storyboard.md) | The storyboard agent plans world shots and the world-shots skill renders them | task | – | should | – | low | ST-254, ST-263, ST-267 |
| [ST-269](ST-269-the-contact-sheet-shows-world-shots.md) | The contact sheet shows world shots and the state of their world render | task | – | should | – | low | ST-261, ST-264 |
| [ST-270](ST-270-the-board-opens-the-plan-viewer.md) | The board opens Meridian's plan viewer in a sandbox | task | – | should | – | high | ST-257, ST-261, ST-269 |
| [ST-271](ST-271-a-set-import-brings-the-set-world.md) | A set import brings the set world into the library | domain | Library | should | – | low | ST-253 |
| [ST-272](ST-272-using-a-library-set-copies-its-set-world.md) | Using a library set copies its set world | domain | Bibles | should | – | low | ST-271 |
| [ST-273](ST-273-release-texts-credit-world-media.md) | The release texts credit the media of a set world | domain | Release | should | – | medium | ST-257, ST-261 |
| [ST-274](ST-274-meridian-guide-and-workspace-files.md) | The Meridian guide, the workspace files and the licence note | chore | – | should | – | low | ST-255, ST-268, ST-270 |
| [ST-275](ST-275-a-set-world-reaches-the-film.md) | A set world goes from the set bible to the rendered film | feature-check | – | should | – | medium | all of `meridian` |
| [ST-276](ST-276-change-the-models-of-a-production.md) | Change the models of a production on the board | task | – | should | – | – | – |
| [ST-277](ST-277-models-of-episodes-and-series.md) | Pick models for an episode and change those of a series | task | – | should | – | – | – |
| [ST-278](ST-278-default-models-of-the-workspace.md) | Default models for new productions | task | – | should | – | – | – |
| [ST-018](ST-018-the-boards-sounds-view.md) | The board's Sounds view | task | – | could | – | – | ST-001, ST-002, ST-003, ST-006 |
| [ST-019](ST-019-spike-tiktok-trending-audio.md) | Spike: can a meme use TikTok's trending audio? | spike | – | could | – | – | – |
| [ST-054](ST-054-the-microsite-data-names-the-aspect.md) | The microsite data names the video's aspect | task | – | could | – | – | ST-048 |
| [ST-103](ST-103-clear-message-for-a-mistyped-override.md) | A mistyped timing override is named, not reported as a gap | task | – | could | – | – | ST-098 |
| [ST-106](ST-106-explicit-chapters-warn-without-the-scene.md) | Explicit chapters without the post-credits scene get a warning | task | – | could | – | – | ST-100 |
| [ST-142](ST-142-the-upload-data-names-a-short-variant.md) | The upload data names a Short variant | domain | Release | could | – | – | ST-129 |
| [ST-143](ST-143-variants-in-qa-and-the-release-skill.md) | QA and the release skill handle Short variants | task | – | could | – | – | ST-130, ST-131, ST-140, ST-142 |
| [ST-144](ST-144-publish-auth-youtube-asks-for-analytics.md) | publish-auth youtube asks for the analytics scope | task | – | could | – | – | – |
| [ST-145](ST-145-pull-a-youtube-shorts-7-day-numbers.md) | The user pulls the 7-day numbers of YouTube Shorts by API | domain | Release | could | – | – | ST-138, ST-139, ST-144 |
| [ST-158](ST-158-quiet-render-and-build-output.md) | render and the build commands print a summary and write the full log to a file | chore | – | could | – | – | – |
| [ST-176](ST-176-an-agent-puts-a-report-on-the-projects-agent-tab.md) | An agent puts a report on the project's Agent tab | domain | Agent dialogue | could | – | – | ST-159, ST-162 |
| [ST-177](ST-177-an-agent-report-is-removed.md) | An agent report is removed | domain | Agent dialogue | could | – | – | ST-176 |
| [ST-199](ST-199-the-art-director-names-a-fix-operation-for-a-failed-clip.md) | The art director names a fix operation for a failed clip | task | Review | could | – | – | ST-192, ST-195 |
| [ST-200](ST-200-a-failed-clip-is-requeued-as-a-clip-edit-or-a-clip-dub.md) | A failed clip whose verdict names a fix operation is requeued as a clip edit or a clip dub | domain | Generation queue | could | – | – | ST-192, ST-195, ST-199 |
| [ST-206](ST-206-a-pose-track-becomes-a-control-video.md) | A pose track is rendered as a control video | task | Render | could | – | – | ST-196 |
| [ST-216](ST-216-a-crash-zoom-is-ramped-after-the-render.md) | A crash zoom is ramped to three frames after the render | domain | Generation | could | – | – | ST-215 |
| [ST-219](ST-219-bench-camera-shots-on-pika.md) | Bench whether camera shots work on Pika H3 Flex | spike | – | could | – | – | ST-215, ST-218 |
| [ST-242](ST-242-a-benched-camera-shot-runs-on-pika.md) | A camera shot benched on Pika runs on Pika | domain | Generation | could | – | medium | ST-215, ST-219 |
| [ST-243](ST-243-ai-clips-writes-flex-for-camera-shots-on-pika.md) | The ai-clips skill writes a Flex prompt for a camera shot benched on Pika | chore | – | could | – | low | ST-242 |
