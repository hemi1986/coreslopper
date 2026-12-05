---
id: ST-110
title: A local component's project data files and project files are checked
type: domain
context: BC-Storyboard
aggregate: AGG-Storyboard
command: CMD-ValidateStoryboard
ui: false
priority: must
size: null
risk: null
events: [EVT-StoryboardValidated]
depends_on: [ST-109]
labels: [feature:local-motion-registry]
feature: local-motion-registry
status: in-progress
---

## Story
As a user with a local motion kit, I want the project data files and the project files my components read checked
when I validate, so that a broken file stops at validation and not halfway through a render.

## Context
ADR 0065. A manifest entry declares
- `dataFiles: { <key>: { file: '<name>.yaml', schema, assets?: [paths] } }`: a YAML file in the project folder.
  When the project has it, `validateProject` parses it and checks it by its schema; its parsed value is returned
  beside the project (like `inkLyrics` today) and reaches the components as `localData.<key>` (ST-111). A project
  without the file validates; its components get no `localData.<key>`. A file name of a built-in data file
  (`ink-lyrics.yaml`) is refused at load as a clash (ST-108's rule).
- `assets: [paths]`: paths into the component's `motion.local` (`image`, `clips.*.src`) whose values are files
  relative to the project folder. Each named file must exist; `assets` of a data file work the same inside the file.
- Messages name the file and the field: `scoreboard.yaml teams.0.score: …`, `Shot "shot-005" PulseCard
  motion.local.image: assets/local/missing.png does not exist`.

## Acceptance Criteria
Scenario: A project data file that does not fit its schema is refused
  Given a local component "PulseCard" that reads the data file scoreboard.yaml with a number "score" per team
  And a project whose scoreboard.yaml has the score "ten" for its first team
  When the stage runner validates the project
  Then validation fails with a message that names scoreboard.yaml and teams.0.score

Scenario: A missing project file of a local component is refused
  Given a local component "PulseCard" whose motion.local image is a project file
  And a motion shot "shot-005" of "PulseCard" with motion.local image "assets/local/missing.png", which does not exist
  When the stage runner validates the project
  Then validation fails with a message that names shot "shot-005" and assets/local/missing.png

Scenario: A project without the data file validates
  Given a local component "PulseCard" that reads the data file scoreboard.yaml
  And a project without scoreboard.yaml
  When the stage runner validates the project
  Then validation passes

## Out of Scope
- Passing the data and the files to the render (ST-111)
- Data files of built-in components other than `ink-lyrics.yaml`

## Open Questions
- none
