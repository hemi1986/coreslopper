# Backlog

> Generated from `docs/stories/ST-*.md` – **do not edit manually**. Change the story files instead.

**Progress: 119 of 133 domain stories done** · scenarios 439 of 492

**269 stories** · In Progress: 1 · Ready: 26 · Ready for Human Review: 0 · In Review: 0 · Draft: 0 · Done: 242 · Superseded: 0

Within each section: by priority, then by story ID, with dependencies pulled in front. Open questions: [OPEN_QUESTIONS.md](OPEN_QUESTIONS.md)

Done and superseded stories: [DONE.md](DONE.md)

## In Progress

| ID | Title | Type | Context | Priority | Size | Risk | Depends on |
|---|---|---|---|---|---|---|---|
| [ST-249](ST-249-install-meridian.md) | meridian install puts the pinned Meridian into the workspace | domain | Workspace | should | – | high | – |

## Ready

| ID | Title | Type | Context | Priority | Size | Risk | Depends on |
|---|---|---|---|---|---|---|---|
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
