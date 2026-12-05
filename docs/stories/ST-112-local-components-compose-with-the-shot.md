---
id: ST-112
title: Local components compose with the shot's media, overlays and text
type: domain
context: BC-Render
aggregate: AGG-Render
command: CMD-RenderFormat
ui: false
priority: should
size: null
risk: null
events: [EVT-FormatRendered, EVT-RenderFailed]
depends_on: [ST-111]
labels: [feature:local-motion-registry]
feature: local-motion-registry
status: in-progress
---

## Story
As a user with a local motion kit, I want my overlays, media wrappers and text components to sit in the shot like
built-in ones, so that the kits I keep locally need no change of the shot renderer.

## Context
ADR 0065. The manifest flags decide how `ShotRenderer` places a component:
- `overlay: true`: drawn above the shot's picture from `motion.props.overlay` (`{component, props}`), in list order,
  after the built-in overlays' rule (ST-109 checks the props).
- `wrapsMedia: 'one'`: in a mixed shot, a motion layer of this component gets the media layers below it (by
  `zIndex`) as its `children`, stacked as one; they are not drawn a second time. `wrapsMedia: 'each'`: it gets each
  media layer below it as its own child, in order. Decided by recommendation (delegated, not reviewed by the user):
  no automatic intercut of several media layers – a workspace that wants one keeps it as its own wrapper.
- `drawsText: true`: the shot's text overlay is left out, as for `KineticLyrics` today.
- `layer` is true when the component is drawn above media (mixed layer or overlay), so it keeps its background
  transparent.

## Acceptance Criteria
Scenario: A local overlay is drawn above a footage shot
  Given a local component "ScoreBug" with overlay true that draws a red box
  And a footage shot whose motion.props.overlay holds ScoreBug
  When the stage runner renders a still of the shot
  Then the still shows the footage with the red box above it

Scenario: A local media wrapper gets the media below it
  Given a local component "TiltFrame" with wrapsMedia one that rotates its children by 10 degrees
  And a mixed shot with a footage layer at zIndex 0 and a TiltFrame motion layer at zIndex 1
  When the stage runner renders a still of the shot
  Then the still shows the footage once, rotated by 10 degrees

Scenario: A local component that draws the text hides the text overlay
  Given a local component "BigWords" with drawsText true
  And a motion shot of "BigWords" with the text "hello world"
  When the stage runner renders a still of the shot
  Then the still shows the text only as BigWords draws it, without the text overlay

## Out of Scope
- An automatic intercut of several media layers below a wrapper
- A `motion.props.textOverlay` switch per shot

## Open Questions
- none
