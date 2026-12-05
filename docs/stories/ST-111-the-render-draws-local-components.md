---
id: ST-111
title: The render draws local components with their data, their files and in 3D
type: domain
context: BC-Render
aggregate: AGG-Render
command: CMD-RenderFormat
ui: false
priority: must
size: null
risk: null
events: [EVT-FormatRendered, EVT-RenderFailed]
depends_on: [ST-110]
labels: [feature:local-motion-registry]
feature: local-motion-registry
status: in-progress
---

## Story
As a user with a local motion kit, I want my components rendered like the built-in ones, so that a render needs no
edit of `render.ts` or `ShotRenderer.tsx`.

## Context
ADR 0065. `bundleFor` (and `remotion.config.ts` for the Studio) adds the alias
`@coreslopper/local-motion` (ST-108). `buildVideoProps` passes
- `localData`: the parsed project data files by key (ST-110), to every local component as `localData`;
- the files named by a local component's `assets` (in `motion.local` and in data files), rewritten to public paths
  like `shot.asset` (`withPublicAssets`), so `stagePublicDir` links their folders;
- the merged props: the entry's `staticProps`, overridden by the shot's `motion.local`.

`renderGl` reads the registry: a shot with a local `threeD` component renders with software GL (swangle), as the
built-in 3D components do, and `motion.props.postfx` applies to it. The render record's inputs hash covers the
props, so a changed data file makes the render stale (the asset-bytes gap G-138 stays as it is). Previews, passages
and stills share the bundle and behave alike; tests may use a still. Render tests stay opt-in
(`CORESLOPPER_RENDER_TESTS=1`).

## Acceptance Criteria
Scenario: A local component draws its data file and its project file
  Given a local component "PulseCard" that draws the image named in motion.local image and the title of scoreboard.yaml
  And a project with scoreboard.yaml and the image assets/local/badge.png
  When the stage runner renders a still of the PulseCard shot
  Then the still shows the image and the title

Scenario: A local 3D component renders with software GL
  Given a local component "Crate3D" marked threeD
  And a storyboard with a motion shot of "Crate3D"
  When the stage runner renders the master
  Then the render runs with software GL
  And motion.props.postfx on that shot gives no warning that it applies to 3D components only

Scenario: A changed data file makes the render stale
  Given a recorded master render of a project whose PulseCard shot reads scoreboard.yaml
  When the user changes a score in scoreboard.yaml
  Then release renders the master again

## Out of Scope
- Overlays, media wrappers and components that draw the shot's text (ST-112)
- A media probe for clips a component plays itself (follow-up ST-120)

## Open Questions
- none
