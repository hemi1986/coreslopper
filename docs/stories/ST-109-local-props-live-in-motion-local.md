---
id: ST-109
title: A local component's props live in motion.local and are checked by its own schema
type: domain
context: BC-Storyboard
aggregate: AGG-Storyboard
command: CMD-ValidateStoryboard
ui: false
priority: must
size: null
risk: null
events: [EVT-StoryboardValidated]
depends_on: [ST-108]
labels: [feature:local-motion-registry]
feature: local-motion-registry
status: in-progress
---

## Story
As a user with a local motion kit, I want my components' props checked only by their own schemas, so that an
upstream release with new shot keys never refuses my existing projects.

## Context
ADR 0065; the namespace was the user's choice over scoped validation (2026-11-30). `ShotSchema.motion`
gets an optional `local` object beside `props`.

- `motion.props` belongs to upstream. Its shot keys (`overlay`, `world`, `onTwos`, `frameHold`, `lyrics`, `postfx`,
  `chimes`) always mean what the built-in kit says, on every shot – also one that renders a local component.
- A shot's local components (`motion.component`, motion layers) take their props from `motion.local`. Each one's
  manifest schema checks it; a shot with several local components checks `motion.local` against each schema (a
  schema should be a non-strict object, so the keys of a neighbour pass). A failure names the shot, the component
  and the field: `Shot "shot-003" PulseCard motion.local.count: …`.
- A local component with `overlay: true` may stand in `motion.props.overlay` as `{component, props}`; its schema
  checks the entry's `props`. A local component without `overlay: true` there is refused, as an unknown overlay is
  today. The string form (`"A + B"`) is not accepted – a workspace writes the list form when it moves its kit.
- A component without a schema accepts any `motion.local`.
- `npm run schema` regenerates `schema/`; the storyboard skill names `motion.local` for local components.

## Acceptance Criteria
Scenario: A local component's props are checked by its schema
  Given a local component "PulseCard" whose schema takes a number "count"
  And a motion shot "shot-003" of "PulseCard" with motion.local count "three"
  When the stage runner validates the project
  Then validation fails with a message that names shot "shot-003", "PulseCard" and motion.local.count

Scenario: Upstream shot keys keep their meaning beside a local component
  Given a motion shot of the local component "PulseCard" with motion.local world "hud" and motion.local lyrics with a style
  When the stage runner validates the project
  Then validation passes
  And a shot with motion.props world "hud" still fails with the message that world must be real or skin

Scenario: A local overlay is checked by its own schema
  Given a local component "ScoreBug" with overlay true whose schema takes a text "label"
  And a footage shot "shot-004" whose motion.props.overlay holds ScoreBug with props label 3
  When the stage runner validates the project
  Then validation fails with a message that names shot "shot-004" and motion.props.overlay.0.props.label

## Out of Scope
- Project data files and project-relative files of local components (ST-110)
- Migrating a workspace's existing storyboards from `motion.props` to `motion.local` (the user does it in the workspace)

## Open Questions
- none
