---
id: ST-153
title: A storyboard plans the motion components the assets stage still has to build
type: domain
context: BC-Storyboard
aggregate: AGG-Storyboard
command: CMD-ValidateStoryboard
ui: false
priority: should
size: null
risk: null
events: [EVT-StoryboardValidated]
depends_on: []
labels: [feature:stage-context-budget]
feature: stage-context-budget
status: in-progress
---

## Story
As a stage runner, I want to name the motion components that still have to be built in the storyboard, so that the assets stage can be cut into one asset package per component instead of one runner that builds all of them.

## Context
Decided by the user on 2026-12-12 (feature stage-context-budget). A transcript analysis of the maintainer's workspace
found stage runners of the assets stage at 400k to 650k tokens of context; the largest ones built several motion
components in one run. Because `validate` refuses a motion shot with a component the registry does not hold, the
runners wrote the planned components into the storyboard header as free text, which no code can read.

New top-level field `components` in `storyboard.yaml` (`StoryboardSchema`; `npm run schema`): a list of
`{name, purpose, craft?}`. `name` follows the registry's naming (PascalCase), `purpose` is one sentence, `craft` is
`<source>/<style>` as in `style.yaml` `motion.craft`.

Rules (AGG-Storyboard invariant, CMD-ValidateStoryboard rule):

- A motion shot, a motion layer, or an overlay entry may name a planned component that is not in the registry while
  the assets stage of `state.json` is not `done`.
- Once it is done, a planned component that is still not in the registry is refused:
  `Motion shot "<id>" uses planned component "<name>", which is not built yet (the assets stage is done).`
- A name that is neither registered nor planned stays the existing error `uses unknown component`.
- A planned name equal to a built-in component is refused:
  `components.<i>.name: "<name>" is a built-in motion component`. A planned name equal to a local component is
  fine: that is a component the stage has already built.
- A planned component's props in `motion.local` are not checked until it is registered (there is no schema yet).

## Acceptance Criteria

Scenario: A shot may name a planned component before the assets stage is done
  Given a storyboard whose components list plans "TowerCollapse" and whose shot "shot-004" names it
  And the assets stage is not done
  When the agent validates the storyboard
  Then the storyboard validates

Scenario: A planned component that was never built is refused after the assets stage
  Given a storyboard whose shot "shot-004" names the planned component "TowerCollapse"
  And the assets stage is done and the motion registry holds no "TowerCollapse"
  When the agent validates the storyboard
  Then validation fails with 'Motion shot "shot-004" uses planned component "TowerCollapse", which is not built yet (the assets stage is done).'

Scenario: A name that is neither registered nor planned stays unknown
  Given a storyboard without a components list whose shot "shot-004" names "TowerCollapse"
  When the agent validates the storyboard
  Then validation fails with 'Motion shot "shot-004" uses unknown component "TowerCollapse"'

Scenario: A planned name equal to a built-in component is refused
  Given a storyboard whose components list plans "KineticLyrics"
  When the agent validates the storyboard
  Then validation fails with 'components.0.name: "KineticLyrics" is a built-in motion component'

## Out of Scope
- Deriving the asset packages (ST-154) and the skill text that writes the list (ST-157)
- Checking the props of a planned component before it exists

## Open Questions
- none
